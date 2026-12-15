# WithSmall (위드스몰) — 소동물·앵무새 사육 준비·구매·관리 오케스트레이션

**승인 상태:** 기존 승인 기준 유지. 2026-12-11 세트 중심 재편·K5~K9 개정분(불변식 1·3·5·7 문구)은 Kenny 승인(12/11 09:5x). 408-B 불변식 1·3·7 변경분은 승인 대기안이다. 문구 승인과 첫 ON 승인은 별개다. 2026-12-14 불변식 3·7 「전체 상품 목록」 개정은 승인(Kenny 16:0x·총괄 16:1x)이며, 알리 피드 ON 은 내부 시험 환경만 승인이다.

작은 반려동물(골든햄스터부터)을 처음 준비할 때 **무엇이 필요하고 무엇은 지금 필요 없는지를 종별 기준으로 먼저 결정해 주고**, 규격을 숫자로 판정하고, 기준에 맞는 준비물과 진료 병원까지 한곳에서 잇는 서비스. 정보 사이트도 쇼핑몰도 분양 플랫폼도 아니다 — **"겉은 서비스, 속은 도구."** Outget(지도 기반 아울렛 구매대행 보드)에서 피벗했다. Outget 문서는 `docs/legacy/outget/`.

**권위 문서(기존 승인 기준 유지·이 순서로 우선, 아래 버전의 408-B 변경분은 승인 대기):**
1. `docs/WithSmall-제품기획-v0.2.md` **v0.2.8** — 정의·불변식·데이터 모델·아키텍처·복구 순서 §7.4·백로그 §9
2. `docs/planning-artifacts/PRD.md` **v1.4.3** — US-001~026 수용 기준, 부록 A(specSchema/minSpec/CompatibilityRule JSON), 부록 B(시드 공통 필드)
3. `docs/planning-artifacts/UX-기획.md` **v2.4.4** — 상단 내비 + 상하 흐름 + 가로 레일 + 레이어(L1~L8), 반응형 3단, 홈 2종(미선택 4섹션 / 선택 컨텍스트 헤더+5섹션)
4. `docs/planning-artifacts/디자인-브리프.md` v2.4.3 + `docs/design/`(디자인 시스템 토큰·마스코트·캔버스 보드 HTML) — 시각 규칙의 원본
5. `docs/planning-artifacts/골든햄스터-콘텐츠-시드-v1.0.md` + `seed-draft/*.json` — 첫 동물 시드(DRAFT)
6. `docs/planning-artifacts/이미지-소싱.md` · `베타-후기-수집.md` — 운영 절차

**Stack(유지, 프레임워크 이전 없음):** npm workspaces 모노레포 — `client`(Vite+React+TS PWA) · `server`(Express ESM, TS) · **SQLite+Prisma**(M2 Postgres) · 동일 오리진 단일 컨테이너 · **빌드 타임 프리렌더**(`scripts/prerender.mjs`, 시드 → 정적 HTML + 하이드레이션) · 네이버 지도 JS v3(병원 페이지만) · Vitest(server+client) · GitHub Actions + `scripts/compliance-scan.mjs`. Phase 0에 **AI 코드 0줄**(AI는 운영자의 초안 도구일 뿐, 시스템엔 `reviewerType=AI_DRAFT` 라벨만 남는다).

## 구조적 불변식 (매 변경에서 지킨다 — 제품기획 §2)

1. **상품·외부 사이트 크롤링 금지.** 가격·규격·이미지의 자동 수집은 금지한다. 현재 예외는 약관으로 허용된 표시 필드만 담아 이미 준비된 공식 API 피드 파일(`server/product-feed/*.json`)의 검증·정적 표시(허용 호스트 이미지 핫링크 포함)에 한한다. 빌드·서버·클라이언트의 외부 상품 API 호출은 0이며 금지한다. 운영자 생성 스크립트의 실호출·자동 갱신은 별도 승인 대상이며 이 개정이 승인하지 않는다. 페이지 크롤링 금지는 유지하며, 피드 이미지는 다운로드·재호스팅하지 않는다. 링크·검색 딥링크·제휴 API는 약관 범위에서만 쓴다. 이미지는 운영자가 사용권을 확인한 것만 쓰며, CuratedProduct·시드는 `imageLicense`/`source`·`license`, 피드는 `terms.checkedAt`/`displayFields`로 근거를 기록한다. AliExpress Affiliate 공식 API transport 는 운영자 개발 스크립트 전용이며, 빌드·서버·클라이언트는 import 하지 않는다. 실호출은 시험 환경까지만 허용하고 실사용자 노출을 위한 첫 ON 은 Kenny 별도 승인(약관 checkedAt 기록 선행)이다. CuratedProduct 의 판매처·가격은 운영자가 직접 입력하고 확인일을 병기한 값만 세트 상세·구매 목록·리스트에 표시한다(자동 수집 0). 표시는 입력 확인일 병기, 합계 옆 「최종 결제액과 다를 수 있음」, 신선도 초과 시 「가격 확인 필요」를 지키며, 금지어 최저가·판매순·베스트·인기·할인은 그대로 유지한다. **네이버 지역검색 프록시 재검토(Kenny 승인 12/11):** 서버의 네이버 지역검색 프록시는 상품 API 가 아니라 병원·샵 위치 검색이다. 사용자 입력 위치를 저장하지 않고 서버 로그에 마스킹하며, 키는 서버 환경변수로만 두고(변수 이름만 문서화, 값은 Kenny 몫), 키가 없으면 기존 지도 검색 딥링크로 폴백한다. 상품·가격·이미지 수집 금지는 불변이다. **개정(Kenny 12/15, 총괄 12/15 11:2x 전달) — 규격의 출처:** 상품 규격 값을 자동으로 얻는 길은 **공식 제휴 API 의 상품 상세·속성 응답뿐**이다(운영자 개발 스크립트). 상품 상세 페이지 자동 읽기는 하지 않는다(알리 이용약관 3.2(a)). API 응답에 없는 값은 「미확인」이며 지어내지 않는다. 읽은 값은 몰 표기 값이며 실측·운영자 검수가 아니다.
2. **플랫폼은 입양자를 선별·매칭하지 않는다.** 재입양은 Phase 4+ 게시판+절차 도구까지. 동물 거래·분양·신청서 모델 없음.
3. **최소 규격 미달 제품은 돈을 받아도 추천 영역에 넣지 않는다.** `CuratedProduct.meetsMinSpec`은 빌드 시 `specCheck`로 재계산, 불일치면 validate 실패. 노출 순서 규격 → 검수 → 선호 고정. 몰 상품 피드는 최소 규격 규칙이 있으면 제목 허용 목록으로 필요한 값(조건 키 포함)을 모두 확인하고 최소 규격 판정이 OK인 행만 「표기 규격 통과」로 표시한다. 이는 실측·운영자 검수·CuratedProduct의 「○ 기준 충족」이 아니다. 불변식 7의 피드 체인 조건을 충족해도 최소 규격 규칙이 0개인 품목만 L4에서 「△ 규격 확인 필요」로 표시하며, 홈 레일에서는 제외한다. 세트 상세·구매 목록·내부 상품 리스트에도 같은 규칙이 적용된다: CURATED 는 isProductExposable ∧ 최소 규격 OK, 피드 행은 규칙 ≥1 ∧ 판정 OK 인 것만 들어가고 못 넘으면 빈자리로 두며, 세트 안에 △ 는 없다. 「추천 세트」「가성비 세트」는 서명된 구성안 등급 이름이며 규격 판정을 대신하지 않는다. **개정(Kenny 12/14 16:0x, 총괄 16:1x 승인) — 항목 「전체 상품」 목록:** 내부 상품 리스트의 몰 상품 피드 행은 그 동물·그 항목에 해당하면 판정과 관계없이 전체 상품 목록에 모두 보인다(다른 동물·무관 상품과 상품명·설명에 전화번호·메신저·URL·이메일이 든 행은 제외). 순서는 충족 > 일부 > 미확인 > 미달이고, 표기 값이 최소 규격 미달로 확실한 행은 숨기지 않고 맨 아래에 「이 동물엔 작아요」를 붙인다. 값이 없으면 「미확인」이며 지어내지 않는다. 추천 영역·세트·구매 목록·홈 레일은 종전 규칙 그대로이며 미달 행은 어떤 경우에도 들어가지 않는다. CuratedProduct 의 노출 규칙은 바뀌지 않는다. **개정(Kenny 12/15) — 피드 「미확인」 추천:** 최소 규격 규칙이 있는데 필요한 값을 읽지 못한 피드 행도 「미확인」 표시를 붙여 추천(홈 레일·세트·구매 목록의 빈자리)에 넣을 수 있다. 「표기 규격 통과」 행이 먼저이고 「미확인」은 통과로 부르지 않는다. 최소 규격 기준 수치는 그대로이며, 값이 있어 미달로 확실한 행은 어떤 추천 영역에도 들어가지 않는다. 앞 문장들의 「OK 인 것만」은 이 개정만큼 완화된다.
4. **플랫폼 자금 미보유.** 결제·에스크로·정산 코드 0.
5. **의료 판단 금지.** "병원에 문의할 상황"까지만. 콘텐츠 린트 금지어: 괜찮다·안전하다·최저가·판매순·베스트·정확도·전문가 N명·회원가입. 최저가·판매순·베스트·인기·할인 계열은 세트·구매 목록 화면에서도 그대로 금지.
6. **사육·법적 정보는 마스터 데이터가 결정.** `AnimalType(사용자 언어) → Taxon(법) → CareProfile(사육) → SupplyRequirement → SupplyItem`. 셋을 섞지 않는다. 최종값 계산은 `resolveRequirement` 한 곳(SupplyItem 기본 → SupplyRequirement → AnimalType.careOverrides).
7. **콘텐츠는 출처·검수자 유형·검수일·상태를 갖는다.** VERIFIED만 노출. contentKind별 최소 검수 등급(SPEC/CARE ≥ EXPERIENCED_KEEPER, FOOD/HEALTH ≥ VET_PUBLISHED_SOURCE + 출처 2). **`AI_DRAFT`는 어떤 경우에도 VERIFIED가 될 수 없다.** 후기(Testimonial)는 `APPROVED ∧ verifiedUsage`만, 임의·AI 작성 금지. **예외(Kenny 11/22):** 「알뜰 꾸미기 팁」(`budgetTips`, `/{group}/{type}/tips`)은 REFERENCE 행 — 인터넷 글 링크(허용 호스트 목록)·요약을 보여 주며 검수자 없이 노출하되, 참조 ≥2곳(서로 다른 도메인)·위험 태그 주의 상자(「수의사가 확인하지 않은 참고 정보」)·최소 규격 기준 병기를 지킨다. 이 예외는 `budgetTips` 에만 적용(다른 파일의 `kind` 는 ERROR)하며 `AI_DRAFT`→VERIFIED 금지는 그대로다. **예외 1-2(Kenny 승인 12/11, 단일 글 소개):** 참조가 1곳뿐인 글도 「글 1건 소개」(요약+원문 링크)로 노출할 수 있다(budgetTips 의 참조 ≥2곳 규칙에 대한 예외). 허용 호스트·위험 태그 주의 상자·최소 규격 병기는 budgetTips 와 같이 지킨다. 요약 작성 주체를 반드시 명시하고, `AI_DRAFT` 요약은 금지하며, 위험 태그 글은 제외한다. **예외 2(Kenny 11/23·11/25, GENERAL_INFO 「일반 참고 정보」):** 코드에 고정한 6종(`hamster-robo`·`gerbil-mongolian`·`budgie`·`cockatiel`·`lovebird-peach`·`sun-conure`)의 체인 메타 네 가지(AnimalType·SupplyRequirement·SupplyItem·CareProfile)에 한해 `reviewStatus=GENERAL_INFO` 행을 검수 완료 없이 노출한다. contentKind 는 SPEC/CARE/FOOD/HEALTH 만(LEGAL 제외), FOOD/HEALTH 는 교차 확인 기록(`crossCheck`)과 출처 1곳 이상(https, Kenny 11/25: 영문 수의 기관 출처 인정 — 기관 선정은 사람이 확인)이 있어야 하고, 초안 작성일(`draftedAt`)부터 180일까지만 노출한다. 일반 참고 정보 행이 보이는 종의 종 페이지에는 「일반 참고 정보」 고지를 둔다. 상품·구성안·호환 규칙·Taxon·후기의 자체 메타는 이 등급이 될 수 없고, GENERAL_INFO 체인에 연결된 상품은 노출하지 않는다. 검수자·검수일은 비워 두며 VERIFIED 승격이 아니다. `AI_DRAFT`→VERIFIED 금지는 그대로다. **예외 3(몰 상품 피드 한정):** 공식 API 피드 행은 CuratedProduct 검수 완료 상품과 별도 표시 자료로, 행 자체에 운영자 검수 메타를 붙이지 않는다. 연결된 AnimalType·SupplyRequirement·SupplyItem·CareProfile은 모두 VERIFIED·유효해야 하며, GENERAL_INFO 체인 상품은 피드에서도 노출 0이다(398 결정, 362 D-7 폐기). 피드 체인의 유효성은 빌드 기준일의 검수 유효기간 검사(`server/src/engine/exposure.ts`의 `freshAt`·`okMeta`·`strictChainOk`, 검수일부터 0~180일 포함)로 판단한다. SupplyItem.category가 FOOD·HEALTH인 품목은 제외하고, 운영자 확인 상품 영역 뒤 별도 블록에 표시하며 ○ 배지는 쓰지 않는다. 이 예외는 피드 행에만 적용하며 `AI_DRAFT`→VERIFIED 금지는 그대로다. **개정(Kenny 12/14, 총괄 16:1x 승인):** 항목의 전체 상품 목록은 최소 규격 판정과 관계없이 피드 행을 보여 준다(불변식 3 개정 문장). 체인 VERIFIED·유효, FOOD·HEALTH 제외, ○ 배지 미사용, 기본 꺼짐은 그대로다. 피드는 기본 꺼짐이며 빌드·런타임 활성화 조건(제품기획 §4.1)을 함께 충족하고 Kenny 승인 뒤에만 켠다.
8. **실시간 위치 저장 안 함.** 시군구 텍스트 + 게시글 옵션 핀. 서버의 네이버 지역검색 프록시(불변식 1 재검토 문장 참조)도 사용자 입력 위치를 저장하지 않고 서버 로그에 마스킹한다.

## 하네스: WithSmall delivery (다중 에이전트)

**목표:** Plan → implement → adversarially verify. 실제 build/test 증거 없이는 어떤 것도 "done"으로 보고하지 않는다. 위 불변식을 매 변경에서 지킨다. **Kenny의 판단이 필요한 것 외에는 오케스트레이터가 판단·디자인 조율·지시·개발까지 관할한다**(결정 권한 매트릭스는 `withsmall-build` 스킬).

**트리거:** WithSmall에서 무언가를 구현·추가·변경·수정·리팩터·시드·복구·배포하라는 요청 — 및 후속(다시/재실행/업데이트/보완) — 이면 **`withsmall-build`** 오케스트레이터 스킬을 사용하라. 단순 질문·사소한 단일 편집은 직접 응답 가능.

**팀과 모델 등급:**
| 에이전트 | 모델 | 역할 |
|---|---|---|
| (메인 스레드) 오케스트레이터 | **opus** | 판단·계획 승인·디스패치·게이트·결정 로그 |
| `architect` | **opus** | 분해·영향 범위·불변식 위험 플래그 |
| `backend-engineer` | **opus** | 서버(Prisma·시드 로더·엔진 `resolveRequirement/specCheck/buildSearchKeyword`·API·프리렌더) |
| `frontend-engineer` | **opus** | 클라이언트(홈 2종·레일·레이어 L1~L8·병원·반응형) |
| `design-liaison` | **opus** | 디자인 시스템·캔버스 → 구현 스펙 변환, 화면 검수(브리프 체크 10항목), 디자인 조율 결정 |
| `qa-verifier` | **opus** | 모든 "done" 주장을 적대적으로 재현·검증, 불변식 스캔 |
| `security-auditor` | **opus** | 컴플라이언스·시크릿·콘텐츠 노출 규칙 감사(읽기 전용) |
| `small-dev` | **sonnet** | 크지 않은 개발: 단일 파일·카피·토큰·테스트 보강·시드 JSON 편집·스크립트 |
| `content-curator` | **sonnet** | 시드 검증·콘텐츠 린트·출처 형식·검수 상태 전이(내용 창작 금지) |
| `refactorer` | **sonnet** | 동작 변경 없는 정리 |

도구 스킬(결정론·저토큰): `knockedu-qa`(게이트) · `knockedu-run` · `knockedu-test` · `knockedu-screens`(390/1280) · `knockedu-contract` · `knockedu-impact`. 폴더명은 세션 등록 호환을 위해 `knockedu-*` 유지, 내용은 WithSmall.

**기획(BMAD) / 규율(Superpowers):** 기획 산출물은 `bmad-*` → `docs/planning-artifacts/`. 브레인스토밍·TDD·검증 규율은 `superpowers:*`. 구현과 권위 있는 QA 게이트는 `withsmall-build`.

**git 규칙 (Kenny 결정 2026-10-31):** `git commit --no-verify` 금지 — pre-commit 훅(gitleaks 비밀값 스캔, `.githooks/`)을 건너뛰지 않는다. 임시 브랜치 push 불허, push 는 Kenny 승인 건만. 실제 비밀값이 나오면 키 교체만(이력 재작성·강제 push 없음), 교체 전까지 CI 빨강 유지, 위치·종류만 보고(값 금지).

**작업 공간:** `_workspace/{step}_{agent}_{artifact}.md` + `_workspace/decisions.md`(오케스트레이터 결정 로그 — Kenny가 나중에 뒤집을 수 있게 근거 포함).

**변경 이력:**
| 날짜 | 변경 내용 | 대상 | 사유 |
|------|----------|------|------|
| 2026-12-15 | **불변식 1·3 개정:** 규격 값은 공식 제휴 API 의 상품 상세·속성으로만 얻음(상세 페이지 자동 읽기 안 함), 규격 못 읽은 피드 행은 「미확인」으로 추천 허용(기준 수치 불변) | CLAUDE.md | Kenny 12/15 답, 총괄 10:3x·11:2x 전달. 알리 약관 표시 허용 확인일 전에는 피드 켜지 않음 |
| 2026-12-14 | **전체 상품 목록(불변식 3·7):** 항목 리스트에 피드 상품을 판정과 무관하게 모두 표시, 추천·세트는 OK 만, 확실한 미달은 맨 아래 「이 동물엔 작아요」 | CLAUDE.md·제품기획·PRD | Kenny 12/14 16:0x 직접 지시, 총괄 16:1x 승인. 알리 피드 운영 첫 ON 은 별도 Kenny 승인 |
| 2026-12-11 | **세트 중심 재편·K5~K9 문서 개정(불변식 1·3·5·7 문구):** 금지어에서 「구매」 삭제(최저가·판매순·베스트·인기·할인 유지), 세트·구매 목록에 규격 규칙 적용, 알리 transport dev 전용, 가격 표시(입력 확인일·「최종 결제액과 다를 수 있음」), 글 1건 소개, 네이버 지역검색 프록시 재검토 | CLAUDE.md·제품기획·PRD·UX·브리프 | Kenny 승인 2026-12-11 09:5x. 문구 승인과 첫 ON 승인(알리 실사용자 노출·프록시 키)은 별개 |
| 2026-11-30 | **408-B 문서 개정안:** 불변식 1·3·7의 몰 상품 피드 한정 문장, 권위 문서 버전 정합. 불변식 4 유지 | CLAUDE.md·제품기획·PRD·UX·브리프 | 398·399 결정 및 408-A 포함 코드 반영. 불변식 1·3·7 변경분은 승인 대기이며 문구 승인·첫 ON 승인은 별도. 보완: 준비된 피드 파일 검증·정적 표시 한정, 실호출·자동 갱신 별도 승인, 검수 유효기간·미확정 정책 구분 |
| 2026-06-07~09 | Outget 하네스 구축·재배선·Epic 1~6 구현(상세는 `docs/legacy/outget/CLAUDE-outget.md`) | 전체 | — |
| 2026-09-30 | **피벗: Outget → WithSmall.** 불변식을 제품기획 v0.2.3 §2로 교체. 기획 문서(제품기획·PRD v1.3·UX v2.3.1·브리프·시드 스펙·이미지/베타 절차) 작성, 디자인 시스템 v1.2·캔버스 v14를 `docs/design/`로 내보냄 | 문서·불변식·design | 분양 플랫폼은 법적으로 무리(동물판매업 알선·중개) → 사육 준비 오케스트레이션으로 정의 |
| 2026-09-30 | **하네스 재배선(Outget→WithSmall) + 모델 등급제.** 오케스트레이터 `withsmall-build`(결정 권한 매트릭스·라운드 R0~R6), 에이전트 6→9(`design-liaison`·`small-dev`·`content-curator` 신설), opus/sonnet 등급 지정, 도구 스킬 내용 교체, `settings.json` 기본 모델 opus | .claude/*, CLAUDE.md | Kenny 판단 외 전부 자율 진행 요구. 코드 복구(§7.4)부터 Claude Code에서 일괄 진행 |
| 2026-10-31 | **git 규칙 추가:** `--no-verify` 금지·임시 브랜치 push 불허·실제 비밀 발견 시 키 교체만 | CLAUDE.md | Kenny 결정 K-4·K-5(gitleaks 도입, ORDERS §23) |
