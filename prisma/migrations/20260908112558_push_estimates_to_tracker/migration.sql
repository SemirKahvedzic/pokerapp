-- AlterTable
ALTER TABLE "planning_sessions" ADD COLUMN     "pushEstimates" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "stories" ADD COLUMN     "integrationId" TEXT;

-- CreateIndex
CREATE INDEX "stories_integrationId_idx" ON "stories"("integrationId");

-- AddForeignKey
ALTER TABLE "stories" ADD CONSTRAINT "stories_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "integrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
