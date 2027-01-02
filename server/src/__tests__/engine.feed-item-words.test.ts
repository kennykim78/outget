import { describe, expect, it } from 'vitest';
import { isOffItemTitle } from '../engine/feed-item-words.js';

// 제목은 2026-12-16 알리 실호출에서 섞여 온 것(앞부분).
describe('isOffItemTitle', () => {
  it.each([
    ['bedding', '햄스터 목욕 화장실 모래 용기, 애완동물 욕실, 케이지 액세서리'],
    ['bedding', '무소음 햄스터 휠 조용한 이중 베어링 스피너'],
    ['bedding', '물이 새지 않는 햄스터용 물병, 작은 애완동물용'],
    ['bedding', '3D 햄스터 이불 커버 킹 퀸 사이즈 기니 돼지 침구 세트'],
    ['bedding', '전기식 소형 목재 톱밥/분쇄기 (말, 닭, 동물 침구용)'],
    ['bedding', '동물 깔짚용 소형 말 침대용 목재 톱밥 제조기(핵심 모터 부품 포함)'],
    ['wheel', '햄스터, 기니피그, 친칠라용 자동 급식기 및 급수기 2-in-1'],
    ['cage', '2홀/3홀 걸이형 건초 급이 가방 토끼 기니피그 케이지용'],
    ['cage', '기니피그 케이지 매트 재사용 가능한 담요 매트'],
    ['cage', '휴대용 작은 애완 동물 케이지 투명 고슴도치 케이지 텐트 애완 동물 놀이터'],
    ['carrier', '스팟 햄스터 황금 곰 모자 햄스터 옷 애완 동물 모자 꿀 가방 세트'],
    ['bird-cage', '새 둥지와 합성 머리 헤어 클립 곱슬 가발'],
    ['bird-cage', '가이드 로드 스피닝 휠 올메탈 대형 물고기 낚시 앵커'],
    ['cage-cover', '럭셔리 버드 케이지 여성 샌들 골드 메탈릭 가죽 스트랩'],
  ])('무관: %s — %s', (item, title) => expect(isOffItemTitle(item, title)).toBe(true));

  it.each([
    ['bedding', '극도로 부드러운 햄스터용 종이 매트, 천연 목재 펄프 소재'],
    ['bedding', '아스펜 나무 부스러기 햄스터용 배변재 400g'],
    ['wheel', '1개입, 소음이 적은 날개 달린 운동 휠, 작은 애완동물용 휠'],
    ['cage', '원목 햄스터 번식 상자 아크릴 투명 대형 빌라'],
    ['bird-cage', '새장, 앵무새용 새장, 특대형, 방수 기능'],
    ['cage-cover', '범용 새장 망, 자가 접착식 통기성 방진 커버'],
    ['water', '자동 물 공급 장치, 물이 새지 않는 디자인'],
    ['bedding', '1팩 저먼지 흡수성 애완동물용 종이 깔개 햄스터, 기니피그'],
    ['bedding', '소동물용 기니피그 종이 침대 패드, 냄새 제어 케이지 라이너'],
    ['wheel', '15/20/25cm 초저소음 운동용 바퀴, 햄스터, 친칠라'],
    ['water', '2 개의 클립이있는 마시는 병 고정 스프링, 워터 디스펜서'],
    ['tubes', '햄스터 그네, 시소, 작은 둥지, 원목 집'],
    ['carrier', '통기성이 좋은 소형 애완동물 이동 가방, 햄스터 숄더백'],
    ['unknown-item', '아무 제목'],
  ])('해당: %s — %s', (item, title) => expect(isOffItemTitle(item, title)).toBe(false));
});

describe('isOffItemTitle — 동물별', () => {
  it('기니피그 집에는 햄스터 전용 케이지를 넣지 않는다', () => {
    const t = '작은 성 햄스터 케이지 더블 레이어';
    expect(isOffItemTitle('cage', t, 'guinea-pig')).toBe(true);
    expect(isOffItemTitle('cage', t, 'hamster-golden')).toBe(false);
    expect(isOffItemTitle('cage', '기니피그·햄스터 대형 케이지', 'guinea-pig')).toBe(false);
  });
});

describe('isOffItemTitle — 12/22 실서비스 눈 확인', () => {
  it.each([
    ['tubes', '실내 고양이를 위한 터널 미로 고양이 놀이 터널', 'hamster-golden'],
    ['water', '세라믹 자동 애완동물 급수기 물통 (강아지, 고양이용)', 'budgie'],
    ['sand-bath-box', '토끼 화장실 트레이 (페럿, 햄스터)', 'hamster-dwarf'],
    ['chew', '소형 동물을 위한 접이식 놀이 터널 씹는 장난감', 'gerbil-mongolian'],
    ['hideout', '도자기 버섯 햄스터 둥지·은신처·사료그릇', 'hamster-dwarf'],
    ['hideout', '걸이식 페럿 해먹 케이지, 기니피그 은신처', 'guinea-pig'],
    ['hideout', '토끼·기니피그용 케이지 둥지형', 'guinea-pig'],
    ['playpen', '냉각 매트 해먹 기니피그', 'guinea-pig'],
    ['tubes', '햄스터 케이지용 플라스틱 튜브 기니피그 터널', 'guinea-pig'],
  ])('무관: %s — %s', (item, title, animal) => expect(isOffItemTitle(item, title, animal)).toBe(true));

  it.each([
    ['chew', '접이식 토끼·햄스터용 풀집 씹는 장난감', 'gerbil-mongolian'],
    ['sand-bath-box', '햄스터 모래 목욕 화장실', 'hamster-dwarf'],
    ['sand-bath-box', '햄스터·고양이 모래 화장실 욕실', 'hamster-dwarf'],
  ])('해당: %s — %s', (item, title, animal) => expect(isOffItemTitle(item, title, animal)).toBe(false));
});

describe('isOffItemTitle — 12/25 목욕 모래와 목욕통을 가른다', () => {
  it.each([
    ['sand-bath', '투명한 햄스터용 모래 욕조, 흘림 방지 기능, 분리 가능한 구조'],
    ['sand-bath', '명확한 햄스터 모래 목욕 상자 애완 동물 목욕 컨테이너'],
    ['sand-bath', '아크릴 플라스틱 햄스터 화장실 케이지 투명 햄스터 모래목욕장'],
    ['sand-bath-box', '햄스터용 목욕 모래 500g: 냄새를 제거하는 목욕 모래'],
    ['sand-bath-box', '햄스터용 목욕·화장실 겸용 천연 모래 화장지 탈취 리터'],
    ['bird-bath', '새 목욕통 정화 디스크 원형 천연 청소제 구리 디스크'],
    ['bird-bath', '조류 목욕용 구리 원형 정화판 3.9인치, 앵무새용'],
  ])('무관: %s — %s', (item, title) => expect(isOffItemTitle(item, title)).toBe(true));

  it.each([
    ['sand-bath', '햄스터 목욕 모래: 탈취 및 배설물 처리가 하나로 된 목욕 모래'],
    ['sand-bath', '햄스터용 목욕·화장실 겸용 천연 모래 화장지 탈취 리터'],
    ['sand-bath-box', '투명 햄스터 욕실·욕조·모래목욕 상자·화장실'],
    ['sand-bath-box', '햄스터 목욕 모래 용기 투명'],
    ['bird-bath', '크고 투명한 새 목욕통, 분리 가능한 서랍'],
  ])('해당: %s — %s', (item, title) => expect(isOffItemTitle(item, title)).toBe(false));
});

describe('isOffItemTitle — 12/25 품목별 섞임', () => {
  it.each([
    ['bird-cage', '대형 애완동물 트레이 청소용 일회용 비닐봉투 (새장 배설물 쓰레기 봉투)'],
    ['bird-cage', '대형 앵무새 씹는 장난감 천연 나무, 케이지 스윙 걸이형'],
    ['cage-cover', '미세 메쉬 식물 보호망 지퍼형 토마토 케이지 커버'],
    ['cage-cover', '파충류용 히트 램프용 조절식 금속 케이지 메시 보호 커버'],
    ['water', '빈티지 단조 철제 빗물 수집기, 새 모이통 및 벌 물통'],
    ['water', '스테인리스 스틸 앵무새 놀이 스탠드 (급수기 트레이 포함)'],
    ['water', '1개 귀여운 도자기 버섯 햄스터 둥지·은신처·물병·사료그릇'],
    ['wheel', '햄스터 운동 휠용 플라스틱 지지대 브래킷 2개'],
    ['saucer', '햄스터 러닝볼 무소음 스포츠 휠 장난감'],
    ['tubes', '8개입 소형 애완동물 해먹 세트, 은신처, 터널'],
    ['bird-bath', '플라밍고 새 목욕통 말뚝형 정원 장식 지면 고정형'],
    ['bird-bath', '우산 모양 걸이식 물·사료 그릇(조류 목욕통) - 정원, 잔디밭'],
  ])('무관: %s — %s', (item, title) => expect(isOffItemTitle(item, title)).toBe(true));

  it.each([
    ['cage-cover', '새장 방수 덮개, 메시 새장 스커트'],
    ['water', '햄스터 자석 물병 소형 애완동물 둥지'],
    ['wheel', '투명 무소음 햄스터 런닝휠(스탠드 포함)'],
    ['bird-bath', '투명한 새 목욕집 1개, 애완조류용, 새장, 야외, 정원, 마당'],
  ])('해당: %s — %s', (item, title) => expect(isOffItemTitle(item, title)).toBe(false));
});

describe('isOffItemTitle — 12/25 짧은 목록 사진 확인', () => {
  it.each([
    ['chew', '천연 나무 애완용 앵무새 원목 나무 가지 스탠드 랙 햄스터 가지 장난감 씹기 장난감', 'hamster-golden'],
    ['cage', '가정용 대형 다람쥐 케이지, 3층 빌라, 친칠라 캐비닛 케이지', 'guinea-pig'],
    ['carrier', '통기성 실린더형 휴대용 햄스터 핸드백, 반려동물 여행용 백팩', 'guinea-pig'],
  ])('무관: %s — %s (%s)', (item, title, animal) => expect(isOffItemTitle(item, title, animal)).toBe(true));

  it.each([
    ['chew', '토끼 씹는 장난감 햄스터 이갈이 용품 등반 사다리', 'hamster-golden'],
    ['cage', '나무 햄스터 케이지 쥐 친칠라 기니피그 고슴도치', 'guinea-pig'],
    ['cage', '가정용 대형 다람쥐 케이지, 3층 빌라', 'gerbil-mongolian'],
    ['carrier', '햄스터·기니피그 휴대용 이동 가방', 'guinea-pig'],
    ['carrier', '통기성 휴대용 햄스터 핸드백', 'hamster-golden'],
  ])('해당: %s — %s (%s)', (item, title, animal) => expect(isOffItemTitle(item, title, animal)).toBe(false));
});

describe('isOffItemTitle — 플라잉 소서 목록에 일반 쳇바퀴 0', () => {
  it.each(['무소음 햄스터 휠 이중 베어링 스피너 러닝 휠', 'Hamster Running Wheel Silent Non-slip', '30cm 나무 재질의 햄스터용 런닝 휠'])(
    '무관: %s', (title) => expect(isOffItemTitle('saucer', title, 'hamster-golden')).toBe(true));
  it.each(['무소음 플라잉 소서 운동 휠', '소음이 적은 날개 달린 운동 휠 햄스터', '접시형 햄스터 휠', 'Hamster Flying Saucer Wheel'])(
    '해당: %s', (title) => expect(isOffItemTitle('saucer', title, 'hamster-golden')).toBe(false));
  it('쳇바퀴 목록에는 그대로 남는다', () => expect(isOffItemTitle('wheel', '30cm 나무 재질의 햄스터용 런닝 휠', 'hamster-golden')).toBe(false));
});

describe('titles held at the 1/1 eye check', () => {
  it.each([
    ['chew', 'hamster-golden', '앵무새 씹는 장난감, 새 부리 연마석, 작은 애완동물(앵무새, 햄스터 등)에게 적합'],
    ['chew', 'hamster-dwarf', '새로운 햄스터 투명한 러닝 휠 장난감 햄스터 조용한 달리기 운동 장난감'],
    ['chew', 'guinea-pig', '60/100cm 앵무새용 등반 로프, 기니피그/햄스터용 그네, 씹는 로프'],
    ['sand-bath', 'gerbil-mongolian', '플라스틱 쓰레기 삽, 작은 햄스터, 변기 모래 쓰레기 삽'],
    ['carrier', 'hamster-golden', '휴대용 작은 애완 동물 케이지 텐트 햄스터 토끼 접이식 마당 울타리'],
    ['hideout', 'hamster-dwarf', '페럿, 쥐, 휴대용 반려동물용 침낭, 햄스터용 케이지'],
    ['hideout', 'gerbil-mongolian', '대형 골든 리트리버 사육 상자 애완용품 햄스터 하우스'],
    ['tubes', 'hamster-golden', '아크릴 햄스터 빌라 투명 고급형 외부 터널 포함'],
    ['water', 'guinea-pig', '햄스터 기니피그를 위한 아크릴 자석식 물병 홀더 디스펜서 스탠드'],
    ['tubes', 'gerbil-mongolian', '토끼 터널 튜브 3방향 접이식 견고한 입구 지름 16cm'],
    ['cage', 'hamster-golden', '햄스터 케이지-아크릴 펫 하우스(드워프 해머스터용), 투명 케이지'],
    ['hideout', 'hamster-dwarf', '아크릴 펫 햄스터 케이지 투명 빌라형 박스 (골든 리트리버 햄스터용)'],
  ])('%s / %s is off', (item, animal, title) => {
    expect(isOffItemTitle(item, title, animal)).toBe(true);
  });
  it.each([
    ['chew', 'hamster-golden', '애완동물 햄스터 장난감 천연 사과나무 가지 이빨 갈기 토끼 친칠라 소동물 용품'],
    ['tubes', 'guinea-pig', '소형 반려동물용 터널 침대, 기니피그·햄스터·토끼용 은신처'],
    ['cage', 'hamster-dwarf', '햄스터 케이지, 아크릴 재질, 대형, 골든 베어, 고슴도치, 60cm'],
  ])('%s / %s stays', (item, animal, title) => {
    expect(isOffItemTitle(item, title, animal)).toBe(false);
  });
});
