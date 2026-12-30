create table public.mtt_companies (
 id uuid primary key default gen_random_uuid(), name text not null check (length(name) between 1 and 150),
 created timestamptz not null default now()
);
alter table public.mtt_companies enable row level security;
revoke all on public.mtt_companies from public,anon,authenticated,service_role;
grant select,insert on public.mtt_companies to service_role;
create policy gateway_only on public.mtt_companies as restrictive for all to anon,authenticated using(false) with check(false);
create trigger mtt_company_change after insert on public.mtt_companies for each row execute function public.mtt_log();
alter table public.mtt_members add constraint mtt_company foreign key (org) references public.mtt_companies(id);
alter table public.mtt_records add constraint mtt_record_company foreign key (org) references public.mtt_companies(id);
alter table public.mtt_orders add constraint mtt_order_company foreign key (org) references public.mtt_companies(id);
alter table public.mtt_orders add constraint mtt_order_state check(status in ('pending','paid','fulfilled','expired','refunded'));
create index mtt_member_org on public.mtt_members(org);
insert into public.mtt_companies(name) values ('More Than Technology LLC');
create function public.mtt_intake(k text,payload jsonb,fp text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare rec public.mtt_records;
begin
 perform pg_advisory_xact_lock(hashtextextended(fp,1));
 select * into rec from public.mtt_records where fingerprint=fp and created>now()-interval '10 minutes' limit 1;
 if found then return jsonb_build_object('id',rec.id,'duplicate',true);end if;
 insert into public.mtt_records(kind,data,fingerprint) values(k,payload,fp) returning * into rec;
 return to_jsonb(rec);
end $$;
revoke all on function public.mtt_intake(text,jsonb,text) from public,anon,authenticated;
grant execute on function public.mtt_intake(text,jsonb,text) to service_role;
create function public.mtt_summary(member_uid uuid,kinds text[]) returns table(module text, total bigint, open_count bigint) language sql security invoker set search_path='' as $$
 with m as (select * from public.mtt_members where uid=member_uid and active)
 select r.kind,count(*),count(*) filter(where r.data->>'status' in ('New','In progress','Waiting'))
 from public.mtt_records r cross join m where r.kind=any(kinds)
 and (m.role not in ('client','manager','billing') or (r.org=m.org and (m.role<>'client' or r.uid=m.uid))) group by r.kind
 union all
 select 'Orders',count(*),count(*) filter(where o.status in ('pending','paid')) from public.mtt_orders o cross join m
 where 'Orders'=any(kinds) and (m.role not in ('client','manager','billing') or (o.org=m.org and (m.role<>'client' or o.uid=m.uid)))
$$;
revoke all on function public.mtt_summary(uuid,text[]) from public,anon,authenticated;
grant execute on function public.mtt_summary(uuid,text[]) to service_role;
revoke all on function public.mtt_log() from public,anon,authenticated;
