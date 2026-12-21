// 피드 제목이 그 품목의 상품인지(불변식 3·7 개정 12/14 「다른 동물·무관 상품 제외」).
//   알리 검색은 같은 판매처의 다른 품목·무관 상품을 섞어 준다(12/16 실호출: 베딩에 쳇바퀴·물병, 새장에 헤어 클립).
//   need 낱말이 제목에 없거나 deny 낱말이 있으면 무관. 표에 없는 품목은 거르지 않는다.
const WORDS: Readonly<Record<string, { need: RegExp; deny?: RegExp }>> = {
  cage: { need: /케이지|사육장|상자|햄스터장|토끼장|하우스|빌라|우리|cage|enclosure|habitat/i, deny: /케이지\s?(용|액세서리|매트|장식|라이너|패드)|매트|건초|주머니|텐트|놀이터/ },
  'bird-cage': { need: /새장|케이지|cage/i, deny: /케이지\s?(액세서리|장식)|새장\s?(용|디스플레이|트레이|커버|덮개|망)|낚시|헤어|샌들|스커트|조각상/ },
  wheel: { need: /휠|바퀴(?!벌레)|트레드밀|회전|wheel/i, deny: /낚시|낚싯/ },
  saucer: { need: /소서|원반|휠|쳇바퀴|saucer|wheel/i },
  bedding: { need: /베딩|깔짚|톱밥|바닥재|우드\s?칩|펄프|펠릿|대팻밥|부스러기|침구|깔개|라이너|리터|종이.{0,12}(매트|패드)|bedding/i, deny: /이불|해먹|휠|쳇바퀴|물병|급수|목욕|터널|제조기|분쇄기/ },
  water: { need: /급수|물병|물통|음수|워터|마시는\s?병|물\s?(공급|디스펜서|그릇)|water/i },
  hideout: { need: /은신|하우스|집|숨|둥지|동굴|터널|침대|해먹|빌라|hide|house/i },
  'sand-bath': { need: /모래|sand/i },
  'sand-bath-box': { need: /목욕|모래|화장실|욕실|욕조|bath/i },
  chew: { need: /이갈|이빨|어금니|씹|갉|갈기|연삭|장난감|사과나무|나무\s?(막대|가지)|chew/i },
  tubes: { need: /터널|튜브|파이프|미로|사다리|다리|등반|놀이|장난감|그네|시소|플랫폼|tunnel|tube/i },
  carrier: { need: /이동|캐리어|휴대|외출|여행|백팩|배낭|가방|carrier/i, deny: /목욕|해먹|침대|모자|햄스터\s?옷|먹이\s?(클립|홀더)/ },
  thermo: { need: /온도|습도|thermo/i },
  'cage-cover': { need: /커버|덮개|새장\s?(망|네트)|가드|cover/i },
  perch: { need: /횃대|홰|봉|스탠드|막대|perch/i },
  'bird-bath': { need: /목욕|bath/i },
  'foraging-toy': { need: /장난감|놀잇감|놀이|먹이\s?찾|포레이징|toy/i },
  playpen: { need: /울타리|플레이펜|놀이터|펜|텐트|playpen/i },
};

export function isOffItemTitle(supplyItemId: string, title: string, animalTypeId?: string): boolean {
  const w = Object.hasOwn(WORDS, supplyItemId) ? WORDS[supplyItemId] : undefined;
  if (!w) return false;
  const t = title.normalize('NFKC');
  // 기니피그 집: 제목에 기니피그가 없는 햄스터 케이지는 다른 동물 상품이다(불변식 3).
  if (animalTypeId === 'guinea-pig' && supplyItemId === 'cage' && /햄스터/.test(t) && !/기니/.test(t)) return true;
  return !w.need.test(t) || (w.deny?.test(t) ?? false);
}
