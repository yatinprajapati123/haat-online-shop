export const state = { user: null, cartCount: 0, sandbox: false };
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());

export function setSession(d) {
  state.user = d.user || null;
  state.cartCount = d.cartCount || 0;
  if ('sandbox' in d) state.sandbox = d.sandbox;
  emit();
}
export function setCartCount(n) { state.cartCount = n; emit(); }
