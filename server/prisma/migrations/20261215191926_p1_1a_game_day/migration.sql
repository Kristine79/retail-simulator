-- AlterTable
ALTER TABLE "Game" ADD COLUMN     "currentDay" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Operation" ADD COLUMN     "gameDay" INTEGER;

-- CreateIndex
CREATE INDEX "Operation_gameId_gameDay_idx" ON "Operation"("gameId", "gameDay");
