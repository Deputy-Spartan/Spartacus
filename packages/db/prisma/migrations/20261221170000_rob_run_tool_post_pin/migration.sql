-- ROB RUN Tool update post: pin newest + remember last post
ALTER TABLE "CcSetting" ADD COLUMN "announcePin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CcSetting" ADD COLUMN "lastPostId" TEXT;
