-- Keep in the Know: global on/off + per-user campaign acknowledgements

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS keep_in_the_know_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS keep_in_the_know_campaign_id TEXT NOT NULL DEFAULT 'schedule-views-v1';

CREATE TABLE IF NOT EXISTS public.keep_in_the_know_acks (
  user_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  email TEXT,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, campaign_id)
);

CREATE INDEX IF NOT EXISTS keep_in_the_know_acks_campaign_idx
  ON public.keep_in_the_know_acks (campaign_id);
