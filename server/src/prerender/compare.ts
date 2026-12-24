// #50 /compare 대상 — 순수. 검수 완료(VERIFIED) 동물 × 검수 완료 사육 프로필만. GENERAL_INFO(일반 참고 정보)·DRAFT 는 넣지 않는다.
//   m.types 는 이미 노출 판정(유효기간 포함)을 지난 것이라 여기서는 등급만 좁힌다. 순서 = 시드 순서(순위 없음).
import type { CareProfileRec } from '../engine/index.js';
import type { SiteModel, TypeModel } from './project.js';

export const COMPARE_PATH = '/compare';

export function verifiedProfile(m: Pick<SiteModel, 'cat'>, t: TypeModel): CareProfileRec | null {
  const p = t.rec.careProfileId ? m.cat.careProfiles.get(t.rec.careProfileId) : undefined;
  return t.rec.reviewStatus === 'VERIFIED' && p?.reviewStatus === 'VERIFIED' ? p : null;
}

export function comparableTypes(m: Pick<SiteModel, 'cat' | 'types'>): TypeModel[] {
  return m.types.filter((t) => verifiedProfile(m, t) !== null);
}
