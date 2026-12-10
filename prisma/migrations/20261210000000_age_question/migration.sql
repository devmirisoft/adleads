-- The bot asks for the lead's age right after their name (step 2). Later steps move down one, and
-- leads part-way through the script move with them, so nobody jumps to a different question.
-- Two passes because "step" is unique: shifting in place would collide.
UPDATE "questions" SET "step" = -("step" + 1) WHERE "step" >= 2;
UPDATE "questions" SET "step" = -"step" WHERE "step" < 0;
UPDATE "leads" SET "current_step" = "current_step" + 1 WHERE "current_step" >= 2;

INSERT INTO "questions" ("id", "step", "key", "prompt", "input_type", "options_source", "updated_at")
VALUES (gen_random_uuid(), 2, 'age', 'How old are you?', 'TEXT', 'STATIC', now());

-- The seed stored the old letters-and-spaces rule here, which would override the new default in
-- code (it also allows ' - . in names). Nothing else sets this column.
UPDATE "questions" SET "validation_regex" = NULL WHERE "key" = 'name';
