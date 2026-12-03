CREATE SEQUENCE subscription_verification_order AS BIGINT;
ALTER TABLE subscription_access ADD COLUMN verification_order BIGINT NOT NULL DEFAULT 0;
