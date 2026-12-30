CREATE TYPE "PresenceScanStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "PresenceScan" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "optionId" UUID NOT NULL,
    "status" "PresenceScanStatus" NOT NULL DEFAULT 'PENDING',
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedById" UUID,
    CONSTRAINT "PresenceScan_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PresenceScan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PresenceScan_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "PollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PresenceScan_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PresenceScan_userId_optionId_key" ON "PresenceScan"("userId", "optionId");
CREATE INDEX "PresenceScan_status_scannedAt_idx" ON "PresenceScan"("status", "scannedAt");

CREATE TABLE "PresenceSetting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "opensMinutesBefore" INTEGER NOT NULL DEFAULT 30,
    CONSTRAINT "PresenceSetting_pkey" PRIMARY KEY ("id")
);
