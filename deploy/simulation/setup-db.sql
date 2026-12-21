\set ON_ERROR_STOP on
-- A fresh standalone simulation instance only. The REST port stays on the internal network.
do $$ begin if current_database()<>'hommio_simulation' then raise exception 'Dedicated database required';end if;end $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role sim_rest login noinherit password :'rest_password';
grant service_role to sim_rest;
