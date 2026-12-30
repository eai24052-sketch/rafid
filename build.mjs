// Writes the Vercel build output: public/ on the CDN and the API as one Node function next to the database.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const out = '.vercel/output', api = `${out}/functions/api.func`;
rmSync(out, { recursive: true, force: true });
mkdirSync(api, { recursive: true });
cpSync('public', `${out}/static`, { recursive: true });
await build({
  entryPoints: ['src/vercel.ts'], outfile: `${api}/index.mjs`, bundle: true, platform: 'node', format: 'esm', target: 'node22', minify: true,
  alias: { '@libsql/client': '@libsql/client/web' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
const json = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2));
json(`${api}/.vc-config.json`, { runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 15, regions: [process.env.FUNCTION_REGION ?? 'dub1'] });
json(`${out}/config.json`, {
  version: 3,
  routes: [{ src: '/(.*)', headers: JSON.parse(readFileSync('headers.json', 'utf8')), continue: true }, { src: '/api/.*', dest: '/api' }, { handle: 'filesystem' }],
  overrides: { 'staff.html': { path: 'staff' } },
});
