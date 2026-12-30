-- Run once in the verified MTT project SQL editor AFTER the invited person
-- confirms their identity and completes MFA. Verify the UUID in Auth first.
do $$
declare
 target uuid := 'REPLACE-WITH-VERIFIED-AUTH-UUID';
 company uuid;
begin
 lock table public.mtt_members in share row exclusive mode;
 if exists(select from public.mtt_members where role='owner' or uid=target)
 then raise exception 'Existing owner or membership. Stop for review.'; end if;
 select id into strict company from public.mtt_companies where name='More Than Technology LLC';
 if not exists (
  select from auth.users u join auth.mfa_factors f on f.user_id=u.id
  where u.id=target and lower(u.email)='info@morethantechnologyllc.com'
  and u.invited_at is not null and u.email_confirmed_at is not null
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
  and f.factor_type='totp' and f.status='verified'
 ) then raise exception 'Invited, confirmed, MFA-enrolled owner required'; end if;
 insert into public.mtt_members(uid,org,role) values(target,company,'owner');
end $$;
