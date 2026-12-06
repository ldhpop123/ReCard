-- CreateTable
CREATE TABLE "CardInfo" (
    "cardKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "annualFee" INTEGER,
    "annualFeeText" TEXT,
    "prevMonthSpend" INTEGER,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardInfo_pkey" PRIMARY KEY ("cardKey")
);

