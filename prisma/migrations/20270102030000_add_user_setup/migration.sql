-- AlterTable
ALTER TABLE "users" ADD COLUMN "setup_completed" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN "setup_focus" TEXT;
ALTER TABLE "users" ALTER COLUMN "setup_completed" SET DEFAULT false;