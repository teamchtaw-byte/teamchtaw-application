ALTER TABLE "PollVoteOption" ADD COLUMN "addedByScan" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Payment" ADD COLUMN "optionId" UUID;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "PollOption"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Payment_optionId_idx" ON "Payment"("optionId");
