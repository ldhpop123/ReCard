-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "conditionText" TEXT,
ADD COLUMN     "payoutText" TEXT,
ADD COLUMN     "promoText" TEXT,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

