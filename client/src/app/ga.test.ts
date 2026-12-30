import { describe, expect, it, vi } from 'vitest';
import { initGa } from './ga';

function fakeWin(hostname: string) {
  const location = { hostname, origin: `https://${hostname}`, pathname: '/a' };
  const scripts: { src?: string }[] = [];
  const move = (_s: unknown, _t: string, url?: string) => {
    if (url) location.pathname = url.split(/[?#]/)[0];
  };
  const win = {
    location,
    document: {
      referrer: 'https://ref.example/p?q=secret#h',
      createElement: () => ({}),
      head: { appendChild: (s: { src?: string }) => scripts.push(s) },
    },
    history: { pushState: move, replaceState: move },
    addEventListener: vi.fn(),
  };
  return { win: win as unknown as Window & typeof globalThis, scripts };
}
const calls = (w: unknown) => ((w as { dataLayer: ArrayLike<unknown>[] }).dataLayer ?? []).map((a) => Array.from(a));

describe('initGa', () => {
  it('does nothing without an ID or on localhost', () => {
    for (const [id, host] of [['', 'withsmall.kr'], ['UA-1', 'withsmall.kr'], ['G-TEST1234', 'localhost'], ['G-TEST1234', '127.0.0.1']]) {
      const { win, scripts } = fakeWin(host);
      expect(initGa(id, win)).toBe(false);
      expect(scripts).toHaveLength(0);
    }
  });

  it('sends one view per path, without query, hash or referrer query', () => {
    const { win, scripts } = fakeWin('withsmall.kr');
    expect(initGa('G-TEST1234', win)).toBe(true);
    win.history.pushState({}, '', '/b?q=secret#t=token');
    win.history.replaceState({}, '', '/b?q=other');
    const views = calls(win).filter((c) => c[0] === 'event');
    expect(views.map((c) => (c[2] as { page_path: string }).page_path)).toEqual(['/a', '/b']);
    expect(JSON.stringify(calls(win))).not.toMatch(/secret|token/);
    expect(calls(win).find((c) => c[0] === 'config')?.[2]).toMatchObject({
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
    expect(scripts.map((s) => s.src)).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-TEST1234']);
  });
});
