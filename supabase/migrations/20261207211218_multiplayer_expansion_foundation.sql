create table grid_private.mp_rooms (
 code text primary key default upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),
 host uuid not null references public.player_profiles(id) on delete cascade,
 mode text not null check(mode in ('duel','party')), n int not null check(n between 1 and 21 and n%2=1),
 listed boolean not null default false, phase text not null default 'lobby' check(phase in ('lobby','play','round','final')),
 token uuid not null default gen_random_uuid(), game uuid not null default gen_random_uuid(),
 round_no int not null default 0, pegs integer[], starts timestamptz, deadline timestamptz not null default now()+interval '15 minutes',
 check(mode='duel' or n=1)
);
create index mp_deadline on grid_private.mp_rooms(deadline);
create table grid_private.mp_seats (
 player uuid primary key references public.player_profiles(id) on delete cascade,
 room text not null references grid_private.mp_rooms(code) on delete cascade, joined timestamptz not null default clock_timestamp(),
 seen timestamptz not null default now(), ready boolean not null default false,
 wins int not null default 0, progress int not null default 0, pos int, elapsed bigint, dnf boolean not null default false
);
create index mp_seats_room on grid_private.mp_seats(room);
create table grid_private.mp_queue(player uuid primary key references public.player_profiles(id) on delete cascade,
 n int not null, queued timestamptz not null default clock_timestamp(), expires timestamptz not null default now()+interval '45 seconds');
create index mp_queue_wait on grid_private.mp_queue(n,queued);
create table grid_private.mp_invites(room text references grid_private.mp_rooms(code) on delete cascade,
 recipient uuid references public.player_profiles(id) on delete cascade, expires timestamptz not null,primary key(room,recipient));
create table grid_private.mp_history(game uuid, player uuid references public.player_profiles(id) on delete cascade,
 mode text not null, position int, elapsed bigint, primary key(game,player));
create table grid_private.mp_sharing(player uuid references public.player_profiles(id) on delete cascade,mode text,primary key(player,mode));
do $$declare t text;begin foreach t in array array['mp_rooms','mp_seats','mp_queue','mp_invites','mp_history','mp_sharing'] loop
 execute format('alter table grid_private.%I enable row level security',t);
 execute format('revoke all on grid_private.%I from public,anon,authenticated',t);
end loop;end$$;

create function grid_private.mp_validate(pegs integer[], cells integer[]) returns void language plpgsql immutable set search_path='' as $$
begin
if cardinality(cells) is distinct from 36 or array_ndims(cells)<>1 or exists(select from unnest(cells) with ordinality c(piece,pos) where piece is null or piece not between -2 and 8 or piece=-1 or (piece=-2)<>((pos-1)=any(pegs))) then raise exception 'Invalid board'; end if;
if (with occupied as (select piece,((pos-1)%6)::int x,((pos-1)/6)::int y from unnest(cells) with ordinality c(piece,pos) where piece>=0), normalized as (select piece,x-min(x) over(partition by piece)+8*(y-min(y) over(partition by piece)) offset_code from occupied), pieces as (select piece,string_agg(offset_code::text,',' order by offset_code) shape from normalized group by piece) select count(*) from pieces where (piece,shape) in ((0,'0'),(1,'0,1'),(1,'0,8'),(2,'0,1,2'),(2,'0,8,16'),(3,'0,1,8'),(3,'0,1,9'),(3,'0,8,9'),(3,'1,8,9'),(4,'0,1,2,3'),(4,'0,8,16,24'),(5,'0,1,8,9'),(6,'0,1,2,10'),(6,'0,1,2,8'),(6,'0,1,8,16'),(6,'0,1,9,17'),(6,'0,8,16,17'),(6,'0,8,9,10'),(6,'1,9,16,17'),(6,'2,8,9,10'),(7,'0,1,2,9'),(7,'0,8,9,16'),(7,'1,8,9,10'),(7,'1,8,9,17'),(8,'0,1,9,10'),(8,'0,8,9,17'),(8,'1,2,8,9'),(8,'1,8,9,16')))<>9 then raise exception 'Invalid pieces'; end if;

end $$;
-- Randomly place the nine approved pieces, largest first. Every returned puzzle has a solution by construction.
create function grid_private.mp_puzzle(previous integer[]) returns integer[] language plpgsql volatile set search_path='' as $$
declare used int[]; candidate int[]; gaps int[]; piece_no int;
begin
 for attempt in 1..160 loop
  used:='{}';
  for piece_no in reverse 8..0 loop
   select cells into candidate from (values (0,'0'),(1,'0,1'),(1,'0,8'),(2,'0,1,2'),(2,'0,8,16'),(3,'0,1,8'),(3,'0,1,9'),(3,'0,8,9'),(3,'1,8,9'),(4,'0,1,2,3'),(4,'0,8,16,24'),(5,'0,1,8,9'),(6,'0,1,2,10'),(6,'0,1,2,8'),(6,'0,1,8,16'),(6,'0,1,9,17'),(6,'0,8,16,17'),(6,'0,8,9,10'),(6,'1,9,16,17'),(6,'2,8,9,10'),(7,'0,1,2,9'),(7,'0,8,9,16'),(7,'1,8,9,10'),(7,'1,8,9,17'),(8,'0,1,9,10'),(8,'0,8,9,17'),(8,'1,2,8,9'),(8,'1,8,9,16')) as shapes(piece,offsets)
   cross join lateral (select string_to_array(offsets,',')::int[] as offsets_array) v
   cross join generate_series(0,35) origin
   cross join lateral (select array_agg(origin+o%8+6*(o/8)) cells,
     bool_and(origin%6+o%8<6 and origin/6+o/8<6) ok from unnest(offsets_array)o) placement
   where piece=piece_no and ok and not (cells && used) order by random() limit 1;
   exit when candidate is null;
   used:=used||candidate;
  end loop;
  if cardinality(used)=29 then
   select array_agg(i order by i) into gaps from generate_series(0,35)i where not i=any(used);
   if gaps is distinct from previous then return gaps; end if;
  end if;
 end loop;raise exception 'Could not deal a puzzle; retry';
end $$;
revoke all on function grid_private.mp_validate(integer[],integer[]),grid_private.mp_puzzle(integer[]) from public,anon,authenticated;
