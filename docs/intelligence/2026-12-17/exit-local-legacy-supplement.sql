-- Local Phase 0 evidence only. Apply via exit-local-export.py inside a new synthetic database.

SET LOCAL search_path = public, pg_catalog;

-- FridgeChannelStudio/supabase/migrations/018_legal_document.sql  sha256 1f235ce88e5aa6fceb6f37b1d6c114446273a82ac6219e38d39216ff39afcfaa
CREATE POLICY "legal_document anon read"
  ON public.legal_document
  FOR SELECT
  TO anon
  USING (true);

-- FridgeChannelStudio/supabase/migrations/003_add_magnet_pricing_config.sql  sha256 59381e2be5c4c3c566a4af89be302c75625665272485391ef7755f0bae479186
CREATE POLICY "magnet_pricing_plan_read"
  ON public.magnet_pricing_plan
  FOR SELECT
  TO authenticated
  USING (true);

-- FridgeChannelStudio/doc/sql/migrations/002_create_shipping_address_table.sql  sha256 2906927483635de38353fe03699b28a21c4e382f0132740bd529d0d565e26e13
CREATE OR REPLACE FUNCTION update_shipping_address_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- FridgeChannelStudio/doc/sql/migrations/002_create_shipping_address_table.sql  sha256 2906927483635de38353fe03699b28a21c4e382f0132740bd529d0d565e26e13
CREATE TRIGGER trigger_update_shipping_address_updated_at
  BEFORE UPDATE ON shipping_address
  FOR EACH ROW
  EXECUTE FUNCTION update_shipping_address_updated_at();

-- FridgeChannelStudio/doc/sql/migrations/002_create_shipping_address_table.sql  sha256 2906927483635de38353fe03699b28a21c4e382f0132740bd529d0d565e26e13
CREATE OR REPLACE FUNCTION ensure_single_default_address()
RETURNS TRIGGER AS $$
BEGIN
  -- If setting this address as default, unset all other defaults for this customer
  IF NEW.is_default = true THEN
    UPDATE shipping_address 
    SET is_default = false 
    WHERE customer_id = NEW.customer_id 
      AND id != NEW.id 
      AND is_default = true;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- FridgeChannelStudio/doc/sql/migrations/002_create_shipping_address_table.sql  sha256 2906927483635de38353fe03699b28a21c4e382f0132740bd529d0d565e26e13
CREATE TRIGGER trigger_ensure_single_default_address
  BEFORE INSERT OR UPDATE ON shipping_address
  FOR EACH ROW
  EXECUTE FUNCTION ensure_single_default_address();

-- fc-platform/supabase/migrations/0001_init.sql  sha256 b98a5e7fdfd498dd3a4cef11138dcc943351a604992bb617b68934ef3e8aef62
create type provider_type    as enum ('realtime_shopify','code_pool');

-- fc-platform/supabase/migrations/0001_init.sql  sha256 b98a5e7fdfd498dd3a4cef11138dcc943351a604992bb617b68934ef3e8aef62
create table campaign (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references customer(id) on delete cascade,
  campaign_key text not null,
  name text not null,
  status text not null default 'draft',            -- draft|active|paused|ended
  provider_type provider_type not null default 'realtime_shopify',
  cycle_timing_mode text not null default 'rolling_per_user',
  cycle_min_days int not null default 3,
  cycle_max_days int not null default 14,
  allowed_coupon_types text[] not null default '{percentage,fixed_amount,free_shipping}',
  anonymous_default_coupon_type text,
  coupon_ladder_json jsonb not null,
  point_economy_json jsonb not null,
  daily_point_cap int,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (customer_id, campaign_key)
);

-- fc-platform/supabase/migrations/0007_rls_policies.sql  sha256 c24f03826dd54baf042c4c047d26eb96557f0d52f77591a0dfcc2f02fd7ca4b4
alter table campaign enable row level security;

-- fc-platform/supabase/migrations/0007_rls_policies.sql  sha256 c24f03826dd54baf042c4c047d26eb96557f0d52f77591a0dfcc2f02fd7ca4b4
create policy campaign_public_read on campaign
  for select to anon, authenticated using (status = 'active');

-- Local dependency for the historical column default. Original sequence settings are unverified.

CREATE SEQUENCE public.user_id_seq1;

-- FridgeChannelStudio/doc/sql/DDL.sql  sha256 81ca016ed937e97d10f22456b456df748c67c1474a3390aa36a74e4d90347af2
CREATE TABLE public.user (
  id bigint NOT NULL DEFAULT nextval('user_id_seq1'::regclass),
  session_id character varying UNIQUE,
  magnet_config_id bigint,
  device_info text,
  ip_address character varying,
  user_agent text,
  first_access_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
  last_access_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
  access_count integer DEFAULT 1,
  created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
  -- The recorded current customer PK already owns user_pkey. Only the lab name differs.
  CONSTRAINT h02t_legacy_user_pk PRIMARY KEY (id),
  CONSTRAINT fk_user_magnet_config FOREIGN KEY (magnet_config_id) REFERENCES public.magnet_config(id)
);

-- Child constraint and delete action from the audited HOMMIO target catalog.

ALTER TABLE public.event_log ADD CONSTRAINT event_log_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaign(id);

-- Child constraint and delete action from the audited HOMMIO target catalog.

ALTER TABLE public.user_action_log ADD CONSTRAINT fk_user_action_log_user FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE SET NULL;

-- Child constraint and delete action from the audited HOMMIO target catalog.

ALTER TABLE public.user_chat_log ADD CONSTRAINT user_chat_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user"(id);
