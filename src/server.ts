// Local server: the API and the pages from public/, with the same headers as production.
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { environment } from './environment.ts';
import app from './index.ts';

mkdirSync('.data', { recursive: true });
const env = environment();
await env.DB.migrate(readdirSync('migrations').sort().map(name => ({ name, sql: readFileSync(`migrations/${name}`, 'utf8') })));
const headers = JSON.parse(readFileSync('headers.json', 'utf8')) as Record<string, string>;

const server = new Hono();
server.use(async (c, next) => { await next(); for (const [name, value] of Object.entries(headers)) c.res.headers.set(name, value); });
server.all('/api/*', c => app.fetch(c.req.raw, env));
server.get('/staff', serveStatic({ path: 'public/staff.html' }));
server.get('/*', serveStatic({ root: 'public' }));
const port = Number(process.env.PORT ?? 3000);
serve({ fetch: server.fetch, port }, () => console.log(`http://localhost:${port}`));
