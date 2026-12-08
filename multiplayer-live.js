// The private notification row carries only an invalidation kind. All game state is fetched by RPC.
function installMultiplayerLive(base,key,playerId,session) {
  let ws=null, scope='', owner='', counter=0, joined=false, retryAt=0, failures=0, generation=0;
  let topic='', heartbeat=null, heartbeatAt=0, token='', lastRefresh=0, connecting=false, joinRef='', connectedAt=0;
  const dispatch=k=>window.dispatchEvent(new Event('grid-live-'+k));
  function stop(){
    generation++;connecting=false;window.gridLiveConnected=false;joined=false;heartbeat=null;
    if(ws){
      const old=ws;ws=null;
      if(old.readyState===WebSocket.OPEN) old.send(JSON.stringify({topic,event:'phx_leave',payload:{},ref:String(++counter)}));
      old.onclose=null;old.close();
    }
  }
  function signal(){dispatch('room');dispatch('friends');dispatch('duel');}
  function send(channel,event,payload) {
    const ref=String(++counter);ws.send(JSON.stringify({topic:channel,event,payload,ref}));return ref;
  }
  function fail(){
    stop();retryAt=Date.now()+Math.min(60000,2000*2**Math.min(failures++,5));
  }
  async function reconcile(){
    let id;
    try{id=playerId();}catch{return;}
    const visible=!document.hidden && id && ['mpPage','friendsPage','duelPage','homeMenu','duelResult','gameHud'].find(k=>{
      const node=document.getElementById(k);return node&&!node.closest('[hidden]');
    });
    if(owner!==id||scope!==visible){stop();scope=visible;owner=id;retryAt=0;failures=0;}
    if(!visible||connecting||Date.now()<retryAt)return;
    if(ws){
      if(!joined && Date.now()-connectedAt>12000){fail();return;}
      if(!joined)return;
      if(heartbeat && Date.now()-heartbeatAt>12000){fail();return;}
      if(!heartbeat && Date.now()-heartbeatAt>23000){heartbeatAt=Date.now();heartbeat=send('phoenix','heartbeat',{});}
      if(Date.now()-lastRefresh>30000){
        lastRefresh=Date.now();const gen=generation;
        try{const s=await session();if(gen===generation && s.access!==token){token=s.access;send(topic,'access_token',{access_token:token});}}catch{if(gen===generation)fail();}
      }
      return;
    }
    connecting=true;const gen=generation;
    try{
      const s=await session();if(gen!==generation||s.id!==id)return;
      topic='realtime:gg-'+id;token=s.access;
      const sock=new WebSocket(base.replace(/^https:/,'wss:')+'/realtime/v1/websocket?apikey='+encodeURIComponent(key)+'&vsn=1.0.0');
      ws=sock;connectedAt=Date.now();
      sock.onopen=()=>{if(ws!==sock)return;joinRef=send(topic,'phx_join',{access_token:token,config:{broadcast:{self:false},presence:{enabled:false},postgres_changes:[{event:'*',schema:'public',table:'multiplayer_updates',filter:'player=eq.'+id}]}});};
      sock.onmessage=e=>{
        if(ws!==sock)return;
        let m;try{m=JSON.parse(e.data);}catch{return;}
        if(m.event==='phx_reply'&&m.ref===heartbeat){heartbeat=null;return;}
        if(m.event==='phx_reply'&&m.ref===joinRef){
          if(m.payload.status!=='ok'||!m.payload.response?.postgres_changes?.length){fail();return;}
          joined=true;window.gridLiveConnected=true;failures=0;heartbeatAt=lastRefresh=Date.now();signal();
        }else if(m.event==='postgres_changes'){
          const kind=m.payload?.data?.record?.kind;
          if(['room','friends','duel'].includes(kind))dispatch(kind);
        }else if(m.event==='phx_error'||m.event==='phx_close'||(m.event==='system'&&m.payload?.status==='error'))fail();
      };
      sock.onclose=()=>{if(ws===sock)fail();};
    }catch{if(gen===generation)fail();}
    finally{if(gen===generation)connecting=false;}
  }
  setInterval(reconcile,2000);
  document.addEventListener('visibilitychange',reconcile);
  window.addEventListener('online',()=>{retryAt=0;reconcile();});
  window.addEventListener('pagehide',stop);
  reconcile();
}
