create table public.mtt_members(
 uid uuid primary key references auth.users on delete cascade,
 org uuid not null, role text not null check(role in ('owner','admin','sales','tech','finance','editor','auditor','client','manager','billing')),
 active boolean not null default true, syncro_id bigint, updated timestamptz not null default now());
create table public.mtt_records(
 id uuid primary key default gen_random_uuid(), kind text not null, fingerprint text, org uuid, uid uuid,
 data jsonb not null, created timestamptz not null default now(),updated timestamptz not null default now());
create index on public.mtt_records(fingerprint,created desc);
create index on public.mtt_records(kind,org,created desc);
create table public.mtt_products(sku text primary key,data jsonb not null);
create table public.mtt_orders(
 id uuid primary key default gen_random_uuid(),uid uuid not null,org uuid not null,
 items jsonb not null, subtotal integer not null check(subtotal>0),status text not null default 'pending',
 stripe_id text unique,total integer,created timestamptz default now());
create table public.mtt_audit(id bigint generated always as identity primary key,actor uuid,event text,subject text,created timestamptz default now());
create table public.mtt_limits(bucket text primary key, hits integer default 1, created timestamptz default now());
create function public.mtt_hit(k text) returns integer language plpgsql set search_path='' as $$
declare n integer;
begin
 delete from public.mtt_limits where created<now()-interval '1 day';
 insert into public.mtt_limits(bucket) values(k) on conflict(bucket) do update set hits=public.mtt_limits.hits+1 returning hits into n;
 return n;
end; $$;
create function public.mtt_session(u uuid,s uuid) returns boolean language sql security definer set search_path='' as $$
 select exists(select 1 from auth.sessions where user_id=u and id=s and aal='aal2' and (not_after is null or not_after>now()) and created_at>now()-interval '8 hours')
 and exists(select 1 from public.mtt_members m join auth.sessions a on a.user_id=m.uid where m.uid=u and m.active and a.id=s and a.created_at >= m.updated)
 and exists(select 1 from auth.mfa_factors where user_id=u and status='verified' and factor_type='totp')
$$;
revoke all on function public.mtt_hit(text), public.mtt_session(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mtt_hit(text), public.mtt_session(uuid,uuid) to service_role;
do $$ declare t text;
begin
 foreach t in array array['mtt_members','mtt_records','mtt_orders','mtt_products','mtt_limits','mtt_audit'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('create policy gateway_only on public.%I as restrictive for all to anon,authenticated using (false) with check (false)',t);
 execute format('revoke all on public.%I from service_role',t);
 execute format('grant select,insert,update on public.%I to service_role',t);
 end loop;
end $$;
grant delete on public.mtt_limits to service_role;
revoke update,delete,truncate on public.mtt_audit from service_role;
create function public.mtt_log() returns trigger language plpgsql set search_path='' as $$
begin
 insert into public.mtt_audit(event,subject) values(tg_table_name||'.'||tg_op,coalesce(to_jsonb(new)->>'id',to_jsonb(new)->>'sku',to_jsonb(new)->>'uid'));
 return new;
end $$;
revoke execute on function public.mtt_log() from public, anon, authenticated;
create trigger mtt_record_change after insert or update on public.mtt_records for each row execute function public.mtt_log();
create trigger mtt_member_change after insert or update on public.mtt_members for each row execute function public.mtt_log();
create trigger mtt_order_change after insert or update on public.mtt_orders for each row execute function public.mtt_log();
create trigger mtt_catalog_change after insert or update on public.mtt_products for each row execute function public.mtt_log();
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('mtt-docs','mtt-docs',false,5242880,array['application/pdf']);

create index mtt_limit_age on public.mtt_limits(created);
create index mtt_orders_by_org on public.mtt_orders(org,uid,created desc);
create policy restrict_mtt_docs on storage.objects as restrictive for all to anon,authenticated using(bucket_id <> 'mtt-docs') with check(bucket_id <> 'mtt-docs');
