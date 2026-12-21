// The page of the very first visit loads before the service worker controls it, so the worker never
// stores it. Store that one page here, under the same rules as the ws-html route in vite.config.ts.
const EXCLUDED = /^\/(?:api|auth|admin|save|search)(?:\/|$)/;

export async function cacheFirstPage(win: Window): Promise<void> {
  const sw = win.navigator.serviceWorker;
  if (!sw || sw.controller || !win.caches || EXCLUDED.test(win.location.pathname)) return;
  const url = win.location.origin + win.location.pathname + win.location.search;
  await sw.ready;
  const res = await win.fetch(url);
  if (res.status !== 200 || res.redirected || /\bno-store\b/i.test(res.headers.get('cache-control') ?? '')) return;
  await (await win.caches.open('ws-html')).put(url, res);
}
