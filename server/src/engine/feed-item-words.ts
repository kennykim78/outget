// 피드 제목이 그 품목의 상품인지(불변식 3·7 개정 12/14 「다른 동물·무관 상품 제외」).
//   알리 검색은 같은 판매처의 다른 품목·무관 상품을 섞어 준다(12/16 실호출: 베딩에 쳇바퀴·물병, 새장에 헤어 클립).
//   need 낱말이 제목에 없거나 deny 낱말이 있으면 무관. 표에 없는 품목은 거르지 않는다.
const WORDS: Readonly<Record<string, { need: RegExp; deny?: RegExp }>> = {
  cage: { need: /케이지|사육장|상자|햄스터장|토끼장|하우스|빌라|우리|cage|enclosure|habitat/i, deny: /케이지\s?(용|액세서리|매트|장식|라이너|패드)|매트|건초|주머니|텐트|놀이터/ },
  'bird-cage': { need: /새장|케이지|cage/i, deny: /케이지\s?(액세서리|장식)|새장\s?(용|디스플레이|트레이|커버|덮개|망)|낚시|헤어|샌들|스커트|조각상|봉투|씹는\s?장난감/ },
  wheel: { need: /휠|바퀴(?!벌레)|트레드밀|회전|wheel/i, deny: /낚시|낚싯|지지대\s?브래킷/ },
  saucer: { need: /소서|원반|날개|접시|디스크|saucer/i, deny: /러닝볼/ },
  bedding: { need: /베딩|깔짚|톱밥|바닥재|우드\s?칩|펄프|펠릿|대팻밥|부스러기|침구|깔개|라이너|리터|종이.{0,12}(매트|패드)|bedding/i, deny: /이불|해먹|휠|쳇바퀴|물병|급수|목욕|터널|제조기|분쇄기/ },
  water: { need: /급수|물병|물통|음수|워터|마시는\s?병|물\s?(공급|디스펜서|그릇)|water/i, deny: /빗물|새\s?목욕통|놀이\s?스탠드|도자기.{0,20}둥지/ },
  hideout: { need: /은신|하우스|집|숨|둥지|동굴|터널|침대|해먹|빌라|hide|house/i },
  'sand-bath': { need: /모래|sand/i, deny: /욕조|욕실|목욕\s?(통|상자|장|용기|컨테이너)|용기|컨테이너|샤워실/ },
  'sand-bath-box': { need: /목욕|모래|화장실|욕실|욕조|bath/i, deny: /목욕\s?모래(?!\s?(통|상자|용기|컨테이너|욕조|그릇))|탈취/ },
  chew: { need: /이갈|이빨|어금니|씹|갉|갈기|연삭|장난감|사과나무|나무\s?(막대|가지)|chew/i },
  tubes: { need: /터널|튜브|파이프|미로|사다리|다리|등반|놀이|장난감|그네|시소|플랫폼|tunnel|tube/i, deny: /해먹\s?세트/ },
  carrier: { need: /이동|캐리어|휴대|외출|여행|백팩|배낭|가방|carrier/i, deny: /목욕|해먹|침대|모자|햄스터\s?옷|먹이\s?(클립|홀더)/ },
  thermo: { need: /온도|습도|thermo/i },
  'cage-cover': { need: /커버|덮개|새장\s?(망|네트)|가드|cover/i, deny: /식물|램프|전구/ },
  perch: { need: /횃대|홰|봉|스탠드|막대|perch/i },
  'bird-bath': { need: /목욕|bath/i, deny: /정화\s?(디스크|판)|구리\s?디스크|말뚝|잔디밭|정원사|정원용|야외\s?장식/ },
  'foraging-toy': { need: /장난감|놀잇감|놀이|먹이\s?찾|포레이징|toy/i },
  playpen: { need: /울타리|플레이펜|놀이터|펜|텐트|playpen/i },
};

// 12/22 실서비스 눈 확인에서 나온 잘못 실린 행(특정 동물·품목). '*' = 모든 동물.
const ANIMAL_DENY: ReadonlyArray<readonly [animal: string, item: string, deny: RegExp]> = [
  ['*', 'sand-bath-box', /토끼|배변/],
  ['*', 'chew', /접이식.{0,6}터널/],
  ['*', 'chew', /앵무.{0,20}(스탠드|횃대)/],
  ['*', 'hideout', /사료\s?그릇|밥그릇/],
  ['guinea-pig', 'hideout', /해먹|용\s?케이지/],
  ['guinea-pig', 'playpen', /해먹|매트/],
  ['guinea-pig', 'tubes', /햄스터\s?케이지용/],
  // 1/2 새 행을 사람 확인 없이 싣게 되면서, 1/1 눈 확인에서 걸러진 유형을 규칙으로 옮겼다.
  ['*', 'chew', /러닝\s?휠|운동\s?휠|부리|그네|로프/],
  ['*', 'sand-bath', /삽|스쿱(?!\s?포함)/],
  ['*', 'carrier', /텐트|울타리|놀이터/],
  ['*', 'hideout', /침낭|사육\s?상자/],
  ['*', 'tubes', /빌라/],
  ['*', 'water', /물병\s?홀더/],
];
/** 토끼 말고는 맞는 동물 낱말이 없는 제목. */
const RABBIT = /토끼/;
const OUR_ANIMAL = /햄스터|해머스터|골햄|기니|저빌|친칠라|다람쥐|쥐|설치류|소동물|소형|작은\s?(애완\s?|반려\s?)?동물/;
/** 개·고양이용 상품: 소동물 낱말 없이 개·고양이를 말하는 제목. */
const PET_ONLY = /고양이|강아지|반려견|반려묘/;
const SMALL_PET = /햄스터|골햄|기니|저빌|친칠라|데구|토끼|고슴도치|소동물|소형\s?동물|앵무|새\s/;

export function isOffItemTitle(supplyItemId: string, title: string, animalTypeId?: string): boolean {
  const w = Object.hasOwn(WORDS, supplyItemId) ? WORDS[supplyItemId] : undefined;
  if (!w) return false;
  const t = title.normalize('NFKC');
  // 기니피그 집·이동장: 제목에 기니피그가 없는 햄스터·다람쥐용은 다른 동물 상품이다(불변식 3).
  if (animalTypeId === 'guinea-pig' && (supplyItemId === 'cage' || supplyItemId === 'carrier') && /햄스터|다람쥐/.test(t) && !/기니/.test(t)) return true;
  if (PET_ONLY.test(t) && !SMALL_PET.test(t)) return true;
  if (ANIMAL_DENY.some(([a, i, d]) => i === supplyItemId && (a === '*' || a === animalTypeId) && d.test(t))) return true;
  if (RABBIT.test(t) && !OUR_ANIMAL.test(t)) return true;
  // 다른 크기의 햄스터 전용이라고 적힌 상품.
  if (animalTypeId === 'hamster-golden' && /드워프.{0,6}(햄스터|해머스터)용/.test(t) && !/골든/.test(t)) return true;
  if (supplyItemId === 'hideout' && (animalTypeId === 'hamster-dwarf' || animalTypeId === 'gerbil-mongolian') && /골든.{0,12}햄스터용/.test(t) && !/드워프/.test(t)) return true;
  return !w.need.test(t) || (w.deny?.test(t) ?? false);
}
