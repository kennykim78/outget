-- 01 plan D1·D3(세트 홈 S3): 세트 고르기 표 SetPick 신설 + CuratedProduct.offers(운영자 직접 입력 판매처 링크 JSON) 추가.
--   추가형만: 새 표 1개 + NOT NULL DEFAULT '[]' 열 1개. 기존 행·표 변경 0, 데이터 갱신 0. 마이그레이션 이력 초기화 없음.
--   되돌리기: 코드 revert + DROP TABLE "SetPick"; ALTER TABLE "CuratedProduct" DROP COLUMN "offers";(SQLite 3.35+) 를 새 마이그레이션으로.
-- CreateTable
CREATE TABLE "SetPick" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bundleId" TEXT NOT NULL,
    "supplyItemId" TEXT NOT NULL,
    "refKind" TEXT NOT NULL,
    "curatedProductId" TEXT,
    "feedProvider" TEXT,
    "feedProductId" TEXT,
    "qty" INTEGER NOT NULL DEFAULT 1,
    "reason" TEXT NOT NULL,
    "pickedBy" TEXT NOT NULL,
    "pickedAt" TEXT NOT NULL,
    CONSTRAINT "SetPick_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "SetupBundle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SetPick_supplyItemId_fkey" FOREIGN KEY ("supplyItemId") REFERENCES "SupplyItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "SetPick_bundleId_supplyItemId_key" ON "SetPick"("bundleId", "supplyItemId");

-- AlterTable
ALTER TABLE "CuratedProduct" ADD COLUMN "offers" TEXT NOT NULL DEFAULT '[]';
