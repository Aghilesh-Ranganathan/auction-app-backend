import fs from 'fs';
import path from 'path';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { api, url } from '../helpers';

const spec = YAML.parse(fs.readFileSync(path.resolve(__dirname, '../../docs/openapi.yaml'), 'utf8'));
const ops: [string, string][] = Object.entries<any>(spec.paths).flatMap(([p, v]) =>
  Object.keys(v).filter((m) => ['get', 'post', 'patch', 'delete'].includes(m)).map((m): [string, string] => [m, p]));

describe('OpenAPI', () => {
  it('is served at /api/docs', async () => {
    expect((await api().get('/api/docs/')).status).toBe(200);
  });

  it.each(ops)('%s %s is a real route (no docs drift)', async (method, p) => {
    const concrete = url(p.replace('{id}', '00000000-0000-0000-0000-000000000000').replace('{imageId}', '00000000-0000-0000-0000-000000000001').replace('{slug}', 'x'));
    const res = await (api() as any)[method](concrete).send({});
    expect(res.body.message).not.toBe('Route not found');
  });

  it('documents every operation with a typed response', () => {
    for (const [m, p] of ops) {
      const r = spec.paths[p][m].responses;
      const ok = r['200'] ?? r['201'];
      expect(ok.content?.['application/json']?.schema?.properties?.data, `${m} ${p}`).toBeDefined();
    }
  });
});
