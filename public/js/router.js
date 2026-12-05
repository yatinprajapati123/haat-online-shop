import { h } from './dom.js';
import { state, setSession } from './store.js';

const routes = [];
let cleanup = null;
let token = 0;

export function route(pattern, handler, opts = {}) {
  routes.push({ re: new RegExp('^' + pattern.replace(/:\w+/g, '([^/]+)') + '$'), handler, opts });
}

export function parseHash() {
  const raw = location.hash.slice(1) || '/';
  const [path, qs = ''] = raw.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(qs)) };
}

export function go(path) {
  if (location.hash === '#' + path) render(); else location.hash = path;
}

function runCleanup() {
  if (cleanup) { try { cleanup(); } catch (_) { /* ignore */ } cleanup = null; }
}

/** Renders the current hash route. `quiet` skips the loading placeholder (used for in-place refreshes). */
export async function render(quiet = false) {
  const mine = ++token;
  runCleanup();
  const { path, query } = parseHash();
  const root = document.getElementById('app');
  const match = routes.map((r) => ({ r, m: path.match(r.re) })).find((x) => x.m);

  if (!match) { root.replaceChildren(h('div', { class: 'pad' }, h('h1', null, 'Page not found'), h('a', { href: '#/' }, 'Back to home'))); return; }
  const { r, m } = match;
  if (r.opts.auth && !state.user) { go('/login?next=' + encodeURIComponent(location.hash.slice(1))); return; }
  if (r.opts.admin && (!state.user || state.user.role !== 'admin')) { go('/'); return; }

  if (!quiet) root.replaceChildren(h('p', { class: 'muted pad' }, 'Loading\u2026'));
  try {
    const out = await r.handler({ params: m.slice(1).map(decodeURIComponent), query });
    const node = out instanceof Node ? out : out.node;
    const clean = out instanceof Node ? null : out.cleanup;
    if (mine !== token) { if (clean) clean(); return; } // user already navigated elsewhere
    cleanup = clean || null;
    root.replaceChildren(node);
    if (!quiet) { window.scrollTo(0, 0); root.focus({ preventScroll: true }); }
  } catch (err) {
    if (mine !== token) return;
    if (err.status === 401) { setSession({ user: null, cartCount: 0 }); go('/login?next=' + encodeURIComponent(location.hash.slice(1))); return; }
    root.replaceChildren(h('div', { class: 'pad' }, h('h2', null, err.status === 404 ? 'Not found' : 'Something went wrong'), h('p', { class: 'muted' }, err.message), h('a', { class: 'btn', href: '#/' }, 'Back to home')));
  }
}

window.addEventListener('hashchange', () => render());
