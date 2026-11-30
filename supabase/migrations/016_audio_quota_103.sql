-- Celeste 1.0.3: daily voice quota for the long texts.
--
-- Worst voice day: scene 1,500 + 6 visions 11,100 + 6 affirmations 1,500 +
-- daily session 900 + alarm 280 = 15,280 characters, above the 320 units
-- (12,800 characters) set by migration 010. Audio goes to 480 units per person
-- (19,200 characters) and 960 per actor.
--
-- The per-person total in celeste_generation_policy (480 / 960 since 010) is
-- checked after the per-operation quota, so a full day would stop there
-- first: 19 images x 8 = 152 visual units + 480 audio + 104 headroom for
-- scene, suite, dream and translation = 736 per person; 1,472 per actor
-- (two people on one connection). Constraints: per_user 1..1000 (004),
-- actor 20..2000 (010). global_daily_units stays as administered.
--
-- greatest() keeps any limit already raised by hand; rerunning never lowers.

update public.celeste_generation_operation_policy
set user_daily_units = greatest(user_daily_units, 480),
    actor_daily_units = greatest(actor_daily_units, 960),
    updated_at = now()
where operation = 'audio';

update public.celeste_generation_policy
set per_user_daily_units = greatest(per_user_daily_units, 736),
    actor_daily_units = greatest(actor_daily_units, 1472),
    updated_at = now()
where singleton = true;
