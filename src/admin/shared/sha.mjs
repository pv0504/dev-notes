// Git blob hash, so "sha" means the same thing locally and in the GitHub API (used to detect edit conflicts).
import { createHash } from 'node:crypto';

export function gitBlobSha(content) {
  const body = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  return createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex');
}
