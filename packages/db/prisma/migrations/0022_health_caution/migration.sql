-- Onboarding safety check: a "yes" to any health question keeps workouts on Light intensity by default.
ALTER TABLE "Profile" ADD COLUMN "healthCaution" BOOLEAN NOT NULL DEFAULT false;
