// 410: c10e060 별칭 줄 조사 수정(aliasWithParticle — 받침 있는 별칭에 「이」를 붙여 「…이라고도」)으로 바뀐 기준선 6해시
//   (off-baseline real·promotedTwo·dwarfPreview × hamster/index.html·pick/index.html)의 연속성 증거.
//   홈 문서의 homeVetListed 추가분을 제외하고, 받침 있는 별칭의 「이라고도」를 옛 「라고도」로 되돌리면 갱신 전 sha256 과 바이트까지 같아야 한다 —
//   즉 두 파일의 차이는 조사 한 글자뿐이다. 이후 의도한 산출물 변경이 이 파일들을 바꾸면 같은 방식의 증거를 남긴 뒤 이 시험을 지운다.
import { beforeAll, describe, expect, it } from 'vitest';
import { COPY } from '../prerender/copy.js';
import { buildSite, type SiteBuild } from '../prerender/site.js';
import { BASELINE_CASES, baseOptions, sha256, withoutOgImage } from './fixtures/affiliate/baseline.js';
import { withoutHomeVetListedHtml } from './fixtures/home-vet-baseline.js';

/** 갱신 전 off-baseline.sha256.json 값(조사 수정 이전 산출물). */
const PRE_PARTICLE: Record<string, Record<string, string>> = {
  real: {
    'hamster/index.html': '40822193d560f8ee4d97066f0fb5a088b5bfeb7ed45d6a6d1a13e73d5b015c57',
    'pick/index.html': 'd146670611a22c0cdb173a03df7a2f10d906677d88960c1194639826d8c841ce',
  },
  promotedTwo: {
    'hamster/index.html': 'd9fb0eba3cdf93af44f8adb09468b938780fc9b5543349292c1a2fe8c38b7943',
    'pick/index.html': '01803d479099c79969571e67a581a956b60036f496b4574d0c28aefc4d30f204',
  },
  dwarfPreview: {
    'hamster/index.html': '6ae83337fbd3e89f90151d6adf1271d2caac4724a9d00dd8837066b3719278ec',
    'pick/index.html': '480b83544f8ed4fcdde34f3f5c8c864f7a14e7df3a36de87106693e926b9268e',
  },
};
/** 파일마다 조사가 붙은 별칭 줄(받침 있는 마지막 글자) — 정확히 이 줄들만 되돌린다. */
const LINES: Record<string, Record<string, string[]>> = {
  real: { 'hamster/index.html': ['정글리안'], 'pick/index.html': ['정글리안', '정글리안, 윈터화이트, 캠벨, 드햄'] },
  promotedTwo: { 'hamster/index.html': ['픽스처 별칭'], 'pick/index.html': ['픽스처 별칭', '픽스처 별칭'] },
  dwarfPreview: { 'hamster/index.html': ['정글리안'], 'pick/index.html': ['정글리안', '정글리안, 윈터화이트, 캠벨, 드햄'] },
};
const LINE_RE = />([^<>]*)이라고도 불러요</g;

describe.each(Object.keys(PRE_PARTICLE))('410 별칭 조사 기준선 연속성 — %s', (name) => {
  let site: SiteBuild;
  beforeAll(() => {
    const c = BASELINE_CASES.find((entry) => entry.name === name)!;
    site = buildSite(c.seed(), baseOptions(c.asOf));
  });

  it.each(Object.keys(PRE_PARTICLE[name]))('%s: 「이라고도」→「라고도」만 되돌리면 옛 sha256 과 같다', (file) => {
    const label = `${name}/${file}`;
    const html = site.files.get(file);
    expect(html, label).toBeDefined();
    const current = withoutOgImage(withoutHomeVetListedHtml(file, html!));
    expect([...current.matchAll(LINE_RE)].map((m) => m[1]), label).toEqual(LINES[name][file]);
    // 12/18: 병원 0 일 때의 홈 병원 제목 변경(의도)만 함께 되돌린다.
    const restored = current.replace(COPY.homeA.vetTitleEmpty, COPY.homeA.vetTitle).replace(LINE_RE, '>$1라고도 불러요<');
    expect(sha256(restored), label).toBe(PRE_PARTICLE[name][file]);
    expect(sha256(current), label).not.toBe(PRE_PARTICLE[name][file]);
  });
});
