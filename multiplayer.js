function installMultiplayer(playerId,rpc,legacy) {
  const $ = id => document.getElementById(id);
  const page=$('mpPage'), home=$('homeMenu'), content=$('mpContent'), choices=$('mpChoices'), status=$('mpStatus');
  let view='menu', state={}, playingToken=null, resultKey='', signature='', busy=false, again=false;
  let pending=null, generation=0, inFlight=Promise.resolve(), lastProgress=-1, progressAt=0, owned=null;
  const format=n=>n===1?'Single match':'Best of '+n;
  const fmtTime=ms=>ms==null?'—':Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(Math.floor(ms/10)%100).padStart(2,'0');
  const selected=()=>Number($('mpN').value==='custom'?$('mpCustom').value:$('mpN').value);
  const active=()=>!page.hidden || playingToken!==null;
  function el(parent,tag,text) {const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;}
  function btn(parent,label,fn,primary=false) {
    const b=el(parent,'button',label);b.type='button';b.onclick=fn;if(primary)b.className='primary';return b;
  }
  function open(v='menu') {
    if(!playerId()){$('profileButton').click();return;}
    view=v;home.hidden=true;page.hidden=false;signature='';status.textContent='';window.scrollTo(0,0);
    render();sync();
  }
  function hide() {generation++;page.hidden=true;home.hidden=false;view='menu';signature='';status.textContent='';}
  function resetBoard() {
    window.mpCacheKey=null;playingToken=null;resultKey='';pending=null;lastProgress=-1;window.partyCountdown=false;
    $('mpStrip').hidden=true;
    $('duelResultTime').classList.remove('mpStandings');
  }
  const packed=(op,arg,user)=>rpc(user,'mp_hub',{op,arg});
  function send(op,arg={},notice='') {
    if(!playerId())return Promise.resolve(false);
    const user=playerId(),epoch=generation;
    async function run(){
      if(epoch!==generation||user!==playerId())return false;
      try{
        const before=Date.now();
        const d=await packed(op,arg,user);
        if(epoch!==generation||user!==playerId())return false;
        owned=user;state=d;status.textContent=notice;
        if(d.room && active()) reconcile(d,before);
        else if(playingToken){resetBoard();window.exitMultiplayerBoard();open();status.textContent='The room has closed.';}
        else if(!page.hidden)render();
        $('mpButton').querySelector('small').textContent=d.room?'Resume room':d.queue?'Searching…':d.invites?.length?d.invites[0].name+' invites you':'Duels & parties';
        return true;
      }catch(error){
        if(epoch===generation){status.textContent=error.message;if(playingToken)$('status').textContent='Connection interrupted. Reconnecting…';}
        return false;
      }
    }
    const next=inFlight.then(run,run);inFlight=next;return next;
  }
  async function sync(){
    if(document.hidden||!playerId()||(!active()&&(home.hidden||!$('studioSplash').hidden)))return;
    if(busy){again=true;return;}
    busy=true;
    try{
      if(owned && owned!==playerId()){state={};signature='';pending=null;}
      if(pending && playingToken===pending.token){
        const submission=pending;
        if(await send('finish',submission) && pending===submission && (state.token!==submission.token || state.phase!=='play' || state.members?.some(m=>m.self&&(m.place||m.dnf))))pending=null;
      }else{
        const n=playingToken?window.duelProgress():0;
        if(playingToken && state.phase==='play' && n!==lastProgress && Date.now()-progressAt>350){
          progressAt=Date.now();
          if(await send('progress',{code:state.room,token:playingToken,progress:n}))lastProgress=n;
        }else await send(view==='browse'&&!state.room?'browse':'sync');
      }
    }finally{busy=false;if(again){again=false;setTimeout(sync,180);}}
  }
  function command(op,more={},notice='') {
    return send(op,{code:state.room,token:state.token,...more},notice);
  }
  function ownerKey(){return playerId()||'guest';}
  function startGame(d,before){
    playingToken=d.token;lastProgress=-1;resultKey='';pending=null;
    const me=d.members.find(m=>m.self);
    page.hidden=true;home.hidden=true;window.partyCountdown=d.mode==='party';
    window.mpCacheKey='gg.round.'+ownerKey();
    window.mpRoundToken=d.token;
    window.launchDuel(d.pegs,d.starts-d.now+(before+Date.now())/2,me.name);
    $('mpStrip').hidden=false;
  }
  function reconcile(d,before) {
    if(d.phase==='lobby'){if(!page.hidden)render();return;}
    if(playingToken!==d.token)startGame(d,before);
    const me=d.members.find(m=>m.self),others=d.members.filter(m=>!m.self);
    const foe=others[0],party=d.mode==='party';
    const matchPoint=!party && d.n>1 && Math.max(me.wins,foe.wins)===Math.floor(d.n/2);
    const line=party?others.map(m=>m.name+' '+(m.place?'#'+m.place:m.dnf?'DNF':m.progress+'/9')).join(' · '):
      me.name+' '+me.wins+' — '+foe.wins+' '+foe.name;
    const info=party?'Party · '+d.members.length+' players':format(d.n)+' · Round '+d.round+(matchPoint?' · Match point':'')+' · '+foe.progress+'/9';
    const strip=$('mpStrip');strip.replaceChildren();
    function player(parent,p,local=false){
      const cell=el(parent,'div','');cell.className='mpPlayer';
      el(cell,'span',p.name);
      const progress=local?window.duelProgress():p.progress;
      const bar=el(cell,'div','');bar.className='mpSegments';bar.setAttribute('aria-label',progress+' of 9 pieces');
      for(let i=0;i<9;i++){const seg=el(bar,'i','');seg.classList.toggle('filled',i<progress);}
      el(cell,'small',p.place?'#'+p.place:p.dnf?'DNF':progress+'/9');
    }
    if(party){
      const rivals=el(strip,'div','');rivals.className='mpRivals';
      for(const p of [me,...others])player(rivals,p,p.self);
    }else{
      const row=el(strip,'div','');row.className='mpScoreLine';
      player(row,me,true);el(row,'b',me.wins+' — '+foe.wins);player(row,foe);
    }
    const details=el(strip,'small',party?info:format(d.n)+' · Round '+d.round+(matchPoint?' · MATCH POINT':''));details.className='mpDetails';strip.title=line+' · '+info;
    if(d.phase==='play' && !me.place && !me.dnf)return;
    if(d.phase==='play' && party){
      window.lockMultiplayerBoard();
      $('status').textContent=(me.place?'Finished #'+me.place+' · '+fmtTime(me.ms):'Did not finish')+' · Waiting for remaining players';
      return;
    }
    const winner=d.members.find(m=>m.place===1),won=d.mode==='duel'&&d.phase==='final'?me.wins>foe.wins:me.place===1;
    if(resultKey!==d.token+d.phase){
      resultKey=d.token+d.phase;
      window.finishDuel({winner:won,winner_name:winner?.name||'No finisher',elapsed_ms:winner?.ms||0});
    }
    $('duelResultTitle').textContent=party?'PARTY RESULTS':d.phase==='round'?(won?'ROUND WON':'ROUND LOST'):d.n>1?(won?'SERIES VICTORY':'SERIES DEFEAT'):(won?'VICTORY!':'SO CLOSE!');
    $('duelResultName').textContent=party?(winner?winner.name+' wins!':'Round timed out'):line;
    $('duelResultTime').classList.add('mpStandings');
    $('duelResultTime').textContent=party?[...d.members].sort((a,b)=>(a.place||99)-(b.place||99)).map(m=>(m.place?'#'+m.place:'DNF')+'  '+m.name+'  '+fmtTime(m.ms)).join('\n'):
      format(d.n)+' · Round '+d.round+(matchPoint && d.phase==='round'?' · Match point':'')+'\n'+(winner?winner.name+' · '+fmtTime(winner.ms):'');
    const count=d.members.filter(m=>!m.left).length,rem=$('duelRematch');
    rem.disabled=me.ready||count<(party?3:2);
    rem.textContent=rem.disabled?(me.ready?'Waiting for other players…':'Too few players for rematch'):d.phase==='round'?'Ready for next round':d.n>1?'Play another series':'Play again';
  }
  function render(){
    const d=state;
    choices.hidden=view!=='menu'||!!d.room||!!d.queue;
    const sig=JSON.stringify([view,d.room,d.queue,d.room?d.members:d.rooms,d.invites,d.token,d.listed]);
    if(signature===sig)return;signature=sig;content.replaceChildren();
    if(d.room){
      el(content,'h2',(d.mode==='party'?'Party':format(d.n))+' lobby');
      el(content,'p',(d.listed?'Open room':'Private room')+' · '+d.room);
      for(const m of d.members)el(content,'div',m.avatar+' '+m.name+(m.host?' · Host':'')+(m.ready?' · Ready':' · Waiting')).className='mpRow';
      const me=d.members.find(m=>m.self);
      btn(content,me.ready?'Cancel ready':'Ready',()=>command(me.ready?'unready':'ready'),true);
      if(me.host){
        const start=btn(content,'Start round',()=>command('start'));
        start.disabled=d.members.length<(d.mode==='party'?3:2)||d.members.some(m=>!m.ready||!m.online);
        const contacts=el(content,'div','');
        btn(contacts,'Invite a friend',async()=>{
          try {
            const f=await rpc(playerId(),'friends_state',{in_game:false});
            if(!contacts.isConnected)return;contacts.replaceChildren();
            const friends=f.people.filter(p=>p.relation==='friend');
            if(!friends.length)el(contacts,'p','Add a friend from the Friends screen first.');
            for(const p of friends)btn(contacts,p.avatar+' '+p.nickname,()=>command('invite',{friend:p.code},'Invitation sent.'));
          }catch{status.textContent='Could not load friends.';}
        });
      }
      return;
    }
    if(d.queue){el(content,'h2','Searching for an opponent…');el(content,'p',format(d.queue));btn(content,'Cancel search',()=>command('cancel'));return;}
    for(const inv of d.invites||[]){
      el(content,'p',inv.avatar+' '+inv.name+' invites you to '+(inv.mode==='party'?'a party':format(inv.n)));
      btn(content,'Accept invitation',()=>command('join',{code:inv.code}));
      btn(content,'Decline',()=>command('decline',{code:inv.code}));
    }
    if(view==='browse'){
      el(content,'h2','Open lobbies');btn(content,'Create open Duel',()=>create('duel',true));
      btn(content,'Create open party',()=>create('party',true));
      if(!d.rooms?.length)el(content,'p','No open rooms available.');
      for(const r of d.rooms||[])btn(content,r.avatar+' '+r.nickname+' · '+(r.mode==='party'?'Party':format(r.n))+' · '+r.players+'/'+r.capacity+' · '+(r.ready?'Ready':'Waiting'),()=>command('join',{code:r.code}));
    }else if(view==='party'){el(content,'h2','Party Mode');el(content,'p','Three or four players · 10-minute round');
      btn(content,'Create private party',()=>create('party',false));btn(content,'Create open party',()=>create('party',true));
    }
  }
  function length(){const n=selected();if(!Number.isInteger(n)||n<1||n>21||!(n%2)){status.textContent='Choose an odd series length from 1 to 21.';return null;}return n;}
  function create(mode,listed){const n=mode==='party'?1:length();if(n)command('create',{mode,listed,n});}
  $('mpN').onchange=()=>{$('mpCustomLabel').hidden=$('mpN').value!=='custom';};
  $('mpButton').onclick=()=>open();
  $('mpPrivate').onclick=()=>{if(selected()===1){hide();legacy();}else create('duel',false);};
  $('mpQuick').onclick=()=>{const n=length();if(n)command('queue',{n});};
  $('mpParty').onclick=()=>open('party');$('mpOpen').onclick=()=>open('browse');
  $('mpFriends').onclick=()=>{hide();$('friendsButton').click();};
  $('mpJoinForm').onsubmit=e=>{e.preventDefault();const c=$('mpCode').value.trim().toUpperCase();
    if(/^[0-9A-F]{12}$/.test(c)){hide();legacy();$('duelInput').value=c;$('duelJoin').click();}
    else if(/^[0-9A-F]{16}$/.test(c))command('join',{code:c});
    else status.textContent='Enter the room code shown by the host.';
  };
  $('mpBack').onclick=async()=>{
    if(state.room){if(!await command('leave'))return;}
    else if(state.queue){if(!await command('cancel')||state.room)return;}
    hide();
  };
  window.addEventListener('duel-finish',e=>{if(playingToken){pending={code:state.room,token:playingToken,cells:e.detail.slice()};sync();}});
  $('duelRematch').addEventListener('click',e=>{if(playingToken){e.stopImmediatePropagation();command('ready');}},true);
  window.addEventListener('duel-exit',()=>{
    if(!playingToken)return;
    const code=state.room,user=playerId();resetBoard();state={};hide();
    if(user)inFlight=inFlight.then(()=>packed('leave',{code},user)).catch(()=>{});
  });
  let next=0;
  setInterval(()=>{
    if(document.hidden)return;
    const progress=playingToken && state.phase==='play' && window.duelProgress()!==lastProgress;
    if(!busy && (progress || Date.now()>=next)){
      next=Date.now()+(playingToken?(window.gridLiveConnected?4500:1800):active()?(window.gridLiveConnected?10000:3500):20000);
      sync();
    }
  },450);
  window.addEventListener('grid-live-room',()=>{next=0;});
  window.addEventListener('online',()=>{next=0;});
  document.addEventListener('visibilitychange',()=>{next=0;});
}
