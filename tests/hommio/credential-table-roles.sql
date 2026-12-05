-- This assertion reads role metadata only. Run on the existing schema after the permission migration.
do $$
declare
  relation regclass;
  role_name text;
  field_name text;
begin
  foreach relation in array array[
    'public.fc_user_identity'::regclass, to_regclass('public.graph_apps'),
    'public.customer_shopify_config'::regclass, 'public.customer_klaviyo_config'::regclass,
    'public.hommio_integration'::regclass, 'public.hommio_brand_setting'::regclass
  ] loop
    if relation is null then continue; end if;
    foreach role_name in array array['anon','authenticated'] loop
      if has_table_privilege(role_name,relation,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
         or has_any_column_privilege(role_name,relation,'SELECT,INSERT,UPDATE,REFERENCES') then
        raise exception 'Client table privileges remain for % on %',role_name,relation;
      end if;
    end loop;
    if not (select relrowsecurity from pg_class where oid=relation) then
      raise exception 'Row security is missing on %',relation;
    end if;
    foreach field_name in array array['SELECT','INSERT','UPDATE'] loop
      if not has_table_privilege('service_role',relation,field_name) then
        raise exception 'Missing service privilege % on %',field_name,relation;
      end if;
    end loop;
  end loop;
end; $$;
