// 헤더 「크기 확인」 대상 — /vet·/supplies 도 홈과 같은 specCheckItemId 를 싣고, 견줄 기준이 없는 용품은 대상에서 뺀다.
import { describe, expect, it } from 'vitest';
import { decodeWsPage } from '../engine/ws-wire.js';
import { buildSite } from '../prerender/site.js';
import { homeTypes } from '../prerender/pages/misc.js';
import { baseOptions } from './fixtures/affiliate/baseline.js';
import { FIXTURE_AS_OF, promotedTwo } from './fixtures/prerender-seed.js';

const WS_RE = /<script id="ws-data" type="application\/json">([\s\S]*?)<\/script>/;
const SITE = buildSite(promotedTwo(), baseOptions(FIXTURE_AS_OF));
const page = (path: string) => SITE.pages.find((p) => p.route.path === path)!;
const targets = (path: string) =>
  decodeWsPage(JSON.parse(WS_RE.exec(page(path).html)![1]))!.data.types.map((t) => [t.id, t.specCheckItemId]);

describe('헤더 크기 확인 대상', () => {
  it.each(['/vet', '/supplies'])('%s 는 홈과 같은 대상을 싣는다', (path) => {
    expect(targets('/').some(([, item]) => item !== undefined)).toBe(true);
    expect(targets(path)).toEqual(targets('/'));
  });

  it('최소·권장 규칙이 없는 용품은 대상이 아니다', () => {
    const fields = { fields: [{ key: 'volumeMl', label: '용량(ml)', type: 'number', min: 1, max: 500 }] };
    const rq = (id: string, rules: unknown[]) => ({
      item: { id, specSchema: fields },
      pub: { item: { specSchema: fields }, minSpec: { rules }, recommendedSpec: { rules: [] } },
    });
    const model = {
      pub: { id: 't' },
      requirements: [rq('water', []), rq('cage', [{ key: 'volumeMl', op: 'gte', value: 100, reason: 'r' }])],
      bundles: [],
    };
    expect(homeTypes({ types: [model] as never, vets: [] })[0].specCheckItemId).toBe('cage');
  });
});
