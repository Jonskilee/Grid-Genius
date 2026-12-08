// Profile sessions and token refresh stay in profile.js.
function installClassicScores(playerId, call) {
  const feedback = document.querySelector('#scoreFeedback');
  const note = feedback.querySelector('span');
  const retry = feedback.querySelector('button');
  let current = null;
  function report(run, message, canRetry = false) {
    if (current !== run) return;
    feedback.hidden = !message;
    note.textContent = message;
    retry.hidden = !canRetry;
  }
  function time(ms) {
    const seconds = Math.floor(ms / 1000);
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0') +
      '.' + String(Math.floor(ms % 1000 / 10)).padStart(2,'0');
  }
  window.addEventListener('classic-reset', () => {
    current = null;
    feedback.hidden = true;
  });
  window.addEventListener('classic-start', ({detail}) => {
    const owner = playerId();
    if (!owner) return;
    const run = {owner, id:crypto.randomUUID(), start:performance.now()};
    current = run;
    run.ready = call(owner,'start_classic',{run:run.id,pegs:detail}).then(() => true, () => {
      report(run,'Playing offline or disconnected. This run is unranked.');
      return false;
    });
  });
  async function finish(run) {
    if (run.saving || !(await run.ready)) return;
    run.saving = true;
    report(run,'Saving your time…');
    try {
      const result = await call(run.owner,'finish_classic',run.finish);
      report(run,'Recorded time · ' + time(result));
    } catch {
      report(run,'Time not saved. Retry while this game is open.',true);
    } finally { run.saving = false; }
  }
  retry.onclick = () => { if (current?.finish) finish(current); };
  window.addEventListener('classic-finish', ({detail}) => {
    if (!current || current.finish) return;
    current.finish = {run:current.id,cells:Array.isArray(detail)?detail:detail.cells,elapsed_ms:Math.max(1,Math.round(performance.now()-current.start)+(detail.penaltyMs||0))};
    finish(current);
  });
  const page = document.querySelector('#scoresPage');
  const home = document.querySelector('#homeMenu');
  const host = document.querySelector('#scoresContent');
  const entry = document.querySelector('[data-panel="scores"]');
  function openScores() {
    if (!page.hidden) return;
    document.querySelector('#menuPanel').hidden = true;
    home.hidden = true;
    page.hidden = false;
    window.scrollTo(0,0);
    document.querySelector('#scoresTitle').focus({preventScroll:true});
    refresh();
  }
  function closeScores() {
    page.hidden = true;
    host.replaceChildren();
    home.hidden = false;
    entry.focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  function navigate() {
    if (page.hidden) {
      window.history.pushState({screen:'scores'},'');
      openScores();
    }
  }
  document.querySelector('#scoresBack').onclick = () => window.history.back();
  window.addEventListener('popstate', event => {
    if (event.state?.screen === 'scores' && document.querySelector('main').hidden) openScores();
    else if (!page.hidden) closeScores();
  });
  if (window.history.state?.screen === 'scores') window.history.replaceState(null,'');
  document.querySelector('#profileDialog').addEventListener('close',() => {
    if (!page.hidden) refresh();
  });
  function line(parent, tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    parent.append(node);
    return node;
  }
  function button(parent, label, handler) {
    const node = line(parent,'button',label);
    node.type = 'button';
    node.onclick = handler;
    return node;
  }
  let mode='classic';
  const modes=['classic','duel','series','party'];
  for(const m of modes) document.querySelector('#'+m+'Tab').onclick=()=>{
    mode=m;
    for(const k of modes) document.querySelector('#'+k+'Tab').setAttribute('aria-pressed',String(k===m));
    refresh();
  };
  async function competitive(content, root, owner, category) {
    const duel=category==='duel', party=category==='party';
    const name=duel?'Duel':party?'Party':'Series';
    const data=await call(owner,duel?'duel_scores':'mp_stats',duel?{}:{category});
    if(!root.isConnected)return;
    content.replaceChildren();
    const record=data.personal||{played:0,wins:0};
    const best=line(content,'div','');best.className='scoreBest';
    line(best,'span','Your '+name+' record');
    line(best,'strong',record.wins+(record.wins===1?' win':' wins')+' · '+(record.played-record.wins)+(record.played-record.wins===1?' loss':' losses'));
    const rate=record.played?Math.round(100*record.wins/record.played):0;
    line(content,'p',record.played+' played · '+rate+'% wins');
    if(party)line(content,'p','Best finish · '+(record.best_pos?'#'+record.best_pos:'—'));
    if(duel||party){
      const ms=duel?record.best:record.fastest;
      line(content,'p','Fastest victory · '+(ms==null?'—':time(ms)));
    }
    line(content,'h2','Top 10 '+name+' players');
    if(!data.leaders.length)line(content,'p','No shared '+name+' results yet.');
    const list=line(content,'ol','');list.className='rankList';
    data.leaders.forEach((r,i)=>{
      const item=line(list,'li','');line(item,'span',String(i+1));line(item,'span',r.avatar);
      line(item,'span',r.nickname);line(item,'strong',r.wins+'W / '+r.played+' · '+Math.round(100*r.wins/r.played)+'%');
    });
    const toggle=button(content,data.sharing?'Leave leaderboard':'Join leaderboard',async()=>{
      toggle.disabled=true;
      try {
        await call(owner,duel?'share_duel':'mp_stats',duel?{enabled:!data.sharing}:{category,share:!data.sharing});
        if(root.isConnected)refresh();
      }catch{line(content,'p','Could not update sharing.');toggle.disabled=false;}
    });
  }
  async function refresh() {
    const root = document.createElement('div');
    host.replaceChildren(root);
    const owner = playerId();
    if (!owner) {
      line(root,'p','Create or recover a player profile to record times and see the leaderboard.');
      button(root,'Open Player Profile',() => document.querySelector('#profileButton').click());
      return;
    }
    const content = line(root,'div','Loading times…');
    try {
      if(mode!=='classic'){await competitive(content,root,owner,mode);return;}
      const data = await call(owner,'classic_scores',{});
      content.replaceChildren();
      const best = line(content,'div','');
      best.className = 'scoreBest';
      line(best,'span','Personal best');
      line(best,'strong',data.best === null ? 'No finish yet' : time(data.best));
      line(content,'h2','Top 10 players');
      if (!data.leaders.length) line(content,'p','No shared times yet.');
      const list = document.createElement('ol');
      list.className = 'rankList';
      content.append(list);
      for (const row of data.leaders) {
        const item = line(list,'li','');
        line(item,'span',String(row.ord));
        line(item,'span',row.avatar);
        line(item,'span',row.nickname);
        line(item,'strong',time(row.time_ms));
      }
      line(content,'p',data.sharing ? 'Your best is shared with other players.' :
        'Join to share your nickname, avatar and best time with other players.');
      const share = button(content,data.sharing ? 'Leave leaderboard' : 'Join leaderboard',async () => {
        share.disabled = true;
        try {
          await call(owner,'share_classic',{enabled:!data.sharing});
          if (root.isConnected) refresh();
        } catch {
          share.disabled = false;
          line(content,'p','Could not confirm the change. Check your connection.');
        }
      });
    } catch {
      content.textContent = 'Could not load high scores. Check your connection or recover your profile.';
      button(content,'Try again',refresh);
    }
  }
  entry.onclick = navigate;
}
