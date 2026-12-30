import { z } from 'zod';
import { IN_SCOPE, audit, body, createApp, fail, insertRows, limit, newCode, scope, type Board, type Ctx } from './core.ts';
import { anomalies, forecast, state, type Reading, type State } from './domain.ts';

type Station = { id: string; name: string; km: number; low: number; high: number };
const HOUR = 3_600_000, HOURS = 72;
const LEAKS = { leak: 'تسرب من أنبوب', weak: 'ضعف في الضخ', colour: 'تغيّر لون الماء' } as const;
const LEAK_STATUS = { new: 'وصل البلاغ', visited: 'زاره الفريق', closed: 'أُغلق' } as const;
const STATES: Record<State, string> = { normal: 'طبيعي', low: 'منخفض', high: 'فوق حد الأمان', rising: 'يقترب من حد الأمان' };

const app = createApp({
  tables: ['leaks', 'readings', 'stations'],
  seed: ({ DB }) => {
    const stations: [string, string, number, number, number][] = [
      ['dam', 'مقدّم السد', 0, 2.2, 6.4], ['gorge', 'محطة المضيق', 64, 1.6, 5.2], ['bridge', 'الجسر القديم', 131, 1.5, 4.6], ['palms', 'بساتين النخيل', 205, 1.4, 4.3], ['delta', 'مدخل الأهوار', 290, 1.2, 3.6]];
    const base = [5.0, 3.6, 3.1, 2.7, 1.5], now = Math.floor(Date.now() / HOUR) * HOUR;
    // Sample water: a release from the dam travels down the river and reaches each station later and lower
    const readings = stations.flatMap(([id], s) => Array.from({ length: HOURS }, (_, h) => {
      const wave = Math.exp(-(((h - 30 - s * 9) / 9) ** 2)) * (1.25 - s * 0.12);
      const ripple = Math.sin(h * 0.9 + s * 2) * 0.03 + Math.sin(h * 0.26 + s) * 0.05;
      const level = base[s]! + wave + ripple + (s === 1 && h === 58 ? 0.7 : 0) - (s === 4 ? h * 0.003 : 0);
      return [id, now - (HOURS - 1 - h) * HOUR, +level.toFixed(2), Math.round(level * (210 - s * 22)), Math.round(380 + s * 190 - wave * 90 + ripple * 200)];
    }));
    return [
      insertRows(DB, 'stations', ['id', 'name', 'km', 'low', 'high'], stations),
      insertRows(DB, 'readings', ['station', 'at', 'level', 'flow', 'salinity'], readings),
      insertRows(DB, 'leaks', ['code', 'owner', 'station', 'kind', 'note', 'created_at'], [
        [newCode(), '', 'palms', 'leak', 'ماء يتجمع قرب المضخة', now - 5 * HOUR], [newCode(), '', 'delta', 'colour', 'بلاغ تجريبي', now - 20 * HOUR]])];
  },
});

async function load(c: Ctx) {
  const [stations, readings] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, name, km, low, high FROM stations ORDER BY km'),
    c.env.DB.prepare('SELECT station, at, level, flow, salinity FROM readings WHERE at > ? ORDER BY at LIMIT 2000').bind(Date.now() - 4 * 24 * HOUR)]);
  return (stations!.results as Station[]).map(s => {
    const series = (readings!.results as (Reading & { station: string })[]).filter(r => r.station === s.id).slice(-HOURS).map(({ station: _, ...r }) => r);
    const levels = series.map(r => r.level);
    const status = state(levels, s.low, s.high);
    return { ...s, series, status, label: STATES[status], odd: anomalies(levels), next: forecast(levels.slice(-24), 12).map(v => +v.toFixed(2)) };
  });
}

app.get('/river', async c => c.json({ stations: await load(c), leaks: LEAKS }));

app.post('/leaks', async c => {
  await limit(c, 'leaks', 8, 600);
  const input = await body(c, z.object({
    station: z.string().min(1, 'اختر المنطقة').max(20), kind: z.enum(['leak', 'weak', 'colour'], 'اختر نوع المشكلة'),
    note: z.string().trim().min(5, 'صف المكان بكلمات قليلة').max(300, 'اختصر الوصف إلى 300 حرف'),
  }));
  const code = newCode();
  const row = await c.env.DB.prepare('INSERT INTO leaks (code, owner, station, kind, note, created_at) SELECT ?, ?, id, ?, ?, ? FROM stations WHERE id = ? RETURNING id')
    .bind(code, c.get('owner'), input.kind, input.note, Date.now(), input.station).first();
  if (!row) fail(400, 'اختر المنطقة');
  await audit(c, 'بلاغ شبكة', code, 'public');
  return c.json({ code }, 201);
});

app.get('/track/:code', async c => {
  await limit(c, 'track', 60, 60);
  const row = await c.env.DB.prepare('SELECT kind, status FROM leaks WHERE code = ?').bind(c.req.param('code').toUpperCase()).first<{ kind: keyof typeof LEAKS; status: keyof typeof LEAK_STATUS }>();
  if (!row) return fail(404, 'لا يوجد بلاغ بهذا الرمز');
  return c.json({ title: LEAKS[row.kind], status: LEAK_STATUS[row.status] });
});

/** Field devices sign "timestamp.body" with the shared key. Old or altered messages are refused. */
app.post('/ingest', async c => {
  await limit(c, 'ingest', 120, 60);
  if (!c.env.SIGNING_KEY) fail(403, 'استقبال القراءات غير مفعّل');
  const at = Number(c.req.header('x-timestamp')), given = c.req.header('x-signature') ?? '';
  const raw = await c.req.raw.clone().text();
  if (!(Math.abs(Date.now() - at) < 300_000) || !/^[0-9a-f]{64}$/.test(given)) fail(401, 'توقيع غير صالح');
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', bytes.encode(c.env.SIGNING_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const signature = Uint8Array.from(given.match(/../g)!, h => parseInt(h, 16));
  if (!(await crypto.subtle.verify('HMAC', key, signature, bytes.encode(`${at}.${raw}`)))) fail(401, 'توقيع غير صالح');
  const r = await body(c, z.object({ station: z.string().max(20), at: z.number().int(), level: z.number().min(0).max(30), flow: z.number().min(0).max(1e5), salinity: z.number().min(0).max(1e5) }));
  if (Math.abs(Date.now() - r.at) > HOUR) fail(400, 'وقت القراءة قديم أو متقدم');
  const saved = await c.env.DB.prepare('INSERT OR IGNORE INTO readings (station, at, level, flow, salinity) SELECT id, ?, ?, ?, ? FROM stations WHERE id = ?').bind(r.at, r.level, r.flow, r.salinity, r.station).run();
  return c.json({ saved: saved.meta.changes > 0 });
});

app.get('/staff/board', async c => {
  const [river, leaks] = await Promise.all([load(c),
    c.env.DB.prepare(`SELECT leaks.id, stations.name, kind, note, status FROM leaks JOIN stations ON stations.id = station WHERE status != 'closed' AND ${IN_SCOPE} ORDER BY created_at DESC LIMIT 100`).bind(scope(c))
      .all<{ id: number; name: string; kind: keyof typeof LEAKS; note: string; status: keyof typeof LEAK_STATUS }>()]);
  return c.json<Board>({
    stats: [{ label: 'محطة', value: river.length }, { label: 'خارج الحد الطبيعي', value: river.filter(s => s.status !== 'normal').length }, { label: 'قراءة شاذة في 72 ساعة', value: river.reduce((n, s) => n + s.odd.length, 0) }, { label: 'بلاغ مفتوح', value: leaks.results.length }],
    columns: ['النوع', 'المكان', 'الحالة', 'التفاصيل'],
    rows: [
      ...river.map(s => ({ cells: ['محطة', s.name, s.label, `${s.series.at(-1)?.level ?? 0} م، بعد 12 ساعة ${s.next.at(-1)} م`], tone: s.status === 'normal' ? 'good' as const : s.status === 'high' ? 'bad' as const : 'warn' as const })),
      ...leaks.results.map(l => ({
        cells: [LEAKS[l.kind], l.name, LEAK_STATUS[l.status], l.note], tone: 'warn' as const,
        actions: [l.status === 'new' ? { label: 'زاره الفريق', path: `/staff/leaks/${l.id}`, body: { to: 'visited' } } : { label: 'أغلق البلاغ', path: `/staff/leaks/${l.id}`, body: { to: 'closed' } }],
      }))],
  });
});

app.post('/staff/leaks/:id', async c => {
  const { to } = await body(c, z.object({ to: z.enum(['visited', 'closed']) }));
  const done = await c.env.DB.prepare(`UPDATE leaks SET status = ?2 WHERE id = ?3 AND status = ?4 AND ${IN_SCOPE}`).bind(scope(c), to, Number(c.req.param('id')), to === 'visited' ? 'new' : 'visited').run();
  if (!done.meta.changes) fail(409, 'حالة البلاغ لا تسمح بهذه الخطوة');
  await audit(c, LEAK_STATUS[to], c.req.param('id'));
  return c.json({ ok: true });
});

export default app;
