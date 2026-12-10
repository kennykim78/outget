// /vet — S15 「주변 병원·소동물 샵 찾기」(시·군·구 입력 + 네이버 지도 검색 딥링크, 저장 0·위치 조회 0),
//   VetCard(홈 B ④ 에서 계속 사용) · vetReportApi 상태 매핑 · 위치 API 0 · vet.css.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { COPY } from '@ws/copy';
import { naverMapSearchUrl, type PublicAnimalType, type PublicVet } from '@ws/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setTrackerForTest, type Tracker } from '../events/track';
import { golden, pageOf } from '../test/fixtures';
import { vetReportApi } from './reportApi';
import { VET_SEARCH_COPY } from './searchCopy';
import VetCard from './VetCard';
import VetPage, { vetSearchUrl } from './VetPage';
import vetCss from '../styles/vet.css?raw';

const budgie: PublicAnimalType = { ...golden, id: 'budgie', slug: 'parrot/budgie', group: 'PARROT', displayName: '사랑앵무', mascot: null };

const vet = (id: string, over: Partial<PublicVet> = {}): PublicVet => ({
  id,
  name: `병원${id}`,
  address: `서울 마포구 길 ${id}`,
  phone: '02-123-4567',
  region: '서울 마포구',
  treats: ['hamster-golden'],
  night: null,
  emergency: null,
  lat: null,
  lng: null,
  verifiedAt: '2026-09-01',
  ...over,
});

const VETS = [
  vet('a', { treats: ['hamster-golden'], night: true, lat: 37.55, lng: 126.91 }),
  vet('b', { treats: ['hamster-golden', 'budgie'], emergency: true, lat: 37.56, lng: 126.92 }),
  vet('c', { treats: ['budgie'], night: true, emergency: true, verifiedAt: null, region: '서울 은평구' }),
];

function vetPage(vets: PublicVet[] = VETS, kind: 'VET' | 'VET_REGION' = 'VET', region?: string) {
  const p = pageOf(kind, { types: [golden, budgie], vets }, { path: region ? '/vet/x' : '/vet' });
  if (region) p.route.region = region;
  return p;
}

let calls: Array<[string, Record<string, unknown>]> = [];
let errors: ReturnType<typeof vi.spyOn>;

function setWide(wide: boolean) {
  window.matchMedia = vi.fn((q: string) => ({
    matches: wide && q.includes('min-width'),
    media: q,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  calls = [];
  const fake: Tracker = { track: (n, p) => void calls.push([n, p]), flush: () => undefined, dispose: () => undefined };
  setTrackerForTest(fake);
  window.history.replaceState(null, '', '/vet');
  errors = vi.spyOn(console, 'error');
  setWide(false);
});

afterEach(() => {
  setTrackerForTest(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete (window as { naver?: unknown }).naver;
  document.getElementById('naver-maps-sdk')?.remove();
  Reflect.deleteProperty(window, 'matchMedia');
});

const cards = () => Array.from(document.querySelectorAll('li.ws-vet')).map((li) => li.getAttribute('data-ws-id'));

describe('S15 /vet 「주변 병원·소동물 샵 찾기」', () => {
  const links = () => Array.from(document.querySelectorAll<HTMLAnchorElement>('main.ws-vet-page a'));

  it('제목·지역 입력·네이버 지도 검색 링크 2개(새 창·noopener noreferrer), 채운 버튼 1개', () => {
    render(<VetPage page={vetPage()} capturedMain={null} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(VET_SEARCH_COPY.title);
    const input = screen.getByLabelText(VET_SEARCH_COPY.regionLabel);
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('autocomplete', 'off');
    const ls = links();
    expect(ls).toHaveLength(2);
    for (const a of ls) {
      expect(a.getAttribute('href')).toMatch(/^https:\/\/map\.naver\.com\/p\/search\//);
      expect(a).toHaveAttribute('target', '_blank');
      expect(a).toHaveAttribute('rel', 'noopener noreferrer');
      expect(a.textContent).toContain(COPY.a11y.newWindow);
    }
    expect(ls[0]).toHaveAttribute('href', naverMapSearchUrl(VET_SEARCH_COPY.vetQuery));
    expect(ls[1]).toHaveAttribute('href', naverMapSearchUrl(VET_SEARCH_COPY.shopQuery));
    expect(document.querySelectorAll('main .ws-btn--fill')).toHaveLength(1);
  });

  it('입력한 시·군·구가 검색어 앞에 붙는다(공백 정리), 저장 0·쿼리 변경 0', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const replace = vi.spyOn(window.history, 'replaceState');
    render(<VetPage page={vetPage()} capturedMain={null} />);
    fireEvent.change(screen.getByLabelText(VET_SEARCH_COPY.regionLabel), { target: { value: '  서울   마포구 ' } });
    const [vetA, shopA] = links();
    expect(vetA).toHaveAttribute('href', naverMapSearchUrl(`서울 마포구 ${VET_SEARCH_COPY.vetQuery}`));
    expect(shopA).toHaveAttribute('href', naverMapSearchUrl(`서울 마포구 ${VET_SEARCH_COPY.shopQuery}`));
    expect(vetA.getAttribute('href')).toBe(`https://map.naver.com/p/search/${encodeURIComponent(`서울 마포구 ${VET_SEARCH_COPY.vetQuery}`)}`);
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(replace).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  });

  it('vetSearchUrl: 빈 지역이면 검색어만, "/"·"?"·"#" 도 한 세그먼트로 인코딩', () => {
    expect(vetSearchUrl('   ', '특수동물병원')).toBe(naverMapSearchUrl('특수동물병원'));
    const u = vetSearchUrl('a/b?c#d', 'q');
    expect(u.slice('https://map.naver.com/p/search/'.length)).not.toMatch(/[/?#]/);
  });

  it('/vet/{region}: 지역 이름을 입력칸 처음 값으로만 채운다', () => {
    render(<VetPage page={vetPage([], 'VET_REGION', '서울 은평구')} capturedMain={null} />);
    expect(screen.getByLabelText(VET_SEARCH_COPY.regionLabel)).toHaveValue('서울 은평구');
    expect(links()[0]).toHaveAttribute('href', naverMapSearchUrl(`서울 은평구 ${VET_SEARCH_COPY.vetQuery}`));
  });

  it('병원 목록·지도·필터·제보 폼은 화면에 없다(데이터가 있어도), SDK 스크립트 0, fetch 0', () => {
    vi.stubEnv('VITE_NAVER_MAP_CLIENT_ID', 'test-key');
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    render(<VetPage page={vetPage()} capturedMain={null} />);
    expect(cards()).toEqual([]);
    expect(document.querySelector('.ws-vet-filters, .ws-vet-modes, .ws-vet-report, .ws-vet-grid, .ws-region-chips')).toBeNull();
    expect(document.getElementById('naver-maps-sdk')).toBeNull();
    expect(document.body.textContent).not.toContain(VETS[0].name);
    expect(f).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('의료 판단·금지 문구 0, 안내는 「병원에 문의」(visitNote)까지', () => {
    render(<VetPage page={vetPage()} capturedMain={null} />);
    const text = document.querySelector('main')?.textContent ?? '';
    expect(text).toContain(COPY.vet.visitNote);
    expect(text).not.toMatch(/괜찮|안전하|진단|치료|처방|최저가|판매순|베스트|정확도|회원가입|구매|응급/);
  });
});

describe('VetCard', () => {
  beforeEach(() => vi.stubEnv('VITE_NAVER_MAP_CLIENT_ID', ''));

  it('프리렌더 순서: 이름 → 확인 배지 → 주소 → 진료 동물(표시명) → 야간·응급 → 전화·길찾기', () => {
    const v = vet('b', { treats: ['hamster-golden', 'budgie', 'unknown-x'], night: true, emergency: true });
    render(
      <ul>
        <VetCard vet={v} typeNames={new Map([[golden.id, '골든햄스터'], [budgie.id, '사랑앵무']])} />
      </ul>,
    );
    const li = document.querySelector('li.ws-vet') as HTMLElement;
    expect(li).toHaveAttribute('data-ws-id', 'vetClinics#b');
    const parts = Array.from(li.children).map((c) => c.className || c.tagName);
    expect(parts).toEqual(['H3', 'ws-vet-badge', 'ws-vet-address', 'ws-vet-phone', 'ws-vet-treats', 'ws-vet-flags', 'ws-vet-actions']);
    expect(li.querySelector('.ws-vet-phone')).toHaveTextContent('02-123-4567');
    expect(li.querySelector('.ws-vet-badge')).toHaveTextContent(`✓${COPY.vet.verifiedBadge} 2026.09`);
    expect(li.querySelector('.ws-vet-treats')).toHaveTextContent(`${COPY.vet.treats}: 골든햄스터 · 사랑앵무`);
    expect(li.textContent).not.toMatch(/unknown-x|hamster-golden|km|거리/);
    // DR m-5: 보이는 라벨은 "전화"만(줄바꿈 방지), 접근 이름은 "전화 {번호}"
    const tel = within(li).getByRole('link', { name: `${COPY.vet.call} 02-123-4567` });
    expect(tel).toHaveAttribute('href', 'tel:021234567');
    expect(tel.textContent).toBe(COPY.vet.call);
    const route = within(li).getByRole('link', { name: new RegExp(`^${COPY.vet.directions} ?[(]새 창[)]$`) });
    expect(route).toHaveAttribute('href', naverMapSearchUrl(`${v.name} ${v.address}`));
    expect(route).toHaveAttribute('target', '_blank');
    expect(route).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it('vet_clicked{clinicId, action}: call·route, 전화·길찾기는 선택하지 않음', () => {
    const onSelect = vi.fn();
    render(
      <ul>
        <VetCard vet={vet('a')} onSelect={onSelect} />
      </ul>,
    );
    const call = screen.getByRole('link', { name: new RegExp(COPY.vet.call) });
    call.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(call);
    const route = screen.getByRole('link', { name: new RegExp(`^${COPY.vet.directions} ?[(]새 창[)]$`) });
    route.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(route);
    expect(calls).toEqual([
      ['vet_clicked', { clinicId: 'a', action: 'call' }],
      ['vet_clicked', { clinicId: 'a', action: 'route' }],
    ]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('"제보됨" 배지 0 — verifiedAt 없는 병원도 배지 문구 없음(배지 자체 생략)', () => {
    render(
      <ul>
        <VetCard vet={VETS[2]} />
      </ul>,
    );
    const c = document.querySelector('[data-ws-id="vetClinics#c"]') as HTMLElement;
    expect(c.querySelector('.ws-vet-badge')).toBeNull();
    expect(document.body.textContent).not.toContain(COPY.vet.reportedBadge);
    expect(document.body.textContent).not.toContain('제보됨');
  });
});


describe('vetReportApi.send 상태 매핑', () => {
  it.each([
    [202, 'ok'],
    [429, 'rate'],
    [400, 'invalid'],
    [415, 'invalid'],
    [500, 'error'],
  ])('%i → %s, 동일 출처 상대 경로 POST JSON', async (status, want) => {
    const f = vi.fn().mockResolvedValue({ status });
    vi.stubGlobal('fetch', f);
    await expect(vetReportApi.send({ name: 'n', address: 'a', phone: '0212345678', treats: [] })).resolves.toBe(want);
    expect(f.mock.calls[0][0]).toBe('/api/vets/reports');
    expect(f.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' } });
    vi.unstubAllGlobals();
  });

  it.each([
    [{ error: 'REPORT_DAILY_LIMIT' }, 'daily'],
    [{ error: 'rate_limited' }, 'rate'],
    [null, 'rate'],
  ])('278: 429 본문 %j → %s(하루 한도와 시간당 리미터를 본문 코드로 구분)', async (body, want) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 429, json: () => Promise.resolve(body) }));
    await expect(vetReportApi.send({ name: 'n', address: 'a', phone: '0212345678', treats: [] })).resolves.toBe(want);
    vi.unstubAllGlobals();
  });

  it('278: 429 본문이 JSON 이 아니면 rate', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 429, json: () => Promise.reject(new SyntaxError('x')) }));
    await expect(vetReportApi.send({ name: 'n', address: 'a', phone: '0212345678', treats: [] })).resolves.toBe('rate');
    vi.unstubAllGlobals();
  });

  it('네트워크 실패 → error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('x')));
    await expect(vetReportApi.send({ name: 'n', address: 'a', phone: '0212345678', treats: [] })).resolves.toBe('error');
    vi.unstubAllGlobals();
  });
});

describe('불변식 ⑧ — 위치 API 사용 0', () => {
  it('client/src 소스 어디에도 위치 조회 API 문자열이 없다', () => {
    const word = ['geo', 'location'].join('');
    const files = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThan(20);
    const hits = Object.entries(files).filter(([, src]) => src.includes(word)).map(([p]) => p);
    expect(hits).toEqual([]);
  });
});

describe('vet.css — DR M-4·m-6·m-7·n-6·n-9', () => {
  const flat = vetCss.replace(/\s+/g, ' ');
  it('선택 칩 "✓" 접두: 프리렌더 지역 링크 + 클라 칩(aria-current·aria-pressed)', () => {
    const m = flat.match(/([^{}]+)\{ content: '✓'; content: '✓' \/ ''; margin-right: var\(--ws-space-1\); \}/);
    expect(m).not.toBeNull();
    const sel = m?.[1] ?? '';
    expect(sel).toContain(".ws-region-chips a[aria-current='page']::before");
    expect(sel).not.toContain(".ws-filter-chip[aria-current='page']");
    expect(sel).toContain(".ws-filter-chip[aria-pressed='true']::before");
  });
  it('레인 E: 지역 선택 = 채움 brand, 필터 선택 = brand-soft', () => {
    expect(flat).toMatch(/\.ws-region-chips a\[aria-current='page'\] \{[^}]*background: var\(--ws-brand\);[^}]*color: var\(--ws-on-brand\);/);
    expect(flat).toMatch(/\.ws-filter-chip\[aria-pressed='true'\] \{[^}]*background: var\(--ws-brand-soft\);/);
  });
  it('나란히는 ≥1024 에서만, 목록 전용은 본문 전체 reading 폭 가운데', () => {
    expect(flat).toMatch(/@media \(min-width: 1024px\) \{ \.ws-vet-grid \{ display: grid; grid-template-columns: 5fr 7fr;/);
    expect(flat).not.toMatch(/@media \(min-width: 768px\) \{ \.ws-vet-grid/);
    expect(flat).toMatch(/main\.ws-page\[data-ws-vet-layout='list'\] \{ max-width: calc\(var\(--ws-modal-w\) \+ 2 \* var\(--ws-gutter-wide\)\); margin-inline: auto; \}/);
  });
  it('DR-4: 카드 제목 셀렉터가 h2·h3 모두, 페이지 h1 은 프리렌더 main 도 포함', () => {
    expect(flat).toMatch(/li\.ws-vet :is\(h2, h3\) \{[^}]*font-size: var\(--ws-type-cta-size\);/);
    expect(flat).toContain("main.ws-page:is([data-ws-route='VET'], [data-ws-route='VET_REGION']) h1 {");
  });
  it('제보 섹션 펼침 표시 · 카드 버튼 줄 아래 정렬', () => {
    expect(flat).toContain(".ws-vet-report > summary::after { content: '›';");
    expect(flat).toContain('.ws-vet-report[open] > summary::after { transform: rotate(90deg); }');
    expect(flat).toMatch(/li\.ws-vet \.ws-vet-actions \{[^}]*margin-top: auto;/);
  });
});
