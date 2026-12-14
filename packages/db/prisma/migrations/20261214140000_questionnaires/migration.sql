CREATE TABLE "Questionnaire" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "intro" TEXT NOT NULL DEFAULT '',
    "questions" JSONB NOT NULL DEFAULT '[]',
    "button" TEXT NOT NULL DEFAULT 'Answer',
    "color" TEXT NOT NULL DEFAULT '#4a95ff',
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "publicMessageId" TEXT,
    "staffChannelId" TEXT,
    "staffMessageId" TEXT,
    "show" TEXT NOT NULL DEFAULT 'everyone',
    "oneEach" BOOLEAN NOT NULL DEFAULT true,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "names" BOOLEAN NOT NULL DEFAULT true,
    "showCount" BOOLEAN NOT NULL DEFAULT true,
    "dmCopy" BOOLEAN NOT NULL DEFAULT false,
    "live" BOOLEAN NOT NULL DEFAULT true,
    "open" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Questionnaire_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QuestionnaireAnswer" (
    "id" TEXT NOT NULL,
    "questionnaireId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "texts" JSONB NOT NULL DEFAULT '[]',
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuestionnaireAnswer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Questionnaire_guildId_createdAt_idx" ON "Questionnaire"("guildId", "createdAt");
CREATE INDEX "QuestionnaireAnswer_questionnaireId_createdAt_idx" ON "QuestionnaireAnswer"("questionnaireId", "createdAt");
CREATE INDEX "QuestionnaireAnswer_questionnaireId_userId_idx" ON "QuestionnaireAnswer"("questionnaireId", "userId");

ALTER TABLE "QuestionnaireAnswer" ADD CONSTRAINT "QuestionnaireAnswer_questionnaireId_fkey" FOREIGN KEY ("questionnaireId") REFERENCES "Questionnaire"("id") ON DELETE CASCADE ON UPDATE CASCADE;
