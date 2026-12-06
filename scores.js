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
    current.finish = {run:current.id,cells:detail,elapsed_ms:Math.max(1,Math.round(performance.now()-current.start))};
    finish(current);
  });
  const panel = document.querySelector('#menuPanel');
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
  async function openScores() {
    const root = document.createElement('section');
    panel.replaceChildren(root);
    panel.hidden = false;
    line(root,'strong','Classic high scores');
    const owner = playerId();
    if (!owner) {
      line(root,'p','Create or recover a player profile to record times and see the leaderboard.');
      button(root,'Open Player Profile',() => document.querySelector('#profileButton').click());
      return;
    }
    const content = line(root,'div','Loading times…');
    try {
      const data = await call(owner,'classic_scores',{});
      content.replaceChildren();
      line(content,'p','Personal best · ' + (data.best === null ? 'No finish yet' : time(data.best)));
      line(content,'strong','Top 10 players');
      if (!data.leaders.length) line(content,'p','No shared times yet.');
      const list = document.createElement('ol');
      content.append(list);
      for (const row of data.leaders) {
        line(list,'li',row.avatar + ' ' + row.nickname + ' · ' + time(row.time_ms));
      }
      line(content,'p',data.sharing ? 'Your best is shared with other players.' :
        'Join to share your nickname, avatar and best time with other players.');
      const share = button(content,data.sharing ? 'Leave leaderboard' : 'Join leaderboard',async () => {
        share.disabled = true;
        try {
          await call(owner,'share_classic',{enabled:!data.sharing});
          if (root.isConnected) openScores();
        } catch {
          share.disabled = false;
          line(content,'p','Could not confirm the change. Check your connection.');
        }
      });
    } catch {
      content.textContent = 'Could not load high scores. Check your connection or recover your profile.';
      button(content,'Try again',openScores);
    }
  }
  document.querySelector('[data-panel="scores"]').onclick = openScores;
}
