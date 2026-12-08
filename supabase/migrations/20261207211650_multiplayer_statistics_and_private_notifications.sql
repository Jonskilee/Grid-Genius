create function grid_private.mp_stats(category text, share boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); result jsonb;
begin
 if u is null or category not in('series','party') or category is null then raise exception 'Invalid leaderboard'; end if;
 if share then insert into grid_private.mp_sharing values(u,category) on conflict do nothing;
 elsif share=false then delete from grid_private.mp_sharing where player=u and mode=category;end if;
 with stats as (select player,count(*) played,count(*) filter(where position=1) wins,min(position) best_pos,
 min(elapsed) filter(where position=1) fastest from grid_private.mp_history where mode=category group by player),
 leaders as (select p.nickname,p.avatar,s.played,s.wins,s.best_pos,s.fastest from stats s join grid_private.mp_sharing opt on opt.player=s.player and opt.mode=category
 join public.player_profiles p on p.id=s.player order by wins desc,played asc,nickname,s.player limit 10)
 select jsonb_build_object('sharing',exists(select from grid_private.mp_sharing where player=u and mode=category),
 'personal',(select to_jsonb(s)-'player' from stats s where player=u),'leaders',coalesce((select jsonb_agg(to_jsonb(l) order by wins desc,played,nickname) from leaders l),'[]'))
 into result;return result;
end $$;
create function public.mp_stats(category text,share boolean default null) returns jsonb language sql security invoker set search_path='' as $$ select grid_private.mp_stats(category,share) $$;
revoke all on function grid_private.mp_stats(text,boolean),public.mp_stats(text,boolean) from public,anon,authenticated;
grant execute on function grid_private.mp_stats(text,boolean),public.mp_stats(text,boolean) to authenticated;

-- Clients can only read their own change notification. Room contents always come from membership-checked RPCs.
create table public.multiplayer_updates(player uuid primary key references public.player_profiles(id) on delete cascade,changed_at timestamptz not null,kind text not null);
alter table public.multiplayer_updates enable row level security;
revoke all on public.multiplayer_updates from public,anon,authenticated;
grant select on public.multiplayer_updates to authenticated;
create policy receive_own_update on public.multiplayer_updates for select to authenticated using(player=(select auth.uid()));
alter publication supabase_realtime add table public.multiplayer_updates;

create function grid_private.mp_notify(players uuid[], event_kind text) returns void language sql set search_path='' as $$
 insert into public.multiplayer_updates(player,changed_at,kind)
 select id,clock_timestamp(),event_kind from public.player_profiles where id=any(players) order by id
 on conflict(player) do update set changed_at=excluded.changed_at,kind=excluded.kind
$$;
create function grid_private.mp_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare ids uuid[];k text:='room';c text;
begin
 case tg_table_name
 when 'mp_rooms' then
  if tg_op='UPDATE' and (new.phase,new.token,new.host) is not distinct from (old.phase,old.token,old.host) then return null;end if;
  c:=coalesce(new.code,old.code);
 when 'mp_seats' then
  if tg_op='UPDATE' and (to_jsonb(new)-'seen')=(to_jsonb(old)-'seen') then return null;end if;
  c:=coalesce(new.room,old.room);ids:=array[coalesce(new.player,old.player)];
 when 'mp_invites' then ids:=array[coalesce(new.recipient,old.recipient)];
 when 'friend_invites' then ids:=array[coalesce(new.a,old.a),coalesce(new.b,old.b)];k:='friends';
 when 'friend_links' then ids:=array[coalesce(new.a,old.a),coalesce(new.b,old.b)];k:='friends';
 when 'friend_players' then
  if old.seen>now()-interval '65 seconds' then return null;end if;
  select array_agg(case when a=new.player then b else a end) into ids from grid_private.friend_links where accepted and new.player in(a,b);
  k:='friends';
 when 'duel_rooms' then
  if tg_op='UPDATE' and to_jsonb(new)=to_jsonb(old) then return null;end if;
  ids:=array[coalesce(new.host,old.host),new.guest,old.guest];k:='duel';
 end case;
 if c is not null then ids:=coalesce(ids,'{}')||array(select player from grid_private.mp_seats where room=c and not departed);end if;
 perform grid_private.mp_notify(ids,k);return null;
end $$;
do $$declare t text;begin foreach t in array array['mp_rooms','mp_seats','mp_invites','friend_invites','friend_links','duel_rooms'] loop
 execute format('create trigger notify_multiplayer after insert or update or delete on grid_private.%I for each row execute function grid_private.mp_changed()',t);
end loop;end $$;
create trigger notify_presence after update of seen on grid_private.friend_players for each row execute function grid_private.mp_changed();
revoke all on function grid_private.mp_notify(uuid[],text),grid_private.mp_changed() from public,anon,authenticated;
