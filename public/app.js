'use strict';
// King of Clubs — phone client.

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-AU');
const TEAM = { red: 'Red', blue: 'Blue' };
const other = (t) => (t === 'red' ? 'blue' : 'red');

const S = {
  sess: loadSess(), state: null, offset: 0, es: null, seenEvent: 0,
  guard: null, holding: false, holdTimer: null, baseBuilt: false,
  scanner: null, scanBusy: false, pending: false, homeTab: 'join',
};

function loadSess() { try { return JSON.parse(localStorage.getItem('koc-session')); } catch { return null; } }
function saveSess(s) {
  S.sess = s;
  try { s ? localStorage.setItem('koc-session', JSON.stringify(s)) : localStorage.removeItem('koc-session'); } catch {}
}
const now = () => Date.now() + S.offset;

// ---------- network ----------

async function post(path, body) {
  let r;
  try {
    r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('No connection to the game server.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}

// Sends a game action. Returns the response, or null after showing the error.
async function act(type, extra = {}, quiet = false) {
  try {
    const j = await post('/api/action', { game: S.sess.game, secret: S.sess.secret, type, ...extra });
    if (j.message && !quiet) toast(j.message, 'info');
    return j;
  } catch (e) {
    if (!quiet || type !== 'hold') toast(e.message, 'error');
    return null;
  }
}

function connect() {
  if (S.es) S.es.close();
  S.es = null;
  S.state = null;
  if (!S.sess) return render();
  const q = `game=${encodeURIComponent(S.sess.game)}&secret=${encodeURIComponent(S.sess.secret)}`;
  const es = new EventSource('/api/stream?' + q);
  S.es = es;
  es.onopen = () => setConn(true);
  es.onerror = () => setConn(false);
  es.onmessage = (e) => {
    const st = JSON.parse(e.data);
    S.offset = st.serverNow - Date.now();
    const first = !S.state;
    S.state = st;
    setConn(true);
    handleEvents(st, first);
    render();
  };
  es.addEventListener('gone', () => {
    es.close();
    S.es = null;
    saveSess(null);
    S.state = null;
    toast('That game has ended or your session expired.', 'error');
    render();
  });
  render();
}

function setConn(ok) { const c = $('#conn'); c.className = 'conn ' + (ok ? 'ok' : 'bad'); }

function handleEvents(st, first) {
  const events = st.events || [];
  const maxId = events.reduce((m, e) => Math.max(m, e.id), 0);
  if (first) { S.seenEvent = maxId; return; }
  for (const e of events) {
    if (e.id <= S.seenEvent) continue;
    toast(e.text, e.kind);
    buzz(e.kind);
  }
  S.seenEvent = Math.max(S.seenEvent, maxId);
}

function buzz(kind) {
  if (!navigator.vibrate) return;
  const p = { battle: [120, 60, 120], win: [60], loss: [200], eliminated: [400, 100, 400], alert: [80, 40, 80, 40, 80], start: [200] }[kind];
  if (p) navigator.vibrate(p);
}

function toast(text, kind = 'info') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'eliminated' ? 6000 : 3800);
}

// ---------- QR ----------

function qrSvg(code) {
  if (!window.qrcode) return `<div class="center" style="color:#000;padding:20px">QR unavailable<br><b>${esc(code)}</b></div>`;
  const q = qrcode(0, 'M');
  q.addData('KOC:' + code);
  q.make();
  return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
}

// ---------- rendering ----------

function render() {
  const app = $('#app');
  const st = S.state;
  document.body.dataset.team = st?.me?.team || st?.base?.team || '';

  // Don't wipe out what someone is typing; render once they leave the field.
  const ae = document.activeElement;
  if (st && ae && ae.tagName === 'INPUT' && app.contains(ae)) { S.pending = true; return; }

  if (!S.sess) { S.baseBuilt = false; return renderHome(app); }
  if (!st) { S.baseBuilt = false; app.innerHTML = '<p class="center muted" style="padding-top:40vh">Connecting…</p>'; return; }
  if (st.role === 'base') return renderBase(app, st);
  S.baseBuilt = false;
  if (st.phase === 'over') return renderResults(app, st);
  if (st.phase === 'lobby') return renderLobby(app, st);
  if (st.role === 'host') return renderHostGame(app, st);
  return renderPlayerGame(app, st);
}

document.addEventListener('focusout', () => {
  if (S.pending) { S.pending = false; setTimeout(render, 0); }
});

function renderHome(app) {
  const urlCode = (location.pathname.match(/\/join\/(\d{4})/) || [])[1] || '';
  const tab = S.homeTab;
  app.innerHTML = `
    <div class="brand">
      <div class="suit">♣</div>
      <h1>King of Clubs</h1>
      <p class="muted">Real-life team tag. Steal points, raid bases, survive.</p>
    </div>
    <div class="seg" style="margin-top:18px">
      <button data-act="tab" data-tab="join" class="${tab === 'join' ? 'on' : ''}">Join</button>
      <button data-act="tab" data-tab="host" class="${tab === 'host' ? 'on' : ''}">Host</button>
      <button data-act="tab" data-tab="base" class="${tab === 'base' ? 'on' : ''}">Base device</button>
    </div>

    <form class="card" data-form="join" ${tab === 'join' ? '' : 'hidden'}>
      <label>Game code</label>
      <input name="game" inputmode="numeric" maxlength="4" placeholder="1234" value="${esc(urlCode)}" required>
      <label>Your name</label>
      <input name="name" maxlength="20" placeholder="Arisu" autocomplete="nickname" required>
      <label>Team</label>
      <select name="team"><option value="">Auto (balance teams)</option><option value="red">Red</option><option value="blue">Blue</option></select>
      <div class="spacer"></div>
      <button>Join game</button>
    </form>

    <form class="card" data-form="host" ${tab === 'host' ? '' : 'hidden'}>
      <label>Your name</label>
      <input name="name" maxlength="20" placeholder="Usagi" autocomplete="nickname">
      <label class="check"><input type="checkbox" name="plays" checked> I'm playing too</label>
      <p class="muted small">Untick to run the game from the sidelines with a live view of every score.</p>
      <div class="spacer"></div>
      <button>Create game</button>
    </form>

    <form class="card" data-form="base" ${tab === 'base' ? '' : 'hidden'}>
      <p class="muted small">Leave one phone or tablet at each team's base. Players scan it to reactivate or raid it, and guards hold it for infinite points.</p>
      <label>Game code</label>
      <input name="game" inputmode="numeric" maxlength="4" placeholder="1234" value="${esc(urlCode)}" required>
      <label>This base belongs to</label>
      <select name="team"><option value="red">Red team</option><option value="blue">Blue team</option></select>
      <div class="spacer"></div>
      <button>Set up base</button>
    </form>`;
}

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const f = Object.fromEntries(new FormData(form));
  const btn = form.querySelector('button');
  btn.disabled = true;
  try {
    let r;
    if (form.dataset.form === 'join') {
      r = await post('/api/join', { game: f.game, name: f.name, team: f.team || null });
      saveSess({ game: r.game, secret: r.secret, kind: 'player' });
    } else if (form.dataset.form === 'host') {
      const plays = !!f.plays;
      if (plays && !String(f.name || '').trim()) throw new Error('Enter your name to play.');
      r = await post('/api/create', { name: f.name, plays });
      saveSess({ game: r.game, secret: r.secret, kind: plays ? 'player' : 'host' });
    } else {
      r = await post('/api/base', { game: f.game, team: f.team });
      saveSess({ game: r.game, secret: r.secret, kind: 'base' });
    }
    history.replaceState(null, '', '/');
    connect();
  } catch (err) {
    toast(err.message, 'error');
    btn.disabled = false;
  }
});

function playerRow(p, { points = false, kick = false, adjust = false } = {}) {
  const dot = p.eliminated ? 'out' : p.active ? '' : 'inactive';
  const status = p.eliminated ? 'out' : p.inBattle ? 'battle' : !p.active ? 'inactive' : '';
  return `<li>
    <span><span class="dot ${dot}"></span><span class="${p.eliminated ? 'out-name' : ''}">${esc(p.name)}</span>
      ${status ? `<span class="tag"> ${status}</span>` : ''}</span>
    <span class="row" style="flex:0 0 auto">
      ${points ? `<span class="pts">${fmt(p.points)}</span>` : ''}
      ${kick ? `<button class="small danger" data-act="kick" data-id="${p.id}">✕</button>` : ''}
      ${adjust ? `<button class="small ghost" data-act="adjust" data-id="${p.id}" data-name="${esc(p.name)}">±</button>` : ''}
    </span>
  </li>`;
}

function renderLobby(app, st) {
  const me = st.me;
  const hostOnly = st.role === 'host';
  const roster = (t) => {
    if (hostOnly) return st.players.filter((p) => p.team === t);
    return t === me.team ? st.team : st.enemies;
  };
  const teamCard = (t) => {
    const list = roster(t);
    const showPts = hostOnly || (me && me.team === t);
    return `<div class="card ${t}">
      <h2>${TEAM[t]} <span class="muted small">${list.length}</span></h2>
      <ul class="list">${list.map((p) => playerRow(p, { points: showPts, kick: st.isHost && p.id !== me?.id })).join('') || '<li class="muted small">No one yet</li>'}</ul>
      <p class="muted small">Base device: ${st.baseDevices[t] ? '✓ connected' : '— not set up'}</p>
    </div>`;
  };
  app.innerHTML = `
    <div class="topbar"><span class="chip ${me ? me.team : ''}">${me ? TEAM[me.team] + ' team' : 'Host'}</span><span class="muted small">Lobby</span></div>
    <div class="card center">
      <p class="muted small">Game code</p>
      <div class="gamecode">${esc(st.game)}</div>
      <p class="muted small">Everyone joins at this site with this code.</p>
    </div>
    <div class="teams stack">${teamCard('red')}${teamCard('blue')}</div>
    ${me ? `
      <div class="spacer"></div>
      <div class="row">
        <button class="ghost" data-act="switch">Switch to ${TEAM[other(me.team)]}</button>
        <button class="team" data-act="split">Edit team split</button>
      </div>
      <p class="muted small center">Your team shares ${fmt(st.rules.teamPoints)} points. Everyone needs at least ${st.rules.minPoints}. The split resets to even when someone joins or leaves.</p>` : ''}
    ${st.isHost ? `
      <h3>Host</h3>
      <div class="card">
        <label>Game length (minutes)</label>
        <input id="minutes" type="number" inputmode="numeric" min="1" max="180" value="${st.minutes}">
        <div class="spacer"></div>
        <button class="ghost" data-act="print">Print item, base & badge codes</button>
        <div class="spacer"></div>
        <button class="big" data-act="start">Start game</button>
      </div>` : `<p class="center muted" style="margin-top:20px">Waiting for the host to start…</p>`}
    <div class="spacer"></div>
    <button class="danger" data-act="leave">Leave game</button>`;
  const m = $('#minutes');
  if (m) m.addEventListener('change', () => act('setMinutes', { minutes: m.value }, true));
}

function timerHtml(st) {
  return `<span class="timer" data-until="${st.endsAt}">--:--</span>`;
}

function renderPlayerGame(app, st) {
  const me = st.me;
  const b = st.battle;
  const cls = (me.eliminated ? 'eliminated' : st.guarding ? 'guarding' : me.active ? 'active' : 'inactive') + (b ? ' battling' : '');
  const stateText = me.eliminated ? 'Eliminated' : st.guarding ? '∞ Guarding base' : b ? 'In battle' : me.active ? 'Active' : 'Inactive';
  const hint = me.eliminated ? 'You are out. Cheer your team on.'
    : !me.active ? 'Touch your base and scan its code to reactivate.'
    : st.guarding ? 'You have infinite points while you hold the base.'
    : b ? 'Keep contact. The battle settles when the countdown ends.'
    : 'Tag an enemy, then scan their code.';
  let battle = '';
  if (b) {
    const mine = b.sides[me.team];
    const theirs = b.sides[other(me.team)];
    const lead = mine.names[0];
    battle = `<div class="card battle">
      <h2>⚔ Battle</h2>
      <div class="count" data-until="${b.resolveAt}" data-secs>…</div>
      <div class="versus">
        <div class="side ${me.team}"><b>${mine.names.map(esc).join(' + ')}</b><div class="pts">${fmt(mine.total)}</div></div>
        <div class="muted">vs</div>
        <div class="side ${other(me.team)}"><b>${theirs.names.map(esc).join(' + ')}</b><div class="pts">?</div></div>
      </div>
      <p class="small">Holding hands? Teammates scan <b>${esc(lead)}</b>'s code now to add their points.</p>
      <button class="ghost" data-act="resolve">Fight now</button>
    </div>`;
  }
  app.innerHTML = `
    <div class="topbar"><span class="chip ${me.team}">${TEAM[me.team]}</span>${timerHtml(st)}</div>
    <div class="card status ${cls}">
      <div class="name">${esc(me.name)}</div>
      <div class="points">${fmt(me.points)}</div>
      <div class="state">${stateText}</div>
      <p class="muted small">${hint}</p>
    </div>
    ${battle}
    ${me.eliminated ? '' : `<div class="row">
      <button class="team big" data-act="scan">Scan</button>
      <button class="ghost big" data-act="mycode">My code</button>
    </div>`}
    <h3>${TEAM[me.team]} team · ${fmt(st.teamTotal)}</h3>
    <div class="card"><ul class="list">${st.team.map((p) => playerRow(p, { points: true })).join('')}</ul></div>
    <h3>${TEAM[other(me.team)]} team</h3>
    <div class="card"><ul class="list">${st.enemies.map((p) => playerRow(p)).join('')}</ul></div>
    <h3>Feed</h3>
    <div class="feed">${(st.events || []).slice(-6).reverse().map((e) => `<div>${esc(e.text)}</div>`).join('') || '<div>Nothing yet.</div>'}</div>
    ${st.isHost ? `<h3>Host</h3>
      <div class="row"><button class="ghost" data-act="print">Print codes</button><button class="danger" data-act="end">End game</button></div>` : ''}`;
  tickTimers();
}

function renderHostGame(app, st) {
  const byTeam = (t) => st.players.filter((p) => p.team === t).sort((a, b) => b.points - a.points);
  app.innerHTML = `
    <div class="topbar"><span class="chip">Host</span>${timerHtml(st)}</div>
    <div class="card totals">
      <div class="red"><div class="muted small">Red</div><div class="n">${fmt(st.totals.red)}</div><div class="small muted">${st.guards.red ? '∞ ' + esc(st.guards.red) + ' guarding' : ''}</div></div>
      <div class="blue"><div class="muted small">Blue</div><div class="n">${fmt(st.totals.blue)}</div><div class="small muted">${st.guards.blue ? '∞ ' + esc(st.guards.blue) + ' guarding' : ''}</div></div>
    </div>
    ${st.battles.map((b) => `<div class="card battle">
      <div class="versus">
        <div class="side red"><b>${b.sides.red.names.map(esc).join(' + ')}</b><div class="pts">${fmt(b.sides.red.total)}</div></div>
        <div class="count" data-until="${b.resolveAt}" data-secs style="font-size:22px">…</div>
        <div class="side blue"><b>${b.sides.blue.names.map(esc).join(' + ')}</b><div class="pts">${fmt(b.sides.blue.total)}</div></div>
      </div></div>`).join('')}
    <div class="teams">
      ${['red', 'blue'].map((t) => `<div class="card ${t}"><h2>${TEAM[t]}</h2><ul class="list">${byTeam(t).map((p) => playerRow(p, { points: true, adjust: true })).join('')}</ul></div>`).join('')}
    </div>
    <h3>Items</h3>
    <div class="card"><ul class="list">${st.host.items.map((i) => `<li><span>♣ ${fmt(i.value)}</span><span class="muted">${i.found ? esc(i.foundBy) : 'hidden'}</span></li>`).join('')}</ul></div>
    <h3>Log</h3>
    <div class="feed">${st.log.slice().reverse().map((l) => `<div>${esc(l.text)}</div>`).join('')}</div>
    <div class="spacer"></div>
    <div class="row"><button class="ghost" data-act="print">Print codes</button><button class="danger" data-act="end">End game</button></div>`;
  tickTimers();
}

function renderResults(app, st) {
  const r = st.result;
  const why = { time: 'Time ran out.', elimination: 'The other team was wiped out.', host: 'The host ended the game.' }[r.reason] || '';
  const meTeam = st.me?.team;
  const title = !r.winner ? "It's a draw" : `${TEAM[r.winner]} wins`;
  const sub = meTeam && r.winner ? (meTeam === r.winner ? 'Your team survived.' : 'Game over.') : '';
  const byTeam = (t) => st.finalPlayers.filter((p) => p.team === t).sort((a, b) => b.points - a.points);
  app.innerHTML = `
    <div class="banner ${r.winner || ''}"><div class="suit">♣</div><h1>${title}</h1><p class="muted">${why} ${sub}</p></div>
    <div class="card totals">
      <div class="red"><div class="muted small">Red</div><div class="n">${fmt(r.totals.red)}</div></div>
      <div class="blue"><div class="muted small">Blue</div><div class="n">${fmt(r.totals.blue)}</div></div>
    </div>
    <div class="teams">
      ${['red', 'blue'].map((t) => `<div class="card ${t}"><h2>${TEAM[t]}</h2><ul class="list">${byTeam(t).map((p) => playerRow(p, { points: true })).join('')}</ul></div>`).join('')}
    </div>
    <h3>Items</h3>
    <div class="card"><ul class="list">${st.items.map((i) => `<li><span>♣ ${fmt(i.value)}</span><span class="muted">${i.foundBy ? esc(i.foundBy) : 'never found'}</span></li>`).join('')}</ul></div>
    <button data-act="leave">New game</button>`;
}

// ---------- base device ----------

function renderBase(app, st) {
  if (!S.baseBuilt) {
    S.baseBuilt = true;
    app.innerHTML = `
      <div class="topbar"><span class="chip ${st.base.team}">${TEAM[st.base.team]} base</span><span id="base-timer"></span></div>
      <div class="base-qr">${qrSvg(st.base.code)}</div>
      <div class="code-text">${esc(st.base.code)}</div>
      <p class="center muted small">${TEAM[st.base.team]} players: scan to reactivate. Enemies: scan for +10,000.</p>
      <div id="base-body"></div>
      <h3>Who's guarding?</h3>
      <div class="guards" id="guards"></div>
      <div class="pad" id="pad">Choose a guard first</div>
      <p class="center muted small">Keep a finger on the pad while you guard. Let go and the infinite points are gone.</p>
      <div class="spacer"></div>
      <button class="danger" data-act="leave">Remove this base device</button>`;
    setupPad($('#pad'));
  }
  const body = $('#base-body');
  if (st.phase === 'lobby') body.innerHTML = '<p class="center">Waiting for the game to start…</p>';
  else if (st.phase === 'over') body.innerHTML = `<div class="card center"><h2>${st.result.winner ? TEAM[st.result.winner] + ' wins' : 'Draw'}</h2><p class="muted">Red ${fmt(st.result.totals.red)} · Blue ${fmt(st.result.totals.blue)}</p></div>`;
  else body.innerHTML = '';
  $('#base-timer').innerHTML = st.phase === 'running' ? timerHtml(st) : '';

  const guards = st.team.filter((p) => !p.eliminated);
  if (S.guard && !guards.some((p) => p.id === S.guard)) { S.guard = null; stopHold(); }
  $('#guards').innerHTML = guards.map((p) => `<button data-act="guard" data-id="${p.id}" class="${S.guard === p.id ? 'on' : ''}">${esc(p.name)}</button>`).join('') || '<p class="muted small">No players left.</p>';
  updatePad();
  tickTimers();
}

function updatePad() {
  const pad = $('#pad');
  if (!pad || !S.state) return;
  const st = S.state;
  const g = st.team.find((p) => p.id === S.guard);
  pad.classList.toggle('ready', !!g && st.phase === 'running' && !S.holding);
  if (st.phase !== 'running') pad.textContent = 'Guarding opens when the game starts';
  else if (!g) pad.textContent = 'Choose a guard first';
  else if (S.holding) pad.textContent = st.base.holder ? `∞ ${st.base.holder} has infinite points` : '∞ Connecting…';
  else pad.textContent = `Hold here to guard as ${g.name}`;
}

function setupPad(pad) {
  pad.addEventListener('pointerdown', (e) => {
    if (!S.guard || S.state?.phase !== 'running') return;
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch {}
    startHold();
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(ev, stopHold);
  pad.addEventListener('contextmenu', (e) => e.preventDefault());
  pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
}

function startHold() {
  if (S.holding) return;
  S.holding = true;
  $('#pad')?.classList.add('held');
  updatePad();
  navigator.vibrate?.(40);
  const send = async () => {
    const r = await act('hold', { playerId: S.guard }, true);
    if (!r && S.holding) { toast('Could not reach the server. Guard not active.', 'error'); stopHold(); }
  };
  send();
  S.holdTimer = setInterval(send, 1000);
}

function stopHold() {
  if (!S.holding) return;
  S.holding = false;
  clearInterval(S.holdTimer);
  $('#pad')?.classList.remove('held');
  updatePad();
  act('release', {}, true);
}

document.addEventListener('visibilitychange', () => { if (document.hidden) stopHold(); });

// ---------- modals ----------

function openModal(html) {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet">${html}</div>`;
  m.hidden = false;
}
function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; }

function openMyCode() {
  const me = S.state.me;
  openModal(`
    <h2 class="center">${esc(me.name)}</h2>
    <p class="center muted small">Show this to an enemy who tagged you, or to a teammate holding your hand.</p>
    <div class="qr">${qrSvg(me.code)}</div>
    <div class="code-text">${esc(me.code)}</div>
    <div class="spacer"></div>
    <button data-act="closeModal">Done</button>`);
}

function openSplit() {
  const st = S.state;
  const team = st.team;
  openModal(`
    <h2>${TEAM[st.me.team]} team split</h2>
    <p class="muted small">Must add up to exactly ${fmt(st.rules.teamPoints)}. Minimum ${st.rules.minPoints} each. Hidden from the other team.</p>
    <form id="split-form">
      ${team.map((p) => `<label>${esc(p.name)}</label><input type="number" inputmode="numeric" name="${p.id}" min="${st.rules.minPoints}" step="1" value="${p.points}">`).join('')}
      <p class="center" style="margin-top:14px">Total: <b id="split-sum"></b></p>
      <div class="row"><button type="button" class="ghost" data-act="evenSplit">Even split</button><button class="team">Save</button></div>
    </form>
    <div class="spacer"></div>
    <button class="ghost" data-act="closeModal">Cancel</button>`);
  const form = $('#split-form');
  const update = () => {
    const sum = [...form.querySelectorAll('input')].reduce((a, i) => a + (Number(i.value) || 0), 0);
    const el = $('#split-sum');
    el.textContent = fmt(sum) + ' / ' + fmt(st.rules.teamPoints);
    el.style.color = sum === st.rules.teamPoints ? 'var(--green)' : 'var(--red)';
  };
  form.addEventListener('input', update);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const allocation = Object.fromEntries([...form.querySelectorAll('input')].map((i) => [i.name, Number(i.value)]));
    if (await act('setAllocation', { allocation })) closeModal();
  });
  update();
}

function evenSplit() {
  const inputs = [...document.querySelectorAll('#split-form input')];
  const total = S.state.rules.teamPoints;
  const base = Math.floor(total / inputs.length);
  inputs.forEach((i, idx) => { i.value = base + (idx < total - base * inputs.length ? 1 : 0); });
  $('#split-form').dispatchEvent(new Event('input'));
}

function openPrint() {
  const h = S.state.host;
  const card = (title, code, cls = '') => `<div class="print-card ${cls}"><div class="t">${title}</div>${qrSvg(code)}<div class="c">${esc(code)}</div></div>`;
  openModal(`
    <div class="no-print">
      <h2>Printable codes</h2>
      <p class="muted small">Print this page. Cut out the six items and hide them. Base codes are a backup if a base device dies. Badges let players wear their code instead of holding up a phone.</p>
      <div class="row"><button data-act="doPrint">Print</button><button class="ghost" data-act="closeModal">Close</button></div>
    </div>
    <div class="print-section">
      <h3>Items</h3>
      <div class="print-grid">${h.items.map((i) => card('♣ ' + fmt(i.value), i.code)).join('')}</div>
    </div>
    <div class="print-section">
      <h3>Bases</h3>
      <div class="print-grid">${h.bases.map((b) => card(TEAM[b.team] + ' base', b.code, 'big')).join('')}</div>
    </div>
    <div>
      <h3>Player badges</h3>
      <div class="print-grid">${h.badges.map((p) => card(esc(p.name) + ' · ' + TEAM[p.team], p.code)).join('') || '<p class="muted">No players yet.</p>'}</div>
    </div>`);
}

// ---------- scanner ----------

function openScanner() {
  const ov = $('#scanner');
  ov.hidden = false;
  ov.innerHTML = `<div class="sheet">
    <h2>Scan</h2>
    <div id="reader"></div>
    <p class="muted small">Point at an enemy's code, a teammate in a battle, a base, or an item.</p>
    <form id="manual" class="row"><input id="manual-code" placeholder="Or type a code" autocapitalize="characters" autocomplete="off"><button style="flex:0 0 auto;width:auto">Go</button></form>
    <div class="spacer"></div>
    <button class="ghost" data-act="closeScan">Cancel</button>
  </div>`;
  $('#manual').addEventListener('submit', (e) => { e.preventDefault(); submitScan($('#manual-code').value); });
  if (!window.Html5Qrcode) { $('#reader').innerHTML = '<p class="muted center" style="padding:40px 10px">Camera scanner failed to load. Type the code instead.</p>'; return; }
  S.scanner = new Html5Qrcode('reader', { verbose: false });
  S.scanner.start({ facingMode: 'environment' }, { fps: 12, qrbox: { width: 230, height: 230 } }, (txt) => submitScan(txt), () => {})
    .catch(() => {
      S.scanner = null;
      $('#reader').innerHTML = '<p class="muted center" style="padding:40px 10px">Camera unavailable. Allow camera access, or type the code.</p>';
    });
}

async function closeScanner() {
  const sc = S.scanner;
  S.scanner = null;
  if (sc) { try { await sc.stop(); } catch {} try { sc.clear(); } catch {} }
  const ov = $('#scanner');
  ov.hidden = true;
  ov.innerHTML = '';
}

async function submitScan(txt) {
  if (S.scanBusy || !String(txt).trim()) return;
  S.scanBusy = true;
  navigator.vibrate?.(30);
  await closeScanner();
  await act('scan', { code: txt });
  S.scanBusy = false;
}

// ---------- clicks ----------

const handlers = {
  tab: (el) => { S.homeTab = el.dataset.tab; render(); },
  switch: () => act('setTeam', { team: other(S.state.me.team) }),
  split: openSplit,
  evenSplit,
  start: () => act('start'),
  print: openPrint,
  doPrint: () => window.print(),
  kick: (el) => { if (confirm('Remove this player?')) act('kick', { playerId: el.dataset.id }); },
  leave: async () => {
    if (S.state && S.state.phase !== 'over' && !confirm('Leave this game?')) return;
    stopHold();
    if (S.state) await act('leave', {}, true);
    if (S.es) S.es.close();
    saveSess(null);
    S.state = null;
    closeModal();
    render();
  },
  scan: openScanner,
  closeScan: closeScanner,
  mycode: openMyCode,
  closeModal,
  resolve: () => act('resolveNow'),
  end: () => { if (confirm('End the game now? Scores are final.')) act('end'); },
  adjust: (el) => {
    const v = prompt(`Adjust ${el.dataset.name}'s points (e.g. 500 or -500). Leave blank to just reactivate them.`);
    if (v === null) return;
    act('adjust', { playerId: el.dataset.id, delta: Number(v) || 0, reactivate: true });
  },
  guard: (el) => { if (S.holding) return; S.guard = el.dataset.id; render(); },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = handlers[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  fn(el);
});

// ---------- timers & screen wake ----------

function tickTimers() {
  const t = now();
  for (const el of document.querySelectorAll('[data-until]')) {
    const ms = Math.max(0, Number(el.dataset.until) - t);
    if ('secs' in el.dataset) { el.textContent = Math.ceil(ms / 1000) + 's'; continue; }
    const s = Math.ceil(ms / 1000);
    el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    el.classList.toggle('low', s <= 60);
  }
}
setInterval(tickTimers, 250);

let wakeLock = null;
async function keepAwake() {
  try { if (!wakeLock && 'wakeLock' in navigator && !document.hidden) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch {}
}
document.addEventListener('click', keepAwake);
document.addEventListener('visibilitychange', keepAwake);

connect();
