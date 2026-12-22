-- Members' roles, so the leave log knows them after a restart
CREATE TABLE "SavedMember" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nick" TEXT,
    "roleIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "joinedAt" TIMESTAMP(3),
    "leftAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedMember_pkey" PRIMARY KEY ("guildId","userId")
);