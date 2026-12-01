import { expect } from 'vitest';
import { jsonForScript } from '../../prerender/html.js';

export const HOME_DOCUMENT_FILES = ['index.html', 'pick/index.html', 'save/index.html'];
const WS_RE = /<script id="ws-data" type="application\/json">([\s\S]*?)<\/script>/;

/** L-4 이전 바이트 복원: true 요약 키만 삭제한다. 그 밖 필드·값·키 순서는 그대로 검사한다. */
export function withoutHomeVetListed(json: string): string {
  const wire = JSON.parse(json) as { data: { types: Record<string, unknown>[] } };
  let removed = false;
  for (const type of wire.data.types) {
    if (!Object.prototype.hasOwnProperty.call(type, 'homeVetListed')) continue;
    expect(type.homeVetListed).toBe(true);
    delete type.homeVetListed;
    removed = true;
  }
  return removed ? jsonForScript(wire) : json;
}

/** 홈을 그리는 세 문서의 ws-data만 복원한다. 다른 문서·본문의 같은 키는 남긴다. */
export function withoutHomeVetListedHtml(file: string, html: string): string {
  if (!HOME_DOCUMENT_FILES.includes(file)) return html;
  return html.replace(WS_RE, (_m, json: string) =>
    `<script id="ws-data" type="application/json">${withoutHomeVetListed(json)}</script>`,
  );
}

/** 빌드 원본을 변경하지 않고 모든 파일을 보존한 비교용 사본을 만든다. */
export function withoutHomeVetListedFiles(files: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...files].map(([file, content]) => [file, withoutHomeVetListedHtml(file, content)]));
}
