import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { AppError, conflict } from '../../common/errors/AppError';
import { signAccessToken } from '../../common/middleware/auth';

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const publicUser = (u: { id: string; name: string; email: string; phone: string; role: string; status: string; createdAt: Date }) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
  status: u.status,
  createdAt: u.createdAt,
});

async function issueSession(user: { id: string; role: string }, familyId: string = crypto.randomUUID()) {
  const refreshToken = crypto.randomBytes(48).toString('base64url');
  const session = await prisma.refreshSession.create({
    data: {
      familyId,
      userId: user.id,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
    },
  });
  return { accessToken: signAccessToken(user), refreshToken, sessionId: session.id };
}

export const authService = {
  register: async (input: { name: string; email: string; phone: string; password: string }) => {
    const [byEmail, byPhone] = await Promise.all([
      prisma.user.findUnique({ where: { email: input.email } }),
      prisma.user.findUnique({ where: { phone: input.phone } }),
    ]);
    if (byEmail) throw conflict('EMAIL_TAKEN', 'Email is already registered');
    if (byPhone) throw conflict('PHONE_TAKEN', 'Phone number is already registered');
    const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
    // Role is always USER; admins come only from the seed script / CLI.
    const user = await prisma.user.create({
      data: { name: input.name, email: input.email, phone: input.phone, passwordHash, role: 'USER' },
    });
    return publicUser(user);
  },

  login: async (email: string, password: string) => {
    const user = await prisma.user.findUnique({ where: { email } });
    // Compare even if missing, to keep timing similar.
    const valid = await bcrypt.compare(password, user?.passwordHash ?? '$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali');
    if (!user || !valid) throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    if (user.status === 'BLOCKED') throw new AppError(403, 'USER_BLOCKED', 'This account is blocked');
    const tokens = await issueSession(user);
    return { user: publicUser(user), accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
  },

  refresh: async (refreshToken: string) => {
    const session = await prisma.refreshSession.findUnique({ where: { tokenHash: sha256(refreshToken) }, include: { user: true } });
    if (!session) throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
    if (session.revokedAt || session.replacedBy) {
      // Reuse of a rotated/revoked token: assume theft, kill the whole family.
      await prisma.refreshSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new AppError(401, 'REFRESH_TOKEN_REUSED', 'Refresh token was already used; please log in again');
    }
    if (session.expiresAt <= new Date()) throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token expired');
    if (session.user.status === 'BLOCKED') throw new AppError(403, 'USER_BLOCKED', 'This account is blocked');
    const next = await issueSession(session.user, session.familyId);
    await prisma.refreshSession.update({ where: { id: session.id }, data: { revokedAt: new Date(), replacedBy: next.sessionId } });
    return { accessToken: next.accessToken, refreshToken: next.refreshToken };
  },

  logout: async (userId: string, refreshToken: string) => {
    const session = await prisma.refreshSession.findUnique({ where: { tokenHash: sha256(refreshToken) } });
    if (!session || session.userId !== userId) return; // idempotent, leaks nothing
    await prisma.refreshSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  },

  me: async (userId: string) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return publicUser(user);
  },
};
