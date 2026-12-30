CREATE TABLE "SessionSettlement" (
    "userId" UUID NOT NULL,
    "optionId" UUID NOT NULL,
    "paid" BOOLEAN NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    CONSTRAINT "SessionSettlement_pkey" PRIMARY KEY ("userId", "optionId"),
    CONSTRAINT "SessionSettlement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SessionSettlement_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "PollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SessionSettlement_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "SessionSettlement_optionId_idx" ON "SessionSettlement"("optionId");
