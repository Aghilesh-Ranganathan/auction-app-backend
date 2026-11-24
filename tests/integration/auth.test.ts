import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/database';
import { api, auth, makeAdmin, makeUser, resetDb, url } from '../helpers';

beforeAll(resetDb);

describe('authentication & authorization', () => {
  it('registers and logs in, never storing the plain password', async () => {
    const res = await api().post(url('/auth/register')).send({ name: 'Ann', email: 'Ann@Test.dev', phone: '98765 43210', password: 'Passw0rd!' });
    expect(res.status).toBe(201);
    expect(res.body.data.email).toBe('ann@test.dev');
    expect(res.body.data.phone).toBe('+919876543210');
    expect(res.body.data.passwordHash).toBeUndefined();
    const u = await prisma.user.findUniqueOrThrow({ where: { email: 'ann@test.dev' } });
    expect(u.passwordHash).not.toContain('Passw0rd!');
    const login = await api().post(url('/auth/login')).send({ email: 'ann@test.dev', password: 'Passw0rd!' });
    expect(login.status).toBe(200);
    expect(login.body.data.accessToken).toBeTruthy();
    expect(login.body.data.refreshToken).toBeTruthy();
    expect((await api().get(url('/auth/me')).set(auth(login.body.data.accessToken))).body.data.email).toBe('ann@test.dev');
  });

  it('rejects duplicate email and duplicate phone (even differently formatted)', async () => {
    const dupEmail = await api().post(url('/auth/register')).send({ name: 'Bob', email: 'ann@test.dev', phone: '+919111111111', password: 'Passw0rd!' });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.errorCode).toBe('EMAIL_TAKEN');
    const dupPhone = await api().post(url('/auth/register')).send({ name: 'Bob', email: 'bob@test.dev', phone: '9876543210', password: 'Passw0rd!' });
    expect(dupPhone.status).toBe(409);
    expect(dupPhone.body.errorCode).toBe('PHONE_TAKEN');
  });

  it('ignores a client-supplied role on registration', async () => {
    const res = await api().post(url('/auth/register')).send({ name: 'Eve', email: 'eve@test.dev', phone: '+919222222222', password: 'Passw0rd!', role: 'ADMIN' });
    expect(res.status).toBe(201);
    expect(res.body.data.role).toBe('USER');
  });

  it('rejects bad credentials and weak passwords', async () => {
    expect((await api().post(url('/auth/login')).send({ email: 'ann@test.dev', password: 'nope' })).status).toBe(401);
    const weak = await api().post(url('/auth/register')).send({ name: 'W', email: 'w@test.dev', phone: '+919333333333', password: 'short' });
    expect(weak.status).toBe(400);
    expect(weak.body.errorCode).toBe('VALIDATION_ERROR');
  });

  it('user cannot access admin endpoints; admin can; anonymous gets 401', async () => {
    const user = await makeUser();
    const admin = await makeAdmin();
    expect((await api().get(url('/admin/dashboard/summary'))).status).toBe(401);
    expect((await api().get(url('/admin/dashboard/summary')).set(auth(user.token))).status).toBe(403);
    expect((await api().get(url('/admin/dashboard/summary')).set(auth(admin.token))).status).toBe(200);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const user = await makeUser();
    const r1 = await api().post(url('/auth/refresh')).send({ refreshToken: user.refreshToken });
    expect(r1.status).toBe(200);
    const reuse = await api().post(url('/auth/refresh')).send({ refreshToken: user.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.errorCode).toBe('REFRESH_TOKEN_REUSED');
    // the descendant is dead too
    expect((await api().post(url('/auth/refresh')).send({ refreshToken: r1.body.data.refreshToken })).status).toBe(401);
  });

  it('logout revokes the session', async () => {
    const user = await makeUser();
    await api().post(url('/auth/logout')).set(auth(user.token)).send({ refreshToken: user.refreshToken }).expect(200);
    expect((await api().post(url('/auth/refresh')).send({ refreshToken: user.refreshToken })).status).toBe(401);
  });

  it('blocked user cannot log in or refresh', async () => {
    const admin = await makeAdmin();
    const user = await makeUser();
    await api().patch(url(`/admin/users/${user.id}/status`)).set(auth(admin.token)).send({ status: 'BLOCKED' }).expect(200);
    expect((await api().post(url('/auth/login')).send({ email: user.email, password: 'Passw0rd!' })).body.errorCode).toBe('USER_BLOCKED');
    expect((await api().post(url('/auth/refresh')).send({ refreshToken: user.refreshToken })).status).toBe(401);
  });
});
