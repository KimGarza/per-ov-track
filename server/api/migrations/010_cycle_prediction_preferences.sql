ALTER TABLE cycle_profiles
  ADD COLUMN ovulation_day SMALLINT CHECK(ovulation_day BETWEEN 1 AND 45 AND ovulation_day <= cycle_length_days),
  ADD COLUMN prediction_start DATE,
  ADD COLUMN use_custom_lengths BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN predictions_enabled BOOLEAN;
