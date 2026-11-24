import crypto from 'crypto';

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'item';

export const uniqueSlug = (s: string) => `${slugify(s)}-${crypto.randomBytes(3).toString('hex')}`;
