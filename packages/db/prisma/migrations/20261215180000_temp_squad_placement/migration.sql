-- Where new squad channels sit in their category.
ALTER TABLE "TempChannelLobby" ADD COLUMN "squadPlacement" TEXT NOT NULL DEFAULT 'UNDER_LOBBY';
ALTER TABLE "TempChannelLobby" ADD COLUMN "placeAfterChannelId" TEXT;
