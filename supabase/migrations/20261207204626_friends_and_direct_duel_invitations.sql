create table grid_private.friend_players (
 player uuid primary key references public.player_profiles(id) on delete cascade,
 code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),
 seen timestamptz, playing boolean not null default false
);
create table grid_private.friend_links (
 a uuid not null references grid_private.friend_players(player) on delete cascade,
 b uuid not null references grid_private.friend_players(player) on delete cascade,
 requester uuid not null, accepted boolean not null default false,
 primary key(a,b), check(a<b and requester in(a,b))
);
create index friend_links_b on grid_private.friend_links(b);
create table grid_private.friend_invites (
 id uuid primary key default gen_random_uuid(),
 a uuid not null,b uuid not null,sender uuid not null,
 expires timestamptz not null default (now()+interval '2 minutes'),
 room_code text, sender_seen boolean not null default false, recipient_seen boolean not null default false,
 unique(a,b), foreign key(a,b) references grid_private.friend_links(a,b) on delete cascade,
 check(sender in(a,b))
);
alter table grid_private.friend_players enable row level security;
alter table grid_private.friend_links enable row level security;
alter table grid_private.friend_invites enable row level security;
revoke all on grid_private.friend_players,grid_private.friend_links,grid_private.friend_invites from public,anon,authenticated;

create function grid_private.provision_friend_code() returns trigger language plpgsql security definer set search_path='' as $$
begin
 loop
  insert into grid_private.friend_players(player) values(new.id) on conflict do nothing;
  exit when exists(select from grid_private.friend_players where player=new.id);
 end loop;
 return new;
end $$;
revoke all on function grid_private.provision_friend_code() from public,anon,authenticated;
create trigger provision_friend_code after insert on public.player_profiles for each row execute function grid_private.provision_friend_code();
insert into grid_private.friend_players(player) select id from public.player_profiles;

create function grid_private.friends_state(in_game boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); mine text; people jsonb;
begin
 if me is null then raise exception 'Profile required'; end if;
 update grid_private.friend_players set seen=now(),playing=coalesce(in_game,true) where player=me returning code into strict mine;
 if in_game then return jsonb_build_object('code',mine,'people','[]'::jsonb); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'code',other.code,'nickname',p.nickname,'avatar',p.avatar,
  'online',case when l.accepted then coalesce(other.seen>now()-interval '65 seconds',false) else null end,
  'relation',case when l.accepted then 'friend' when l.requester=me then 'outgoing' else 'incoming' end,
  'invite',case when i.id is null then null else jsonb_build_object('id',i.id,'outgoing',i.sender=me,'room',i.room_code,'expires',i.expires) end)
  order by lower(p.nickname),other.code),'[]'::jsonb) into people
 from grid_private.friend_links l
 join grid_private.friend_players other on other.player=case when l.a=me then l.b else l.a end
 join public.player_profiles p on p.id=other.player
 left join grid_private.friend_invites i on (i.a,i.b)=(l.a,l.b) and i.expires>now() and
 (i.room_code is null or (case when i.sender=me then not i.sender_seen else not i.recipient_seen end and
 exists(select from grid_private.duel_rooms r where r.code=i.room_code and r.expires_at>now() and me in(r.host,r.guest))))
 where me in(l.a,l.b);
 return jsonb_build_object('code',mine,'people',people);
end $$;

create function grid_private.friend_action(op text,friend_code text,invite_id uuid) returns text language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); peer uuid; lo uuid; hi uuid; link grid_private.friend_links; invitation grid_private.friend_invites; room text;
begin
 if me is null or not exists(select from grid_private.friend_players where player=me) then raise exception 'Profile required'; end if;
 select player into peer from grid_private.friend_players where code=upper(replace(trim(friend_code),'-',''));
 if peer is null or peer=me then return 'Check the friend code.'; end if;
 lo:=least(peer,me); hi:=greatest(peer,me);
 -- Serialize changes touching either player in stable order, including simultaneous accepts.
 perform player from grid_private.friend_players where player in(lo,hi) order by player for update;
 select * into link from grid_private.friend_links where (a,b)=(lo,hi);
 if op='request' then
  if link.a is null then insert into grid_private.friend_links(a,b,requester) values(lo,hi,me); return 'Request sent.'; end if;
  if link.accepted then return 'Already friends.'; end if;
  return 'A friend request already exists.';
 end if;
 if link.a is null then return 'Request unavailable.'; end if;
 if not link.accepted then
  if op='accept' and link.requester=peer then update grid_private.friend_links set accepted=true where (a,b)=(lo,hi); return 'Friend added.'; end if;
  if (op='decline' and link.requester=peer) or (op='cancel' and link.requester=me) then delete from grid_private.friend_links where (a,b)=(lo,hi); return 'Request cleared.'; end if;
  return 'Accepted friendship required.';
 end if;
 if op='remove' then delete from grid_private.friend_links where (a,b)=(lo,hi); return 'Friend removed.'; end if;
 select * into invitation from grid_private.friend_invites where (a,b)=(lo,hi) and expires>now();
 if op='ack' and invitation.id=invite_id and invitation.room_code is not null then
  update grid_private.friend_invites set sender_seen=sender_seen or sender=me,recipient_seen=recipient_seen or sender<>me where id=invite_id;
  return 'Lobby opened.';
 end if;
 if op='dismiss' and invitation.id=invite_id and invitation.room_code is null then
  delete from grid_private.friend_invites where id=invite_id; return 'Invitation cleared.';
 end if;
 if op is null or op not in('challenge','join') then return 'Invitation unavailable.'; end if;
 if op='join' and (invitation.id is distinct from invite_id or invite_id is null or invitation.sender<>peer) then return 'Invitation expired or unavailable.'; end if;
 if op='join' and invitation.room_code is not null then return 'Lobby ready.'; end if;
 if exists(select from grid_private.friend_players where player in(lo,hi) and playing and seen>now()-interval '65 seconds')
 or exists(select from grid_private.duel_rooms where expires_at>now() and (host in(lo,hi) or guest in(lo,hi))) then return 'A player is already in a game or lobby.'; end if;
 if op='challenge' then
  if invitation.id is not null and invitation.room_code is null then return 'Invitation already pending.'; end if;
  insert into grid_private.friend_invites(a,b,sender) values(lo,hi,me)
   on conflict(a,b) do update set id=excluded.id,sender=me,expires=excluded.expires,room_code=null,sender_seen=false,recipient_seen=false;
  return 'Duel invitation sent.';
 end if;
 -- Allocate only on acceptance. Both seats are assigned atomically in the existing Duel table.
 loop
  room:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  insert into grid_private.duel_rooms(code,host,guest) values(room,peer,me) on conflict(code) do nothing;
  exit when found;
 end loop;
 update grid_private.friend_invites set room_code=room,expires=now()+interval '2 minutes' where id=invite_id;
 return 'Lobby ready.';
end $$;
create function public.friends_state(in_game boolean) returns jsonb language sql security invoker set search_path='' as $$select grid_private.friends_state(in_game)$$;
create function public.friend_action(op text,friend_code text,invite_id uuid default null) returns text language sql security invoker set search_path='' as $$select grid_private.friend_action(op,friend_code,invite_id)$$;
revoke all on function public.friends_state(boolean),grid_private.friends_state(boolean),public.friend_action(text,text,uuid),grid_private.friend_action(text,text,uuid) from public,anon,authenticated;
grant execute on function public.friends_state(boolean),grid_private.friends_state(boolean),public.friend_action(text,text,uuid),grid_private.friend_action(text,text,uuid) to authenticated;
