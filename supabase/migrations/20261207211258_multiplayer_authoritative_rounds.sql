alter table grid_private.mp_seats add column departed boolean not null default false;
alter table grid_private.mp_seats drop constraint mp_seats_pkey, add primary key(room,player);
create unique index mp_one_seat on grid_private.mp_seats(player) where not departed;

create function grid_private.mp_start(c text) returns void language plpgsql set search_path='' as $$
declare r grid_private.mp_rooms; t timestamptz;
begin
 select * into strict r from grid_private.mp_rooms where code=c for update;
 if r.phase not in ('lobby','round','final') then raise exception 'Round is running'; end if;
 if (select count(*) from grid_private.mp_seats where room=c and not departed and seen>now()-interval '65 seconds') <
 (case when r.mode='duel' then 2 else 3 end) or exists(select from grid_private.mp_seats where room=c and not departed and
 (not ready or seen<=now()-interval '65 seconds')) then raise exception 'All players must be present and ready'; end if;
 if r.phase='final' then
  delete from grid_private.mp_seats where room=c and departed;
  update grid_private.mp_seats set wins=0 where room=c;
  r.game:=gen_random_uuid();r.round_no:=0;
 end if;
 t:=clock_timestamp()+interval '12 seconds';
 update grid_private.mp_rooms set game=r.game,phase='play',round_no=r.round_no+1,starts=t,
  deadline=t+interval '10 minutes',token=gen_random_uuid(),pegs=grid_private.mp_puzzle(r.pegs) where code=c;
 update grid_private.mp_seats set ready=false,progress=0,pos=null,elapsed=null,dnf=false where room=c;
end $$;

create function grid_private.mp_finish_party(c text) returns void language plpgsql set search_path='' as $$
begin
 if exists(select from grid_private.mp_seats where room=c and pos is null and not dnf) then return; end if;
 insert into grid_private.mp_history(game,player,mode,position,elapsed)
 select r.game,s.player,'party',s.pos,s.elapsed from grid_private.mp_seats s join grid_private.mp_rooms r on r.code=s.room
 where r.code=c and r.phase='play' and r.mode='party' on conflict do nothing;
 update grid_private.mp_rooms set phase='final',deadline=now()+interval '10 minutes' where code=c and phase='play' and mode='party';
end $$;

create function grid_private.mp_board(action text,c text,round_token uuid,amount int,cells int[]) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); r grid_private.mp_rooms; s grid_private.mp_seats; place int; ms bigint; foe uuid;
begin
 select * into strict r from grid_private.mp_rooms where code=c for update;
 select * into strict s from grid_private.mp_seats where room=c and player=u and not departed;
 if r.token is distinct from round_token then return; end if;
 if r.deadline<=clock_timestamp() then return;end if;
 if action in ('ready','unready','start') then
  if r.phase='play' then return; end if;
  if action='start' then
   if r.host<>u or r.phase<>'lobby' then raise exception 'Host starts the lobby';end if;
   perform grid_private.mp_start(c);
  else
   update grid_private.mp_seats set ready=(action='ready'),seen=now() where room=c and player=u;
   if r.phase in ('round','final') and not exists(select from grid_private.mp_seats where room=c and not departed and not ready)
    and (select count(*) from grid_private.mp_seats where room=c and not departed)>=(case when r.mode='duel' then 2 else 3 end)
   then perform grid_private.mp_start(c);end if;
  end if;return;
 end if;
 if r.phase<>'play' or clock_timestamp()<r.starts or s.pos is not null or s.dnf then return;end if;
 if action='progress' then
  if amount is null or amount not between 0 and 9 then raise exception 'Invalid progress'; end if;
  update grid_private.mp_seats set progress=amount,seen=now() where room=c and player=u and progress<>amount;return;
 end if;
 if action is distinct from 'finish' then raise exception 'Invalid round action'; end if;
 perform grid_private.mp_validate(r.pegs,cells);
 select 1+count(pos) into place from grid_private.mp_seats where room=c;
 ms:=greatest(1,floor(extract(epoch from clock_timestamp()-r.starts)*1000)::bigint);
 update grid_private.mp_seats set pos=place,elapsed=ms,progress=9,wins=wins+case when place=1 then 1 else 0 end where room=c and player=u;
 if r.mode='party' then perform grid_private.mp_finish_party(c);return;end if;
 select player into strict foe from grid_private.mp_seats where room=c and player<>u;
 insert into grid_private.duel_history(room_code,starts_at,host,guest,winner,elapsed_ms)
 values(c,r.starts,r.host,case when r.host=u then foe else u end,u,ms);
 if s.wins+1>r.n/2 then
  if r.n>1 then insert into grid_private.mp_history(game,player,mode,position,elapsed)
   values(r.game,u,'series',1,null),(r.game,foe,'series',2,null); end if;
  update grid_private.mp_rooms set phase='final',deadline=now()+interval '10 minutes' where code=c;
 else update grid_private.mp_rooms set phase='round',deadline=now()+interval '10 minutes' where code=c;end if;
end $$;
revoke all on function grid_private.mp_start(text),grid_private.mp_finish_party(text),grid_private.mp_board(text,text,uuid,int,int[]) from public,anon,authenticated;
