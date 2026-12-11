-- Standalone staging example. Apply only after review against current ASCANALYST tenancy schema.
-- No canonical case or financial table writes. Register only authorized users via DBA.
create schema if not exists sis_staging;
revoke all on schema sis_staging from public, anon, authenticated;
create table if not exists sis_staging.connectors (
 connector_id uuid primary key, facility_id uuid not null, facility_display_name text not null,
 user_id uuid not null references auth.users(id), enabled boolean not null default false
);
create table if not exists sis_staging.batches (
 facility_id uuid not null, connector_id uuid not null references sis_staging.connectors(connector_id),
 batch_id uuid not null, sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
 payload jsonb not null, received_at timestamptz not null default now(),
 primary key(facility_id, batch_id)
);
alter table sis_staging.connectors enable row level security;
alter table sis_staging.batches enable row level security;
create or replace function public.ingest_sis_staging(p_payload jsonb, p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, sis_staging as $$
declare c sis_staging.connectors%rowtype; old_hash text; b uuid; h text;
begin
 if p_user_id is null then raise exception 'not authorized'; end if;
 if p_payload->>'schema_version' is distinct from '6.0-batch' or p_payload->>'status' is distinct from 'PARTIAL_UNCERTIFIED' then raise exception 'invalid batch'; end if;
 if octet_length(p_payload::text)>5000000 then raise exception 'batch too large'; end if;
 select * into c from sis_staging.connectors where connector_id=(p_payload->>'connector_id')::uuid and enabled and user_id=p_user_id for share;
 if not found or c.facility_display_name is distinct from p_payload->>'facility_display_name' or c.facility_id::text is distinct from p_payload->>'facility_id' then raise exception 'not authorized'; end if;
 b=(p_payload->>'batch_id')::uuid; h=p_payload->>'sha256';
 insert into sis_staging.batches(facility_id,connector_id,batch_id,sha256,payload) values(c.facility_id,c.connector_id,b,h,p_payload) on conflict do nothing;
 select sha256 into old_hash from sis_staging.batches where facility_id=c.facility_id and batch_id=b and connector_id=c.connector_id;
 if old_hash is distinct from h then raise exception 'idempotency conflict'; end if;
 return jsonb_build_object('batch_id',b,'sha256',h,'status','PARTIAL_UNCERTIFIED','facility_id',c.facility_id);
end $$;
revoke all on function public.ingest_sis_staging(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.ingest_sis_staging(jsonb, uuid) to service_role;
