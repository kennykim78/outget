import { describe, expect, it } from 'vitest';
import { cspForPath, SPA_CSP, VET_CSP } from '../middleware/spa.js';
import { PRIVACY_POLICY, withGaNotice } from '../prerender/privacy-content.js';
import { parseGaId } from '../shared/ga.js';

describe('GA4 switch', () => {
  it('is off unless WS_GA_ID looks like a measurement ID', () => {
    for (const v of [undefined, '', 'UA-123', 'G-', "G-AB12'; x"]) expect(parseGaId(v)).toBeNull();
    expect(parseGaId(' G-TEST1234 ')).toBe('G-TEST1234');
  });

  it('keeps CSP when off; adds only Google tag and collect hosts when on, no inline script', () => {
    expect(cspForPath('/')).toBe(SPA_CSP);
    expect(cspForPath('/vet')).toBe(VET_CSP);
    for (const p of ['/', '/vet']) {
      const on = cspForPath(p, [], true);
      expect(on).toContain('https://www.googletagmanager.com');
      expect(on).toContain('https://*.google-analytics.com');
      expect(on.split('; ').find((d) => d.startsWith('script-src'))).not.toContain('unsafe-inline');
    }
  });

  it('changes the privacy text only in the notice copy', () => {
    const off = JSON.stringify(PRIVACY_POLICY);
    const on = JSON.stringify(withGaNotice(PRIVACY_POLICY));
    expect(off).not.toContain('Google');
    expect(on).toContain('Google Analytics');
    expect(on).not.toContain('외부 분석 도구는 쓰지 않아요');
    expect(JSON.stringify(PRIVACY_POLICY)).toBe(off);
  });
});
