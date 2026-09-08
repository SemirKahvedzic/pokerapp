-- CreateEnum
CREATE TYPE "SessionView" AS ENUM ('STANDARD', 'TABLE');

-- AlterTable
ALTER TABLE "planning_sessions" ADD COLUMN     "view" "SessionView" NOT NULL DEFAULT 'STANDARD';
