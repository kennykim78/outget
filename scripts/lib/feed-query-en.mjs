// 알리 상품 검색 API 에 보내는 영문 검색어(개발 도구 전용). 한글 검색어는 무관 상품이 온다(12/15 관찰: 「햄스터 쳇바퀴」→ 헤드셋 등).
//   화면의 쇼핑 링크 검색어(engine buildSearchKeyword)와 피드 행의 keyword 는 이 표와 무관하다.
//   표에 없는 동물·품목은 null — 생성기는 그 조합을 건너뛴다(추측·번역 0). 규격 판정은 검색어가 아니라 제목 읽기가 한다.

/** AnimalType id → 영문 동물 말. 햄스터류는 종 이름을 넣지 않고, 저빌도 hamster(「gerbil …」은 모래 분사총·쌀통 등 무관 상품, 12/15 시험). */
const ANIMAL = new Map([
  ['hamster-golden', 'hamster'],
  ['hamster-dwarf', 'hamster'],
  ['hamster-robo', 'hamster'],
  ['gerbil-mongolian', 'hamster'],
  ['guinea-pig', 'guinea pig'],
  ['budgie', 'bird'],
  ['cockatiel', 'bird'],
  ['lovebird-peach', 'bird'],
  ['sun-conure', 'parrot'],
]);

/** SupplyItem id → 검색어 틀({a} = 동물 말). FOOD·HEALTH 품목은 피드 대상이 아니라 없다. */
const ITEM = new Map([
  ['cage', 'large {a} cage'],
  ['wheel', '{a} wheel'],
  ['saucer', '{a} flying saucer wheel'],
  ['bedding', 'paper bedding for small animals'], // 「hamster bedding」은 해먹·침대만 온다(12/21 시험)
  ['water', '{a} water bottle'],
  ['hideout', '{a} hideout'],
  ['sand-bath', '{a} sand bath powder'], // 「hamster bath sand」는 모래통만 온다(12/25 시험)
  ['sand-bath-box', '{a} sand bath'],
  ['chew', '{a} chew toy'],
  ['carrier', '{a} travel cage'], // 「{a} carrier」는 가방·옷이 섞인다(12/21 시험)
  ['thermo', 'pet thermometer hygrometer'],
  ['tubes', '{a} tunnel'],
  ['playpen', '{a} playpen fence'],
  ['hay-rack', '{a} hay rack'],
  ['bird-cage', 'large {a} cage'],
  ['perch', '{a} wooden perch stand'],
  ['bird-bath', '{a} bath'],
  ['foraging-toy', '{a} foraging toy'],
  ['cage-cover', '{a} cage cover'],
]);

/** 동물|품목별 검색어 — 공통 틀로는 다른 동물 상품이 섞이는 조합(12/25 시험). */
const EXACT = new Map([
  ['guinea-pig|cage', 'guinea pig cage indoor habitat'],
  ['guinea-pig|carrier', 'guinea pig carrier bag'],
]);

/** 새에게는 다른 물건인 품목. */
const BIRD_ITEM = new Map([
  ['water', '{a} water dispenser'],
]);
const BIRDS = new Set(['bird', 'parrot']);

/** @returns {string|null} */
export function feedQueryEn(animalTypeId, supplyItemId) {
  const a = ANIMAL.get(animalTypeId);
  if (!a) return null;
  const exact = EXACT.get(`${animalTypeId}|${supplyItemId}`);
  if (exact) return exact;
  const tpl = (BIRDS.has(a) ? BIRD_ITEM.get(supplyItemId) : undefined) ?? ITEM.get(supplyItemId);
  return tpl ? tpl.replace('{a}', a) : null;
}
