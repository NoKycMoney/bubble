ALTER TABLE public.crypto_alert_settings
  ADD COLUMN IF NOT EXISTS rank_from integer NOT NULL DEFAULT 1;

ALTER TABLE public.crypto_liquidation_settings
  ADD COLUMN IF NOT EXISTS rank_from integer NOT NULL DEFAULT 1;

-- Preserve the previous price-signal rank pages when converting them to explicit bounds.
UPDATE public.crypto_alert_settings
SET
  rank_from = CASE
    WHEN rank_limit IN (100, 2000) THEN 1
    WHEN rank_limit = 200 THEN 101
    WHEN rank_limit = 300 THEN 201
    WHEN rank_limit = 400 THEN 301
    WHEN rank_limit IN (500, 1000) THEN 401
    ELSE GREATEST(1, rank_from)
  END,
  rank_limit = CASE WHEN rank_limit = 500 THEN 1000 ELSE rank_limit END;
