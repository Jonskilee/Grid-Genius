function installFriends(playerId, rpc, available, enterLobby, playing) {
  const byId = id => document.getElementById(id);
  const page = byId('friendsPage'), home = byId('homeMenu');
  const entry = byId('friendsButton'), badge = entry.querySelector('small');
  const status = byId('friendStatus'), list = byId('friendList');
  let timer, refreshing = false, acting = false, immediate = false;
  let rendered = '', owner = null, myCode = '';
  const grouped = code => code.match(/.{1,4}/g)?.join('-') || code;
  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(refresh,delay);
  }
  function wake() {
    immediate = true;
    if (!refreshing && !acting) schedule(0);
  }
  function add(parent,tag,label) {
    const el = document.createElement(tag);
    el.textContent = label;
    parent.append(el);
    return el;
  }
  async function change(op,code,id=null) {
    if (acting || page.hidden) return;
    const who = playerId();
    acting = true;
    try {
      const message = await rpc(who,'friend_action',{op,friend_code:code,invite_id:id});
      if (playerId() === who) {
        status.textContent = message;
        if (op === 'request' && message === 'Request sent.') byId('friendInput').value = '';
      }
    } catch { status.textContent = 'Could not confirm the change. Check your connection.'; }
    finally { acting = false; wake(); }
  }
  function group(title,rows,kind) {
    if (!rows.length && kind !== 'friend') return;
    add(list,'h2',title);
    if (!rows.length) add(list,'p','Add a friend using their friend code.');
    for (const person of rows) {
      const row = add(list,'div','');
      row.className = 'friendRow';
      add(row,'strong',person.avatar + ' ' + person.nickname);
      if (kind === 'friend') {
        const presence = add(row,'small',person.online ? '● Online' : '○ Offline');
        if (person.online) presence.className = 'online';
      }
      const actions = add(row,'div','');
      actions.className = 'friendActions';
      const button = (label,op,invitation=null) => {
        const el = add(actions,'button',label);
        el.type = 'button';
        el.onclick = () => {
          if (op === 'remove' && !confirm('Remove ' + person.nickname + ' from your friends?')) return;
          change(op,person.code,invitation);
        };
      };
      if (kind === 'invitation') {
        button('Accept Duel','join',person.invite.id);
        button('Decline','dismiss',person.invite.id);
      } else if (kind === 'incoming') {
        button('Accept','accept'); button('Decline','decline');
      } else if (kind === 'outgoing') button('Cancel request','cancel');
      else {
        if (!person.invite) button('Challenge to Duel','challenge');
        else if (person.invite.outgoing && !person.invite.room) button('Cancel Duel invitation','dismiss',person.invite.id);
        button('Remove friend','remove');
      }
    }
  }
  function display(data) {
    const rows = data.people;
    const incoming = rows.filter(p => p.relation === 'incoming');
    const invitations = rows.filter(p => p.invite && !p.invite.room && !p.invite.outgoing);
    badge.textContent = invitations.length ? invitations[0].avatar + ' ' + invitations[0].nickname + ' invites you' :
      incoming.length ? incoming.length + ' incoming' : 'Requests & Duels';
    myCode = data.code;
    byId('myFriendCode').textContent = grouped(myCode);
    const signature = JSON.stringify(rows);
    if (page.hidden || signature === rendered) return;
    rendered = signature;
    list.replaceChildren();
    group('Duel invitations',invitations,'invitation');
    group('Incoming requests',incoming,'incoming');
    group('Outgoing requests',rows.filter(p=>p.relation==='outgoing'),'outgoing');
    group('Your friends',rows.filter(p=>p.relation==='friend'),'friend');
  }
  async function refresh() {
    if (refreshing || acting) { immediate = true; return; }
    immediate = false;
    refreshing = true;
    try {
      const who = playerId();
      if (owner !== who) {
        owner = who; rendered = ''; myCode = '';
        list.replaceChildren(); byId('myFriendCode').textContent = '';
        badge.textContent = 'Requests & Duels'; status.textContent = '';
      }
      if (!who || document.hidden) return;
      const busy = playing();
      const data = await rpc(who,'friends_state',{in_game:busy});
      if (who !== playerId() || busy || acting) return;
      display(data);
      if (status.dataset.network) { status.textContent = ''; delete status.dataset.network; }
      const matched = data.people.find(p=>p.invite?.room);
      if (matched && available() && await enterLobby(matched.invite.room,who)) {
        await rpc(who,'friend_action',{op:'ack',friend_code:matched.code,invite_id:matched.invite.id});
      }
    } catch {
      if (!page.hidden && !acting) {
        status.textContent = 'Connection interrupted. Reconnecting…'; status.dataset.network = '1';
      }
    } finally {
      refreshing = false;
      schedule(immediate ? 0 : document.hidden || playing() ? 25000 : window.gridLiveConnected ? 25000 : 8000);
    }
  }
  entry.onclick = () => {
    if (!playerId()) { byId('profileButton').click(); return; }
    byId('menuPanel').hidden = true;
    page.hidden = false; home.hidden = true; rendered = '';
    window.scrollTo(0,0); byId('friendsTitle').focus(); wake();
  };
  byId('friendsBack').onclick = () => {
    page.hidden = true; home.hidden = false; entry.focus(); wake();
  };
  byId('addFriend').onsubmit = event => {
    event.preventDefault();
    const code = byId('friendInput').value.trim().replace(/[-\s]/g,'').toUpperCase();
    if (!/^[0-9A-F]{16}$/.test(code)) { status.textContent = 'Enter the 16-character friend code.'; return; }
    change('request',code);
  };
  byId('copyFriendCode').onclick = async () => {
    if (!myCode) return;
    try { await navigator.clipboard.writeText(grouped(myCode)); status.textContent = 'Friend code copied.'; }
    catch { status.textContent = 'Press and hold your friend code to copy it.'; }
  };
  document.addEventListener('visibilitychange',wake);
  byId('profileDialog').addEventListener('close',wake);
  window.addEventListener('classic-start',wake);
  window.addEventListener('duel-exit',wake);
  byId('homeBack').addEventListener('click',wake);
  byId('duelBack').addEventListener('click',wake);
  window.addEventListener('grid-live-friends',wake);
  schedule(1000);
}
