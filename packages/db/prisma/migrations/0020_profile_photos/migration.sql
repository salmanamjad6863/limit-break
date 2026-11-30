-- Community profile photos (moderated before they are shown).
ALTER TABLE "PublicProfile" ADD COLUMN "photoKey" TEXT;
ALTER TABLE "PublicProfile" ADD COLUMN "photoStatus" TEXT;
