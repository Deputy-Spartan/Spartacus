-- CreateTable
CREATE TABLE "ToolSetting" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ToolSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ToolSetting_guildId_key_key" ON "ToolSetting"("guildId", "key");

-- CreateIndex
CREATE INDEX "ToolSetting_key_idx" ON "ToolSetting"("key");