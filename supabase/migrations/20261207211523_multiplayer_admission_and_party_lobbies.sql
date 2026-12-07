create function grid_private.mp_maintain() returns void language plpgsql set search_path='' as $$
declare r record;
begin
 delete from grid_private.mp_queue where expires<=now();
 delete from grid_private.mp_invites where expires<=now();
 for r in select code,mode,phase from grid_private.mp_rooms where deadline<=now() order by deadline limit 12 for update skip locked loop
  if r.mode='party' and r.phase='play' then
   update grid_private.mp_seats set dnf=true where room=r.code and pos is null;
   perform grid_private.mp_finish_party(r.code);
  else delete from grid_private.mp_rooms where code=r.code;end if;
 end loop;
end $$;

create function grid_private.mp_legacy_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(6912,1);
 if exists(select from grid_private.mp_seats s join grid_private.mp_rooms r on r.code=s.room
 where not s.departed and r.deadline>now() and s.player in(new.host,new.guest)) then raise exception 'Leave the multiplayer room first';end if;
 delete from grid_private.mp_queue where player in(new.host,new.guest);
 return new;
end $$;
create trigger mp_check_legacy before insert or update of host,guest on grid_private.duel_rooms
for each row execute function grid_private.mp_legacy_guard();

create function grid_private.mp_hub(op text, arg jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); r grid_private.mp_rooms; own text; c text:=upper(trim(arg->>'code')); peer uuid;
 fmt int:=coalesce((arg->>'n')::int,1); m text:=coalesce(arg->>'mode','duel'); seats int;
 rooms jsonb:='[]'; invites jsonb; members jsonb; personal boolean;
begin
 if u is null or not exists(select from public.player_profiles where id=u) then raise exception 'Profile required';end if;
 if op is null or op not in('sync','browse','create','join','queue','cancel','decline','invite','leave','ready','unready','start','progress','finish') then raise exception 'Unknown action';end if;
 if op in('create','join','queue','cancel','leave') then perform pg_advisory_xact_lock(6912,1);end if;
 perform grid_private.mp_maintain();
 select room into own from grid_private.mp_seats where player=u and not departed;
 if op in('create','queue','join') and own is null then
  if exists(select from grid_private.duel_rooms where expires_at>now() and u in(host,guest)) then raise exception 'Leave your current Duel first';end if;
  if fmt not between 1 and 21 or fmt%2<>1 or m not in('party','duel') then raise exception 'Choose an odd length from 1 to 21';end if;
  if op='create' then
   insert into grid_private.mp_rooms(host,mode,n,listed) values(u,m,case when m='party' then 1 else fmt end,coalesce((arg->>'listed')::boolean,false)) returning code into own;
   insert into grid_private.mp_seats(player,room) values(u,own);
  elsif op='queue' then
   select q.player into peer from grid_private.mp_queue q where q.n=fmt and q.player<>u and q.expires>now()
   and not exists(select from grid_private.mp_seats s where s.player=q.player and not s.departed)
   and not exists(select from grid_private.duel_rooms d where q.player in(d.host,d.guest) and d.expires_at>now())
   order by q.queued limit 1 for update;
   if peer is null then insert into grid_private.mp_queue(player,n) values(u,fmt)
     on conflict(player) do update set n=excluded.n,expires=excluded.expires;
   else
    insert into grid_private.mp_rooms(host,mode,n) values(peer,'duel',fmt) returning code into own;
    insert into grid_private.mp_seats(player,room) values(peer,own),(u,own);
    delete from grid_private.mp_queue where player=peer;
   end if;
  else
   select * into strict r from grid_private.mp_rooms where code=c and phase='lobby' and deadline>now() for update;
   select count(*) into seats from grid_private.mp_seats where room=c and not departed;
   if seats>=(case when r.mode='duel' then 2 else 4 end) then raise exception 'Room is full';end if;
   if r.mode='party' and not r.listed and not exists(
    select from grid_private.mp_invites i join grid_private.friend_links f on f.a=least(r.host,u) and f.b=greatest(r.host,u) and f.accepted
    where i.room=c and i.recipient=u and i.expires>now()) then raise exception 'Friend invitation required';end if;
   insert into grid_private.mp_seats(player,room) values(u,c);
   delete from grid_private.mp_invites where recipient=u and room=c;
   own:=c;
  end if;
  if own is not null then delete from grid_private.mp_queue where player=u;end if;
 elsif op='cancel' then delete from grid_private.mp_queue where player=u;
 elsif op='decline' then delete from grid_private.mp_invites where room=c and recipient=u;
 end if;

 if own is not null then
  select * into r from grid_private.mp_rooms where code=own for update;
  if op in('leave','invite','ready','unready','start','progress','finish') and c is distinct from own then raise exception 'Room changed';end if;
  if op='leave' then
   if r.mode='duel' or (r.host=u and r.phase='lobby') then delete from grid_private.mp_rooms where code=own;
   elsif r.phase='lobby' then delete from grid_private.mp_seats where player=u and room=own;
   else
    update grid_private.mp_seats set departed=true,dnf=(pos is null),ready=false where player=u and room=own;
    if r.phase='play' then perform grid_private.mp_finish_party(own);end if;
    if r.host=u then
     select player into peer from grid_private.mp_seats where room=own and not departed order by joined limit 1;
     if peer is null then delete from grid_private.mp_rooms where code=own;else update grid_private.mp_rooms set host=peer where code=own;end if;
    end if;
   end if;own:=null;
  elsif op='invite' then
   if r.host<>u or r.phase<>'lobby' then raise exception 'Only a waiting host can invite';end if;
   select p.player into strict peer from grid_private.friend_players p join grid_private.friend_links f
    on f.a=least(u,p.player) and f.b=greatest(u,p.player) and f.accepted where p.code=arg->>'friend';
   insert into grid_private.mp_invites values(own,peer,now()+interval '2 minutes')
    on conflict(room,recipient) do update set expires=excluded.expires;
  elsif op in('ready','unready','start','progress','finish') then
   perform grid_private.mp_board(op,own,(arg->>'token')::uuid,(arg->>'progress')::int,
    case when op='finish' then array(select jsonb_array_elements_text(arg->'cells')::int) end);
  end if;
 end if;
 if own is not null then
  update grid_private.mp_seats set seen=now() where room=own and player=u and seen<now()-interval '5 seconds';
  if r.phase='lobby' then
   delete from grid_private.mp_seats where room=own and player<>r.host and seen<now()-interval '90 seconds';
   if r.host=u then update grid_private.mp_rooms set deadline=now()+interval '3 minutes' where code=own and deadline<now()+interval '2 minutes';end if;
  elsif r.phase='play' and r.mode='party' then
   update grid_private.mp_seats set dnf=true where room=own and pos is null and not dnf and seen<now()-interval '90 seconds';
   perform grid_private.mp_finish_party(own);
  end if;
  select * into r from grid_private.mp_rooms where code=own;
  select jsonb_agg(jsonb_build_object('name',p.nickname,'avatar',p.avatar,'self',s.player=u,'host',s.player=r.host,
   'online',s.seen>now()-interval '45 seconds' and not s.departed,'ready',s.ready,'wins',s.wins,'progress',s.progress,
   'place',s.pos,'ms',s.elapsed,'dnf',s.dnf,'left',s.departed) order by s.joined,s.player) into members
  from grid_private.mp_seats s join public.player_profiles p on p.id=s.player where s.room=own;
  return jsonb_build_object('room',own,'mode',r.mode,'n',r.n,'phase',r.phase,'round',r.round_no,'token',r.token,
   'pegs',r.pegs,'starts',floor(extract(epoch from r.starts)*1000),'now',extract(epoch from clock_timestamp())*1000,'members',members,'listed',r.listed);
 end if;
 if op='sync' then update grid_private.mp_queue set expires=now()+interval '45 seconds' where player=u; end if;
 if op='browse' then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rooms from (
   select r2.code,p.nickname,p.avatar,r2.mode,r2.n,count(*) as players,case when r2.mode='duel' then 2 else 4 end as capacity,
   bool_and(s.ready) as ready from grid_private.mp_rooms r2 join public.player_profiles p on p.id=r2.host
   join grid_private.mp_seats s on s.room=r2.code and not s.departed
   where r2.listed and r2.phase='lobby' and r2.deadline>now() and exists(select from grid_private.mp_seats h where h.room=r2.code and h.player=r2.host and h.seen>now()-interval '65 seconds')
   group by r2.code,p.nickname,p.avatar having count(*)<case when r2.mode='duel' then 2 else 4 end
   order by r2.deadline desc limit 40)t;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('code',r2.code,'name',p.nickname,'avatar',p.avatar,'mode',r2.mode,'n',r2.n)),'[]') into invites
 from grid_private.mp_invites i join grid_private.mp_rooms r2 on r2.code=i.room and r2.phase='lobby'
 join public.player_profiles p on p.id=r2.host join grid_private.friend_links f on f.a=least(u,r2.host) and f.b=greatest(u,r2.host) and f.accepted
 where i.recipient=u and i.expires>now() and r2.deadline>now();
 return jsonb_build_object('rooms',rooms,'invites',invites,'queue',(select n from grid_private.mp_queue where player=u));
end $$;
create function public.mp_hub(op text,arg jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select grid_private.mp_hub(op,arg)$$;
revoke all on function grid_private.mp_maintain(),grid_private.mp_legacy_guard(),public.mp_hub(text,jsonb),grid_private.mp_hub(text,jsonb) from public,anon,authenticated;
grant execute on function public.mp_hub(text,jsonb),grid_private.mp_hub(text,jsonb) to authenticated;
