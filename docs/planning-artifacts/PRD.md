# WithSmall — 제품 요구사항 정의서 (PRD) v1.0 · Phase 0

**승인 상태:** 기존 승인 기준 유지. 408-B 불변식 1·3·7 변경분은 승인 대기안이며, 문구 승인과 첫 ON 승인은 별개다.

| 항목 | 값 |
|---|---|
| 제품 | **WithSmall(위드스몰)** — 소동물 사육 준비·구매·관리 오케스트레이션 |
| 버전 | **v1.4.3** (2026-11-30 408-B 몰 상품 피드 문서 개정안) · v1.4.2 (2026-11-15 D9 ② 이유 한 줄 `whyShort` — US-005 1줄, 부록 B-1) · v1.4.1 (2026-11-14 총괄 승인 부수정 — 구현 확인분 정정: US-013 지역 링크·목록|지도 폭, US-025 문구·점 위치, US-005 NOT_NOW 항상 펼침, US-003 시각 비중, US-026 구현 현황) · v1.4 (UX v2.4 연동 — 판정 글리프 ○ △ ✕ — ?·레이어 모달 720(드로어 폐기)·DS v2.0·선택 홈 컨텍스트 헤더+7섹션·미선택 홈 히어로+시작 카드·후기 L5 아래 1건·탭바 폐기) |
| 상태 | 기존 Confirmed 승인 기준 유지. v1.4.3의 408-B 불변식 1·3·7 변경분은 승인 대기안이며, 문구 승인과 첫 ON 승인은 별개다. 변경은 §14 규칙으로만 |
| 최종수정 | 2026-11-30 |
| 입력 캐논 | [WithSmall-제품기획-v0.2.md](../WithSmall-제품기획-v0.2.md) v0.2.8 (408-B 승인 대기 개정안·기존 승인 기준 유지) — 제품 정의·불변식·데이터 모델·백로그의 권위. 본 PRD는 그것을 스토리·수용 기준·QA 기준으로 내린 문서 |
| 범위 | **Phase 0만.** 큐레이션 제품은 발견만, 계정은 이메일 링크 저장만(US-025). 제휴는 **검색 딥링크의 공급자 공식 링크 대체**(US-012 — 같은 검색 결과 페이지·고지 필수·노출·순서 영향 0)와 **기본 꺼짐인 별도 몰 상품 피드**(US-022)로 한정한다. CuratedProduct 상품 단위 제휴·중고·재입양·AI 사용자 기능·커뮤니티 없음 |
| 이전 PRD | Outget PRD v0.2 → `docs/legacy/outget/` 보존 |

> 법적 서술은 리스크 분석이며 법률 자문이 아니다. AI는 Phase 0에 사용자 기능·시스템 컴포넌트로 존재하지 않는다.

---

## 0. 목적과 성공 정의

Phase 0가 답해야 할 질문 하나:

> **"사용자가 동물을 선택했을 때, WithSmall이 무엇을 준비해야 하는지 행동 수준으로 정리해 주고, 그 결과가 제품 검색과 병원 이용까지 이어지는가?"**

기능적 성공 = 다음 루프가 골든햄스터 1종으로 끝까지 작동하고, 몽골리안저빌이 CareProfile 재사용 + override만으로 붙는다.

```
SEO 유입 → 동물 선택 → CareProfile 결정 → Setup Checklist → 용품 상세 → 규격 확인(+내 케이지 호환)
        → 외부 검색 → 근처 병원
```

가설: 사용자는 "햄스터 용품"을 검색할 때보다 "지금 무엇을 준비해야 하는지"가 먼저 정리됐을 때 더 빨리 구매 행동으로 간다.

**Phase 0 완료 조건(§13)**은 "타입 7개"가 아니라 **골든햄스터·저빌 VERIFIED 완주 + 기능 전부 + 품질 게이트**다. 나머지 타입은 검수 완료에 따라 `PLANNED → ACTIVE`로 순차 공개.

---

## 1. 범위

### 1.1 포함
| 영역 | 내용 |
|---|---|
| 동물 | **초기 지원 AnimalType = 다음 목록 전부**(숫자 아님): 골든햄스터 · 윈터화이트 · 캠벨 · 로보로브스키 · 차이니즈 · 몽골리안저빌 · 기니피그 · 사랑앵무 · 왕관앵무. `ACTIVE` 여부는 검수 상태로만 결정(완주 기준은 골든햄스터+저빌, 나머지 `PLANNED`). CareProfile 4~5, 별칭("사막다람쥐"→저빌) |
| 코어 | **발견형 홈**(히어로·지금 필요한 것·구성안·기준에 맞는 준비물·병원 레일) · Setup Checklist(레이어, 2질문·상태 엔진·localStorage) · SupplyItem/SupplyRequirement · SetupBundle 정의 · 수동 규격 확인기 · 내 케이지 컨텍스트 + CompatibilityRule 3~5 · 외부 검색 딥링크 · 용품으로 찾기 |
| 상품(발견만) | **CuratedProduct**: 운영자 큐레이션 대표 상품(항목당 1~3, 이미지·상품명·규격 한 줄·○ 기준 충족·추천 이유 자동 조립) + **♥ 마음에 들어요**. 가격·판매처·제휴 URL·구매 표현은 없음(Phase 1) |
| 몰 상품 피드(별도 표시) | CuratedProduct와 분리한 공식 API 표시 자료. 가격(확인일 병기)·몰 링크만 한정 허용하며 구매 버튼·결제는 없다(US-022). 기본 꺼짐이며, 빌드의 production ∧ `WS_PRODUCT_FEED=public` ∧ 빌드 origin이 `WS_AFFILIATE_ORIGINS`에 포함되는 조건과 런타임 `WS_PRODUCT_FEED=public`이 모두 필요하다. 런타임은 시작 시 피드 manifest를 읽고, 요청 시 유효한 manifest와 만료 단계에 따라 제공한다. 켜기는 Kenny 승인 뒤에만 한다. |
| 지역 | 병원 맵(시드 + 제보, 검수 전 비공식) |
| 획득 | 빌드 타임 프리렌더 SEO |
| 신호 | 👍 도움됐어요 / ⚠ 다시 확인 / ♥ 마음에 들어요(익명). ♥ 숫자는 임계치(10) 이상일 때만 표시 |
| 운영 | 시드 JSON 기반 콘텐츠 입력 + 검수 상태 워크플로 + 최소 이벤트 |

### 1.2 제외 (제품기획 §9 백로그 — 트리거 충족 시에만)
비밀번호·소셜 로그인·프로필·여러 마리 관리(My Small) · 소모품/계절 리마인더 · CuratedProduct의 상품 가격·판매처·상품 단위 제휴 링크(별도 몰 상품 피드의 가격·몰 링크만 US-022 한정 허용)·구매 버튼 · 묶음 상품 자동 채우기 · 중고/나눔/구해요 · 재입양 · AI 사용자 기능 · 커뮤니티/댓글 · 상품 URL/이미지 판정 · 예산 등 추가 개인화 질문 · 식별 도우미 · 종간 비교.

---

## 2. 사용자와 성공 행동

| 페르소나 | 상황 | 성공 행동 |
|---|---|---|
| A 처음 키움 | "햄스터를 처음 키우는데 뭐부터?" | 동물 선택 → 필수 항목 이해 → 체크 → 외부 검색 클릭 |
| B 이미 키움 | "케이지·물통은 있는데 나머지는?" | 보유품 제외 → 남은 항목만 봄 → 내 케이지 등록 → 호환 판정 |
| C 특정 용품 | "쳇바퀴 몇 cm 사야 하지?" | 용품으로 찾기 → 동물 선택 → 규격 → 판정 |
| D 병원 | "햄스터 진료 되는 병원이 어디?" | 동물 → 병원 → 지역 → 전화/길찾기 |

---

## 3. 에픽 구조

```
EPIC-01 진입 · 동물 선택          EPIC-07 외부 검색 실행
EPIC-02 Animal Hub               EPIC-08 병원
EPIC-03 Setup Checklist          EPIC-09 반응 신호
EPIC-04 용품 상세 · 용품으로 찾기  EPIC-10 SEO · 프리렌더
EPIC-05 규격 확인기              EPIC-11 콘텐츠 운영 · 검수
EPIC-06 내 케이지 · 호환성        EPIC-12 기반 · 품질 게이트
```

수용 기준 표기: `[ ]` 체크박스 = QA 게이트 항목. **모든 스토리 공통**: 비로그인 동작, **반응형 3단**(모든 폭에서 같은 상하 흐름·상단 글로벌 헤더, 넓어지면 레일 카드 수만 증가, 레이어는 ≤767 바텀시트 / ≥768 센터 모달(600/720, 드로어 없음), UX v2.4 §2.3 — 좌측 레일·고정 패널·2열 CRM 구조 금지) — 360~1440px 가로 스크롤 0, 같은 URL·같은 마크업을 CSS로 재배치, 폭별 전용 기능 없음. 시각은 **WithSmall Design System v2.0** 토큰만(흰 바탕, 단일 라이트 테마, `color-scheme: light` 고정, Outget 토큰 사용 금지). AA 대비, 이벤트는 §11 스키마.

---

## 4. EPIC-01 진입 · 동물 선택

### US-001 그룹 → 세부 타입 2단계 선택
As 신규 사용자, I want 키우는 동물을 두 번의 선택으로 고르고, so that 그 동물에 맞는 준비 정보를 본다.
- [ ] 미선택 홈 구성은 US-026을 따른다(타입 8개를 홈에 나열하지 않음).
- [ ] 그룹 선택 후 `status=ACTIVE`인 AnimalType만 카드로 노출. `PLANNED`는 "준비 중" 배지로 비활성 노출(클릭 불가).
- [ ] 드워프계(윈터화이트·캠벨·로보·차이니즈)는 "드워프 햄스터" 하위로 접혀 노출 가능(UI 선택), 데이터는 개별 타입.
- [ ] 각 그룹에 `잘 모르겠어요` 선택지가 있다.
- [ ] 타입 선택 즉시 선택한 동물의 홈(`/{slug}`)으로 이동, 선택은 localStorage `ws.animalType`에 저장.
- [ ] 재방문 시 저장된 타입이 있으면 홈에 "이어서: 골든햄스터" 바로가기 표시(자동 리다이렉트 아님).
- [ ] 존재하지 않는 slug → 404 페이지 + 그룹 선택 진입.
- [ ] 이벤트 `species_selected{animalTypeId, group, via: 'picker'|'alias'|'url'}`.

### US-002 "잘 모르겠어요" — 별칭 검색·후보 안내
- [ ] 텍스트 입력 1개. `AnimalType.displayName`·`aliases`를 부분일치·초성 무관 단순 매칭(서버 검색 없이 시드 JSON 클라이언트 매칭).
- [ ] "사막다람쥐" 입력 → 몽골리안저빌 후보 + 한 줄 설명("흔히 사막다람쥐로 불리지만 햄스터가 아닌 모래쥐(저빌)입니다").
- [ ] 후보는 최대 5개, "이 친구가 맞아요" 선택 시 US-001과 동일 경로. **종 확정·법적 판정에 쓰지 않는다**(문구 고정).
- [ ] 매칭 없음 → "아직 준비 중인 친구예요" + 그룹 선택으로 복귀. 이벤트 `unknown_species_clicked{query}`.

---

## 5. EPIC-02 Animal Hub

### US-003 발견형 홈 (`/`, `/{slug}`)
As 사용자, I want 홈에서 내 동물 기준으로 "지금 필요한 것 → 구성안 → 기준에 맞는 준비물 → 병원"을 발견하고 싶다.
- [ ] 섹션 순서 고정: 컨텍스트 헤더(동물명 + [바꾸기] + 준비물 찾기 폼 → `/{slug}/search`, 섹션 아님) → ① 처음 준비한다면(세트 카드 레일: 추천 세트 → 가성비 세트, 노출 구성안만, USED_MIX 제외, 0건이면 없음) ② 지금 필요한 것(요약 카드 + 남은 필수 항목) ③ 나중에 필요한 것(NOT_NOW 레코드, 0건이면 없음) ④ {용품} 규격 확인(큰 숫자, 숫자 규칙 없으면 없음) ⑤ 기준에 맞는 준비물(CuratedProduct 카드 레일) ⑥ 몰에 올라온 상품(피드 카드 레일, 0건이면 없음) ⑦ 참고 글(budgetTips REFERENCE 목록, 0건이면 없음) ⑧ {동물} 진료하는 병원(`/vet` 안내 한 줄 + 링크) ⑨ 저장 안내.
- [ ] 동물 미선택 홈 구성은 US-026을 따른다. 동물을 선택하면 선택한 동물의 홈(`/{slug}`)으로 이동한다.
- [ ] 요약 카드 CTA → L2 체크리스트 레이어, 항목 카드/줄 → L4 용품 레이어. 세트 카드 → `/{slug}/setup/{id}`(별도 「구성안 자세히」 링크 없음). 상품 → L7 상품 레이어. 병원 링크 → `/vet`(병원 카드 레일 없음).
- [ ] 시각 비중 구성안 > 용품 > 상품(마스코트는 홈 섹션·컨텍스트 헤더에 없다 — 동물 선택·빈 상태·완료에만, 미선택 홈은 저장된 동물이 있을 때 「이어서」 링크의 작은 아바타만; 구현 `HomeB.tsx`·`Hero.tsx`): 상품 카드 폭 ≤ 200px, ④가 뷰포트 높이의 절반을 넘지 않는다.
- [ ] `/{slug}`(예: `/hamster/golden`, `/gerbil`)는 동물 컨텍스트가 고정된 같은 홈(SEO 랜딩). 학명 소표기, 별칭 "○○라고도 불러요".
- [ ] `PLANNED` 타입 URL 직접 진입 시 "준비 중" 화면 + 다른 타입 안내(빈 콘텐츠 노출 금지).
- [ ] 정적 HTML만으로 타입명·필수 항목 이름·병원 진입 링크가 보인다(프리렌더, US-018).
- [ ] 하이드레이션 후 체크·입력 인터랙션이 동작한다.

---

## 6. EPIC-03 Setup Checklist

### US-004 2질문 개인화
- [ ] 첫 진입 시에만 2질문: ① `처음 키워요 / 이미 키우고 있어요` ② `이미 가진 것`(용품 다중 선택, 건너뛰기 가능).
- [ ] 질문은 2개를 넘지 않는다(예산·공간·생활패턴 없음).
- [ ] 답은 localStorage `ws.setup.{animalTypeId}`에 저장. "다시 설정" 링크로 언제든 변경.
- [ ] 이벤트 `setup_started{animalTypeId, firstTime, ownedCount}`.

### US-005 상태 엔진 체크리스트 (L2 레이어)
- [ ] 체크리스트는 홈 섹션이 아니라 **레이어**다(모바일 바텀시트 / PC 모달). 홈 ①의 요약 카드·남은 필수 항목이 이 레이어의 창이다.
- [ ] 항목은 SupplyRequirement(CareProfile × SupplyItem)에서 파생. **최종값 계산 순서 고정: `SupplyItem 기본값 → SupplyRequirement(CareProfile) → AnimalType.careOverrides` — 뒤가 앞을 덮는다.** `resolveRequirement(animalTypeId, supplyItemId)` 순수 함수 1곳에서만 계산.
- [ ] **priority · minSpec · recommendedSpec · notNowReason · orderHint · searchKeyword는 SupplyRequirement가 소유.** SupplyItem에는 이 필드를 두지 않는다(용품 자체는 동물 무관).
- [ ] **이유 한 줄 `whyShort`(선택)는 SupplyRequirement가 소유**(동물별 이유 — SupplyItem 금지). `AnimalType.careOverrides.requirements[*].whyShort`로 덮을 수 있고 최종값은 `resolveRequirement` 한 곳에서 정한다: override whyShort > (override가 why를 바꿨으면) 없음 > 기본 행 whyShort > 없음. 화면 이유 줄 = `whyShort ?? why 첫 문장`(NOT_NOW 행은 `notNowReason` 우선 그대로). 표시 전용 — 노출·순서·규격 판정에 쓰지 않는다(불변식 ③).
- [ ] 4그룹: `필수(REQUIRED)` · `권장(RECOMMENDED)` · `선택(OPTIONAL)` · `지금 필요 없음(NOT_NOW)`. NOT_NOW는 `notNowReason` 한 줄과 함께 **항상 펼친 채로** 노출(접힘·토글 없음, UX v2.4와 일치).
- [ ] 항목 상태 4종: `✓ 준비완료` · `! 먼저 준비`(REQUIRED 미완료) · `△ 확인 필요`(호환 CHECK 또는 규격 미달) · 나중에(OPTIONAL/NOT_NOW 미완료, 글리프 없이 단어만). 판정 글리프: `○ 기준 충족` · `△ 확인 필요` · `✕ 미달` · `— 기준 없음` · `? 입력 필요`(UX §5.1).
- [ ] 보유품으로 답한 항목은 자동 `✓`. 구매 대상 집계에서 제외.
- [ ] 상단 요약: "오늘 바로 데려와도 되는 준비 ████░░ · 필수 2개 미완료". 필수 전부 완료 시 "필수 준비 끝" + 권장 안내.
- [ ] 정렬: `orderHint`(입양 전 → 첫 주 → 적응 후 → 필요 시) → priority.
- [ ] 체크 토글은 즉시 반영·저장, 새로고침 후 유지. 이벤트 `item_checked / item_unchecked{animalTypeId, supplyItemId, priority, readySource}`.
- [ ] 완료 상태는 출처를 가진다: `readySource ∈ {OWNED(2질문 보유), PURCHASED(외부 검색 클릭 후 체크), UNKNOWN(그 외 수동)}`. UI 노출 없음, localStorage·이벤트에만. Supply Action Rate 계산에서 OWNED는 분모 제외.
- [ ] 외부 검색(새 탭)에서 복귀 시 Hub·용품 상세의 체크·요약·스크롤 위치가 복원된다(localStorage 또는 세션 메모리).
- [ ] **준비율 정의: REQUIRED 항목 중 `✓ 준비완료` 비율.** RECOMMENDED/OPTIONAL/NOT_NOW는 계산에 포함하지 않는다. `△ 확인 필요` 상태의 REQUIRED는 완료로 세지 않는다. REQUIRED 전부 `✓` = 100%.
- [ ] REQUIRED 전부 `✓` 되는 순간 1회 `setup_100_reached{animalTypeId, elapsedSec}`.
- [ ] localStorage 접근 실패(시크릿 모드 등) 시 세션 메모리로 동작, 저장 불가 안내 1회.

### US-006 구성안(SetupBundle) 보기
- [ ] **Phase 0 구성안은 운영자 정의 정적 구성**(시드 `setup-bundles.json`). priority 기반 자동 조합·최적화는 만들지 않는다(Phase 1 이후, v0.2.3 §9).
- [ ] CareProfile별 `실속 / 균형 / 기존 물품 활용` 3안. 각 안에 목적 설명 1~2줄 + 포함 항목 + `estimatedRangeText`(운영자 텍스트, "7만 원대").
- [ ] 『최저가』·『판매순』·『베스트』 표현 금지. 구성안 등급은 『추천 세트』『가성비 세트』로 표기한다. "기존 물품 활용"은 보유품을 제외한 남은 항목만 표시.
- [ ] 항목 클릭 → 용품 상세(US-007). 가격 비교·상품 없음(Phase 1).
- [ ] 이벤트 `bundle_viewed{animalTypeId, tier}`.

---

## 7. EPIC-04 용품 상세 · 용품으로 찾기

### US-024 레이어 라우팅
- [ ] 레이어 7종(동물 선택·체크리스트·2질문·용품 상세·규격 확인·내 케이지·상품 상세)은 URL을 가진 것(용품·규격·상품)은 딥링크 시 **부모 페이지 + 레이어 열림**으로 렌더되고, 프리렌더 HTML에 레이어 본문이 포함된다.
- [ ] 한 번에 하나만 열림, 스텝 전환은 같은 레이어 안. 닫기·뒤로가기·ESC로 닫히고 부모의 스크롤·상태가 유지된다. `role=dialog`, 포커스 트랩.
- [ ] ≤767 바텀시트, 768~1023 센터 모달 600, ≥1024 센터 모달 720 — 용품·상품 상세 포함 전 레이어(드로어 없음).

### US-025 이메일로 저장(가벼운 가입, L8)
- [ ] 진입점은 2곳뿐: 선택 홈 저장 밴드 보조 링크, L2 푸터("지금 준비 상태를 저장해 둘까요?"). 콜드스타트 홈·히어로·헤더에는 없음. 모달 자동 팝업·기능 잠금·가입 게이트 없음.
- [ ] 입력은 이메일 하나. 비밀번호 없음. 매직 링크(15분 유효, 1회) 전송 → 클릭 시 세션 쿠키(HttpOnly, 90일). 소셜 로그인 없음.
- [ ] 저장 대상은 `animalTypeId`, `ws.setup.*`(체크 상태·readySource), `ws.context.*.cage`, ♥/👍 반응뿐. 병합 규칙: 로컬이 더 최신이면 로컬 우선, 아니면 서버 → 로컬.
- [ ] 문구 고정(구현 `copy.ts` save.* 원문): 제목 "이메일로 저장해 둘까요?" / 본문 "선택한 동물과 준비 상태만 저장해요. 비밀번호 없이 메일의 링크로 확인해요." / "광고 메일은 보내지 않아요". 입력 라벨 「이메일」·자리 표시 `name@example.com`, 채운 버튼 하나 「저장 링크 받기」(이전 「인증 메일 보내기」), 아웃라인 「나중에 할게요」. 보냄 화면 제목 "메일을 보냈어요"·본문 "메일의 링크를 누르면 저장이 끝나요. 링크는 15분 동안 한 번만 쓸 수 있어요."·"다시 보내기", 링크 만료 화면 제목 "링크를 쓸 수 없어요"·본문 "링크는 15분 동안 한 번만 쓸 수 있어요. 다시 보내 드릴까요?"·버튼 "인증 메일 다시 보내기"(현 코드 문구 그대로). 마케팅 수신 동의 체크박스 없음(수집 목적 = 저장·복원만, 개인정보처리방침 한 줄 링크).
- [ ] 로그인 상태 표시는 헤더 동물 칩 안, 이름 바로 뒤의 6px 점(SaveDot, 링크·버튼 아님) + 툴팁(title)·화면 낭독 "이메일로 저장 중"(구현 `AnimalChip.tsx`·`SaveDot.tsx` 확인). 로그아웃은 L8 안 "이 기기에서 연결 해제".
- [ ] 이벤트: `save_prompt_view{entry}`, `save_email_submit`, `save_link_confirm`, `save_merge{winner}`. 지표는 North Star에 넣지 않는다(보조).

### US-026 콜드스타트 홈 · 후기 · 소개
- [ ] 동물 미선택 홈: 히어로(큰 한 문장 + 선택 바) → 「처음 준비, 여기서 시작해요」 시작 카드 3 → 설명 섹션(구현됨, U3c~U3e: 「지금 필요 없는 것도 알려 드려요」 → 「숫자로 알려 드려요」(시드 최소 규격 숫자) → 「함께 살 집을 살펴봐요」(노출 ACTIVE 타입 카드, PLANNED 제외) → 「진료하는 병원만 보여 드려요」(병원 이름 미노출, 진료 동물 집계만); 데이터가 없는 부분은 숨김) → 하단 CTA. 후기·소개 슬라이드·기능 칩 없음.
- [ ] `Testimonial{id, quote(≤80자), animalTypeId, situation(FIRST_TIME|ALREADY), linkedAction(CHECKLIST|SPEC_CHECK|SETUP|VET), verifiedUsage(bool), reviewerImage(asset|null), reviewerImageConsent(bool), status(SUBMITTED|APPROVED|HIDDEN)}`. 노출은 APPROVED ∧ verifiedUsage만. 리뷰어 사진은 `reviewerImageConsent=true`일 때만, 얼굴이 식별되는 사진은 받지 않는다(동물·손·케이지 컷 권장); 없으면 회색 이니셜 원. 별점·점수 필드 없음. 노출 위치 = L5 결과 아래 「크기 확인에 도움 된 점」 1건(구현됨 D6-B: 이 동물 ∧ `linkedAction=SPEC_CHECK`인 승인 후기 첫 1건, 0건이면 제목·선·여백까지 영역 전체 비노출, 예시 문구 화면 0). 홈 후기·사다리·마퀴 없음. 운영자·AI가 문장을 작성·수정하지 않는다(맞춤법만).
- [ ] 런칭 시 초기 후기 10개는 **비공개 베타 테스트 참가자의 실제 후기**로 채운다(`source=BETA_2026_10`, 부제 "비공개 베타 테스터"). 임의 작성·AI 작성 금지. 절차는 `베타-후기-수집.md`.
- [ ] 수집 경로(런칭 후): L2에서 필수 완료 시 1회 "한 줄 남겨 주실래요?"(선택, 닫기 가능, 재노출 없음). 이벤트 `testimonial_prompt`, `testimonial_submit`.
- [ ] 쇼케이스 카드 데이터는 시드에서 정적 생성(실제 골든햄스터 판정·구성안 값). 가짜 사용자 수·다운로드 수 등 지표 표기 금지.
- [ ] 소개·그룹·빈 상태의 실사는 무료 라이선스 이미지(Wikimedia CC0/CC BY, Unsplash·Pexels·Pixabay)만, 자동 수집 금지. 기록 필드 `source, license(CC0|CC_BY|CC_BY_SA|SITE_LICENSE|PERMISSION), author, sourceUrl, downloadedAt, modified`. CC BY/BY-SA가 있으면 `/credits` 페이지와 푸터 링크 자동 생성. 상품 이미지는 US-023 규칙 그대로(판매자 허가·제휴 API·직접 촬영). 절차·장면 리스트는 `이미지-소싱.md`. 마스코트는 동물 선택·빈 상태·완료에만. 홈 사진은 생성 이미지를 임시 사용(사용권 문제 없는 생성분만, 화면에는 「AI 생성」·「생성 이미지 · 임시」 표기 없음 — Kenny 2026-12-11, 사용권 기록 `imageLicense`/`license` 유지, 실상품 자리에는 쓰지 않음, 실사진 확보 시 교체 — D14; 기록 필드 방식 미결).
- [ ] 동물 선택 홈 = 컨텍스트 헤더 + 9섹션(US-003 섹션 순서 참조, 조건부 섹션은 0건이면 없음). 소개·후기 없음(참고 글 레일은 budgetTips REFERENCE 목록이며 후기 아님). L3 완료 전 ①은 "필수 준비를 먼저 확인해요" + 기본 REQUIRED 칩, 숫자 비노출.

### US-007 용품 상세(프로필 규격 적용, L4)
- [ ] 순서 고정: **왜 필요한가 → 확인할 조건(최소/권장 규격, 수치) → 주의 → 피해야 할 것 → 준비했어요 / 새 제품 찾기 / 규격 확인**.
- [ ] priority 배지, NOT_NOW면 이유, `orderHint` 문구("입양 전에 준비").
- [ ] `compatibleAlternativeIds`가 있으면 "이것 대신 ○○로도 구성 가능".
- [ ] 하단 작게 "마지막 검수 2026.09" + 👍/⚠ 버튼(US-015). 그 아래 "이 항목에 맞는 준비물" CuratedProduct 카드 2~3(있을 때).
- [ ] `reviewStatus=VERIFIED`가 아닌 항목·요구사항은 렌더되지 않는다(서버·프리렌더 공통 필터).
- [ ] "괜찮다/안전하다"류 의료 단정 문구는 콘텐츠 린트(§12)에서 차단.

### US-008 용품으로 찾기(역방향 진입)
As 이미 키우는 사용자, I want 용품에서 시작해 내 동물의 규격을 보고 싶다.
- [ ] 홈 `용품으로 찾기` → 용품 카테고리 그리드(케이지·쳇바퀴·베딩·먹이·급수·은신처·목욕·장난감·건강·기타).
- [ ] 용품 선택 → "어떤 친구가 쓰나요?" → 해당 용품에 SupplyRequirement가 있는 ACTIVE 타입만 노출.
- [ ] 선택 → US-007과 같은 상세(추가 데이터 0, SupplyRequirement 역조회).
- [ ] URL `/supplies/{item}` (프리렌더) 및 `/supplies/{item}/{type}`.

---

## 8. EPIC-05 규격 확인기

### US-009 수동 규격 판정
- [ ] 폼 필드는 `SupplyItem.specSchema`에서 자동 생성(부록 A). URL·이미지 입력 없음, 외부 데이터 호출 0.
- [ ] `specCheck()`는 순수 함수(`server/src/spec-check/`), 클라이언트·프리렌더·서버 동일 코드, 동일 입력 → 동일 결과.
- [ ] 결과는 **2단**으로 반환·표시: ① 제품 규격(`OK | BELOW_RECOMMENDED | BELOW_MIN | CHECK`) ② 내 환경 호환(`OK | CHECK | BELOW_MIN | NONE`=컨텍스트 없음). 종합 아이콘은 나쁜 쪽. 억지로 PASS하지 않는다.
- [ ] 결과에 이유 문장(어느 기준·어느 값)과 대안 SupplyItem(있으면) 포함.
- [ ] 단독 URL `/{group}/{type}/check/{item}` 프리렌더(폼은 하이드레이션 후 활성).
- [ ] 이벤트 `spec_checker_used{animalTypeId, supplyItemId, verdict}`.
- [ ] 단위 테스트: 프로필별 경계값(최소 정확히 충족·1 미만·권장 사이) 전 케이스.

---

## 9. EPIC-06 내 케이지 · 호환성

### US-010 내 케이지 등록
- [ ] 입력: 타입(`리빙박스 / 철장 / 아크릴 / 기타`) + 바닥 가로·세로·높이(cm). 규격 확인기 또는 체크리스트 "케이지 있어요"에서 진입.
- [ ] localStorage `ws.context.{animalTypeId}.cage`. 수정·삭제 가능. 이메일 저장(US-025) 시 서버로 병합.
- [ ] 등록 후 관련 용품 상세·규격 확인기가 자동 참조("내 케이지 기준" 라벨 표시).
- [ ] 메모(구현 변경 아님): 케이지는 공통 자산이고 적합성만 동물별이므로 장기적으로 `ws.context.cage` 공통 저장 + (animalType × cage) 판정이 자연스럽다. Phase 0는 동물별 저장 유지(단순), 저빌 추가 시 "다시 입력" 마찰이 관찰되면 Phase 1에서 공통화.

### US-011 호환 판정
- [ ] `CompatibilityRule` 시드로 정의, Phase 0 규칙: ① 쳇바퀴 지름 ↔ 케이지 높이·바닥 ② 급수기 거치 방식 ↔ 케이지 타입 ③ 은신처 크기 ↔ 바닥 면적 (+ 최대 2개 추가 가능).
- [ ] 판정은 `specCheck(…, userContext)`의 확장으로 실행, 별도 엔진 없음.
- [ ] 결과: `✓ 현재 케이지에서 사용 가능한 조건` · `△ 공간 조건 재확인` · `✕ 현재 케이지 조건에서 최소 요구 미충족`. 컨텍스트 없으면 판정 생략(오류 아님).
- [ ] 상품 간 비교 없음, CuratedProduct 없이 동작.
- [ ] 체크리스트 항목 상태에 반영(`△ 확인 필요`).
- [ ] 이벤트 `compatibility_checked{animalTypeId, ruleId, verdict}`. 단위 테스트: 규칙별 경계값.

---

## 10. EPIC-07 · 08 · 09 실행·지역·신호

### US-012 외부 검색 딥링크
- [ ] 검색어는 `buildSearchKeyword(animalType, resolvedRequirement)` **순수 함수**로 생성: `동물명 + 용품명 + 핵심 규격 1~2개`(예 "골든햄스터 쳇바퀴 30cm 무소음"). 조건은 최대 2개 — 과다 조건은 검색 결과를 오히려 비운다. `SupplyRequirement.searchKeyword`는 수동 override 슬롯(비어 있으면 함수 결과).
- [ ] QA: 골든햄스터 REQUIRED 항목 전부에 대해 생성 검색어가 "햄스터 쳇바퀴" 같은 무조건 검색어가 아니라 규격 조건을 포함하는지 스냅샷 테스트.
- [ ] 버튼 2개: `이 조건으로 쿠팡에서 찾기` · `네이버에서 찾기`. 검색어는 화면에 노출·복사 가능.
- [ ] 쿠팡·네이버 검색 URL로 새 탭. 이 검색 딥링크 경로는 가격·이미지·재고 수집 및 API 상품 데이터 저장 0이다. 별도 몰 상품 피드(US-022)의 현재 예외는 이미 준비된 공식 API 피드 파일(`server/product-feed/*.json`)의 약관 허용 표시 필드 검증·정적 표시에 한한다. 페이지 크롤링 및 빌드·서버·클라이언트의 외부 상품 API 호출은 금지하며 호출 0을 유지한다. 운영자 생성 스크립트의 실호출·자동 갱신은 별도 승인 대상이며 이 개정이 승인하지 않는다.
- [ ] 검색 블록(검색어·복사·쿠팡/네이버 버튼)은 L4·L5 판정 결과·L7·`/supplies/{item}/{type}` 어디서나 처음부터 펼쳐 둔다. 펼침 버튼·접기·더보기 없음 — 제휴 여부와 무관(Kenny K6, 2026-11-02).
- [ ] 공급자 공식 프로그램이 검색 결과 페이지 링크를 지원하면(현재 쿠팡) 운영자가 만든 링크 코드 맵으로 **같은 검색 결과 페이지**의 일반 링크를 바꾼다. 맵에 없으면 일반 링크. 라벨·순서·크기·스타일은 일반 링크와 동일. 서버 리다이렉트·메일 제휴 링크 0. 운영 도메인 등록 전·개발 빌드는 꺼짐.
- [ ] 고지: 제휴 링크가 있는 화면에만 공급자 권장 문구 원문(쿠팡 "이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.")을 (A) 검색 블록 안 상인 버튼 바로 위 (B) 레이어·페이지 본문 첫 요소에, 본문과 다른 색으로 둔다. 접기·더보기·툴팁·별도 페이지 금지. 제휴 링크에 `rel="sponsored"`.
- [ ] 불변식 3: 수수료·제휴 여부는 노출·순서(규격→검수→선호)·추천 자격에 영향 0. QA: 제휴 on/off 같은 시드 빌드(기준 = 검색 블록 전부 펼침 상태)에서 상인 링크·고지·제휴 데이터를 지운 뒤 HTML·ws-data 바이트 동일, 페이지별 상품 순서 동일.
- [ ] 클릭 시 `external_product_clicked{animalTypeId, supplyItemId, merchant}`.

### US-013 병원 찾기
- [ ] **S15 개정(2026-12-11, 현행):** 진입 화면은 지역 텍스트(시·군·구) 입력 → 「병원 찾기」「소동물 샵 찾기」 2링크(네이버 지도 웹 검색, 새 창). 입력값은 화면 안에서만 쓰고 저장하지 않는다(불변식 8). 병원 판단·진료 가능 여부 문구 0(불변식 5). 네이버 지역검색 프록시 도입은 승인됨(키는 Kenny 몫, 키 없으면 이 딥링크로 폴백, 입력 위치 서버 로그 마스킹). 현재 `/vet`·홈 B 는 시드 병원(ws-data vets) 목록을 표시하지 않으므로 아래 옛 AC 는 「시드 병원 목록을 유지할 때」에만 적용한다(조건부).
- [ ] (옛 AC·조건부: 시드 병원 목록 유지 시) 진입: 홈 병원 섹션 또는 헤더 메뉴 「병원」. 지역 선택은 **지역 링크 목록**(예: 「서울 마포구」 같은 지역 한 문자열 링크 + 「전체」, `/vet/{지역}`로 이동 — 시/도·시/군/구 선택 상자 없음: 선택 상자는 WCAG 3.2.2·JS 없는 환경·크롤러 문제가 있고 지역 데이터가 「서울 마포구」 한 문자열이다). 위치 권한은 **선택**(거리 정렬용, 좌표 저장 0).
- [ ] (옛 AC·조건부: 시드 병원 목록 유지 시) 필터: 진료 동물(햄스터·기니피그·저빌·앵무 … `VetClinic.animals`), 야간, 응급.
- [ ] (옛 AC·조건부: 시드 병원 목록 유지 시) ≤1023 목록·지도 탭 전환(기본 목록, 탭 「목록」「지도」); ≥1024 목록 | 지도 나란히 동시 표시(NaverMapShell). 지도 키가 없거나 SDK가 준비되지 않으면 목록만. 카드: 이름·진료 동물·야간/응급·`전화`·`길찾기`(네이버 지도 앱/웹 딥링크).
- [ ] (옛 AC·조건부: 시드 병원 목록 유지 시) `status=VERIFIED`만 기본 노출. `REPORTED`(제보)는 "제보됨·확인 전" 배지로 구분 노출, `BLINDED` 비노출.
- [ ] (옛 AC·조건부: 시드 병원 목록 유지 시) 제보 폼: 병원명·주소·진료 동물·연락처. 저장 시 `REPORTED`. 신고→블라인드는 기존 governance 재사용. 확인(VERIFIED)되지 않은 사용자 제보는 접수 후 180일이 지나면 삭제하고, 개인정보 처리방침 보존 기간 표에 같은 기간을 적는다.
- [ ] (옛 AC·조건부: 시드 병원 목록 유지 시) 빈 상태: "이 지역엔 아직 확인된 병원이 없어요 — 제보하기 / 인접 지역 보기".
- [ ] 이벤트 `vet_clicked{clinicId, action: 'call'|'route'|'detail'}`.

### US-014 병원 데이터 시드
- [ ] 서울·경기 우선, 운영자 확인 전화 후 `VERIFIED`. `source(SEED|USER_REPORT)`, `verifiedAt`.
- [ ] 진료 동물은 병원 확인 기준으로만 기록(추정 금지).

### US-015 반응 신호(정보)
- [ ] 용품 상세·가이드·구성안에 `👍 도움됐어요` `⚠ 다시 확인해 주세요` 2버튼. 댓글·피드·팔로우 없음.
- [ ] 익명: `anonKey = sha256(salt_daily + ip + ua)` 서버 계산 + localStorage 토글 상태. 동일 키·대상 1회, `POST /api/reactions` 분당 20회 IP 제한.
- [ ] 집계 캐시(`helpfulCount`, `recheckCount`, 향후 `likeCount`)는 표시·운영 큐용. **검수 상태·노출 정렬·규격 판정에 영향 0**(테스트로 잠금).
- [ ] "정확도 %" 등 신뢰 수치화 표현 금지.
- [ ] 이벤트 `reaction_helpful / reaction_recheck{targetType, targetId}`.

### US-016 상품 좋아요 · 추천 이유
- [ ] `ReactionSignal.kind=LIKE, targetType=PRODUCT` 활성. 상품 카드·L7에 ♥ 토글(익명, localStorage+anonKey). 반응 수는 **≥10일 때만 숫자 표시**, 미만은 아이콘만("♥ 0" 노출 금지).
- [ ] **불변식 반복: `likeCount`는 어떤 Phase에서도 추천 순위·적합성 판정을 바꾸지 않는다.** 노출 순서는 항상 규격 통과 → 검수 → 선호(표시 보조).
- [ ] **추천 이유는 자동 조립만** — `CuratedProduct` 노출 시 "왜 추천"은 `resolvedRequirement.why` + `specCheck` 판정 이유 + `CompatibilityRule` 판정 메시지에서 생성한다. 상품별 자유 문구 필드(`recommendationCopy` 류)는 만들지 않는다. 스키마 예약: `CuratedProduct.eligibility{ meetsMinSpec, checkedRules[], reasons[] }`.

---

### US-022 CuratedProduct 카드·상세 및 별도 몰 상품 피드 (Phase 0 = 발견, 판매 아님)
As 사용자, I want 기준에 맞는 실제 준비물을 보고 싶다, so that 무엇을 찾아야 할지 감이 온다.
- [ ] CuratedProduct 카드: 이미지(1:1) · 상품명 1줄 · 규격 한 줄(`30cm · 무소음`) · `○ 기준 충족` 배지(항상) · ♥. 가격·판매처·"구매/최저가/베스트" 없음.
- [ ] L7 상세: 이미지 · 상품명 · 용품 종류 · 규격 · **WithSmall 추천 이유**(`eligibility.reasons[]`에서 자동 조립: 규격 충족·프로필 일치·내 케이지 호환) · 검수일 · ♥ · [이 조건으로 찾기](검색 딥링크, US-012 — 검색 블록은 처음부터 펼쳐 둠).
- [ ] CuratedProduct 노출 조건: `meetsMinSpec=true` AND `status=ACTIVE` AND `specVerifiedAt` 존재. 미충족 상품은 어떤 레일에도 나오지 않는다(불변식 3, compliance 테스트).
- [ ] 레일 "기준에 맞는 준비물"은 검수 기준 정렬. "많이 선택한 준비물"(♥ 기준)은 ♥ 데이터가 임계치를 넘은 항목이 5개 이상일 때만 별도 레일로 생성, 같은 레일에 섞지 않는다.
- [ ] 이벤트 `product_viewed{productId, supplyItemId}`, `reaction_like{productId}`.
- [ ] 몰 상품 피드의 기본 꺼짐·빌드/런타임 조건·Kenny 켜기 승인은 §1.1을 따른다. 행 자체는 운영자 검수 완료나 CuratedProduct가 아니며, 연결된 AnimalType·SupplyRequirement·SupplyItem·CareProfile은 모두 VERIFIED·유효해야 한다. 피드 체인의 유효성은 빌드 기준일의 검수 유효기간 검사(`server/src/engine/exposure.ts`의 `freshAt`·`okMeta`·`strictChainOk`, 검수일부터 0~180일 포함)로 판단한다. GENERAL_INFO 체인 상품은 피드에도 노출하지 않는다(362 D-7 폐기). SupplyItem.category가 FOOD·HEALTH인 품목은 제외한다.
- [ ] 최소 규격 규칙이 있으면 제목의 허용 목록으로 규칙·조건이 참조하는 모든 키를 범위 안 값으로 확인하고 MIN 판정 OK인 행만 「표기 규격 통과」로 표시한다. 알 수 없는 낱말·옵션·비교/범위 표현 등으로 판정할 수 없는 행은 버리며 제목을 고쳐 살리지 않는다. 최소 규격 규칙 0개인 품목만 L4의 「△ 규격 확인 필요」를 허용한다. 두 배지 모두 운영자 검수·실측·「○ 기준 충족」을 뜻하지 않는다.
- [ ] 홈은 운영자 상품 레일 뒤 「몰에 올라온 상품」 별도 레일에 「표기 규격 통과」만 품목당 최대 1장(△ 제외), L4는 운영자 상품 뒤 「몰 검색 결과」 블록에 최대 6행이다. 행 정렬은 규격 판정 → 공급자 고정순 → 공급자 rank이며 가격·수수료는 정렬 인자가 아니다. 피드에는 ○·♥·L7 상품 상세가 없고 몰 버튼은 「쿠팡에서 보기」다. "구매/최저가/베스트" 금지는 유지한다.
- [ ] 레일 머리/블록 안에 제휴 고지 1회와 행별 「제휴 링크」를 두고, 링크가 보이는 화면의 푸터 고지 F를 유지한다. 몰 링크는 새 탭·`rel="sponsored nofollow noopener noreferrer"`, 외부 이미지는 허용 호스트 핫링크·`referrerpolicy="no-referrer"`다. 알리 행은 고지 문안 미확정으로 현재 렌더 단계에서 빌드 오류가 난다.
- [ ] 만료 기준은 `generatedAt`과 모든 입력 행의 `fetchedAt` 중 가장 이른 시각이다. 72시간 초과 시 가격·확인일 줄을 제거하고, 168시간 초과 시 피드 전체를 제거한다. 표시할 행이 없으면 제목·고지·여백을 포함한 빈 블록도 그리지 않는다. `full` 단계의 가격이 있는 행에는 가격·가장 오래된 입력 `fetchedAt`의 Asia/Seoul 확인일을 표시한다. 홈 가격 안내 「몰 가격은 확인한 날 기준이에요. 몰에서 달라질 수 있어요.」는 카드가 존재하는 `full` 단계에 표시한다(개별 카드의 가격 유무와 무관). 빌드가 정적 HTML/JSON을 만들고, 서버는 요청 시 manifest·시각으로 만료 상태를 선택하며 외부 상품 API를 호출하지 않는다.

### US-023 큐레이션 입력·이미지 규칙 (운영)
- [ ] 시드 `curated-products.json`: `id, supplyItemId, careProfileIds[], title, imageAsset, specValues(JSON, specSchema 키), meetsMinSpec(빌드 시 specCheck로 재계산·불일치면 validate 실패), specVerifiedBy/At, status, imageLicense(OWN_PHOTO|SELLER_PERMISSION|AFFILIATE_API|NONE)`.
- [ ] `imageLicense=NONE`이면 이미지 대신 용품 아이콘 타일 렌더. 외부 페이지 이미지 자동 수집 0(불변식 1).
- [ ] Phase 0 목표: 골든햄스터 REQUIRED 5항목 × 2 = **10개**, 저빌 재사용 확인.
- [ ] 상품별 자유 설명 필드 없음(추천 이유는 자동 조립).

## 11. EPIC-10 SEO · 프리렌더

### US-017 프리렌더 페이지
- [ ] 대상: `/`, `/{group}`, `/{group}/{type}`, `/{group}/{type}/check/{item}`, `/supplies/{item}`, `/supplies/{item}/{type}`, `/vet`, `/vet/{region}`.
- [ ] 빌드 타임 정적 HTML + 하이드레이션(Vite + Express 유지, 프레임워크 이전 없음). `ACTIVE` 타입·`VERIFIED` 콘텐츠만 생성.
- [ ] 페이지별 `title`·`description`·`canonical`·OG·구조화 데이터(Article/FAQ 또는 Product 아님 — `HowTo`/`ItemList`), `sitemap.xml`·`robots.txt` 자동 생성.
- [ ] JS 비활성 상태에서 핵심 본문(타입명·필수 항목·규격 문장·병원 리스트)이 HTML에 존재. 잘못된 slug 404.
- [ ] 모바일·데스크톱 LCP ≤ 2.5s(로컬 Lighthouse 기준), 이미지 lazy. 프리렌더 HTML은 폭과 무관하게 하나(반응형 CSS 포함).
- [ ] 데스크톱(≥1024)에서 `/{group}/{type}/supplies/{item}` 및 `/check/{item}` 직접 진입 시 허브 + 우측 패널로 렌더되고 정적 본문에 항목 내용이 포함된다.

### US-018 이벤트 수집
- [ ] `POST /api/events` 배치, 필드: `name, ts, animalTypeId?, props(JSON ≤ 1KB), sessionKey(랜덤·localStorage)`. IP·UA 원문 저장 0, 개인식별 목적 0.
- [ ] Phase 0 이벤트 목록(§4~10): `species_selected, unknown_species_clicked, setup_started, item_checked, item_unchecked, setup_100_reached, bundle_viewed, spec_checker_used, compatibility_checked, external_product_clicked, vet_clicked, reaction_helpful, reaction_recheck`.
- [ ] 운영자 조회 `GET /api/admin/metrics`(role=운영자): Setup Completion Rate, Supply Action Rate, TTFUA 중앙값.

---

## 12. EPIC-11 콘텐츠 운영 · 검수

### US-019 시드 파일 구조와 입력 경로
Phase 0에 어드민 UI는 없다. 콘텐츠는 레포의 시드 JSON을 PR로 편집한다.
- [ ] `server/seed/`: `animal-types.json`, `taxa.json`, `care-profiles.json`, `supply-items.json`, `supply-requirements.json`, `compatibility-rules.json`, `setup-bundles.json`, `vet-clinics.json`. 스키마는 부록 A·B, `npm run seed:validate`로 검증(CI 게이트).
- [ ] 모든 콘텐츠 레코드에 `source[](url, title, accessedAt)`, `reviewerType`, `verifiedBy`, `verifiedAt`, `reviewStatus` 필수. 누락 시 validate 실패.
- [ ] `contentKind`별 최소 `reviewerType`(v0.2.3 §7.3)을 validate가 강제: SPEC/CARE ≥ EXPERIENCED_KEEPER, FOOD/HEALTH ≥ VET_PUBLISHED_SOURCE + 출처 2.
- [ ] `AI_DRAFT`는 `reviewStatus=VERIFIED`와 공존 불가(validate 실패).
- [ ] 콘텐츠 린트: 금지 표현("괜찮다", "안전하다", "최저가", "판매순", "정확도", "전문가 N명") 포함 시 실패.

### US-020 검수 워크플로
- [ ] `DRAFT → NEEDS_REVIEW → VERIFIED`. 검수 콘텐츠는 VERIFIED만 노출·프리렌더하며, 별도 표시 예외는 제품기획 §2·§7.3을 따른다. 몰 상품 피드 행 자체는 운영자 검수·VERIFIED 승격 대상이 아니고, 연결 체인 전부 VERIFIED·유효 조건과 GENERAL_INFO 체인 상품 노출 0은 US-022 그대로다. `AI_DRAFT`→VERIFIED는 금지한다.
- [ ] 피드 체인의 유효성은 빌드 기준일의 검수 유효기간 검사(`server/src/engine/exposure.ts`의 `freshAt`·`okMeta`·`strictChainOk`, 검수일부터 0~180일 포함)로 판단한다. 상태 자동 강등·큐 처리는 별도 정책이며 구현 여부는 미확인이다. 기존 「180일 뒤 리포트만·노출 유지」 서술과 제품기획 §7.3의 「6개월 뒤 자동 강등」 서술은 충돌하며, 어느 쪽도 이 개정에서 현행 동작으로 확정하지 않는다.
- [ ] 운영자 큐 정책(구현 여부 미확인): 정렬 신호 `recheckCount / views` 상위, `helpfulCount / views` 하위. `GET /api/admin/review-queue`.

---

## 13. EPIC-12 기반 · 품질 게이트 · 완료 조건

### US-021 코드 복구 (v0.2.3 §7.4)
- [ ] 미커밋 상태 `wip/withsmall-v01` 브랜치로 보존.
- [ ] Outget 모듈(agent·request·board/discount·listings·bounty·groupslot·shopping·payment) + v0.1 adoption/application 삭제, `repos.ts`·`app.ts` 정리, `tsc` 통과.
- [ ] Prisma 마이그레이션 초기화, v0.2.3 §5 스키마 적용.
- [ ] `compliance-scan.mjs` 규칙 교체: 외부 상품 API fetch는 빌드·서버·클라이언트에서 0(기존 개발 도구 등 파일별 허용 목록 유지; 현재 피드 예외는 준비된 공식 API 피드 파일의 검증·정적 표시만. 운영자 생성 스크립트의 실호출·자동 갱신은 별도 승인이 필요하며 이 개정이 승인하지 않음; US-012·US-022 참조) · 결제 코드·Prisma 가격 필드 0(피드 파일 및 피드 전용 정적 표시 데이터의 가격만 예외) · 실시간 좌표 저장 0 · 검수 콘텐츠는 VERIFIED만 렌더(제품기획 §2·§7.3 별도 표시 예외 참조; GENERAL_INFO 체인 상품은 피드에서도 0) · ReactionSignal(helpful/recheck/like)이 정렬/판정 코드 경로에서 참조되지 않음 · `SupplyItem`에 priority/minSpec 필드 없음.
- [ ] 순수 함수 3종은 `server/src/engine/`에 모아 클라이언트가 같은 소스를 import: `resolveRequirement`, `specCheck`(+호환), `buildSearchKeyword`. 각각 단위 테스트 필수.
- [ ] CLAUDE.md 불변식을 v0.2.3 §2로 교체.
- [ ] Phase 0 동안 운영자 경로(`/auth/login`·`/auth/refresh`·`/auth/me`·`/admin`·`/admin/*`)는 리버스 프록시(Caddy)에서 외부 404. 이메일 저장 경로(US-025)는 유지. 운영자 조회 API(US-018·US-020)를 만들면 같은 규칙을 따른다.

### Phase 0 완료 조건
**데이터**: 골든햄스터·저빌 `ACTIVE`(SupplyItem ≥ 15, 요구사항 전부 VERIFIED, 구성안 3안, CompatibilityRule ≥ 3) · **CuratedProduct ≥ 10(골든 REQUIRED 항목당 2, 이미지 사용권 확인)** · 나머지 타입은 `PLANNED` 이상 · 병원 VERIFIED ≥ 30(서울·경기).
**기능**: US-001~US-026 수용 기준 전부.
**품질**: `tsc`·lint·build 통과 · `spec-check`·`compatibility`·seed validate·콘텐츠 린트 테스트 통과 · 프리렌더 검증(JS-off 본문 존재) · compliance-scan 0 위반 · 반응형 스모크(360 · 768 · 1024 · 1440 네 폭에서 QA 시나리오 A·D·E, 가로 스크롤 0) · 모바일 PWA 오프라인 셸.
**모델 검증**: 저빌 추가에 SupplyItem 신규 작성 0건 — 프로필 연결 + override만으로 붙었는지 기록. 아니면 v0.2.4를 연다.
**검색어 검증**: 골든햄스터 REQUIRED 항목의 생성 검색어 스냅샷이 규격 조건을 포함(US-012).
**QA 스모크 시나리오(필수)**: A 처음 완주 · B 보유품 제외 · C 규격 미달(25cm) · D 내 케이지 호환 2단 판정 · E 병원 전화 · F JS-off 정적 본문 · **G 외부 검색 후 복귀 시 상태 복원** · H "사막다람쥐" → 저빌 후보.

### 개발 순서
코드 복구 → 스키마·시드 로더 → `spec-check`(+호환) 순수 함수·테스트 → 골든햄스터 시드 완주 → US-001~007·009~011 화면 → 프리렌더 → 병원 → 반응 신호·이벤트 → 저빌 재사용 검증 → 통합 QA.

---

## 14. 변경 규칙
- 이 PRD의 범위 변경은 v0.2.3 §9 트리거 충족 시에만, 그리고 게이트 "기존 AnimalType/CareProfile + SupplyRequirement/SupplyItem + Checklist 데이터로 해결되는가?"를 통과할 때만.
- 개발 중 제안("AI 추천", "상품 자동 비교", "중고 같이", "예산 입력", "소셜 로그인·프로필") → 백로그. 답변 문구 고정: "Phase 0 범위 밖, §9 트리거 참조".

---

## 부록 A. specSchema / minSpec / CompatibilityRule JSON 규격

```jsonc
// SupplyItem.specSchema — 규격 확인기 폼 정의
{ "fields": [
  { "key": "diameterCm", "label": "지름(cm)", "type": "number", "min": 5, "max": 60 },
  { "key": "silent", "label": "무소음(베어링)", "type": "boolean" }
]}
// 케이지: type(enum: LIVING_BOX|WIRE|ACRYLIC|OTHER), floorWcm, floorDcm, heightCm

// SupplyRequirement.minSpec / recommendedSpec — 규칙 배열(AND). op: gte|lte|eq|in|not_in
{ "rules": [ { "key": "diameterCm", "op": "gte", "value": 28, "reason": "골든햄스터 성체 척추 보호 기준" } ] }

// CompatibilityRule.expr — 두 항목 값 참조. a=대상 용품 입력, b=userContext 항목
{ "a": "wheel", "b": "cage", "rules": [
  { "expr": "a.diameterCm + 4 <= b.heightCm", "onFail": "BELOW_MIN", "message": "쳇바퀴가 케이지 높이보다 큽니다" },
  { "expr": "b.type in ['LIVING_BOX','ACRYLIC'] ? a.mount != 'HANG' : true", "onFail": "CHECK", "message": "리빙박스엔 걸이형 급수기 거치가 어렵습니다" }
]}
```
`expr`는 화이트리스트 연산자만 허용하는 미니 파서로 평가(eval 금지). 판정 우선: BELOW_MIN > CHECK > BELOW_RECOMMENDED > OK.

## 부록 B. 시드 레코드 공통 필드
```jsonc
{ "id": "...", "reviewStatus": "VERIFIED", "reviewerType": "EXPERIENCED_KEEPER", "verifiedBy": "handle",
  "verifiedAt": "2026-10-05", "source": [ { "url": "...", "title": "...", "accessedAt": "2026-10-01" } ],
  "contentKind": "SPEC" }
```

### B-1. SupplyRequirement 이유 한 줄
```jsonc
// SupplyRequirement 선택 필드(D9 ②). 미작성이면 키 자체를 두지 않는다(null 금지 — 서명 해시 안정).
{ "why": "바닥을 넓게 쓰는 동물이에요. …", "whyShort": "…(6~30자, 한 문장)" }
```
- 형식(seed:validate W01, ERROR): grapheme 6~30자(K2) · 정확히 한 문장 · 개행·앞뒤 공백 없음.
- 사실 가드(W02, ERROR): 같은 행 `why`·`caution`·`notNowReason`(override 는 resolve 후 값)에 없는 숫자·단위를 새로 쓰지 않는다. 단위 없는 숫자도 금지.
- 중복(W03, WARN): `whyShort` = why 첫 문장이면 키를 빼도 된다는 안내.
- 의료 인접(W04, ERROR): `contentKind` FOOD·HEALTH 행은 첫 라운드 whyShort 제외(K3). 해제는 Kenny 결정 뒤 상수 1곳.
- 린트: 금지어(L01)·어간(L02)·자리표시자(L04)·단위 없는 숫자(L03)를 why 와 같이 적용.
- 검수: 별도 상태 칸 없이 같은 행의 부록 B 메타를 따른다(contentKind별 최소 등급 그대로, `AI_DRAFT`는 VERIFIED 불가 — V01). `whyShort`는 서명 사실 필드(fact-fields.json)라 서명 뒤 고치면 G05로 재서명.
- 문장 출처(K1): whyShort가 같은 행 why·notNowReason의 부분 문자열이 아니면 서명 시 행별 확인(ROW_CHECKED) 필수, 일괄 승인이면 V10.
- 소유 금지(S08): SupplyItem 에 `whyShort` 키가 있으면 ERROR.

## 변경 이력
| 날짜 | 변경 |
|---|---|
| 2026-12-11 | Kenny 지시: AI 생성 표기 제거 — 홈 사진 「생성 이미지 · 임시」 화면 표기 요구 삭제(버전 불변). 사용권 기록·실상품 자리 금지 유지 |
| 2026-12-14 | **전체 상품 목록(Kenny 16:0x·총괄 16:1x 승인):** 몰 상품 피드 행의 「최대 6행·판정 OK 만」은 추천 영역·세트·홈 레일에만 적용하고, 항목 전체 상품 목록은 판정 무관 전부 표시(충족>일부>미확인>미달, 미달은 「이 동물엔 작아요」, 연락처·URL 든 행 제외). 제품기획 §2 불변식 3·7 |
| 2026-11-30 | **v1.4.3 / 408-B 문서 개정안** — §1·US-012·US-020·US-021·US-022: CuratedProduct/검색 딥링크와 별도 몰 상품 피드 분리, VERIFIED 체인·제목 판정·최대 6행·만료·제휴 고지·기본 꺼짐 및 빌드/런타임 조건. 398·399·408-A 코드 반영. 불변식 1·3·7 변경분은 승인 대기이며 문구 승인·첫 ON 승인은 별도. 보완: 준비된 피드 파일 검증·정적 표시 한정, 검수 유효기간·미확정 정책 및 홈 가격 안내 조건 구분 |
| 2026-12-11 | **세트 중심 재편·K5~K9 문서 개정(버전 불변)** — US-003 섹션 순서·링크(세트 카드 맨 위, 몰·참고 글 추가, 9섹션), US-005 표현 금지(「구매」 해제·『추천 세트』), US-026 섹션 수, US-013 S15 개정(지도 검색 딥링크·프록시 승인). Kenny 승인 2026-12-11 09:5x |
| 2026-11-15 | **v1.4.2** — D9 ② 이유 한 줄 `whyShort`: US-005 소유·결합 규칙·화면 폴백 1줄, 부록 B-1(형식 W01·숫자 W02·중복 W03·FOOD/HEALTH 제외 W04·린트·서명 사실 필드·문장 출처 ROW_CHECKED). Kenny K2·K3·K5·K6(2026-11-14), 문서 개정 승인 2026-11-15 |
| 2026-11-14 | **v1.4.1** — 총괄 승인 부수정(문서만): US-013 지역 선택을 선택 상자 서술에서 지역 링크 목록으로 정정·목록|지도 폭 ≥1024(≤1023 탭), US-025 버튼 「저장 링크 받기」·입력 라벨·재전송 문구를 현 코드 원문으로·헤더 점 위치(칩 안 이름 뒤), US-005 NOT_NOW 항상 펼침, US-003 시각 비중에서 마스코트 제외, US-026 홈 A 설명 섹션·L5 후기 구현 완료 반영 |
| 2026-11-14 | **v1.4** — UX v2.4·디자인-브리프 v2.4 연동(Kenny 승인): 판정 글리프 `○ 기준 충족`(✓→○)·`△`·`✕`·`—`·`?`, 「나중에」 글리프 폐기, 레이어 모달 600/720(드로어 폐기)·DS v2.0, 선택 홈 컨텍스트 헤더+7섹션·연결 서술(US-003), 미선택 홈 히어로+시작 카드(후기·소개·기능 칩 폐기), Testimonial 홈 사다리·마퀴 삭제→L5 결과 아래 1건(미구현), 마스코트 동물 선택·빈 상태·완료에만, D14 홈 사진 생성 이미지 임시, 하단 탭 폐기(병원 진입=헤더 메뉴) |
| 2026-11-02 | **v1.3.2** — US-012: 검색 딥링크를 공급자 공식 제휴 링크(현재 쿠팡, 운영자 수동 링크)로 바꾸는 범위·고지(A 검색 블록 안·B 본문 첫 요소)·불변식 3 on/off 바이트 시험, 검색 블록 전부 펼침(L5 펼침 버튼·L7 펼침 제거, 제휴 무관). §1 범위·제외를 「상품 단위 제휴」로 좁힘. US-022 L7 정합. US-013 제보 보존 180일. US-021 Phase 0 운영자 경로 외부 404(Kenny 결정 2026-10-27·2026-11-02) |
| 2026-10-02 | **v1.3.1** — US-001/US-003 미선택 홈·동물 전환 문구를 US-026·구현(URL 이동)에 맞춤(Kenny 결정) · US-015 띄어쓰기 |
| 2026-09-30 | **v1.3** — UX v2.3 연동: 콜드스타트 쇼케이스 → 검증 후기(Testimonial 모델·사다리·수집 경로), 저장 유도 2곳, L3 전 숫자 비노출, 레이어 URL history 확장 |
| 2026-09-30 | **v1.2.1** — UX v2.2 연동: US-026을 미선택 5섹션/선택 5섹션으로 정정 |
| 2026-09-30 | **v1.2** — UX v2.1 연동: 콜드스타트 홈 쇼케이스·서비스 설명(US-026), 이메일 링크 저장(US-025, 비밀번호·소셜 없음), 실사 이미지 원칙. 범위 표의 '계정 없음'을 '이메일 저장만'으로 완화 |
| 2026-09-30 | **v1.1** — UX v2.0 연동: US-003을 발견형 홈으로 교체, 체크리스트를 레이어로(US-005), 레이어 라우팅 US-024, CuratedProduct 발견 편입(US-022·023: 카드·상세·노출 조건·시드·이미지 사용권), ♥ 활성(US-016, 임계치 10), 완료 조건에 큐레이션 10개. 가격·판매처·제휴는 Phase 1 유지 |
| 2026-09-30 | v1.0.3 — 반응형 3단을 공통 AC로(360~1440 · 같은 URL·마크업 · 폭별 전용 기능 없음), 데스크톱 패널 직접 진입 프리렌더 AC, 병원 ≥768 동시 표시, 네 폭 반응형 스모크. 시각 기준을 WithSmall DS v1.1(흰 바탕·단일 테마)로, Outget 토큰 사용 금지 |
| 2026-09-30 | v1.0.2 — UX v1.0.1 연동: 완료 출처 `readySource`(OWNED/PURCHASED/UNKNOWN), 외부 복귀 상태 복원 AC, 규격 확인 2단 판정 반환 구조, QA 스모크 시나리오 A~H 명시 |
| 2026-09-30 | v1.0.1 — 해석 잠금 7건: AnimalType 숫자→명시 목록, 최종 요구사항 계산 순서(SupplyItem→CareProfile→AnimalType override), priority/spec는 SupplyRequirement 소유, Phase 0 구성안=운영자 정적 정의, 준비율=REQUIRED만·△ 미포함, 추천 이유 자동 조립 스키마 예약(상품별 자유 문구 금지)·likeCount 순위 불변식 반복, `buildSearchKeyword` 순수 함수+스냅샷 QA. 케이지 컨텍스트 공통화는 메모 |
| 2026-09-30 | v1.0 — Phase 0 PRD 확정. 입력: 제품기획 v0.2.3 + 외부 초안. 초안 대비 수정: URL 체계 `/{group}/{type}`, 용품으로 찾기·"잘 모르겠어요"·시드 입력 경로·병원 지역/권한/빈 상태 스토리 추가, specSchema/CompatibilityRule JSON 규격 확정, 완료 조건을 "골든+저빌 완주"로, 이벤트·compliance 규칙을 수용 기준화 |
