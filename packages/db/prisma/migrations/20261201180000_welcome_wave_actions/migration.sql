-- AlterTable
ALTER TABLE "WelcomeConfig" ADD COLUMN     "wavePost" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waveCount" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waveDm" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waveReact" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "WelcomeWave" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WelcomeWave_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WelcomeWave_messageId_userId_key" ON "WelcomeWave"("messageId", "userId");

-- CreateIndex
CREATE INDEX "WelcomeWave_createdAt_idx" ON "WelcomeWave"("createdAt");
