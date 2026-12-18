-- The course is asked on trial day 7 now, and there's no confirm step: the lead taps Morning or Evening.
-- Apply only with the code that reads it: older code would show the batch question as a list without its course.
UPDATE "questions" SET "is_active" = false WHERE "key" IN ('course', 'confirm');
UPDATE "questions" SET "prompt" = 'Which time suits you better? All times are in IST.', "input_type" = 'BUTTONS' WHERE "key" = 'batch';
