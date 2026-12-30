// Small helpers shared by the pages. Text always goes in as text, never as HTML.
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const num = n => Number(n).toLocaleString('en');
export const wait = ms => new Promise(done => setTimeout(done, ms));

function build(node, props, kids) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'style') for (const [k, v] of Object.entries(value)) node.style.setProperty(k, v);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...kids.flat().filter(k => k != null && k !== false));
  return node;
}
export const el = (tag, props, ...kids) => build(document.createElement(tag), props, kids);
export const svg = (tag, props, ...kids) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), props, kids);

export async function api(path, data, method = data ? 'POST' : 'GET') {
  let response;
  try {
    response = await fetch('/api' + path, {
      method,
      headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(data ?? {}),
    });
  } catch { throw new Error('لا يوجد اتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error ?? 'تعذر تنفيذ الطلب'), { status: response.status, data: result });
  return result;
}

let toastTimer;
export function toast(message, bad = false) {
  let box = $('.toast');
  if (!box) document.body.append(box = el('div', { class: 'toast', role: 'status' }));
  box.textContent = message;
  box.classList.toggle('bad', bad);
  requestAnimationFrame(() => box.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), 4500);
}
export const attempt = async work => { try { return await work(); } catch (error) { toast(error.message, true); } };

export function onForm(form, work) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('button:not([type=button])', form);
    button.disabled = true;
    await attempt(() => work(Object.fromEntries(new FormData(form)), form));
    button.disabled = false;
  });
}

// Elements marked data-in arrive once, when they come into view
const seen = new IntersectionObserver(entries => entries.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); }
}), { rootMargin: '0px 0px -8% 0px' });
$$('[data-in]').forEach(node => seen.observe(node));

/** Runs draw(seconds) every frame while the element is on screen; once only when motion is reduced */
export function animate(element, draw) {
  if (calm) { draw(0); return; }
  let visible = false, frame;
  const loop = t => { draw(t / 1000); if (visible) frame = requestAnimationFrame(loop); };
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(frame);
    visible = e.isIntersecting;
    if (visible) frame = requestAnimationFrame(loop);
  }).observe(element);
}

export function fitCanvas(canvas) {
  const ratio = Math.min(2, devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}
