(() => {
  'use strict';
  const base = 'https://jhyrzdotzxdseneonocy.supabase.co';
  const apiKey = 'sb_publishable_Evg2ecYXAq-wacqRWNckVQ_XT6UPueJ';
  // The Edge gateway verifies the project's public anonymous JWT before registration.
  const gatewayKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpoeXJ6ZG90enhkc2VuZW9ub2N5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NTc4NDQsImV4cCI6MjExMjEzMzg0NH0._YqugulaKeUmX2_wXju9rFyHr6bDswhU4BxFT6ysJYQ';
  const key = 'grid-genius.player.v1';
  const avatars = ['🦊','🐱','👾','🤖','🦉','🐼','🐲','🦄'];
  const dialog = document.querySelector('#profileDialog');
  const form = dialog.querySelector('form');
  const fields = dialog.querySelector('#profileFields');
  const status = dialog.querySelector('[role=status]');
  const action = dialog.querySelector('#profileSubmit');
  const launcher = document.querySelector('#profileButton');
  let mode, draftCode, busy = false;

  function saved() {
    return JSON.parse(localStorage.getItem(key) || 'null');
  }
  function persist(state) {
    localStorage.setItem(key, JSON.stringify(state));
    label();
  }
  function label() {
    const profile = saved()?.profile;
    launcher.querySelector('small').textContent = profile ? profile.avatar + ' ' + profile.nickname : 'Create or recover';
  }
  const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
  async function credentials(value) {
    const code = value.replace(/[\s-]/g,'').toLowerCase();
    if (!/^[a-f0-9]{40}$/.test(code)) throw Error('Enter all 40 characters of your recovery code.');
    const derive = async purpose => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',
      new TextEncoder().encode('grid-genius/v1/' + purpose + '/' + code))));
    return {account:(await derive('account')).slice(0,40), password:await derive('password')};
  }
  async function request(path, method, body, token, extra = {}) {
    const headers = {apikey:apiKey, 'Content-Type':'application/json', ...extra};
    if (token) headers.Authorization = 'Bearer ' + token;
    let response;
    try {
      response = await fetch(base + path, {method, headers, cache:'no-store',
        body:body === undefined ? undefined : JSON.stringify(body), signal:AbortSignal.timeout(20000)});
    } catch { throw Error('Check your internet connection and try again.'); }
    if (!response.ok) {
      const error = Error(response.status === 429 ? 'Too many attempts. Try again later.' :
        'Could not connect to your profile. Please try again.');
      if(path==='/rest/v1/rpc/mp_hub'){
        const detail=await response.json().catch(()=>({}));
        const messages=['Room is full','Friend invitation required','Leave your current Duel first','All players must be present and ready','Room changed','Leave the multiplayer room first'];
        error.message=messages.includes(detail.message)?detail.message:'Room unavailable. Refresh the lobby and try again.';
      }
      error.status = response.status;
      throw error;
    }
    const content = await response.text();
    return content ? JSON.parse(content) : null;
  }
  function session(data, profile = null) {
    return {id:data.user.id, access:data.access_token, refresh:data.refresh_token,
      expires:Date.now() + data.expires_in * 1000, profile};
  }
  async function access() {
    let state = saved();
    if (!state) throw Error('Recover your profile to continue.');
    if (state.expires > Date.now() + 60000) return state;
    try {
      const data = await request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:state.refresh});
      state = session(data,state.profile);
      persist(state);
      return state;
    } catch (error) {
      if ([400,401,403].includes(error.status)) throw Error('Your session expired. Use your recovery code to sign in again.');
      throw error;
    }
  }
  const profilePath = '/rest/v1/player_profiles';
  async function readProfile(state) {
    const rows = await request(profilePath + '?select=nickname,avatar&id=eq.' + encodeURIComponent(state.id),'GET',undefined,state.access);
    return rows[0] || null;
  }
  function show(next, message = '') {
    mode = next;
    const profile = saved()?.profile;
    fields.replaceChildren();
    action.hidden = next === 'welcome';
    dialog.querySelector('#profileScores').hidden = next !== 'edit' || !profile;
    const edit = next === 'edit' || next === 'create';
    if (edit) {
      fields.innerHTML = '<label>Nickname<input name="nickname" maxlength="24" required autocomplete="off"></label><label>Avatar<select name="avatar"></select></label>';
      form.elements.nickname.value = profile?.nickname || '';
      const names = ['Fox','Cat','Alien','Robot','Owl','Panda','Dragon','Unicorn'];
      avatars.forEach((avatar,i) => form.elements.avatar.add(new Option(avatar + ' ' + names[i],avatar)));
      form.elements.avatar.value = profile?.avatar || avatars[0];
    }
    if (next === 'create') {
      draftCode = hex(crypto.getRandomValues(new Uint8Array(20))).match(/.{5}/g).join('-');
      fields.insertAdjacentHTML('beforeend','<p>Keep this private code somewhere safe. It restores your player on another device.</p><code></code><label><input type="checkbox" required> I’ve saved my recovery code</label>');
      fields.querySelector('code').textContent = draftCode;
    } else { draftCode = null; }
    if (next === 'recover') fields.innerHTML = '<label>Recovery code<input name="code" required maxlength="100" autocomplete="off" autocapitalize="none" spellcheck="false"></label>';
    action.textContent = {create:'Create profile',recover:'Recover profile',edit:'Save profile'}[next] || '';
    dialog.querySelector('#profileCreate').hidden = next !== 'welcome';
    dialog.querySelector('#profileRecover').hidden = next === 'recover' || next === 'create';
    status.textContent = message;
  }
  async function run(task) {
    if (busy) return;
    busy = true;
    dialog.querySelector('fieldset').disabled = true;
    try {
      if (navigator.locks) await navigator.locks.request(key,task);
      else await task();
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; dialog.querySelector('fieldset').disabled = false; }
  }
  launcher.onclick = () => {
    show(saved() ? 'edit' : 'welcome');
    dialog.showModal();
    if (saved()) run(async () => {
      const state = await access();
      state.profile = await readProfile(state);
      persist(state);
      show('edit');
    });
  };
  dialog.querySelector('#profileClose').onclick = () => dialog.close();
  dialog.querySelector('#profileScores').onclick = () => {
    dialog.close();
    document.querySelector('[data-panel="scores"]').click();
  };
  dialog.oncancel = event => { if (busy) event.preventDefault(); };
  dialog.onclose = () => { fields.replaceChildren(); draftCode = null; };
  dialog.querySelector('#profileCreate').onclick = () => show('create');
  dialog.querySelector('#profileRecover').onclick = () => show('recover');
  form.onsubmit = event => {
    event.preventDefault();
    const nickname = form.elements.nickname?.value.trim();
    const avatar = form.elements.avatar?.value;
    if (mode !== 'recover' && !nickname) { status.textContent = 'Enter a nickname.'; return; }
    run(async () => {
      status.textContent = 'Connecting…';
      let state;
      if (mode === 'edit') state = await access();
      else {
        const creds = await credentials(mode === 'create' ? draftCode : form.elements.code.value);
        if (mode === 'create') await request('/functions/v1/register-player','POST',creds,gatewayKey);
        let data;
        try {
          data = await request('/auth/v1/token?grant_type=password','POST',{email:creds.account + '@players.invalid',password:creds.password});
        } catch (error) {
          if (error.status === 400) throw Error('Sign-in failed. Check your recovery code and try again.');
          throw error;
        }
        state = session(data);
        state.profile = await readProfile(state);
        persist(state);
        if (mode === 'recover') {
          show('edit',state.profile ? 'Profile recovered.' : 'Player recovered. Choose your nickname and avatar.');
          return;
        }
      }
      // Read the row again so a retry after a lost write response is safe.
      const existing = await readProfile(state);
      const path = existing ? profilePath + '?id=eq.' + encodeURIComponent(state.id) : profilePath;
      const row = existing ? {nickname,avatar} : {id:state.id,nickname,avatar};
      const rows = await request(path,existing ? 'PATCH' : 'POST',row,state.access,{Prefer:'return=representation'});
      if (rows?.length !== 1) throw Error('Profile was not saved. Try again.');
      state.profile = {nickname:rows[0].nickname,avatar:rows[0].avatar};
      persist(state);
      show('edit','Profile saved.');
    });
  };
  const playerId = () => saved()?.profile ? saved().id : null;
  function playerRpc(owner, name, body) {
    async function rpc() {
      const state = await access();
      if (state.id !== owner) throw Error('Profile changed.');
      return request('/rest/v1/rpc/' + name,'POST',body,state.access);
    }
    return navigator.locks ? navigator.locks.request(key,rpc) : rpc();
  }
  installClassicScores(playerId, playerRpc);
 
  const duel = document.querySelector('#duelPage');
  const lobbyStatus = duel.querySelector('[role=status]');
  let room = null, polling = null, lobbyBusy = false, launched=false, roundId=null, resultShown=false, resultBusy=false, pendingCells=null, ready=false;
  function showRoom(data) {
    room = data.code;
    duel.querySelector('#duelCode').textContent = room;
    duel.querySelector('#duelHost').textContent = data.host.avatar+' '+data.host.nickname;
    duel.querySelector('#duelGuest').textContent = data.guest ? data.guest.avatar+' '+data.guest.nickname : 'Waiting for opponent…';
    duel.querySelector('#duelEntry').hidden = true;
    duel.querySelector('#duelRoom').hidden = false;
    lobbyStatus.textContent = data.guest ? 'Both players connected. Waiting for host to start.' : 'Share the room code with your opponent.';
  }
  async function resultPoll(){if(resultBusy||!room||!launched)return;resultBusy=true;const code=room;const submitted=pendingCells;try{const task=async()=>{const state=await access();return request('/rest/v1/rpc/duel_live','POST',{room_code:code,round_start:roundId,progress:window.duelProgress(),cells:submitted,ready,puzzle:null},state.access)};const before=Date.now();let d=await (navigator.locks?navigator.locks.request(key,task):task());if(room!==code||!launched)return;if(pendingCells===submitted)pendingCells=null;if(d.starts_at!==roundId){beginMatch(d,before,Date.now());return}window.showOpponentProgress(d.opponent_name,d.opponent_progress);if(d.winner!==null&&!resultShown){resultShown=true;window.finishDuel(d)}if(d.both_ready&&d.host){const puzzle=window.prepareDuelPuzzle();const task=async()=>{const state=await access();return request('/rest/v1/rpc/duel_result','POST',{room_code:code,round_start:roundId,puzzle},state.access)};const b=Date.now();d=await (navigator.locks?navigator.locks.request(key,task):task());if(room===code&&launched&&d.starts_at!==roundId)beginMatch(d,b,Date.now())}}catch(e){if(pendingCells)document.querySelector('#status').textContent='Confirming result…';}finally{resultBusy=false}}
function beginMatch(d,before,after){roundId=Math.floor(Number(d.starts_at));resultShown=false;pendingCells=null;ready=false;launched=true;clearInterval(polling);window.launchDuel(d.blockers,Number(d.starts_at)-Number(d.server_now)+(before+after)/2,saved()?.profile?.nickname);polling=setInterval(()=>{if(!document.hidden)resultPoll()},1500);}
window.addEventListener('duel-finish',e=>{if(launched){pendingCells=e.detail;resultPoll()}});
document.querySelector('#duelRematch').onclick=()=>{ready=true;document.querySelector('#duelRematch').disabled=true;document.querySelector('#duelRematch').textContent='Waiting for opponent…';resultPoll()};
async function roundRpc(puzzle=null){const task=async()=>{const state=await access();return request('/rest/v1/rpc/duel_round','POST',{room_code:room,puzzle},state.access)};const before=Date.now();const data=await (navigator.locks?navigator.locks.request(key,task):task());const after=Date.now();if(data.starts_at&&!launched){beginMatch(data,before,after);}return data;}
  async function lobbyRpc(action, code) {
    const task = async () => {
      const state = await access();
      if (!state.profile) throw Error('Create a player profile first.');
      return request('/rest/v1/rpc/duel_lobby','POST',{action,room_code:code||null},state.access);
    };
    return navigator.locks ? navigator.locks.request(key,task) : task();
  }
  async function lobbyAction(action, code) {
    if(lobbyBusy)return;
    lobbyBusy=true;
    duel.querySelectorAll('button').forEach(b=>b.disabled=true);
    try {
      const data=await lobbyRpc(action,code);
      if(action==='leave'){room=null;clearInterval(polling);duel.querySelector('#duelEntry').hidden=false;duel.querySelector('#duelRoom').hidden=true;lobbyStatus.textContent='Room left.';}
      else {showRoom(data);const round=await roundRpc();duel.querySelector('#duelStart').hidden=!round.host||!data.guest||!!round.starts_at;if(action!=='status'&&!launched){clearInterval(polling);polling=setInterval(()=>{if(!document.hidden&&room)lobbyAction('status',room)},3000);}}
    } catch(e){lobbyStatus.textContent=action==='join'?'Unable to join. Check the code, profile and connection.':action==='status'?'Room unavailable or connection interrupted.':'Unable to connect. Check your profile and internet.';}
    finally {lobbyBusy=false;duel.querySelectorAll('button').forEach(b=>b.disabled=false);}
  }
  const openLegacyDuel = () => {
    if(!saved()?.profile){launcher.click();return;}
    document.querySelector('#homeMenu').hidden=true;duel.hidden=false;
    if(room)lobbyAction('status',room);
  };
  duel.querySelector('#duelCreate').onclick=()=>{launched=false;lobbyAction('create')};
  duel.querySelector('#duelStart').onclick=async()=>{if(lobbyBusy)return;lobbyBusy=true;try{await roundRpc(window.prepareDuelPuzzle());}catch(e){lobbyStatus.textContent='Could not start. Try again.';}finally{lobbyBusy=false;}};
  window.addEventListener('duel-exit',()=>{const old=room;room=null;launched=false;roundId=null;pendingCells=null;ready=false;clearInterval(polling);if(old)lobbyRpc('leave',old).catch(()=>{});duel.querySelector('#duelEntry').hidden=false;duel.querySelector('#duelRoom').hidden=true;});
  duel.querySelector('#duelJoin').onclick=()=>{const c=duel.querySelector('#duelInput').value.trim().toUpperCase();if(!/^[A-F0-9]{12}$/.test(c)){lobbyStatus.textContent='Enter the 12-character room code.';return;}launched=false;lobbyAction('join',c)};
  duel.querySelector('#duelLeave').onclick=()=>lobbyAction('leave',room);
  duel.querySelector('#duelBack').onclick=async()=>{if(room)await lobbyAction('leave',room);clearInterval(polling);room=null;duel.querySelector('#duelEntry').hidden=false;duel.querySelector('#duelRoom').hidden=true;duel.hidden=true;document.querySelector('#homeMenu').hidden=false;};
  const homeMenu = document.querySelector('#homeMenu');
  const friendsPage = document.querySelector('#friendsPage');
  const available = () => !document.hidden && !document.querySelector('dialog[open]') &&
    document.querySelector('#studioSplash').hidden && (!homeMenu.hidden || !friendsPage.hidden) &&
    document.querySelector('main').hidden && duel.hidden && !room && !launched && !lobbyBusy;
  async function enterFriendLobby(code, owner) {
    if (!available() || playerId() !== owner) return false;
    const data = await lobbyRpc('status',code);
    if (!available() || playerId() !== owner) return false;
    friendsPage.hidden = true;
    homeMenu.hidden = true;
    duel.hidden = false;
    launched = false;
    showRoom(data);
    duel.querySelector('#duelStart').hidden = true;
    clearInterval(polling);
    polling = setInterval(() => { if (!document.hidden && room) lobbyAction('status',room); },3000);
    await lobbyAction('status',code);
    return true;
  }
  // Social polling must not hold the session lock during a network round trip.
  async function socialRpc(owner,name,body) {
    const state = await (navigator.locks ? navigator.locks.request(key,access) : access());
    if (state.id !== owner) throw Error('Profile changed.');
    return request('/rest/v1/rpc/'+name,'POST',body,state.access);
  }
  installFriends(playerId,socialRpc,available,enterFriendLobby,
    () => !!(room || launched || !duel.hidden || !document.querySelector('main').hidden));
  installMultiplayer(playerId,socialRpc,openLegacyDuel);
  window.addEventListener('grid-live-duel',() => {
    if (launched) resultPoll();
    else if (room && !duel.hidden) lobbyAction('status',room);
  });
  installMultiplayerLive(base,apiKey,playerId,() =>
    navigator.locks ? navigator.locks.request(key,access) : access());
  try { label(); } catch { /* Storage restrictions must never prevent Classic Mode. */ }
})();
