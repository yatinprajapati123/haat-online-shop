let csrf = null;

export function setCsrf(token) { csrf = token; }

async function ensureCsrf() {
  if (!csrf) {
    const res = await fetch('/api/csrf', { credentials: 'same-origin' });
    csrf = (await res.json()).csrfToken;
  }
  return csrf;
}

export async function api(path, { method = 'GET', body } = {}, retried = false) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') opts.headers['X-CSRF-Token'] = await ensureCsrf();
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try { res = await fetch('/api' + path, opts); } catch (_) { throw new Error('Cannot reach the server. Check your connection.'); }
  let data = null;
  try { data = await res.json(); } catch (_) { /* empty body */ }
  if (res.status === 403 && data && data.code === 'CSRF' && !retried) { csrf = null; return api(path, { method, body }, true); }
  if (!res.ok) {
    const err = new Error((data && data.error) || 'Request failed');
    err.status = res.status; err.details = data && data.details;
    throw err;
  }
  return data;
}
