ALTER TABLE "Questionnaire" ADD COLUMN "pingRoleIds" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "Questionnaire" ADD COLUMN "pingAll" TEXT;
