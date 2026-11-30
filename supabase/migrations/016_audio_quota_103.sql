-- Celeste 1.0.3: daily voice quota for the long texts.
--
-- Worst day: scene 1,500 + 6 visions 11,100 + 6 affirmations 1,500 + daily
-- session 900 + alarm 280 = 15,280 characters, above the 320 units (12,800
-- characters) set by migration 010. Audio goes to 480 units per person
-- (19,200 characters) and 960 per actor. Only the 'audio' row changes;
-- rerunning it sets the same values.

update public.celeste_generation_operation_policy
set user_daily_units = 480,
    actor_daily_units = 960,
    updated_at = now()
where operation = 'audio';
