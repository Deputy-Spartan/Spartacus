-- CreateTable
CREATE TABLE "CommandUse" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "command" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "CommandUse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CommandUse_guildId_day_command_userId_key" ON "CommandUse"("guildId", "day", "command", "userId");

-- CreateIndex
CREATE INDEX "CommandUse_guildId_day_idx" ON "CommandUse"("guildId", "day");