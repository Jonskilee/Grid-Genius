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
  let mode='classic';for(const m of ['classic','duel'])document.querySelector('#'+m+'Tab').onclick=()=>{mode=m;for(const k of ['classic','duel'])document.querySelector('#'+k+'Tab').setAttribute('aria-pressed',String(k===m));refresh()};async function refresh() {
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
      if(mode==='duel'){const data=await call(owner,'duel_scores',{});content.replaceChildren();const p=data.personal||{wins:0,played:0,best:null};const best=line(content,'div','');best.className='scoreBest';line(best,'span','Your Duel record');line(best,'strong',p.wins+' wins · '+(p.played-p.wins)+' losses');line(content,'p','Fastest victory: '+(p.best===null?'—':time(p.best)));line(content,'h2','Top 10 Duel players');if(!data.leaders.length)line(content,'p','No shared Duel results yet.');const list=line(content,'ol','');list.className='rankList';data.leaders.forEach((r,i)=>{const item=line(list,'li','');line(item,'span',String(i+1));line(item,'span',r.avatar);line(item,'span',r.nickname);line(item,'strong',r.wins+'W / '+r.played+' · '+Math.round(100*r.wins/r.played)+'%')});button(content,data.sharing?'Leave leaderboard':'Join leaderboard',async()=>{try{await call(owner,'share_duel',{enabled:!data.sharing});if(root.isConnected)refresh()}catch{line(content,'p','Could not update sharing.')}});return}const data = await call(owner,'classic_scores',{});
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
