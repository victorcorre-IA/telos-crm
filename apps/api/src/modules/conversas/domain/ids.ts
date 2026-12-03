import { createHash } from 'node:crypto';

export function hashIds(...ids: (string | number)[]) {
  return createHash('sha256').update(JSON.stringify(ids)).digest('hex');
}
