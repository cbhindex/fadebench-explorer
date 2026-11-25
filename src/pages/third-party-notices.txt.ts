// Publishes THIRD_PARTY_NOTICES (repository root) at /third-party-notices.txt in the built site.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function GET(): Response {
  const text = readFileSync(join(process.cwd(), 'THIRD_PARTY_NOTICES'), 'utf8');
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
