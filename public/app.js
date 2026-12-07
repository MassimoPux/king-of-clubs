'use strict';
// King of Clubs — phone client.

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-AU');
const TEAM = { orange: 'Orange', teal: 'Teal' };
const other = (t) => (t === 'orange' ? 'teal' : 'orange');
// The club glyph, drawn as vector art (see the <symbol> in index.html).
const club = (cls = '') => `<svg class="club ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#club"/></svg>`;

// ---------- sound effects ----------
// Synthesised with the Web Audio API: no audio files. Phones only allow sound after
// the first tap, so the first tap anywhere unlocks it.
const Sound = {
  ctx: null,
  master: null,
  on: (() => { try { return localStorage.getItem('koc-sound') !== 'off'; } catch { return true; } })(),
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.primed) { // iOS only unlocks after something actually plays inside a tap
      const b = this.ctx.createBufferSource();
      b.buffer = this.ctx.createBuffer(1, 1, 22050);
      b.connect(this.ctx.destination);
      b.start(0);
      this.primed = true;
    }
  },
  toggle() {
    this.on = !this.on;
    try { localStorage.setItem('koc-sound', this.on ? 'on' : 'off'); } catch {}
    if (this.on) { this.unlock(); this.play('news-good'); }
  },
  // A single oscillator note, optionally sliding in pitch.
  tone(freq, dur, { type = 'sine', vol = 0.25, at = 0, to = null, attack = 0.005 } = {}) {
    const c = this.ctx, t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  },
  // Filtered white noise: crackle, whoosh, impact.
  noise(dur, { vol = 0.3, at = 0, freq = 1200, to = null, type = 'bandpass', q = 1 } = {}) {
    const c = this.ctx, t = c.currentTime + at;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  },
  play(name) {
    if (!this.on || !this.ctx || this.ctx.state !== 'running') return;
    switch (name) {
      case 'battle': // electric zap + two-tone alarm
        this.noise(0.3, { freq: 3500, to: 600, q: 4, vol: 0.5 });
        this.tone(140, 0.45, { type: 'sawtooth', to: 50, vol: 0.18 });
        [0.32, 0.56].forEach((at) => { this.tone(988, 0.16, { type: 'square', at, vol: 0.12 }); this.tone(740, 0.16, { type: 'square', at: at + 0.12, vol: 0.12 }); });
        break;
      case 'whoosh':
        this.noise(0.45, { freq: 300, to: 2400, q: 0.8, vol: 0.25 });
        break;
      case 'clash': // plasma crack + low impact
        this.noise(0.18, { freq: 4000, to: 900, q: 3, vol: 0.55 });
        this.noise(0.35, { type: 'lowpass', freq: 900, to: 120, vol: 0.6 });
        this.tone(90, 0.45, { to: 38, vol: 0.5 });
        this.tone(1400, 0.12, { type: 'sawtooth', to: 300, vol: 0.12, at: 0.02 });
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.28, { type: 'triangle', at: i * 0.08, vol: 0.22 }));
        break;
      case 'lose':
        [392, 311, 233].forEach((f, i) => this.tone(f, 0.38, { type: 'triangle', at: i * 0.14, vol: 0.24 }));
        this.tone(58, 0.6, { type: 'sawtooth', at: 0.3, vol: 0.12 });
        break;
      case 'tie':
        this.tone(220, 0.18, { type: 'square', vol: 0.12 });
        this.tone(220, 0.18, { type: 'square', at: 0.24, vol: 0.12 });
        break;
      case 'laser': // the beam from the sky
        this.tone(3200, 0.75, { type: 'sawtooth', to: 140, vol: 0.2 });
        this.noise(0.25, { freq: 5000, to: 1500, q: 2, vol: 0.4 });
        this.noise(0.6, { type: 'lowpass', freq: 600, to: 60, vol: 0.7, at: 0.2 });
        this.tone(55, 0.9, { to: 30, vol: 0.6, at: 0.2 });
        break;
      case 'start': // game start sting
        this.tone(65, 1.0, { to: 45, vol: 0.5 });
        this.noise(0.5, { type: 'lowpass', freq: 500, to: 80, vol: 0.4 });
        [392, 523, 784].forEach((f, i) => this.tone(f, 0.5, { type: 'triangle', at: 0.9 + i * 0.07, vol: 0.18 }));
        break;
      case 'news-good':
        this.noise(0.12, { freq: 3000, q: 3, vol: 0.25 });
        this.tone(784, 0.18, { type: 'square', at: 0.05, vol: 0.14 });
        this.tone(1175, 0.3, { type: 'square', at: 0.2, vol: 0.14 });
        break;
      case 'news-bad':
        this.noise(0.12, { freq: 3000, q: 3, vol: 0.25 });
        this.tone(740, 0.18, { type: 'square', at: 0.05, vol: 0.14 });
        this.tone(466, 0.34, { type: 'square', at: 0.2, vol: 0.14 });
        break;
    }
  },
};
const soundBtn = () => `<button class="small ghost sound-btn" data-act="sound" aria-label="Sound">${Sound.on ? '🔊' : '🔇'}</button>`;

const S = {
  sess: loadSess(), state: null, offset: 0, es: null, seenEvent: 0,
  scanner: null, scanBusy: false, pending: false, homeTab: 'join',
};

function loadSess() { try { return JSON.parse(localStorage.getItem('koc-session')); } catch { return null; } }
function saveSess(s) {
  S.sess = s;
  try { s ? localStorage.setItem('koc-session', JSON.stringify(s)) : localStorage.removeItem('koc-session'); } catch {}
}
const now = () => Date.now() + S.offset;
const APP_VERSION = document.querySelector('meta[name="app-version"]')?.content;

// The server was updated while this page was open: load the new version.
function reloadIfOutdated(serverVersion) {
  if (!serverVersion || !APP_VERSION || APP_VERSION === '__VERSION__' || serverVersion === APP_VERSION) return false;
  try {
    if (sessionStorage.getItem('koc-reloaded') === serverVersion) return false; // don't loop
    sessionStorage.setItem('koc-reloaded', serverVersion);
  } catch {}
  location.reload();
  return true;
}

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
    toast(e.message, 'error');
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
    if (reloadIfOutdated(st.version)) return;
    S.offset = st.serverNow - Date.now();
    const first = !S.state;
    const prevPhase = S.state?.phase;
    S.state = st;
    if (!first && prevPhase === 'lobby' && st.phase === 'running') playReveal(st);
    setConn(true);
    handleEvents(st, first);
    handleResult(st, first);
    handleNews(st, first);
    // Battle start sound for everyone in it (including hand-holders joining).
    const bid = st.battle?.id || null;
    if (!first && bid && bid !== S.lastBattleId) { Sound.play('battle'); }
    S.lastBattleId = bid;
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
  document.body.dataset.team = st?.me?.team || '';

  // Don't wipe out what someone is typing; render once they leave the field.
  const ae = document.activeElement;
  if (st && ae && ae.tagName === 'INPUT' && app.contains(ae)) { S.pending = true; return; }

  if (!S.sess) return renderHome(app);
  if (!st) { app.innerHTML = '<p class="center muted" style="padding-top:40vh">Connecting…</p>'; return; }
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
      ${club()}
      <h1>King of Clubs</h1>
      <div class="jp">クラブのキング</div>
    </div>
    <div class="seg" style="margin-top:18px">
      <button data-act="tab" data-tab="join" class="${tab === 'join' ? 'on' : ''}">Join</button>
      <button data-act="tab" data-tab="host" class="${tab === 'host' ? 'on' : ''}">Host</button>
    </div>

    <form class="card" data-form="join" ${tab === 'join' ? '' : 'hidden'}>
      <label>Game code</label>
      <input name="game" inputmode="numeric" maxlength="4" placeholder="1234" value="${esc(urlCode)}" required>
      <label>Your name</label>
      <input name="name" maxlength="20" placeholder="Arisu" autocomplete="nickname" required>
      <div class="spacer"></div>
      <button>Join game</button>
    </form>

    <form class="card" data-form="host" ${tab === 'host' ? '' : 'hidden'}>
      <label>Your name</label>
      <input name="name" maxlength="20" placeholder="Usagi" autocomplete="nickname">
      <div class="spacer"></div>
      <button>Create game</button>
    </form>
`;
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
      r = await post('/api/join', { game: f.game, name: f.name });
      saveSess({ game: r.game, secret: r.secret, kind: 'player' });
    } else if (form.dataset.form === 'host') {
      if (!String(f.name || '').trim()) throw new Error('Enter your name.');
      r = await post('/api/create', { name: f.name });
      saveSess({ game: r.game, secret: r.secret, kind: 'player' });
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
      ${status ? `<span class="tag ${status === 'battle' ? 'battle-tag' : status === 'out' ? 'out-tag' : ''}"> ${status}</span>` : ''}</span>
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
    </div>`;
  };
  app.innerHTML = `
    <div class="topbar"><span class="chip ${me ? me.team : ''}">${me ? TEAM[me.team] + ' team' : 'Host'}</span><span class="row" style="flex:0 0 auto"><span class="muted small">Lobby</span>${soundBtn()}</span></div>
    <div class="card center">
      <p class="muted small">Game code</p>
      <div class="gamecode">${esc(st.game)}</div>
      <p class="muted small">Everyone joins at this site with this code.</p>
    </div>
    <div class="teams stack">${teamCard('orange')}${teamCard('teal')}</div>
    ${me ? `
      <label>Your team</label>
      <div class="seg team-pick">
        ${['orange', 'teal'].map((t) => `<button class="${t} ${me.team === t ? 'on' : ''}" data-act="pickTeam" data-team="${t}">${TEAM[t]}</button>`).join('')}
      </div>
      <div class="spacer"></div>
      <button class="team" data-act="split">Edit team split</button>
      <p class="muted small center">Your team shares ${fmt(st.rules.teamPoints)} points. Everyone needs at least ${st.rules.minPoints}. The split resets to even when someone joins or leaves.</p>` : ''}
    ${st.isHost ? `
      <h3>Host</h3>
      <div class="card">
        <label>Game length (minutes)</label>
        <input id="minutes" type="number" inputmode="numeric" min="1" max="180" value="${st.minutes}">
        <div class="spacer"></div>
        <button class="ghost" data-act="print">Print item & badge codes</button>
        <div class="spacer"></div>
        <button class="big" data-act="start">Start game</button>
      </div>
      ${st.debug ? `<div class="card debug">
        <b>🛠 Debug mode</b>
        <p class="muted small">No one else can join. Add bots to both teams, start, then control every player from the debug panel.</p>
        <div class="dbg-row">
          <button class="small orange-btn" data-act="addBot" data-team="orange">+ Orange bot</button>
          <button class="small teal-btn" data-act="addBot" data-team="teal">+ Teal bot</button>
          <button class="small ghost" data-act="debugToggle">Turn debug off</button>
        </div>
      </div>` : st.canDebug ? `<button class="ghost" data-act="debugToggle">🛠 Debug mode (test on your own)</button>` : ''}` : `<p class="center muted" style="margin-top:20px">Waiting for the host to start…</p>`}
    <div class="spacer"></div>
    <button class="danger" data-act="leave">Leave game</button>`;
  const m = $('#minutes');
  if (m) m.addEventListener('change', () => act('setMinutes', { minutes: m.value }, true));
}

function timerHtml(st) {
  return `<span class="timer" data-until="${st.endsAt}">--:--</span>`;
}

function totalsHtml(st) {
  const mine = st.me?.team;
  const cell = (t) => `<div class="${t}"><div class="muted small">${TEAM[t]}${t === mine ? ' (you)' : ''}</div><div class="n">${fmt(st.totals[t])}</div></div>`;
  return `<div class="card totals">${cell('orange')}${cell('teal')}</div>`;
}

function pausedBanner(st) {
  if (!st.paused) return '';
  return `<div class="card paused center">
    <h2>⏸ Game paused</h2>
    <p class="muted small">The clock is frozen and nobody can ready up.</p>
    ${st.isHost ? '<button class="big" data-act="resume">Resume game</button>' : ''}
    ${st.me && !st.me.eliminated ? `<div class="spacer"></div><button class="${st.isHost ? 'ghost' : 'big'}" data-act="requestResume">${st.iRequestedResume ? 'Cancel resume vote' : 'Vote to resume'} · ${st.resumeVote.count}/${st.resumeVote.needed}</button>
      <p class="muted small">Resumes when ${st.resumeVote.needed} players vote, or when the host resumes.</p>` : ''}
    ${st.role === 'host' && st.resumeVote.count ? `<p class="muted small">Resume votes: ${st.resumeVote.count}/${st.resumeVote.needed}</p>` : ''}
  </div>`;
}

function pauseControls(st) {
  if (st.paused) return '';
  if (st.isHost) return '<button class="ghost" data-act="pause">Pause game</button>';
  if (st.me?.eliminated) return '';
  const { count, needed } = st.pause;
  return `<button class="ghost" data-act="requestPause">${st.iRequestedPause ? 'Cancel pause request' : 'Request pause'} · ${count}/${needed}</button>
    <p class="muted small center">The game pauses when ${needed} players ask.</p>`;
}

// Two sides of a battle: who started it, who is holding hands, totals and ready ticks.
function battleVersus(b, firstTeam, meId) {
  const side = (t) => {
    const x = b.sides[t];
    return `<div class="side ${t}">
      <div class="lead">${esc(x.lead)}</div>
      ${x.hands.length ? `<div class="hands">🤝 ${x.hands.map(esc).join(', ')}</div>` : '<div class="hands">alone</div>'}
      <div class="pts">${fmt(x.total)}</div>
      <div class="readies">${x.players.map((p) => `<span class="${p.ready ? 'r' : ''}">${p.ready ? '✓' : '○'} ${esc(p.id === meId ? 'You' : p.name)}</span>`).join('')}</div>
    </div>`;
  };
  return `<div class="versus">${side(firstTeam)}<div class="muted">vs</div>${side(other(firstTeam))}</div>`;
}

function renderPlayerGame(app, st) {
  const me = st.me;
  const b = st.battle;
  const cls = (me.eliminated ? 'eliminated' : me.active ? 'active' : 'inactive') + (b ? ' battling' : '');
  const stateText = me.eliminated ? 'Eliminated' : b ? 'In battle' : me.active ? 'Active' : 'Inactive';
  const hint = me.eliminated ? 'You are out. Cheer your team on.'
    : st.paused ? 'Hold position until the game resumes.'
    : !me.active ? 'Your points are frozen. Run back, touch your base, then tap “Back at base”.'
    : b ? 'Keep contact. The battle settles when everyone taps Ready.'
    : 'Tag an enemy, then scan their code.';
  let battle = '';
  if (b) {
    const all = [...b.sides.orange.players, ...b.sides.teal.players];
    const readyCount = all.filter((p) => p.ready).length;
    const iAmReady = all.find((p) => p.id === me.id)?.ready;
    battle = `<div class="card battle">
      <h2>⚔ Battle</h2>
      ${battleVersus(b, me.team, me.id)}
      <p class="small">Holding hands? Teammates scan <b>${esc(b.sides[me.team].lead)}</b>'s code to join your side.</p>
      <div ${st.paused ? 'hidden' : ''}>
        <button class="${iAmReady ? 'plasma-line' : 'plasma'} big" data-act="ready">${iAmReady ? '✓ Ready · tap to undo' : 'Ready'}</button>
        <p class="muted small center">The battle settles when all ${all.length} are ready (${readyCount}/${all.length}).</p>
        <div class="spacer"></div>
        <button class="plasma-line" data-act="onBase">∞ I'm touching my base</button>
      </div>
    </div>`;
  }
  app.innerHTML = `
    <div class="topbar"><span class="chip ${me.team}">${TEAM[me.team]}</span><span class="row" style="flex:0 0 auto">${soundBtn()}${timerHtml(st)}</span></div>
    ${pausedBanner(st)}
    ${totalsHtml(st)}
    <div class="band ${cls}">
      <div class="lcd">
        <div class="who"><span>${esc(me.name)}</span><span>${TEAM[me.team]}</span></div>
        <div class="points">${fmt(me.points)}</div>
        <div class="unit">PTS</div>
        <div class="state">${stateText}</div>
        <div class="hint">${hint}</div>
      </div>
    </div>
    ${battle}
    ${me.eliminated || st.paused ? '' : `<div class="row">
      <button class="team big" data-act="scan">Scan</button>
      <button class="ghost big" data-act="mycode">My code</button>
    </div>
    <div class="row" style="margin-top:10px">
      ${!me.active && !b ? '<button class="plasma" data-act="atBase">Back at base</button>' : ''}
      ${me.active && !b ? '<button class="ghost" data-act="raid">Raided enemy base</button>' : ''}
    </div>`}
    <h3>${TEAM[me.team]} team · ${fmt(st.teamTotal)}</h3>
    <div class="card"><ul class="list">${st.team.map((p) => playerRow(p, { points: true })).join('')}</ul></div>
    <h3>${TEAM[other(me.team)]} team</h3>
    <div class="card"><ul class="list">${st.enemies.map((p) => playerRow(p)).join('')}</ul></div>
    <h3>Feed</h3>
    <div class="feed">${(st.events || []).slice(-6).reverse().map((e) => `<div>${esc(e.text)}</div>`).join('') || '<div>Nothing yet.</div>'}</div>
    <div class="spacer"></div>
    ${pauseControls(st)}
    ${st.isHost ? `<h3>Host</h3>
      ${(st.hostBattles || []).length && !st.paused ? `<div class="card"><p class="muted small">Battles in progress. If one is stuck (a dead phone, someone wandered off), settle it.</p>
        <ul class="list">${st.hostBattles.map((b) => `<li><span>${b.names.map(esc).join(' vs ')}</span><button class="small ghost" data-act="forceResolve" data-id="${b.id}">Settle now</button></li>`).join('')}</ul></div>` : ''}
      <div class="row"><button class="ghost" data-act="print">Print codes</button><button class="danger" data-act="end">End game</button></div>` : ''}`;
  app.insertAdjacentHTML('beforeend', debugPanel(st));
  tickTimers();
}

function renderHostGame(app, st) {
  const byTeam = (t) => st.players.filter((p) => p.team === t).sort((a, b) => b.points - a.points);
  app.innerHTML = `
    <div class="topbar"><span class="chip">Host</span>${timerHtml(st)}</div>
    ${pausedBanner(st)}
    ${totalsHtml(st)}
    ${pauseControls(st)}
    ${!st.paused && st.pause.count ? `<p class="muted small center">Pause requests: ${st.pause.count}/${st.pause.needed}</p>` : ''}
    ${st.battles.map((b) => `<div class="card battle">
      ${battleVersus(b, 'orange')}
      ${st.paused ? '' : `<button class="ghost" data-act="forceResolve" data-id="${b.id}">Settle now</button>`}
    </div>`).join('')}
    <div class="teams">
      ${['orange', 'teal'].map((t) => `<div class="card ${t}"><h2>${TEAM[t]}</h2><ul class="list">${byTeam(t).map((p) => playerRow(p, { points: true, adjust: true })).join('')}</ul></div>`).join('')}
    </div>
    <h3>Items</h3>
    <div class="card"><ul class="list">${st.host.items.map((i) => `<li><span>${club()} ${fmt(i.value)}</span><span class="muted">${i.found ? esc(i.foundBy) : 'hidden'}</span></li>`).join('')}</ul></div>
    <h3>Log</h3>
    <div class="feed">${st.log.slice().reverse().map((l) => `<div>${esc(l.text)}</div>`).join('')}</div>
    <div class="spacer"></div>
    <div class="row"><button class="ghost" data-act="print">Print codes</button><button class="danger" data-act="end">End game</button></div>`;
  app.insertAdjacentHTML('beforeend', debugPanel(st));
  tickTimers();
}

function renderResults(app, st) {
  const r = st.result;
  const why = { time: 'Time ran out.', elimination: 'The other team was wiped out.', host: 'The host ended the game.' }[r.reason] || '';
  const meTeam = st.me?.team;
  // Players get the show's verdict; spectators just see who won.
  const verdict = !r.winner ? 'Draw' : !meTeam ? `${TEAM[r.winner]} wins` : meTeam === r.winner ? 'Game clear' : 'Game over';
  const tone = !r.winner || !meTeam ? 'clear' : meTeam === r.winner ? 'clear' : 'over';
  const who = r.winner && meTeam ? `<div class="who ${r.winner}">${TEAM[r.winner]} wins</div>` : '';
  const byTeam = (t) => st.finalPlayers.filter((p) => p.team === t).sort((a, b) => b.points - a.points);
  app.innerHTML = `
    <div class="banner ${tone}">${club()}<h1>${verdict}</h1>${who}<p class="muted">${why}</p></div>
    <div class="card totals">
      <div class="orange"><div class="muted small">Orange</div><div class="n">${fmt(r.totals.orange)}</div></div>
      <div class="teal"><div class="muted small">Teal</div><div class="n">${fmt(r.totals.teal)}</div></div>
    </div>
    <div class="teams">
      ${['orange', 'teal'].map((t) => `<div class="card ${t}"><h2>${TEAM[t]}</h2><ul class="list">${byTeam(t).map((p) => playerRow(p, { points: true })).join('')}</ul></div>`).join('')}
    </div>
    <h3>Items</h3>
    <div class="card"><ul class="list">${st.items.map((i) => `<li><span>${club()} ${fmt(i.value)}</span><span class="muted">${i.foundBy ? esc(i.foundBy) : 'never found'}</span></li>`).join('')}</ul></div>
    <button data-act="leave">New game</button>`;
}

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
    el.style.color = sum === st.rules.teamPoints ? 'var(--plasma)' : 'var(--laser)';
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
  const card = (title, code, cls = '') => `<div class="print-card ${cls}"><div class="t">${title}</div><div class="qrbox">${qrSvg(code)}</div><div class="c">${esc(code)}</div></div>`;
  openModal(`
    <div class="no-print">
      <h2>Printable codes</h2>
      <p class="muted small">Print this page. The six item codes are permanent, so print them once and reuse them in every game. Player badges change each game. Badges let players wear their code instead of holding up a phone.</p>
      <div class="row"><button data-act="doPrint">Print</button><button class="ghost" data-act="closeModal">Close</button></div>
    </div>
    <div class="print-section">
      <h3>Items</h3>
      <div class="print-grid">${h.items.map((i) => card(club() + ' ' + fmt(i.value), i.code)).join('')}</div>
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
    <p class="muted small">Point at an enemy's code, a teammate in a battle, or an item.</p>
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

// ---------- battle result animation ----------

function handleResult(st, first) {
  const r = st.lastResult;
  if (!r) return;
  const key = st.game + ':' + r.id;
  if (first) { S.seenResult = key; return; }
  if (S.seenResult === key) return;
  S.seenResult = key;
  playResult(r, st.me);
}

// Battles you weren't in.
function handleNews(st, first) {
  const list = st.news || [];
  const maxId = list.reduce((m, n) => Math.max(m, n.id), 0);
  const key = st.game;
  if (first || S.newsGame !== key) { S.newsGame = key; S.seenNews = maxId; return; }
  if (st.debug && st.isHost) { S.seenNews = maxId; return; } // debug host already sees every animation
  for (const n of list) if (n.id > S.seenNews) showNews(n, st.me);
  S.seenNews = Math.max(S.seenNews, maxId);
}

function showNews(n, me) {
  const names = (t) => [n.sides[t].lead, ...n.sides[t].hands].filter(Boolean).map(esc).join(' + ');
  const good = n.winner === me.team;
  const title = n.kind === 'tie' ? 'Battle tied' : good ? 'Your team won a battle' : 'Your team lost a battle';
  const line = n.kind === 'tie' ? `${names('orange')} vs ${names('teal')}`
    : n.kind === 'defence' ? `${esc(n.defender)} defended at base against ${names(other(n.winner))}`
    : `${names(n.winner)} beat ${names(other(n.winner))}`;
  const changes = n.mine.filter((c) => c.delta).map((c) => `<span class="${c.delta > 0 ? 'up' : 'down'}">${esc(c.name)} ${c.delta > 0 ? '+' : '−'}${fmt(Math.abs(c.delta))}</span>`).join('');
  const out = n.out.length ? `<div class="news-out">Out: ${n.out.map(esc).join(', ')}</div>` : '';
  const el = document.createElement('div');
  el.className = `news ${n.kind === 'tie' ? 'tie' : good ? 'good' : 'bad'} ${n.winner || ''}`;
  el.dataset.act = 'closeNews';
  el.innerHTML = `<div class="news-title">⚔ ${title}</div><div class="news-line">${line}</div>${changes ? `<div class="news-changes">${changes}</div>` : ''}${out}`;
  $('#toasts').prepend(el);
  Sound.play(n.kind === 'tie' ? 'tie' : good ? 'news-good' : 'news-bad');
  buzz(good ? 'win' : 'alert');
  setTimeout(() => el.remove(), 6500);
}

function closeFx() {
  clearTimeout(S.fxTimer);
  document.querySelector('.fx')?.remove();
}

function playResult(r, me) {
  closeFx();
  const first = me?.team || 'orange';
  const second = other(first);
  const outcome = (t) => (r.kind === 'tie' ? 'tie' : r.winner === t ? 'win' : 'lose');
  const side = (t, pos) => {
    const x = r.sides[t];
    return `<div class="fx-side ${t} ${pos} ${outcome(t)}">
      <div class="fx-team">${TEAM[t]}</div>
      <div class="fx-lead">${esc(x.lead)}</div>
      <div class="fx-hands">${x.hands.length ? '🤝 ' + x.hands.map(esc).join(', ') : '&nbsp;'}</div>
      <div class="fx-total ${x.total === null ? 'inf' : ''}" data-to="${x.total ?? ''}">${x.total === null ? '∞' : '0'}</div>
    </div>`;
  };
  const mine = me && r.changes.find((c) => c.id === me.id);
  const verdict = r.kind === 'tie' ? 'Tie' : r.kind === 'defence' ? 'Base defence!' : `${TEAM[r.winner]} wins`;
  const sub = r.kind === 'tie' ? 'No points change.'
    : r.kind === 'defence' ? `${esc(r.defender)} was touching their base.`
    : mine ? (mine.team === r.winner ? 'You won the exchange.' : 'You lost the exchange.') : '';
  const changes = r.changes.map((c, i) => `<div class="fx-change ${c.team}" style="transition-delay:${0.12 * i}s">
      <span>${esc(c.name)}</span>
      <span class="d ${c.delta > 0 ? 'up' : c.delta < 0 ? 'down' : ''}">${c.delta > 0 ? '+' : c.delta < 0 ? '−' : '±'}${fmt(Math.abs(c.delta))}</span>
      ${c.eliminated ? '<span class="stamp">Eliminated</span>' : ''}
    </div>`).join('');
  const el = document.createElement('div');
  el.className = 'fx';
  el.dataset.act = 'closeFx';
  el.innerHTML = `<div class="fx-stage">
    ${side(first, 'a')}
    <div class="fx-vs">VS<div class="fx-arc"></div></div>
    ${side(second, 'b')}
    <div class="fx-verdict ${r.kind === 'tie' ? '' : r.winner}">${verdict}<div class="fx-sub">${sub}</div></div>
    <div class="fx-changes">${changes}</div>
    <p class="fx-tap">Tap to close</p>
  </div>`;
  document.body.appendChild(el);
  const step = (ms, fn) => setTimeout(() => { if (el.isConnected) fn(); }, ms);
  requestAnimationFrame(() => el.classList.add('in'));
  Sound.play('whoosh');
  step(450, () => {
    for (const t of el.querySelectorAll('.fx-total[data-to]')) {
      const to = Number(t.dataset.to);
      if (t.dataset.to === '') continue;
      const t0 = performance.now();
      const run = (n) => {
        const k = Math.min(1, (n - t0) / 900);
        t.textContent = fmt(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1 && el.isConnected) requestAnimationFrame(run);
      };
      requestAnimationFrame(run);
    }
  });
  step(1450, () => { el.classList.add('clash'); Sound.play('clash'); });
  step(1900, () => {
    el.classList.add('verdict');
    Sound.play(r.kind === 'tie' ? 'tie' : !mine ? 'win' : mine.delta > 0 || (mine.delta === 0 && mine.team === r.winner) ? 'win' : 'lose');
    if (mine) buzz(r.kind === 'tie' ? 'loss' : mine.delta > 0 ? 'win' : mine.eliminated ? 'eliminated' : 'loss');
  });
  step(2300, () => el.classList.add('changes'));
  if (mine?.eliminated) step(3600, () => playLaser(el, mine));
  S.fxTimer = setTimeout(closeFx, mine?.eliminated ? 10000 : 8000);
}

// The laser from the sky: you've been eliminated.
function playLaser(el, mine) {
  el.classList.add('dead');
  el.insertAdjacentHTML('beforeend', `
    <div class="laser-flash"></div>
    <div class="laser-beam"></div>
    <div class="gameover"><h1>Game over</h1><p>${fmt(mine.delta)} · eliminated</p></div>`);
  buzz('eliminated');
  Sound.play('laser');
}

// ---------- K♣ reveal when the game starts ----------

function playReveal(st) {
  closeReveal();
  const team = st.me?.team;
  const el = document.createElement('div');
  el.className = 'reveal';
  el.dataset.act = 'closeReveal';
  el.innerHTML = `
    <div class="pcard">
      <div class="idx tl">K${club()}</div>
      <div class="pip">${club()}</div>
      <div class="idx br">K${club()}</div>
    </div>
    <div class="jp">クラブのキング</div>
    <div class="go">Game start</div>
    <div class="meta ${team || ''}">${team ? TEAM[team] + ' team · ' : ''}${st.minutes} minutes</div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  buzz('start');
  Sound.play('start');
  S.revealTimer = setTimeout(closeReveal, 3600);
}

function closeReveal() {
  clearTimeout(S.revealTimer);
  const el = document.querySelector('.reveal');
  if (!el) return;
  el.classList.add('out');
  setTimeout(() => el.remove(), 300);
}

// ---------- debug panel (host testing alone) ----------

function debugPanel(st) {
  if (!st.debug || !st.debugInfo) return '';
  const d = st.debugInfo;
  if (!d.players.some((p) => p.id === S.actAs)) S.actAs = st.me?.id || d.players[0]?.id;
  const me = d.players.find((p) => p.id === S.actAs);
  if (!me) return '';
  const btn = (label, action, cls = 'ghost') =>
    `<button class="small ${cls}" data-act="dbg" data-action="${esc(JSON.stringify(action))}">${esc(label)}</button>`;
  const status = (p) => (p.eliminated ? 'out' : p.inBattle ? 'battle' : p.active ? 'active' : 'inactive');
  const enemies = d.players.filter((p) => p.team !== me.team && !p.eliminated);
  const mates = d.players.filter((p) => p.team === me.team && p.id !== me.id && p.inBattle);
  const items = st.host.items.filter((i) => !i.found);
  let actions = '';
  if (me.eliminated) actions = '<p class="muted small">Eliminated. Pick someone else.</p>';
  else if (st.paused) {
    actions = `<div class="dbg-row">${btn('Vote to resume', { type: 'requestResume' })}</div>`;
  } else {
    actions = `
      ${me.inBattle ? `<div class="dbg-row">${btn('Ready / undo', { type: 'ready' }, 'plasma')}${btn("I'm touching my base", { type: 'onBase' }, 'plasma-line')}</div>` : ''}
      <p class="muted small">Tag an enemy</p>
      <div class="dbg-row">${enemies.map((e) => btn(`${e.name} (${fmt(e.points)})`, { type: 'scan', code: e.code }, e.team + '-btn')).join('') || '<span class="muted small">No one left.</span>'}</div>
      ${mates.length ? `<p class="muted small">Hold hands with a teammate in a battle</p>
      <div class="dbg-row">${mates.map((m) => btn(m.name, { type: 'scan', code: m.code })).join('')}</div>` : ''}
      <p class="muted small">Base</p>
      <div class="dbg-row">${btn('Back at base', { type: 'atBase' })}${btn('Raided enemy base', { type: 'raid' })}</div>
      ${items.length ? `<p class="muted small">Collect an item</p>
      <div class="dbg-row">${items.map((i) => btn('Item ' + fmt(i.value), { type: 'scan', code: i.code })).join('')}</div>` : ''}
      <div class="dbg-row" style="margin-top:8px">${btn('Request pause', { type: 'requestPause' })}</div>`;
  }
  return `<div class="card debug" style="margin-top:22px">
    <h2>🛠 Debug</h2>
    <p class="muted small">Only you see this. Pick a player, then act as them.</p>
    <div class="dbg-row">${d.players.map((p) => `<button class="small chip-btn ${p.team}-line ${p.id === me.id ? 'on' : ''}" data-act="dbgAs" data-id="${p.id}">${esc(p.name)} · ${fmt(p.points)} · ${status(p)}</button>`).join('')}</div>
    <h3 style="margin-top:14px">Acting as ${esc(me.name)}</h3>
    ${actions}
    ${d.battles.map((b) => `<div class="card battle" style="margin:10px 0">${battleVersus(b, 'orange')}
      ${st.paused ? '' : `<button class="small ghost" data-act="forceResolve" data-id="${b.id}">Settle now</button>`}</div>`).join('')}
    <h3 style="margin-top:14px">Clock</h3>
    <div class="dbg-row">
      <button class="small ghost" data-act="dbgSkip" data-ms="60000">Skip 1 min</button>
      <button class="small ghost" data-act="dbgSkip" data-end="1">Skip to last 10s</button>
    </div>
    <h3 style="margin-top:14px">Log</h3>
    <div class="feed">${d.log.slice().reverse().map((l) => `<div>${esc(l.text)}</div>`).join('')}</div>
  </div>`;
}

const handlers = {
  tab: (el) => { S.homeTab = el.dataset.tab; render(); },
  pickTeam: (el) => { if (el.dataset.team !== S.state.me.team) act('setTeam', { team: el.dataset.team }); },
  split: openSplit,
  evenSplit,
  start: () => act('start'),
  print: openPrint,
  doPrint: () => window.print(),
  kick: (el) => { if (confirm('Remove this player?')) act('kick', { playerId: el.dataset.id }); },
  leave: async () => {
    if (S.state && S.state.phase !== 'over' && !confirm('Leave this game?')) return;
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
  ready: () => act('ready'),
  forceResolve: (el) => act('forceResolve', { battleId: el.dataset.id }),
  closeFx: closeFx,
  closeReveal: closeReveal,
  sound: (el) => { Sound.toggle(); el.textContent = Sound.on ? '🔊' : '🔇'; },
  closeNews: (el) => el.remove(),
  end: () => { if (confirm('End the game now? Scores are final.')) act('end'); },
  adjust: (el) => {
    const v = prompt(`Adjust ${el.dataset.name}'s points (e.g. 500 or -500). Leave blank to just reactivate them.`);
    if (v === null) return;
    act('adjust', { playerId: el.dataset.id, delta: Number(v) || 0, reactivate: true });
  },
  atBase: () => act('atBase'),
  raid: () => { if (confirm('Did you just touch the enemy base? (+10,000)')) act('raid'); },
  pause: () => act('pause'),
  resume: () => act('resume'),
  requestPause: () => act('requestPause'),
  requestResume: () => act('requestResume'),
  debugToggle: () => act('debugToggle'),
  addBot: (el) => act('debugAddBot', { team: el.dataset.team }),
  dbg: (el) => act('debugAs', { playerId: S.actAs, action: JSON.parse(el.dataset.action) }),
  dbgAs: (el) => { S.actAs = el.dataset.id; render(); },
  dbgSkip: (el) => act('debugSkip', el.dataset.end ? { toEnd: true } : { ms: Number(el.dataset.ms) }),
  onBase: () => act('onBase'),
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
  const t = S.state?.paused ? S.state.pausedAt : now();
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
for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click']) document.addEventListener(ev, () => Sound.unlock(), { passive: true });
document.addEventListener('visibilitychange', keepAwake);

connect();
