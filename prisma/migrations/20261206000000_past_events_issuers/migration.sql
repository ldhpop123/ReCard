-- CreateEnum
CREATE TYPE "PayoutMethod" AS ENUM ('BILL', 'ACCOUNT', 'POINT');

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "cardKey" TEXT,
ADD COLUMN     "month" TEXT,
ADD COLUMN     "payoutMethod" "PayoutMethod",
ADD COLUMN     "primaryCashback" INTEGER;

-- CreateTable
CREATE TABLE "Issuer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "corpIdx" INTEGER NOT NULL,
    "logoPath" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "hasLive" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Issuer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Issuer_name_key" ON "Issuer"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Issuer_corpIdx_key" ON "Issuer"("corpIdx");

-- CreateIndex
CREATE INDEX "Event_cardKey_month_idx" ON "Event"("cardKey", "month");

