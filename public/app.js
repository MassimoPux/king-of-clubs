'use strict';
// King of Clubs — phone client.

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-AU');
const TEAM = { orange: 'Orange', teal: 'Teal' };
const other = (t) => (t === 'orange' ? 'teal' : 'orange');
// The club glyph, drawn as vector art (see the <symbol> in index.html).
const club = (cls = '') => `<svg class="club ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#club"/></svg>`;

// ---------- sound ----------
// Everything is synthesised with the Web Audio API and the phone's own text-to-speech:
// no audio files. The palette is inspired by the show's feel (dark electronic pulses,
// cinematic low hits, clean PA chimes, a flat game announcer), not copied from it.
// Phones only allow sound after the first tap, so the first tap anywhere unlocks it.
const Sound = {
  ctx: null,
  master: null,
  unlock() {
    // iPhone: web audio is muted by the silent switch unless the page asks to be
    // treated like media playback (Safari 16.4+).
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch {}
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      // a gentle limiter so stacked hits don't distort on phone speakers
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 12; comp.knee.value = 4;
      comp.attack.value = 0.002; comp.release.value = 0.2;
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(comp).connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    if (this.ctx.state !== 'running' || !this.primed) { // iOS only unlocks after something actually plays inside a tap
      const b = this.ctx.createBufferSource();
      b.buffer = this.ctx.createBuffer(1, 1, 22050);
      b.connect(this.ctx.destination);
      b.start(0);
      this.primed = true;
    }
    Voice.unlock();
  },
  // One oscillator note, optionally sliding in pitch.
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
  // A filtered stack of detuned saws: the low cinematic "braam" and dark synth pulses.
  pad(freqs, dur, { vol = 0.3, at = 0, cut = 300, cutTo = 1600, q = 6, attack = 0.03 } = {}) {
    const c = this.ctx, t = c.currentTime + at;
    const f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'lowpass'; f.Q.value = q;
    f.frequency.setValueAtTime(cut, t);
    f.frequency.exponentialRampToValueAtTime(cutTo, t + Math.min(0.25, dur / 3));
    f.frequency.exponentialRampToValueAtTime(Math.max(80, cut * 0.6), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    f.connect(g).connect(this.master);
    for (const fr of freqs) for (const det of [-9, 0, 9]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = fr;
      o.detune.value = det;
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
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
  // Clean PA-style chime, like a station or venue announcement.
  chime(notes, { gap = 0.22, vol = 0.22, at = 0, len = 0.9 } = {}) {
    notes.forEach((f, i) => {
      this.tone(f, len, { at: at + i * gap, vol });
      this.tone(f * 2, len * 0.5, { at: at + i * gap, vol: vol * 0.25 });
    });
  },
  play(name) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    switch (name) {
      case 'battle': // venue chime, then a dark electronic pulse with plasma crackle
        this.chime([1319, 988], { gap: 0.14, vol: 0.18, len: 0.5 });
        [0.32, 0.62, 0.92].forEach((at, i) => this.pad([55], 0.26, { at, vol: 0.32 + i * 0.06, cut: 180, cutTo: 900 + i * 300 }));
        this.noise(0.22, { freq: 4200, to: 900, q: 5, vol: 0.3, at: 0.3 });
        this.tone(110, 0.9, { type: 'square', to: 55, vol: 0.06, at: 0.32 });
        break;
      case 'whoosh':
        this.noise(0.5, { freq: 250, to: 2600, q: 0.7, vol: 0.28 });
        this.tone(40, 0.6, { to: 70, vol: 0.25 });
        break;
      case 'clash': // cinematic low hit with an electric crack on top
        this.noise(0.16, { freq: 5000, to: 1200, q: 3, vol: 0.5 });
        this.noise(0.5, { type: 'lowpass', freq: 1200, to: 90, vol: 0.6 });
        this.pad([41, 82], 1.4, { vol: 0.42, cut: 160, cutTo: 1400, attack: 0.01 });
        this.tone(70, 1.0, { to: 32, vol: 0.55 });
        break;
      case 'win': // bright rising chime
        this.chime([784, 988, 1319], { gap: 0.11, vol: 0.2, len: 1.0 });
        this.pad([196, 247, 294], 1.2, { vol: 0.08, cut: 600, cutTo: 2400, at: 0.2, attack: 0.2 });
        break;
      case 'lose': // falling minor line over a low drone
        [466, 392, 311].forEach((f, i) => this.tone(f, 0.55, { type: 'triangle', at: i * 0.16, vol: 0.2 }));
        this.pad([46, 69], 1.6, { vol: 0.25, cut: 120, cutTo: 500, at: 0.25, attack: 0.15 });
        break;
      case 'tie':
        this.tone(233, 0.2, { type: 'square', vol: 0.22 });
        this.tone(233, 0.2, { type: 'square', at: 0.26, vol: 0.22 });
        this.pad([58], 0.7, { vol: 0.15, cut: 150, cutTo: 400, at: 0.1 });
        break;
      case 'laser': // the beam from the sky
        this.tone(3600, 0.8, { type: 'sawtooth', to: 120, vol: 0.18 });
        this.tone(1800, 0.8, { type: 'square', to: 60, vol: 0.06 });
        this.noise(0.25, { freq: 6000, to: 1500, q: 2, vol: 0.35 });
        this.noise(0.8, { type: 'lowpass', freq: 700, to: 50, vol: 0.7, at: 0.22 });
        this.pad([36, 54], 1.8, { vol: 0.4, cut: 120, cutTo: 700, at: 0.22, attack: 0.01 });
        break;
      case 'start': // low hit, rising sweep, announcement chime
        this.pad([41, 62], 2.0, { vol: 0.4, cut: 120, cutTo: 1800, attack: 0.02 });
        this.noise(1.1, { freq: 200, to: 5000, q: 0.8, vol: 0.18 });
        this.chime([659, 880, 1319], { at: 1.0, gap: 0.12, vol: 0.18 });
        break;
      case 'news-good': // two-tone chime, rising
        this.noise(0.1, { freq: 3500, q: 4, vol: 0.2 });
        this.chime([880, 1175], { gap: 0.2, vol: 0.5, len: 0.8 });
        this.tone(440, 0.5, { type: 'triangle', vol: 0.25, at: 0.2 });
        break;
      case 'news-bad': // two-tone chime, falling, with a low pulse
        this.noise(0.1, { freq: 3500, q: 4, vol: 0.2 });
        this.chime([880, 622], { gap: 0.22, vol: 0.22, len: 0.8 });
        this.pad([49], 0.6, { vol: 0.25, cut: 150, cutTo: 700, at: 0.2 });
        break;
      case 'end-clear':
        this.pad([41, 62], 1.6, { vol: 0.35, cut: 150, cutTo: 1500 });
        this.chime([659, 880, 1047, 1319], { at: 0.4, gap: 0.14, vol: 0.2, len: 1.4 });
        break;
      case 'end-over':
        this.pad([36, 54], 2.2, { vol: 0.42, cut: 120, cutTo: 800, attack: 0.01 });
        [392, 349, 311, 233].forEach((f, i) => this.tone(f, 0.7, { type: 'triangle', at: 0.3 + i * 0.2, vol: 0.18 }));
        break;
    }
  },
};

// A flat, calm game announcer, using the phone's built-in voice. Japanese if the phone
// has a Japanese voice (as the show's games are announced), otherwise English.
const Voice = {
  ready: false,
  voice: null,
  pick() {
    const vs = window.speechSynthesis?.getVoices() || [];
    this.voice = vs.find((v) => /^ja/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
  },
  unlock() {
    if (this.ready || !('speechSynthesis' in window)) return;
    this.pick();
    const u = new SpeechSynthesisUtterance(' '); // iOS needs a first utterance inside a tap
    u.volume = 0;
    speechSynthesis.speak(u);
    this.ready = true;
  },
  say(ja, en, delay = 0) {
    if (!this.ready) return;
    setTimeout(() => {
      this.pick();
      const isJa = !!this.voice && /^ja/i.test(this.voice.lang);
      const u = new SpeechSynthesisUtterance(isJa ? ja : en);
      if (this.voice) u.voice = this.voice;
      u.lang = isJa ? 'ja-JP' : 'en-US';
      u.rate = isJa ? 0.95 : 0.85;
      u.pitch = 1;
      u.volume = 1;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }, delay);
  },
};
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => Voice.pick();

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
    if (!first && prevPhase === 'running' && st.phase === 'over') playEnd(st);
    setConn(true);
    handleEvents(st, first);
    handleResult(st, first);
    handleNews(st, first);
    // Battle start sound for everyone in it (including hand-holders joining).
    const bid = st.battle?.id || null;
    if (!first && bid && bid !== S.lastBattleId) { Sound.play('battle'); Voice.say('バトル', 'Battle', 1150); }
    S.lastBattleId = bid;
    // In debug mode the host also hears battles between bots starting.
    const dbgIds = (st.debugInfo?.battles || []).map((b) => b.id);
    if (!first && S.dbgBattles && dbgIds.some((id) => !S.dbgBattles.includes(id) && id !== bid)) { Sound.play('battle'); Voice.say('バトル', 'Battle', 1150); }
    S.dbgBattles = dbgIds;
    render();
  };
  es.addEventListener('gone', () => {
    es.close();
    S.es = null;
    saveSess(null);
    S.state = null;
    toast('That game is no longer on the server. It ended, or the server restarted. Start or join a new game.', 'error');
    render();
  });
  render();
}

// Connection light, plus a "Reconnecting…" bar if the connection stays down.
function setConn(ok) {
  const c = $('#conn');
  c.className = 'conn ' + (ok ? 'ok' : 'bad');
  clearTimeout(S.connTimer);
  if (ok) { $('#reconnect')?.remove(); return; }
  S.connTimer = setTimeout(() => {
    if ($('#reconnect') || !S.sess) return;
    document.body.insertAdjacentHTML('beforeend', '<div id="reconnect" class="reconnect">Reconnecting to the game…</div>');
  }, 3000);
}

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

function qrSvg(code, raw = false) {
  if (!window.qrcode) return `<div class="center" style="color:#000;padding:20px">QR unavailable<br><b>${esc(code)}</b></div>`;
  const q = qrcode(0, 'M');
  q.addData(raw ? code : 'KOC:' + code);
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
  if (st.phase !== 'running') document.body.classList.remove('has-bar');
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

    ${installHint()}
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

// ---------- home-screen app ----------
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installPrompt = e; if (!S.sess) render(); });
function installHint() {
  if (isStandalone()) return '';
  if (S.installPrompt) return '<button class="ghost install" data-act="install">Install as an app</button>';
  if (isIOS()) return '<p class="muted small center install">Tip: tap Share, then <b>Add to Home Screen</b> to play full-screen like an app.</p>';
  return '';
}
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

// ---------- waking a sleeping server ----------
// Free servers fall asleep when nobody's playing. If it doesn't answer, say so and wait.
async function checkServer() {
  const ping = () => Promise.race([
    // Render's waking page also answers, so check it's really our server.
    fetch('/healthz', { cache: 'no-store' })
      .then((r) => (r.ok && r.headers.get('X-KOC') === '1' ? r.json() : null))
      .then((j) => !!(j && j.app === 'king-of-clubs')),
    new Promise((resolve) => setTimeout(() => resolve(false), 4000)),
  ]).catch(() => false);
  if (await ping()) return;
  document.body.insertAdjacentHTML('beforeend', `<div class="waking" id="waking">
    ${club()}<h2>Waking up the server…</h2>
    <p class="muted">The free server sleeps when nobody's playing. It usually takes under a minute to start.</p></div>`);
  const t0 = Date.now();
  const loop = async () => {
    if (await ping()) return location.reload();
    if (Date.now() - t0 > 120000) $('#waking p').textContent = "Still waking… if this keeps going, check your internet connection.";
    setTimeout(loop, 3000);
  };
  loop();
}

// While you're in a game, a light check-in every few minutes stops the free server
// from dozing off during a quiet lobby (it sleeps after 15 minutes without requests).
setInterval(() => { if (S.sess && !document.hidden) fetch('/healthz', { cache: 'no-store' }).catch(() => {}); }, 4 * 60 * 1000);

const joinUrl = (code) => `${location.origin}/join/${code}`;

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
    <div class="topbar"><span class="chip ${me ? me.team : ''}">${me ? TEAM[me.team] + ' team' : 'Host'}</span><span class="muted small">Lobby</span></div>
    <div class="card center invite">
      <p class="muted small">Game code</p>
      <div class="gamecode">${esc(st.game)}</div>
      <div class="qr invite-qr">${qrSvg(joinUrl(st.game), true)}</div>
      <p class="muted small">Friends scan this with their camera to join, or enter the code at this site.</p>
      <button class="small ghost" data-act="share">Share invite link</button>
    </div>
    <button class="ghost" data-act="howto">How to play</button>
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
        <button class="ghost" data-act="print">Print item codes</button>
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
    const leadName = x.leadId === meId ? 'You' : x.lead;
    return `<div class="side ${t}">
      <div class="lead">${esc(x.lead)}</div>
      ${x.hands.length ? `<div class="hands">🤝 ${x.hands.map(esc).join(', ')}</div>` : '<div class="hands">alone</div>'}
      <div class="pts">${fmt(x.total)}</div>
      <div class="readies"><span class="${x.ready ? 'r' : ''}">${x.ready ? '✓ Ready' : `○ Waiting for ${esc(leadName)}`}</span></div>
    </div>`;
  };
  return `<div class="versus">${side(firstTeam)}<div class="muted">vs</div>${side(other(firstTeam))}</div>`;
}

// The thumb bar: the one or two things you can do right now, at the bottom of the screen.
function actionBar(st) {
  const me = st.me, b = st.battle;
  if (me.eliminated || st.paused) return '';
  let html = '';
  if (b) {
    const mine = b.sides[me.team];
    const iLead = mine.leadId === me.id;
    html = iLead
      ? `<button class="${mine.ready ? 'plasma-line' : 'plasma'} big" data-act="ready">${mine.ready ? '✓ Ready · tap to undo' : 'Ready'}</button>`
      : `<div class="bar-note">${esc(mine.lead)} readies up for your side</div>`;
    html += `<button class="plasma-line" data-act="onBase">∞ I'm touching my base</button>`;
  } else if (!me.active) {
    html = `<button class="plasma big" data-act="atBase">Back at base</button>`;
  } else {
    const join = (st.joinable || [])[0];
    if (join) html += `<button class="plasma big" data-act="joinBattle" data-id="${join.battleId}">🤝 Join ${esc(join.lead)}'s battle</button>`;
    html += `<button class="team big" data-act="battle">⚔ Battle</button>
      <div class="row"><button class="ghost" data-act="scan">Scan item</button><button class="ghost" data-act="raid">Raided enemy base</button></div>`;
  }
  return `<div class="actionbar">${html}</div>`;
}

function renderPlayerGame(app, st) {
  const me = st.me;
  const b = st.battle;
  const cls = (me.eliminated ? 'eliminated' : me.active ? 'active' : 'inactive') + (b ? ' battling' : '');
  const stateText = me.eliminated ? 'Eliminated' : b ? 'In battle' : me.active ? 'Active' : 'Inactive';
  const hint = me.eliminated ? 'You are out. Cheer your team on.'
    : st.paused ? 'Hold position until the game resumes.'
    : !me.active ? 'Your points are frozen. Run back, touch your base, then tap “Back at base”.'
    : b ? 'Keep contact. The battle settles when both sides are ready.'
    : 'Touch an enemy, then tap Battle and pick their name.';
  let battle = '';
  if (b) {
    battle = `<div class="card battle">
      <h2>⚔ Battle</h2>
      ${battleVersus(b, me.team, me.id)}
      <p class="small">Holding hands? Your teammates get a <b>Join ${esc(b.sides[me.team].lead)}'s battle</b> button.</p>
    </div>`;
  }
  const bar = actionBar(st);
  document.body.classList.toggle('has-bar', !!bar);
  app.innerHTML = `
    <div class="topbar"><span class="chip ${me.team}">${TEAM[me.team]}</span>${timerHtml(st)}</div>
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
    ${(st.joinable || []).length > 1 && !b && me.active ? `<div class="card"><p class="muted small">Other battles you can join:</p>${st.joinable.slice(1).map((j) => `<button class="small plasma-line" data-act="joinBattle" data-id="${j.battleId}" style="margin:4px 4px 0 0">🤝 ${esc(j.lead)} vs ${esc(j.vs)}</button>`).join('')}</div>` : ''}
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
        <ul class="list">${st.hostBattles.map((x) => `<li><span>${x.names.map(esc).join(' vs ')}</span><button class="small ghost" data-act="forceResolve" data-id="${x.id}">Settle now</button></li>`).join('')}</ul></div>` : ''}
      <div class="row"><button class="ghost" data-act="print">Print item codes</button><button class="danger" data-act="end">End game</button></div>` : ''}
    ${bar}`;
  app.insertAdjacentHTML('beforeend', debugPanel(st));
  tickTimers();
}

// Battle: pick the enemy you just touched.
function openBattlePicker() {
  const st = S.state;
  const row = (p) => {
    const why = p.eliminated ? 'out' : p.inBattle ? 'in a battle' : !p.active ? 'inactive' : '';
    return `<button class="pick ${why ? 'off' : ''}" ${why ? 'disabled' : ''} data-act="challenge" data-id="${p.id}">
      <span>${esc(p.name)}</span>${why ? `<span class="why">${why}</span>` : '<span class="go">Battle ›</span>'}</button>`;
  };
  const list = [...st.enemies].sort((a, b) => (a.eliminated - b.eliminated) || (b.active - a.active) || a.name.localeCompare(b.name));
  openModal(`
    <h2>Who did you touch?</h2>
    <p class="muted small">Tap their name. They confirm by readying up on their phone.</p>
    <div class="picks">${list.map(row).join('')}</div>
    <div class="spacer"></div>
    <button class="ghost" data-act="closeModal">Cancel</button>`);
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

// ---------- team split: quick splits + a draggable slider ----------
// The whole bar is the team's points. Each teammate owns a section; drag the
// nodes between sections to move points from one player to the next.
const SPLIT_STEP = 50;

function quickSplit(kind, n, total, min, meIdx) {
  const snap = (v) => Math.round(v / SPLIT_STEP) * SPLIT_STEP;
  const evenly = (amount, k) => {
    const base = Math.floor(amount / k / SPLIT_STEP) * SPLIT_STEP;
    const out = Array(k).fill(base);
    let left = amount - base * k;
    for (let i = 0; left > 0; i = (i + 1) % k) { const add = Math.min(SPLIT_STEP, left); out[i] += add; left -= add; }
    return out;
  };
  if (kind === 'even' || n === 1 || (kind === 'two' && n < 3)) return evenly(total, n);
  const tanks = kind === 'one' ? [meIdx] : [meIdx, meIdx === 0 ? 1 : 0];
  const tankShare = kind === 'one' ? 0.6 : 0.7;
  const rest = n - tanks.length;
  const restEach = Math.max(min, snap((total * (1 - tankShare)) / rest));
  const tankTotal = total - restEach * rest;
  const tankVals = evenly(tankTotal, tanks.length);
  const vals = Array(n).fill(restEach);
  tanks.forEach((idx, k) => { vals[idx] = tankVals[k]; });
  return vals;
}

function openSplit() {
  const st = S.state;
  const team = st.team;
  const total = st.rules.teamPoints, min = st.rules.minPoints;
  const meIdx = Math.max(0, team.findIndex((p) => p.id === st.me.id));
  let vals = team.map((p) => p.points);
  if (vals.reduce((a, v) => a + v, 0) !== total) vals = quickSplit('even', team.length, total, min, meIdx);
  const many = team.length > 1;
  openModal(`
    <h2>${TEAM[st.me.team]} team split</h2>
    <p class="muted small">The bar is your team's ${fmt(total)} points. Drag the nodes to move points between neighbours. Minimum ${min} each. Hidden from the other team.</p>
    <div class="dbg-row quick">
      <button class="small ghost" data-act="quick" data-kind="even">Even</button>
      <button class="small ghost" data-act="quick" data-kind="one" ${many ? '' : 'disabled'}>One tank (you)</button>
      <button class="small ghost" data-act="quick" data-kind="two" ${team.length > 2 ? '' : 'disabled'}>Two tanks</button>
    </div>
    <div class="split-track" id="split-track"></div>
    <ul class="list split-legend" id="split-legend"></ul>
    <div class="spacer"></div>
    <div class="row"><button class="ghost" data-act="closeModal">Cancel</button><button class="team" data-act="saveSplit">Save</button></div>`);

  const track = $('#split-track');
  const draw = () => {
    let acc = 0;
    const segs = vals.map((v, i) => {
      const left = (acc / total) * 100, width = (v / total) * 100;
      acc += v;
      return `<div class="seg-part ${i % 2 ? 'alt' : ''} ${i === vals.length - 1 ? 'last' : ''}" style="left:${left}%;width:${width}%"><span>${esc(team[i].name)}</span></div>`;
    }).join('');
    acc = 0;
    const knobs = vals.slice(0, -1).map((v, i) => {
      acc += v;
      return `<div class="knob" data-i="${i}" style="left:${(acc / total) * 100}%"><div class="grip"></div></div>`;
    }).join('');
    track.innerHTML = segs + knobs;
    $('#split-legend').innerHTML = team.map((p, i) => `<li><span><span class="swatch ${i % 2 ? 'alt' : ''}"></span>${esc(p.name)}${p.id === st.me.id ? ' (you)' : ''}</span><span class="pts">${fmt(vals[i])}</span></li>`).join('');
  };
  // Dragging a node between player i and i+1.
  let drag = null;
  track.addEventListener('pointerdown', (e) => {
    const k = e.target.closest('.knob');
    if (!k) return;
    e.preventDefault();
    drag = { i: Number(k.dataset.i) };
    try { k.setPointerCapture(e.pointerId); } catch {}
    k.classList.add('active');
  });
  track.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = track.getBoundingClientRect();
    const i = drag.i;
    const before = vals.slice(0, i).reduce((a, v) => a + v, 0);
    const pair = vals[i] + vals[i + 1];
    let pos = ((e.clientX - r.left) / r.width) * total - before;
    pos = Math.round(pos / SPLIT_STEP) * SPLIT_STEP;
    pos = Math.max(min, Math.min(pair - min, pos));
    if (pos !== vals[i]) { vals[i] = pos; vals[i + 1] = pair - pos; draw(); track.querySelector(`.knob[data-i="${i}"]`)?.classList.add('active'); }
  });
  const end = () => { drag = null; track.querySelectorAll('.knob.active').forEach((k) => k.classList.remove('active')); };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);
  S.splitApi = {
    quick: (kind) => { vals = quickSplit(kind, team.length, total, min, meIdx); draw(); },
    save: async () => {
      const allocation = Object.fromEntries(team.map((p, i) => [p.id, vals[i]]));
      if (await act('setAllocation', { allocation })) closeModal();
    },
  };
  draw();
}

function openHowTo() {
  const r = S.state.rules;
  openModal(`
    <h2>How to play</h2>
    <div class="howto">
      <p><b>Goal.</b> Have the most points when time runs out, or eliminate the whole other team.</p>
      <p><b>Points.</b> Each team splits ${fmt(r.teamPoints)} points between its players (minimum ${r.minPoints} each). You can see your team's points, both team totals, but never an enemy's own points.</p>
      <p><b>Battle.</b> Touch an enemy, tap <b>Battle</b> and pick their name. Teammates holding hands tap <b>Join</b> to add their points. The first player on each side taps <b>Ready</b>. The side with more points takes 500, split among them; the losers lose 500, split. Tie: nothing changes. Hit 0 or below and you're eliminated.</p>
      <p><b>After a battle</b> everyone in it is inactive: you can't battle, raid or collect items, and your points are frozen. Run back, touch your base, tap <b>Back at base</b>.</p>
      <p><b>Raid.</b> Touch the enemy base and tap <b>Raided enemy base</b>: +10,000, and you become inactive until you're back at your own base.</p>
      <p><b>Defend.</b> If you get into a battle while touching your own base, tap <b>I'm touching my base</b>: you win instantly and take 10,000.</p>
      <p><b>Items.</b> Six hidden QR codes worth 500 to 3,000. Tap <b>Scan item</b>. First come, first served.</p>
      <p><b>Honour system.</b> The app trusts you. Play fair.</p>
    </div>
    <button data-act="closeModal">Got it</button>`);
}

function openPrint() {
  const h = S.state.host;
  const card = (title, code) => `<div class="print-card"><div class="t">${title}</div><div class="qrbox">${qrSvg(code)}</div><div class="c">${esc(code)}</div></div>`;
  openModal(`
    <div class="no-print">
      <h2>Item codes</h2>
      <p class="muted small">These six codes are permanent: print them once and reuse them in every game. Cut them out and hide them around the play area.</p>
      <div class="row"><button data-act="doPrint">Print</button><button class="ghost" data-act="closeModal">Close</button></div>
    </div>
    <div class="print-grid">${h.items.map((i) => card(club() + ' ' + fmt(i.value), i.code)).join('')}</div>`);
}

// ---------- scanner ----------

function openScanner() {
  const ov = $('#scanner');
  ov.hidden = false;
  ov.innerHTML = `<div class="sheet">
    <h2>Scan item</h2>
    <div id="reader"></div>
    <p class="muted small">Point at an item's code.</p>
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
  Voice.say('ゲームオーバー', 'Game over', 900);
}

// End of the game: the announcer calls it for your team.
function playEnd(st) {
  const r = st.result, mine = st.me?.team;
  if (!r) return;
  if (!r.winner) { Sound.play('end-clear'); Voice.say('ゲームセット', 'Game set', 500); return; }
  const won = !mine || r.winner === mine;
  Sound.play(won ? 'end-clear' : 'end-over');
  Voice.say(won ? 'ゲームクリア' : 'ゲームオーバー', won ? 'Game clear' : 'Game over', 500);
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
  Voice.say('ゲームスタート', 'Game start', 1100);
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
  howto: openHowTo,
  install: async () => { const p = S.installPrompt; if (!p) return; S.installPrompt = null; p.prompt(); try { await p.userChoice; } catch {} render(); },
  share: async () => {
    const url = joinUrl(S.state.game);
    try {
      if (navigator.share) await navigator.share({ title: 'King of Clubs', text: `Join my King of Clubs game: ${S.state.game}`, url });
      else { await navigator.clipboard.writeText(url); toast('Invite link copied.', 'info'); }
    } catch {}
  },
  start: () => act('start'),
  print: openPrint,
  doPrint: () => window.print(),
  quick: (el) => S.splitApi?.quick(el.dataset.kind),
  saveSplit: () => S.splitApi?.save(),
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
  battle: openBattlePicker,
  challenge: async (el) => { closeModal(); await act('challenge', { playerId: el.dataset.id }); },
  joinBattle: (el) => act('joinBattle', { battleId: el.dataset.id }),
  closeScan: closeScanner,
  closeModal,
  ready: () => act('ready'),
  forceResolve: (el) => act('forceResolve', { battleId: el.dataset.id }),
  closeFx: closeFx,
  closeReveal: closeReveal,
  closeNews: (el) => el.remove(),
  end: () => { if (confirm('End the game now? Scores are final.')) act('end'); },
  adjust: (el) => {
    const v = prompt(`Adjust ${el.dataset.name}'s points (e.g. 500 or -500). Leave blank to just reactivate them.`);
    if (v === null) return;
    act('adjust', { playerId: el.dataset.id, delta: Number(v) || 0, reactivate: true });
  },
  atBase: () => act('atBase'),
  raid: () => { if (confirm("Did you just touch the enemy base? You'll get +10,000 and become inactive until you're back at your base.")) act('raid'); },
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
// Phones suspend audio when the screen locks or you switch apps; wake it on return.
document.addEventListener('visibilitychange', () => { if (!document.hidden && Sound.ctx && Sound.ctx.state !== 'running') Sound.ctx.resume().catch(() => {}); });

checkServer();
connect();
