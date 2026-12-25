// 산출물 HTML 경량 파서 — compliance-scan 전용(정밀 파서 아님, 프리렌더가 만드는 정형 HTML 대상). 의존성 0.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(s, { requireSemicolon = false } = {}) {
  // 숫자는 세미콜론 없이도 최대한 소비한다(&#47assets → /assets, &#x2Fassets → U+02FA + ssets).
  return s.replace(/&(?:(#x[0-9a-f]+|#\d+);?|([a-z]+);)/gi, (m, numeric, named) => {
    // HTML 이 아닌 원문(소스·맵)을 훑는 쪽은 세미콜론 없는 해석이 뒤 글자를 삼키지 않게 끈다.
    if (requireSemicolon && numeric && !m.endsWith(';')) return m;
    const e = numeric ?? named;
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try {
        return String.fromCodePoint(cp);
      } catch {
        return m;
      }
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export function parseAttrs(str) {
  const out = {};
  const re = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
  let m;
  while ((m = re.exec(str)) !== null) {
    const name = m[1].toLowerCase();
    // HTML과 같이 첫 속성을 유지한다. 빈 값·불리언 속성도 뒤의 값으로 덮어쓰지 않는다.
    if (!Object.hasOwn(out, name)) out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

/**
 * 같은 이름(대소문자 무시)이 두 번 이상 나온 속성 이름 목록(소문자·첫 등장 순). parseAttrs 와 같은 토큰화.
 *   parseAttrs 는 브라우저처럼 첫 값을 쓴다. 별도로 중복 자체를 금지하는 호출 쪽의 fail-closed 판정에 쓴다(C10-AFF-OUT).
 */
export function dupAttrNames(str) {
  const seen = new Set();
  const dups = [];
  const re = /([^\s=/>"']+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?/g;
  let m;
  while ((m = re.exec(str)) !== null) {
    const k = m[1].toLowerCase();
    if (seen.has(k)) {
      if (!dups.includes(k)) dups.push(k);
    } else seen.add(k);
  }
  return dups;
}

/** <script> 블록: { attrs, body, index } — 본문은 첫 </script 까지(브라우저와 같음). */
export function scripts(html) {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) out.push({ attrs: parseAttrs(m[1]), rawAttrs: m[1], body: m[2], index: m.index });
  // 닫히지 않은 <script 도 보고 대상으로(본문 = 끝까지).
  return out;
}

// Pages repeat the same tags (navigation, footer), so the parsed attributes are remembered per raw text.
//   Both parsers are pure. The shared result is frozen: a rule that tried to change it would throw, not leak into another page.
const ATTR_MEMO_MAX = 50_000;
const attrMemo = new Map(); // raw attribute text -> { attrs, dupAttrs }
function attrsOf(raw) {
  let hit = attrMemo.get(raw);
  if (hit === undefined) {
    if (attrMemo.size >= ATTR_MEMO_MAX) attrMemo.clear();
    attrMemo.set(raw, (hit = { attrs: Object.freeze(parseAttrs(raw)), dupAttrs: Object.freeze(dupAttrNames(raw)) }));
  }
  return hit;
}

/** 시작 태그 목록: { name, attrs, index } (script/style 본문·주석 안은 제외). */
export function tags(html) {
  const masked = maskNonMarkup(html);
  const out = [];
  const re = /<([a-zA-Z][\w:-]*)\b([^>]*)>/g;
  let m;
  while ((m = re.exec(masked)) !== null) {
    const raw = html.slice(m.index + 1 + m[1].length, m.index + m[0].length - 1);
    const { attrs, dupAttrs } = attrsOf(raw);
    out.push({ name: m[1].toLowerCase(), attrs, dupAttrs, index: m.index });
  }
  return out;
}

// The output rules mask the same page many times. The function is pure, so a hit returns exactly what a fresh run would.
//   The memo is emptied when it holds too many characters, so memory stays bounded.
const MASK_MEMO_MAX_CHARS = 32_000_000;
const maskMemo = new Map(); // html -> masked
let maskMemoChars = 0;

/** script·style 본문과 주석을 같은 길이 공백으로(인덱스 보존). */
export function maskNonMarkup(html) {
  const hit = maskMemo.get(html);
  if (hit !== undefined) return hit;
  const sp = (s) => s.replace(/[^\n]+/g, (run) => ' '.repeat(run.length));
  const masked = html
    .replace(/<!--[\s\S]*?-->/g, sp)
    .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)/gi, (_, a, b, c) => a + sp(b) + c)
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi, (_, a, b, c) => a + sp(b) + c);
  if (maskMemoChars + html.length > MASK_MEMO_MAX_CHARS) {
    maskMemo.clear();
    maskMemoChars = 0;
  }
  maskMemo.set(html, masked);
  maskMemoChars += html.length;
  return masked;
}

/** 가시 텍스트 노드: { text, index }. */
export function textNodes(html) {
  const masked = maskNonMarkup(html);
  const out = [];
  const re = />([^<]+)</g;
  let m;
  while ((m = re.exec(masked)) !== null) {
    const raw = html.slice(m.index + 1, m.index + 1 + m[1].length);
    const text = decodeEntities(raw);
    if (text.trim() !== '') out.push({ text, index: m.index + 1 });
  }
  return out;
}
