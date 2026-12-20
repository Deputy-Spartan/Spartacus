CREATE TABLE "CcItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "sell" INTEGER NOT NULL DEFAULT 0,
    "cat" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "rarity" INTEGER NOT NULL DEFAULT 0,
    "hash" TEXT NOT NULL,
    "png" TEXT NOT NULL,
    "by" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CcItem_pkey" PRIMARY KEY ("id")
);
