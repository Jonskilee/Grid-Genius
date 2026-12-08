-- Release inactive party seats so three remaining players can play again after a disconnect.
create or replace function grid_private.mp_maintain() returns void language plpgsql set search_path='' as $$
declare r record; next_host uuid;
begin
 delete from grid_private.mp_queue where expires<=now();
 delete from grid_private.mp_invites where expires<=now();
 for r in select m.code,m.host,m.phase from grid_private.mp_rooms m where m.mode='party'
  and m.phase in('play','final') and exists(select from grid_private.mp_seats s where s.room=m.code and not s.departed and s.seen<now()-interval '90 seconds')
  order by m.code limit 12 for update skip locked loop
  update grid_private.mp_seats set departed=true,ready=false,dnf=(pos is null) where room=r.code and not departed and seen<now()-interval '90 seconds';
  if r.phase='play' then perform grid_private.mp_finish_party(r.code);end if;
  if not exists(select from grid_private.mp_seats where room=r.code and player=r.host and not departed) then
   select player into next_host from grid_private.mp_seats where room=r.code and not departed order by joined,player limit 1;
   if next_host is null then delete from grid_private.mp_rooms where code=r.code;
   else update grid_private.mp_rooms set host=next_host where code=r.code;end if;
  end if;
 end loop;
 for r in select code,mode,phase from grid_private.mp_rooms where deadline<=now() order by deadline limit 12 for update skip locked loop
  if r.mode='party' and r.phase='play' then
   update grid_private.mp_seats set dnf=true where room=r.code and pos is null and not dnf;
   perform grid_private.mp_finish_party(r.code);
  else delete from grid_private.mp_rooms where code=r.code;end if;
 end loop;
end $$;
