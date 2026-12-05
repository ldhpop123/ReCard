-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "benefitChangedAt" TIMESTAMP(3),
ADD COLUMN     "prevBenefitAmount" INTEGER;

-- CreateTable
CREATE TABLE "EventBenefitChange" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "fromAmount" INTEGER,
    "toAmount" INTEGER,
    "fromText" TEXT,
    "toText" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventBenefitChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EventBenefitChange_eventId_changedAt_idx" ON "EventBenefitChange"("eventId", "changedAt");

-- AddForeignKey
ALTER TABLE "EventBenefitChange" ADD CONSTRAINT "EventBenefitChange_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

