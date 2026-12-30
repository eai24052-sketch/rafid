// The parts every service needs: visitor identity, staff sessions, limits, audit trail and demo data.
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import type { Database, Statement } from './db.ts';

export type Env = {
  DB: Database;
  /** "1" opens the staff area without a key and renews the sample data every day */
  DEMO_MODE: string;
  STAFF_KEY?: string;
  SIGNING_KEY?: string;
};
export type App = { Bindings: Env; Variables: { owner: string } };
export type Ctx = Context<App>;

export type Action = { label: string; path: string; body?: Record<string, unknown>; danger?: boolean };
export type Board = {
  stats: { label: string; value: string | number }[];
  columns: string[];
  rows: { cells: (string | number)[]; tone?: 'good' | 'warn' | 'bad'; actions?: Action[] }[];
  forms?: { title: string; path: string; submit: string; fields: { name: string; label: string; type?: string; options?: [string, string][] }[] }[];
};

type Options = {
  /** Tables emptied before the sample data is written again, children first */
  tables: string[];
  seed: (env: Env) => Promise<Statement[]> | Statement[];
};

const DAY = 86_400_000;
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes as ArrayBuffer)].map(b => b.toString(16).padStart(2, '0')).join('');

export const sha256 = async (text: string) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
const token = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const isDemo = (env: Env) => env.DEMO_MODE === '1';

/** Tracking code people can read aloud: no 0/O or 1/I */
export function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...crypto.getRandomValues(new Uint8Array(10))].map(b => alphabet[b % 32]).join('');
}

export function fail(status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429, message: string): never {
  throw new HTTPException(status, { message });
}

/** One statement per table however many rows there are */
export function insertRows(db: Database, table: string, columns: string[], rows: unknown[][]) {
  const values = columns.map((_, i) => `value->>'$[${i}]'`).join(', ');
  return db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) SELECT ${values} FROM json_each(?1)`).bind(JSON.stringify(rows));
}

export async function body<T extends z.ZodType>(c: Ctx, schema: T): Promise<z.output<T>> {
  if (!c.req.header('content-type')?.startsWith('application/json')) fail(415, 'أرسل البيانات بصيغة JSON');
  const text = await c.req.text();
  if (text.length > 10_000) fail(413, 'البيانات أكبر من الحد المسموح');
  let data: unknown;
  try { data = JSON.parse(text); } catch { fail(400, 'صيغة البيانات غير صحيحة'); }
  const result = schema.safeParse(data);
  if (!result.success) fail(400, result.error.issues[0]?.message ?? 'راجع البيانات المدخلة');
  return result.data;
}

export async function limit(c: Ctx, name: string, max: number, seconds: number) {
  const window = Math.floor(Date.now() / 1000 / seconds);
  const key = await sha256(`${name}|${window}|${c.req.header('x-real-ip') ?? 'local'}`);
  const row = await c.env.DB.prepare(
    `INSERT INTO rate_limits (key, hits, expires) VALUES (?1, 1, ?2)
     ON CONFLICT (key) DO UPDATE SET hits = hits + 1 RETURNING hits`,
  ).bind(key, Date.now() + seconds * 1000).first<{ hits: number }>();
  if ((row?.hits ?? 0) > max) fail(429, 'محاولات كثيرة، انتظر قليلاً ثم أعد المحاولة');
}

/** In the demo, staff work on the sample data and on what the same visitor entered, never on other visitors' entries */
export const scope = (c: Ctx) => (isDemo(c.env) ? c.get('owner') : '*');
export const IN_SCOPE = `(?1 = '*' OR owner IN ('', ?1))`;

/** Each entry carries the hash of the one before it, so an edited or removed entry breaks the chain */
export async function audit(c: Ctx, action: string, ref: string, actor: 'staff' | 'public' | 'device' = 'staff') {
  for (let attempt = 0; attempt < 12; attempt++) {
    const last = await c.env.DB.prepare('SELECT id, hash FROM audit ORDER BY id DESC LIMIT 1').first<{ id: number; hash: string }>();
    const id = (last?.id ?? 0) + 1;
    const at = Date.now();
    const prev = last?.hash ?? '';
    const hash = await sha256([id, at, actor, action, ref, prev].join('|'));
    try {
      await c.env.DB.prepare('INSERT INTO audit (id, at, actor, action, ref, prev, hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id, at, actor, action, ref, prev, hash).run();
      return;
    } catch (error) {
      // Another request took this number: step aside for a moment, then read the chain again
      if (attempt === 11 || !String(error).includes('UNIQUE')) throw error;
      await new Promise(done => setTimeout(done, Math.random() * 25 * (attempt + 1)));
    }
  }
}

const isStaff = async (c: Ctx) => {
  const value = getCookie(c, 'staff');
  if (!value) return false;
  return !!(await c.env.DB.prepare('SELECT 1 FROM staff_sessions WHERE token = ? AND expires > ?').bind(await sha256(value), Date.now()).first());
};
const staffOnly: MiddlewareHandler<App> = async (c, next) => {
  if (!(await isStaff(c))) fail(401, 'سجّل دخول الموظف أولاً');
  await next();
};

let freshUntil = 0;
async function ensureData(env: Env, options: Options) {
  if (Date.now() < freshUntil) return;
  const row = await env.DB.prepare(`SELECT value FROM meta WHERE key = 'seeded'`).first<{ value: number }>();
  const age = Date.now() - Number(row?.value ?? 0);
  if (!row || (isDemo(env) && age > DAY)) {
    const clear = [...options.tables, 'audit', 'rate_limits', 'staff_sessions'].map(t => env.DB.prepare(`DELETE FROM ${t}`));
    await env.DB.batch([
      ...clear,
      ...(await options.seed(env)),
      env.DB.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', ?)`).bind(Date.now()),
    ]);
  }
  freshUntil = Date.now() + 60_000;
}

export function createApp(options: Options) {
  const app = new Hono<App>().basePath('/api');

  app.use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    // A browser always names the calling site on a write; other sites are turned away
    const origin = c.req.header('origin');
    const url = new URL(c.req.url);
    if (c.req.method !== 'GET' && origin && new URL(origin).host !== url.host) fail(403, 'الطلب من موقع آخر');

    let visitor = getCookie(c, 'visitor');
    if (!visitor || !/^[0-9a-f]{64}$/.test(visitor)) {
      visitor = token();
      setCookie(c, 'visitor', visitor, { httpOnly: true, secure: url.protocol === 'https:', sameSite: 'Lax', path: '/', maxAge: 7 * 86400 });
    }
    c.set('owner', await sha256(visitor));
    await ensureData(c.env, options);
    await next();
  });

  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: 'تعذر تنفيذ الطلب، حاول مرة أخرى' }, 500);
  });
  app.notFound(c => c.json({ error: 'العنوان غير موجود' }, 404));

  app.get('/health', c => c.json({ ok: true }));

  app.get('/staff/session', async c => c.json({ staff: await isStaff(c), demo: isDemo(c.env) }));
  app.post('/staff/login', async c => {
    await limit(c, 'login', 10, 300);
    if (!isDemo(c.env)) {
      const { key } = (await c.req.json().catch(() => ({}))) as { key?: unknown };
      const [given, real] = await Promise.all([sha256(String(key ?? '')), sha256(c.env.STAFF_KEY ?? token())]);
      let difference = 0;
      for (let i = 0; i < real.length; i++) difference |= given.charCodeAt(i) ^ real.charCodeAt(i);
      if (difference) fail(401, 'مفتاح الدخول غير صحيح');
    }
    const value = token();
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM staff_sessions WHERE expires < ?').bind(Date.now()),
      c.env.DB.prepare('DELETE FROM rate_limits WHERE expires < ?').bind(Date.now()),
      c.env.DB.prepare('INSERT INTO staff_sessions (token, expires) VALUES (?, ?)').bind(await sha256(value), Date.now() + 2 * 3_600_000),
    ]);
    setCookie(c, 'staff', value, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Strict', path: '/', maxAge: 7200 });
    return c.json({ ok: true });
  });
  app.post('/staff/logout', async c => {
    const value = getCookie(c, 'staff');
    if (value) await c.env.DB.prepare('DELETE FROM staff_sessions WHERE token = ?').bind(await sha256(value)).run();
    deleteCookie(c, 'staff', { path: '/' });
    return c.json({ ok: true });
  });

  // Everything registered under /staff after this line needs a session
  app.use('/staff/*', staffOnly);
  app.get('/staff/audit', async c => {
    const { results } = await c.env.DB.prepare('SELECT id, at, actor, action, ref, prev, hash FROM audit ORDER BY id DESC LIMIT 100')
      .all<{ id: number; at: number; actor: string; action: string; ref: string; prev: string; hash: string }>();
    let intact = true;
    for (let i = 0; i < results.length; i++) {
      const e = results[i]!;
      const older = results[i + 1];
      if (e.hash !== (await sha256([e.id, e.at, e.actor, e.action, e.ref, e.prev].join('|'))) || (older && e.prev !== older.hash)) intact = false;
    }
    return c.json({ intact, entries: results.map(({ id, at, actor, action, ref, hash }) => ({ id, at, actor, action, ref, hash: hash.slice(0, 12) })) });
  });
  return app;
}
