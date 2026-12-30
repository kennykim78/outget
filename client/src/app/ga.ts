// Google Analytics 4 page views. Built in only when WS_GA_ID is set at client build (vite define).
//   No inline script; only origin + path is sent (no query, hash, title text or referrer query).
const GA_ID_RE = /^G-[A-Z0-9]{4,20}$/;
const LOCAL_HOST_RE = /^(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\]|.+\.localhost)$/;

const PRIVATE_OFF = { allow_google_signals: false, allow_ad_personalization_signals: false } as const;

function bareUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.origin}${u.pathname}`;
  } catch {
    return '';
  }
}

export function initGa(id: string, win: Window & typeof globalThis): boolean {
  if (!GA_ID_RE.test(id) || LOCAL_HOST_RE.test(win.location.hostname)) return false;
  const w = win as typeof win & { dataLayer?: unknown[] };
  const layer = (w.dataLayer = w.dataLayer ?? []);
  // gtag.js reads the arguments object itself, not an array.
  const gtag: (...args: unknown[]) => void = function () {
    // eslint-disable-next-line prefer-rest-params
    layer.push(arguments);
  };
  let path = '';
  let referrer = bareUrl(win.document.referrer);
  const page = (): Record<string, string> => ({
    page_location: `${win.location.origin}${win.location.pathname}`,
    page_path: win.location.pathname,
    page_title: win.location.pathname,
    page_referrer: referrer,
  });
  const view = (): void => {
    if (win.location.pathname === path) return;
    if (path !== '') referrer = `${win.location.origin}${path}`;
    path = win.location.pathname;
    gtag('set', page());
    gtag('event', 'page_view', page());
  };
  gtag('js', new Date());
  gtag('set', { ...PRIVATE_OFF, ...page() });
  gtag('config', id, { ...PRIVATE_OFF, ...page(), send_page_view: false });
  view();
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = win.history[name];
    win.history[name] = function (this: History, ...args: Parameters<History['pushState']>): void {
      original.apply(this, args);
      view();
    };
  }
  win.addEventListener('popstate', view);
  const script = win.document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  win.document.head.appendChild(script);
  return true;
}
