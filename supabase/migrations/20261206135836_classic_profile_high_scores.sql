create table grid_private.classic_runs (
 player_id uuid primary key references public.player_profiles(id) on delete cascade,
 run_id uuid not null,
 blockers integer[] not null,
 started_at timestamptz not null default clock_timestamp(),
 result_ms bigint
);
create table grid_private.classic_bests (
 player_id uuid primary key references public.player_profiles(id) on delete cascade,
 time_ms bigint not null,
 achieved_at timestamptz not null default clock_timestamp()
);
create table grid_private.classic_sharing (
 player_id uuid primary key references public.player_profiles(id) on delete cascade
);
alter table grid_private.classic_sharing enable row level security;
create function grid_private.share_classic(enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Profile required'; end if;
 if enabled then insert into grid_private.classic_sharing values(auth.uid()) on conflict do nothing;
 else delete from grid_private.classic_sharing where player_id=auth.uid(); end if;
end $$;
create function public.share_classic(enabled boolean) returns void language sql security invoker set search_path='' as $$select grid_private.share_classic(enabled)$$;
revoke all on function grid_private.share_classic(boolean),public.share_classic(boolean) from public,anon,authenticated;
grant execute on function grid_private.share_classic(boolean),public.share_classic(boolean) to authenticated;
create index classic_bests_order on grid_private.classic_bests(time_ms, achieved_at, player_id);
alter table grid_private.classic_runs enable row level security;
alter table grid_private.classic_bests enable row level security;
create function grid_private.start_classic(run uuid, pegs integer[]) returns void
language plpgsql security definer set search_path='' as $$
declare player uuid := auth.uid();
begin
 if player is null or run is null or cardinality(pegs) is distinct from 7
 or (select count(distinct n) from unnest(pegs) n where n between 0 and 35) <> 7 then
   raise exception 'Invalid game';
 end if;
 insert into grid_private.classic_runs as r(player_id,run_id,blockers) values(player,run,pegs)
 on conflict(player_id) do update set run_id=excluded.run_id, blockers=excluded.blockers,
 started_at=clock_timestamp(),result_ms=null where r.run_id<>excluded.run_id;
end $$;
create function grid_private.finish_classic(run uuid, cells integer[], elapsed_ms bigint) returns bigint
language plpgsql security definer set search_path='' as $$
declare player uuid := auth.uid(); active grid_private.classic_runs; elapsed bigint;
begin
 select * into active from grid_private.classic_runs where player_id=player and run_id=run for update;
 if not found then raise exception 'No active run'; end if;
 if active.result_ms is not null then return active.result_ms; end if;
 if cardinality(cells) is distinct from 36 or array_ndims(cells)<>1 or elapsed_ms is null or elapsed_ms not between 1 and 86400000
 or exists(select from unnest(cells) with ordinality as c(piece,pos)
 where piece is null or piece not between -2 and 8 or piece=-1 or (piece=-2) <> ((pos-1)=any(active.blockers))) then
   raise exception 'Invalid board';
 end if;
 -- Translate each piece to its top-left bounding box. Encodings cover rotations and reflections.
 if (with occupied as (
   select piece, ((pos-1)%6)::int as x, ((pos-1)/6)::int as y
   from unnest(cells) with ordinality as c(piece,pos) where piece>=0
 ), normalized as (
   select piece,x-min(x) over(partition by piece)+8*(y-min(y) over(partition by piece)) as offset_code from occupied
 ), pieces as (
   select piece,string_agg(offset_code::text,',' order by offset_code) as shape from normalized group by piece
 ) select count(*) from pieces where (piece,shape) in ((0,'0'),
(1,'0,1'),
(1,'0,8'),
(2,'0,1,2'),
(2,'0,8,16'),
(3,'0,1,8'),
(3,'0,1,9'),
(3,'0,8,9'),
(3,'1,8,9'),
(4,'0,1,2,3'),
(4,'0,8,16,24'),
(5,'0,1,8,9'),
(6,'0,1,2,10'),
(6,'0,1,2,8'),
(6,'0,1,8,16'),
(6,'0,1,9,17'),
(6,'0,8,16,17'),
(6,'0,8,9,10'),
(6,'1,9,16,17'),
(6,'2,8,9,10'),
(7,'0,1,2,9'),
(7,'0,8,9,16'),
(7,'1,8,9,10'),
(7,'1,8,9,17'),
(8,'0,1,9,10'),
(8,'0,8,9,17'),
(8,'1,2,8,9'),
(8,'1,8,9,16'))) <> 9 then raise exception 'Invalid pieces'; end if;
 elapsed := greatest(elapsed_ms, floor(extract(epoch from clock_timestamp()-active.started_at)*1000)::bigint);
 if elapsed>86400000 then raise exception 'Run expired'; end if;
 update grid_private.classic_runs set result_ms=elapsed where player_id=player;
 insert into grid_private.classic_bests as b(player_id,time_ms) values(player,elapsed)
 on conflict(player_id) do update set time_ms=excluded.time_ms,achieved_at=clock_timestamp() where excluded.time_ms<b.time_ms;
 return elapsed;
end $$;
create function grid_private.classic_scores() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('best',(select time_ms from grid_private.classic_bests where player_id=auth.uid()),
 'sharing',exists(select from grid_private.classic_sharing where player_id=auth.uid()),
 'leaders',coalesce((select jsonb_agg(to_jsonb(t) order by t.time_ms,t.ord) from (
 select p.nickname,p.avatar,b.time_ms,row_number() over(order by b.time_ms,b.achieved_at,b.player_id) as ord
 from grid_private.classic_bests b join grid_private.classic_sharing s on s.player_id=b.player_id join public.player_profiles p on p.id=b.player_id
 order by b.time_ms,b.achieved_at,b.player_id limit 10) t),'[]'::jsonb))
$$;
create function public.start_classic(run uuid,pegs integer[]) returns void language sql security invoker set search_path='' as $$select grid_private.start_classic(run,pegs)$$;
create function public.finish_classic(run uuid,cells integer[],elapsed_ms bigint) returns bigint language sql security invoker set search_path='' as $$select grid_private.finish_classic(run,cells,elapsed_ms)$$;
create function public.classic_scores() returns jsonb language sql stable security invoker set search_path='' as $$select grid_private.classic_scores()$$;
grant usage on schema grid_private to authenticated;
revoke all on grid_private.classic_sharing,grid_private.classic_runs,grid_private.classic_bests from public,anon,authenticated;
revoke all on function grid_private.start_classic(uuid,integer[]),grid_private.finish_classic(uuid,integer[],bigint),public.start_classic(uuid,integer[]),public.finish_classic(uuid,integer[],bigint),grid_private.classic_scores(),public.classic_scores() from public,anon,authenticated;
grant execute on function grid_private.start_classic(uuid,integer[]),grid_private.finish_classic(uuid,integer[],bigint),public.start_classic(uuid,integer[]),public.finish_classic(uuid,integer[],bigint) to authenticated;
grant execute on function grid_private.classic_scores(),public.classic_scores() to authenticated;
