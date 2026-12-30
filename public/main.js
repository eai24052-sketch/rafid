import { $, $$, el, svg, api, attempt, onForm, animate, fitCanvas, calm } from './core.js';

const canvas = $('.river canvas'), posts = $('.posts'), slider = $('#hour');
let stations = [], shown = 71, chosen = 0;
const levelAt = (s, h) => { const a = Math.floor(h), b = Math.min(a + 1, s.series.length - 1); return s.series[a].level + (s.series[b].level - s.series[a].level) * (h - a); };
const when = at => new Date(at).toLocaleString('ar-IQ-u-nu-latn', { weekday: 'long', hour: 'numeric' });

// ---- The river: surface height between two stations follows their readings ----
function scene(w, h) {
  const margin = w < 720 ? 38 : w * .1, bed = i => h * (.66 + i * .035);
  // Upstream sits on the right, where an Arabic reader starts
  return stations.map((s, i) => {
    const level = levelAt(s, shown);
    return { s, level, x: w - margin - (i * (w - margin * 2)) / (stations.length - 1), top: bed(i) - 40 - (level / s.high) * h * .15, bed: bed(i) };
  });
}
const smooth = t => t * t * (3 - 2 * t);
function between(points, x, key) {
  if (x >= points[0].x) return points[0][key];
  for (let i = 1; i < points.length; i++) if (x >= points[i].x) {
    const t = smooth((points[i - 1].x - x) / (points[i - 1].x - points[i].x));
    return points[i - 1][key] + (points[i][key] - points[i - 1][key]) * t;
  }
  return points.at(-1)[key];
}
const reeds = Array.from({ length: 46 }, (_, i) => ({ at: Math.random() * .3, h: 30 + Math.random() * 60, lean: Math.random() * 6, i }));
const fish = Array.from({ length: 7 }, (_, i) => ({ y: .2 + Math.random() * .6, v: 14 + Math.random() * 22, o: i * 211 }));
const paint = t => {
  if (!stations.length) return;
  shown += (+slider.value - shown) * .12;
  if (Math.abs(+slider.value - shown) < .01) shown = +slider.value;
  const { ctx, w, h } = fitCanvas(canvas), points = scene(w, h);
  const surface = (x, k = 0) => between(points, x, 'top') + Math.sin(x / 46 + t * 1.3 + k) * 3.5 + Math.sin(x / 17 + t * 2.1 + k) * 1.5;
  // Far palms, then reeds near the marsh
  ctx.fillStyle = '#7FB7A6';
  ctx.beginPath(); ctx.moveTo(0, h);
  for (let x = 0; x <= w + 20; x += 20) ctx.lineTo(x, h * .47 + Math.sin(x / 190) * 16 + Math.sin(x / 61) * 5);
  ctx.lineTo(w, h); ctx.fill();
  ctx.strokeStyle = '#4C7F5C'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (const r of reeds) {
    const x = r.at * w, y = surface(x) + 12, sway = Math.sin(t * 1.1 + r.i) * 5 + r.lean;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x, y - r.h * .6, x + sway, y - r.h); ctx.stroke();
  }
  for (const [k, colour, dy] of [[2, '#4FB3C4', -5], [0, '#0C7487', 0]]) {
    ctx.fillStyle = colour; ctx.beginPath(); ctx.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, surface(x, k) + dy);
    ctx.lineTo(w + 8, h); ctx.fill();
  }
  const deep = ctx.createLinearGradient(0, h * .5, 0, h);
  deep.addColorStop(0, '#0C748700'); deep.addColorStop(1, '#04303D');
  ctx.fillStyle = deep; ctx.fillRect(0, h * .5, w, h * .5);
  ctx.strokeStyle = '#9FE3EC55'; ctx.lineWidth = 2;
  for (let i = 0; i < 26; i++) { // the current, always downstream
    const x = w - ((i * 137 + t * (38 + (i % 5) * 13)) % (w + 120)) + 60, top = surface(x), y = top + 18 + ((i * 53) % 100) / 100 * (h - top) * .6;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 26 + (i % 4) * 12, y); ctx.stroke();
  }
  ctx.fillStyle = '#063C4B';
  for (const f of fish) {
    const x = (f.o + t * f.v) % (w + 80) - 40, y = surface(x) + 50 + f.y * (h * .22) + Math.sin(t + f.o) * 5;
    ctx.beginPath(); ctx.ellipse(x, y, 13, 5, 0, 0, 7); ctx.moveTo(x - 11, y); ctx.lineTo(x - 21, y - 6); ctx.lineTo(x - 21, y + 6); ctx.fill();
  }
  points.forEach((p, i) => { // gauge posts with a mark every half metre
    ctx.fillStyle = '#fff'; ctx.fillRect(p.x - 7, p.top - 34, 14, p.bed - p.top + 70);
    ctx.fillStyle = '#D03A2B';
    for (let y = p.top - 34, k = 0; y < p.bed + 30; y += 14, k++) if (k % 2) ctx.fillRect(p.x - 7, y, 14, 7);
    const b = posts.children[i];
    b.style.setProperty('--x', p.x); b.style.setProperty('--y', p.top - 40);
    b.querySelector('b').textContent = p.level.toFixed(2) + ' م';
    b.className = p.level >= p.s.high ? 'high' : p.level <= p.s.low ? 'low' : shown > 70.5 ? p.s.status : 'normal';
  });
};
animate(canvas, paint);

// ---- One station: 72 hours of readings and the next 12 ----
function chart(s) {
  const W = innerWidth < 720 ? 420 : 1000, H = 300, all = [...s.series.map(r => r.level), ...s.next], left = 38, bottom = 26;
  const min = Math.floor(Math.min(...all, s.low) * 2) / 2, max = Math.ceil(Math.max(...all, s.high) * 2) / 2;
  const x = i => left + (i * (W - left - 10)) / (all.length - 1), y = v => 12 + ((max - v) * (H - bottom - 12)) / (max - min);
  const line = (values, from) => values.map((v, i) => `${i ? 'L' : 'M'}${x(from + i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const label = (text, px, py, anchor = 'end') => { const t = svg('text', { x: px, y: py, 'text-anchor': anchor }); t.textContent = text; return t; };
  const cross = svg('path', { class: 'cross' }), tip = el('div', { class: 'tip', hidden: true });
  const step = max - min > 3 ? 1 : .5, ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  const art = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `منسوب ${s.name} خلال 72 ساعة والمتوقع بعدها` },
    ...ticks.flatMap(v => [svg('path', { class: 'grid', d: `M${left} ${y(v)}H${W - 10}` }), label(v.toFixed(1), left - 7, y(v) + 4)]),
    svg('path', { class: 'limit', d: `M${left} ${y(s.high)}H${W - 10}` }),
    svg('path', { class: 'level', d: line(all.slice(0, 72), 0) }), svg('path', { class: 'next', d: line(all.slice(71), 71) }),
    ...s.odd.map(i => svg('circle', { class: 'odd', r: 5.5, cx: x(i), cy: y(all[i]) })), cross,
    ...[0, 24, 48, 71].map(i => label(i === 71 ? 'الآن' : `قبل ${71 - i} ساعة`, x(i), H - 6, i ? 'middle' : 'start')));
  const box = el('div', { class: 'chart' }, art, tip);
  box.addEventListener('pointermove', e => {
    const r = art.getBoundingClientRect(), i = Math.max(0, Math.min(all.length - 1, Math.round((((e.clientX - r.left) / r.width) * W - left) / ((W - left - 10) / (all.length - 1)))));
    cross.setAttribute('d', `M${x(i)} 8V${H - bottom}`);
    tip.hidden = false;
    tip.textContent = `${i < 72 ? when(s.series[i].at) : `المتوقع بعد ${i - 71} ساعة`}: ${all[i].toFixed(2)} م`;
    tip.style.left = Math.min(r.width - tip.offsetWidth, Math.max(0, (x(i) / W) * r.width - tip.offsetWidth / 2)) + 'px';
  });
  box.addEventListener('pointerleave', () => { tip.hidden = true; cross.removeAttribute('d'); });
  return box;
}
function detail(i) {
  chosen = i;
  const s = stations[i], now = s.series.at(-1);
  $$('button', posts).forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
  $('.detail').replaceChildren(el('h2', {}, s.name),
    el('div', { class: 'facts' }, el('span', {}, 'الحالة ', el('b', {}, s.label)), el('span', {}, 'التدفق ', el('b', {}, `${now.flow} م³/ث`)), el('span', {}, 'الملوحة ', el('b', {}, `${now.salinity} ملغم/ل`)), el('span', {}, 'من السد ', el('b', {}, `${s.km} كم`))),
    chart(s),
    el('div', { class: 'key' }, [['المنسوب', '#6FD3E3'], ['المتوقع خلال 12 ساعة', '#F2C14E'], ['حد الأمان وقراءة شاذة', '#F2A093']].map(([t, k]) => el('span', {}, el('i', { style: { '--k': k } }), t))));
}

const clock = () => { const r = stations[0]?.series[+slider.value]; $('output').textContent = +slider.value === 71 ? 'الآن' : when(r.at); };
slider.addEventListener('input', () => { clock(); if (calm) { shown = +slider.value; paint(0); } });
attempt(async () => {
  const data = await api('/river');
  stations = data.stations;
  posts.append(...stations.map((s, i) => el('button', { onclick: () => { detail(i); $('.detail').scrollIntoView({ block: 'center' }); } }, el('small', {}, s.name), el('b', {}))));
  $('[name=station]').append(...stations.map(s => el('option', { value: s.id }, s.name)));
  $('[name=kind]').append(...Object.entries(data.leaks).map(([id, name]) => el('option', { value: id }, name)));
  detail(stations.findIndex(s => s.status !== 'normal') > 0 ? stations.findIndex(s => s.status !== 'normal') : 1);
  clock();
  paint(0);
});
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width && stations.length) { width = innerWidth; detail(chosen); paint(0); } });
onForm($('#leak'), async (data, form) => { const r = await api('/leaks', data); form.reset(); $('.done', form).textContent = `وصل البلاغ. رمز المتابعة: ${r.code}`; });
onForm($('#track'), async ({ code }, form) => { const r = await api('/track/' + encodeURIComponent(code.trim())); $('.done', form).textContent = `${r.title}: ${r.status}`; });
