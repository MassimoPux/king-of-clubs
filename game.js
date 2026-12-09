'use strict';
// King of Clubs — game rules engine. Pure logic, no networking.
const crypto = require('crypto');

const RULES = {
  teamPoints: 10000,        // each team's starting pool
  minPoints: 100,           // minimum points per player at the start
  battleSteal: 500,         // points the winner of a battle takes
  baseBonus: 10000,         // new points for touching the enemy base
  defenderSteal: 10000,     // a defender touching their own base takes this from the enemy side
  // The six items. Their codes are PERMANENT: the same printed QR codes work in
  // every game, forever. Don't change a code unless you reprint that item.
  items: [
    { value: 500, code: 'IWHJRG' },
    { value: 1000, code: 'IQEFN7' },
    { value: 1500, code: 'I9E9G4' },
    { value: 2000, code: 'I9NVQT' },
    { value: 2500, code: 'ICN6GP' },
    { value: 3000, code: 'I45TFW' },
  ],
  baseClaimCooldownMs: 30000, // stops accidental double-taps of "Raided enemy base"
  defaultMinutes: 30,
};

const TEAMS = ['orange', 'teal'];
const TEAM_NAMES = { orange: 'Orange', teal: 'Teal' };
const other = (t) => (t === 'orange' ? 'teal' : 'orange');
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function randStr(n) {
  const b = crypto.randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHA[b[i] % ALPHA.length];
  return s;
}
const newSecret = () => crypto.randomBytes(16).toString('hex');
const fmt = (n) => Math.round(n).toLocaleString('en-AU');

// Split `total` into n whole-number shares; leftovers go to the first shares.
function split(total, n) {
  const base = Math.floor(total / n);
  const rem = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

class Game {
  constructor(code, now = Date.now()) {
    this.code = code;
    this.phase = 'lobby'; // lobby | running | over
    this.minutes = RULES.defaultMinutes;
    this.players = new Map();
    this.sessions = new Map(); // secret -> { kind: 'player'|'host', id? }
    this.codes = new Map();    // scannable code -> { kind, ... }
    this.items = RULES.items.map(({ value, code }, idx) => {
      this.codes.set(code, { kind: 'item', idx });
      return { value, code, foundBy: null };
    });
    this.battles = new Map();
    this.log = [];
    this.hostId = null;
    this.startedAt = null;
    this.endsAt = null;
    this.result = null;
    this.paused = false;
    this.pausedAt = null;
    this.pauseRequests = new Set();
    this.resumeRequests = new Set();
    this.debug = false;
    this.botCount = 0;
    this.lastResult = null;
    this.resultCount = 0;
    this.results = []; // recent battle results, for bystander notifications
    this.nextEventId = 1;
    this.touched = now;
  }

  newCode(prefix) {
    let c;
    do { c = prefix + randStr(4); } while (this.codes.has(c));
    return c;
  }

  // ---------- sessions & lobby ----------

  createHost(name, plays) {
    if (plays) {
      const { secret, player } = this.addPlayer(name);
      this.hostId = player.id;
      return { secret };
    }
    const secret = newSecret();
    this.sessions.set(secret, { kind: 'host' });
    return { secret };
  }

  addPlayer(name, team, bot = false) {
    if (this.phase !== 'lobby') fail('This game has already started.');
    if (this.debug && !bot) fail('This is a debug test game. Ask the host to turn debug mode off.');
    name = String(name || '').trim().slice(0, 20);
    if (!name) fail('Enter a name.');
    for (const p of this.players.values()) {
      if (p.name.toLowerCase() === name.toLowerCase()) fail('That name is taken in this game.');
    }
    if (!TEAMS.includes(team)) team = this.teamSize('orange') <= this.teamSize('teal') ? 'orange' : 'teal';
    let id;
    do { id = randStr(6); } while (this.players.has(id));
    const code = this.newCode('P');
    const player = {
      id, name, team, code, bot, points: 0, active: true, eliminated: false,
      battleId: null, lastBaseClaim: -Infinity, events: [],
    };
    this.players.set(id, player);
    this.codes.set(code, { kind: 'player', id });
    const secret = newSecret();
    this.sessions.set(secret, { kind: 'player', id });
    this.rebalance(team);
    this.record(`${name} joined ${TEAM_NAMES[team]}.`);
    return { secret, player };
  }

  teamPlayers(team) { return [...this.players.values()].filter((p) => p.team === team); }
  teamSize(team) { return this.teamPlayers(team).length; }

  // Even split of the team pool. Runs whenever a team's line-up changes.
  rebalance(team) {
    const list = this.teamPlayers(team);
    const shares = split(RULES.teamPoints, list.length || 1);
    list.forEach((p, i) => { p.points = shares[i]; });
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.codes.delete(p.code);
    for (const [s, sess] of this.sessions) if (sess.id === id) this.sessions.delete(s);
    if (this.hostId === id) this.hostId = null;
    this.rebalance(p.team);
    this.record(`${p.name} left.`);
  }

  isHost(sess) { return sess.kind === 'host' || (sess.kind === 'player' && sess.id === this.hostId); }

  // ---------- action dispatcher ----------

  handle(secret, body, now = Date.now()) {
    this.touched = now;
    const sess = this.sessions.get(secret);
    if (!sess) fail('Your session has ended. Rejoin the game.');
    const me = sess.kind === 'player' ? this.players.get(sess.id) : null;
    const host = () => { if (!this.isHost(sess)) fail('Only the host can do that.'); };
    const needPlayer = () => { if (!me) fail('Only players can do that.'); };
    const phase = (ph) => { if (this.phase !== ph) fail(ph === 'lobby' ? 'The game has already started.' : 'The game is not running.'); };
    const live = () => { phase('running'); if (this.paused) fail('The game is paused.'); };

    switch (body.type) {
      case 'setTeam':
        needPlayer(); phase('lobby');
        if (!TEAMS.includes(body.team) || body.team === me.team) return {};
        { const old = me.team; me.team = body.team; this.rebalance(old); this.rebalance(me.team); }
        return { broadcast: true };
      case 'setAllocation':
        needPlayer(); phase('lobby');
        this.setAllocation(me.team, body.allocation || {});
        return { broadcast: true, message: 'Team split saved.' };
      case 'setMinutes': {
        host(); phase('lobby');
        const m = Math.round(Number(body.minutes));
        if (!(m >= 1 && m <= 180)) fail('Timer must be between 1 and 180 minutes.');
        this.minutes = m;
        return { broadcast: true };
      }
      case 'kick':
        host(); phase('lobby');
        this.removePlayer(body.playerId);
        return { broadcast: true };
      case 'leave':
        if (me && this.phase === 'lobby') {
          const wasHost = me.id === this.hostId;
          this.removePlayer(me.id);
          if (wasHost && this.players.size) this.hostId = this.players.values().next().value.id; // pass the host role on
        } else this.sessions.delete(secret);
        return { broadcast: true };
      case 'start':
        host(); phase('lobby');
        this.start(now);
        return { broadcast: true };
      case 'end':
        host(); phase('running');
        this.end('host', now);
        return { broadcast: true };
      case 'adjust':
        host(); phase('running');
        this.adjust(body.playerId, Number(body.delta) || 0, !!body.reactivate);
        return { broadcast: true };
      case 'scan':
        needPlayer(); live();
        return { broadcast: true, message: this.scan(me, body.code, now) };
      case 'challenge': {
        // Tag by name: "I touched this enemy". The other side confirms by readying up.
        needPlayer(); live();
        if (me.eliminated) fail('You have been eliminated.');
        const them = this.players.get(body.playerId);
        if (!them) fail('Player not found.');
        if (them.team === me.team) fail(`${them.name} is on your team.`);
        return { broadcast: true, message: this.scanPlayer(me, them, now) };
      }
      case 'joinBattle': {
        // Holding hands: join a teammate's open battle with one tap.
        needPlayer(); live();
        if (me.eliminated) fail('You have been eliminated.');
        const b = this.battles.get(body.battleId);
        if (!b) fail('That battle is already over.');
        const lead = this.players.get(b.sides[me.team][0]);
        if (!lead) fail('None of your teammates are in that battle.');
        return { broadcast: true, message: this.scanPlayer(me, lead, now) };
      }
      case 'resolveNow': // sent by pages from before ready-up existed: counts as Ready
      case 'ready': {
        // The first player on each side readies up for their whole side.
        // The battle settles when both sides are ready.
        needPlayer(); live();
        const b = me.battleId && this.battles.get(me.battleId);
        if (!b) fail('You are not in a battle.');
        const lead = b.sides[me.team][0];
        if (lead !== me.id) fail(`${this.players.get(lead)?.name} readies up for your side.`);
        if (b.ready.has(me.id)) { if (body.type === 'ready') b.ready.delete(me.id); }
        else b.ready.add(me.id);
        if (TEAMS.every((t) => b.ready.has(b.sides[t][0]))) this.resolveBattle(b, now);
        return { broadcast: true };
      }
      case 'forceResolve': {
        // Host override for a stuck battle (a dead phone, someone wandered off).
        host(); live();
        const b = this.battles.get(body.battleId);
        if (!b) fail('That battle is already over.');
        this.resolveBattle(b, now);
        return { broadcast: true };
      }
      case 'atBase':
        needPlayer(); live();
        return { broadcast: true, message: this.reactivate(me) };
      case 'raid':
        needPlayer(); live();
        return { broadcast: true, message: this.raid(me, now) };
      case 'onBase':
        needPlayer(); live();
        return { broadcast: true, message: this.claimBaseDefence(me, now) };
      case 'pause':
        host(); live();
        this.pause(now, 'The host paused the game.');
        return { broadcast: true };
      case 'resume':
        host(); phase('running');
        if (!this.paused) return {};
        this.resume(now);
        return { broadcast: true };
      case 'requestPause': {
        needPlayer(); live();
        if (me.eliminated) fail('You have been eliminated.');
        if (this.pauseRequests.has(me.id)) {
          this.pauseRequests.delete(me.id);
          return { broadcast: true, message: 'Pause request withdrawn.' };
        }
        this.pauseRequests.add(me.id);
        const { count, needed } = this.pauseVotes();
        if (count >= needed) { this.pause(now, 'Paused: enough players asked for a pause.'); return { broadcast: true }; }
        this.record(`${me.name} asked for a pause (${count}/${needed}).`);
        return { broadcast: true, message: `Pause requested (${count}/${needed}).` };
      }
      // ----- debug mode: one person testing the whole game alone -----
      case 'debugToggle': {
        host(); phase('lobby');
        if (!this.debug) {
          const others = [...this.players.values()].filter((p) => p.id !== this.hostId && !p.bot);
          if (others.length) fail('Debug mode only works when no one else is in the lobby.');
          this.debug = true;
          this.record('Debug mode on.');
          return { broadcast: true, message: 'Debug mode on. Add bots to fill the teams.' };
        }
        for (const p of [...this.players.values()]) if (p.bot) this.removePlayer(p.id);
        this.debug = false;
        this.botCount = 0;
        return { broadcast: true, message: 'Debug mode off. Bots removed.' };
      }
      case 'debugAddBot':
        host(); phase('lobby');
        if (!this.debug) fail('Debug mode is off.');
        this.addPlayer(`Bot ${++this.botCount}`, body.team, true);
        return { broadcast: true };
      case 'debugAs': {
        // Run any player action as if that player had done it.
        host();
        if (!this.debug) fail('Debug mode is off.');
        const target = this.players.get(body.playerId);
        if (!target) fail('Player not found.');
        const action = body.action || {};
        if (String(action.type).startsWith('debug')) fail('Not allowed.');
        const targetSecret = [...this.sessions].find(([, v]) => v.kind === 'player' && v.id === target.id)?.[0];
        if (!targetSecret) fail('Player session not found.');
        const out = this.handle(targetSecret, action, now);
        return { broadcast: true, message: out.message ? `${target.name}: ${out.message}` : null };
      }
      case 'debugSkip': {
        host(); phase('running');
        if (!this.debug) fail('Debug mode is off.');
        if (this.paused) fail('Resume the game first.');
        const left = this.endsAt - now;
        const skip = body.toEnd ? Math.max(0, left - 10000) : Math.min(Math.max(0, left - 1000), Number(body.ms) || 60000);
        this.endsAt -= skip;
        return { broadcast: true, message: `Skipped ${Math.round(skip / 1000)}s.` };
      }
      case 'requestResume': {
        needPlayer(); phase('running');
        if (!this.paused) fail('The game is not paused.');
        if (me.eliminated) fail('You have been eliminated.');
        if (this.resumeRequests.has(me.id)) {
          this.resumeRequests.delete(me.id);
          return { broadcast: true, message: 'Resume vote withdrawn.' };
        }
        this.resumeRequests.add(me.id);
        const { count, needed } = this.resumeVotes();
        if (count >= needed) { this.resume(now); return { broadcast: true }; }
        this.record(`${me.name} voted to resume (${count}/${needed}).`);
        return { broadcast: true, message: `Resume vote counted (${count}/${needed}).` };
      }
      default:
        fail('Unknown action.');
    }
  }

  // Pause votes: more than half of the players still in the game.
  pauseVotes() {
    const alive = [...this.players.values()].filter((p) => !p.eliminated);
    const count = alive.filter((p) => this.pauseRequests.has(p.id)).length;
    return { count, needed: Math.floor(alive.length / 2) + 1 };
  }

  // Resume votes: at least 75% of the players still in the game.
  resumeVotes() {
    const alive = [...this.players.values()].filter((p) => !p.eliminated);
    const count = alive.filter((p) => this.resumeRequests.has(p.id)).length;
    return { count, needed: Math.max(1, Math.ceil(alive.length * 0.75)) };
  }

  pause(now, why) {
    this.paused = true;
    this.pausedAt = now;
    this.pauseRequests.clear();
    this.resumeRequests.clear();
    this.record(why);
    for (const p of this.players.values()) this.notify(p, why, 'alert');
  }

  // The clock and battle countdowns pick up exactly where they stopped.
  resume(now) {
    const gap = now - this.pausedAt;
    this.endsAt += gap;
    this.paused = false;
    this.pausedAt = null;
    this.pauseRequests.clear();
    this.resumeRequests.clear();
    this.record('Game resumed.');
    for (const p of this.players.values()) this.notify(p, 'Game resumed. Go!', 'start');
  }

  setAllocation(team, alloc) {
    const list = this.teamPlayers(team);
    const values = {};
    let sum = 0;
    for (const p of list) {
      const v = Number(alloc[p.id]);
      if (!Number.isInteger(v)) fail(`Enter a whole number for ${p.name}.`);
      if (v < RULES.minPoints) fail(`${p.name} needs at least ${RULES.minPoints} points.`);
      values[p.id] = v;
      sum += v;
    }
    if (sum !== RULES.teamPoints) fail(`The split adds up to ${fmt(sum)}. It must be exactly ${fmt(RULES.teamPoints)}.`);
    for (const p of list) p.points = values[p.id];
  }

  start(now) {
    for (const t of TEAMS) {
      const list = this.teamPlayers(t);
      if (!list.length) fail(`${TEAM_NAMES[t]} team needs at least one player.`);
      const sum = list.reduce((a, p) => a + p.points, 0);
      if (sum !== RULES.teamPoints || list.some((p) => p.points < RULES.minPoints)) {
        fail(`${TEAM_NAMES[t]} team's split is invalid. Save it again.`);
      }
    }
    for (const p of this.players.values()) { p.active = true; p.eliminated = false; p.battleId = null; }
    this.phase = 'running';
    this.startedAt = now;
    this.endsAt = now + this.minutes * 60000;
    this.record(`Game started — ${this.minutes} minutes.`);
    for (const p of this.players.values()) this.notify(p, 'The game has started. Good luck.', 'start');
  }

  // ---------- scanning ----------

  scan(me, raw, now) {
    if (me.eliminated) fail('You have been eliminated.');
    const code = String(raw || '').trim().toUpperCase().replace(/^KOC:/, '');
    const target = this.codes.get(code);
    if (!target) fail('That code is not part of this game.');
    if (target.kind === 'player') return this.scanPlayer(me, this.players.get(target.id), now);
    if (target.kind === 'item') return this.scanItem(me, this.items[target.idx]);
    fail('Unknown code.');
  }

  scanPlayer(me, them, now) {
    if (them === me) fail("That's your own code.");
    if (them.eliminated) fail(`${them.name} has been eliminated.`);
    const theirBattle = them.battleId && this.battles.get(them.battleId);

    if (them.team === me.team) {
      // Holding hands: join a teammate's battle while it's still open.
      if (!theirBattle) fail(`${them.name} is your teammate. Scan a teammate only to join their battle.`);
      if (me.battleId) fail('You are already in a battle.');
      if (!me.active) fail('You are inactive. Touch your base before joining a battle.');
      theirBattle.sides[me.team].push(me.id);
      me.battleId = theirBattle.id;
      for (const id of [...theirBattle.sides.orange, ...theirBattle.sides.teal]) {
        const p = this.players.get(id);
        if (p !== me) this.notify(p, `${me.name} joined the battle with ${them.name}.`, 'battle');
      }
      return `You joined ${them.name}'s battle.`;
    }

    if (me.battleId) fail('You are already in a battle.');
    if (theirBattle) fail(`${them.name} is already in a battle.`);
    if (!me.active) fail('You are inactive. Touch your base to reactivate.');
    if (!them.active) fail(`${them.name} is inactive. You can't battle them.`);

    const id = randStr(8);
    const b = { id, sides: { orange: [], teal: [] }, ready: new Set(), initiator: me.id, startedAt: now };
    b.sides[me.team].push(me.id);
    b.sides[them.team].push(them.id);
    this.battles.set(id, b);
    me.battleId = id;
    them.battleId = id;
    this.notify(them, `${me.name} started a battle with you!`, 'battle');
    this.record(`Battle: ${me.name} vs ${them.name}.`);
    return `Battle started with ${them.name}.`;
  }

  reactivate(me) {
    if (me.eliminated) fail('You have been eliminated.');
    if (me.battleId) fail('Finish your battle first.');
    if (me.active) return 'You are already active.';
    me.active = true;
    this.record(`${me.name} reactivated at base.`);
    return 'Reactivated. You can battle again.';
  }

  raid(me, now) {
    if (me.eliminated) fail('You have been eliminated.');
    if (!me.active) fail('You are inactive. Reactivate at your base before raiding.');
    const team = other(me.team);
    if (now - me.lastBaseClaim < RULES.baseClaimCooldownMs) {
      const s = Math.ceil((RULES.baseClaimCooldownMs - (now - me.lastBaseClaim)) / 1000);
      fail(`Already claimed. Wait ${s}s before claiming the base again.`);
    }
    me.lastBaseClaim = now;
    me.points += RULES.baseBonus;
    me.active = false; // raiding uses you up: back to your own base before anything else
    this.record(`${me.name} touched the ${TEAM_NAMES[team]} base (+${fmt(RULES.baseBonus)}).`);
    for (const p of this.teamPlayers(team)) {
      if (!p.eliminated) this.notify(p, `${me.name} touched your base!`, 'alert');
    }
    return `+${fmt(RULES.baseBonus)} for touching the enemy base! You're inactive until you get back to your base.`;
  }

  scanItem(me, item) {
    if (!me.active) fail('You are inactive. Reactivate at your base before collecting items.');
    if (item.foundBy) fail('Someone has already claimed this item.');
    item.foundBy = me.id;
    me.points += item.value;
    this.record(`${me.name} found an item (+${fmt(item.value)}).`);
    return `Item found: +${fmt(item.value)} points!`;
  }

  // ---------- battles ----------

  resolveBattle(b, now) {
    this.battles.delete(b.id);
    const side = (t) => b.sides[t].map((id) => this.players.get(id)).filter(Boolean);
    const orange = side('orange');
    const teal = side('teal');
    const sum = (list) => list.reduce((a, p) => a + p.points, 0);
    const rs = sum(orange);
    const bs = sum(teal);
    const all = [...orange, ...teal];
    const sideInfo = (list, total) => ({ lead: list[0]?.name, hands: list.slice(1).map((p) => p.name), total });
    const sides = { orange: sideInfo(orange, rs), teal: sideInfo(teal, bs) };
    for (const p of all) { p.battleId = null; p.active = false; }
    const names = (list) => list.map((p) => p.name).join(' + ');
    const summary = `${names(orange)} (${fmt(rs)}) vs ${names(teal)} (${fmt(bs)})`;

    if (rs === bs) {
      for (const p of all) this.notify(p, `Tie: ${summary}. No points change.`, 'result');
      this.record(`Tie: ${summary}.`);
      this.saveResult('tie', sides, null, all.map((p) => ({ id: p.id, name: p.name, team: p.team, delta: 0, eliminated: false })));
      return;
    }
    const [winners, losers] = rs > bs ? [orange, teal] : [teal, orange];
    const gains = split(RULES.battleSteal, winners.length);
    const losses = split(RULES.battleSteal, losers.length);
    winners.forEach((p, i) => {
      p.points += gains[i];
      this.notify(p, `Won: ${summary}. +${fmt(gains[i])}`, 'win');
    });
    losers.forEach((p, i) => {
      p.points -= losses[i];
      if (p.points <= 0) {
        p.eliminated = true;
        this.notify(p, `Lost: ${summary}. −${fmt(losses[i])}. You are eliminated.`, 'eliminated');
      } else {
        this.notify(p, `Lost: ${summary}. −${fmt(losses[i])}`, 'loss');
      }
    });
    this.record(`${TEAM_NAMES[winners[0].team]} won: ${summary}.`);
    for (const p of losers) if (p.eliminated) this.record(`${p.name} was eliminated.`);
    this.saveResult('battle', sides, winners[0].team, [
      ...winners.map((p, i) => ({ id: p.id, name: p.name, team: p.team, delta: gains[i], eliminated: false })),
      ...losers.map((p, i) => ({ id: p.id, name: p.name, team: p.team, delta: -losses[i], eliminated: p.eliminated })),
    ]);
    this.checkWipe(now);
  }

  // Honour system: a player in a battle says they were touching their own base.
  claimBaseDefence(me, now) {
    const b = me.battleId && this.battles.get(me.battleId);
    if (!b) fail('You are not in a battle.');
    this.battles.delete(b.id);
    const enemies = b.sides[other(me.team)].map((id) => this.players.get(id)).filter(Boolean);
    const allies = b.sides[me.team].map((id) => this.players.get(id)).filter(Boolean);
    const sides = {
      [me.team]: { lead: me.name, hands: allies.filter((p) => p !== me).map((p) => p.name), total: null },
      [other(me.team)]: { lead: enemies[0]?.name, hands: enemies.slice(1).map((p) => p.name), total: enemies.reduce((a, p) => a + p.points, 0) },
    };
    for (const p of [...enemies, ...allies]) { p.battleId = null; p.active = false; }
    me.active = true; // still touching base
    me.points += RULES.defenderSteal;
    const losses = split(RULES.defenderSteal, enemies.length);
    const names = enemies.map((p) => p.name).join(' + ');
    enemies.forEach((p, i) => {
      p.points -= losses[i];
      if (p.points <= 0) p.eliminated = true;
      this.notify(p, `${me.name} was touching their base. −${fmt(losses[i])}${p.eliminated ? '. You are eliminated.' : ''}`, p.eliminated ? 'eliminated' : 'loss');
    });
    for (const p of allies) if (p !== me) this.notify(p, `${me.name} defended at base. The battle is over.`, 'win');
    this.notify(me, `Base defence! You took ${fmt(RULES.defenderSteal)} from ${names}.`, 'win');
    this.record(`${me.name} defended their base against ${names} (${fmt(RULES.defenderSteal)}).`);
    for (const p of enemies) if (p.eliminated) this.record(`${p.name} was eliminated.`);
    this.saveResult('defence', sides, me.team, [
      { id: me.id, name: me.name, team: me.team, delta: RULES.defenderSteal, eliminated: false },
      ...allies.filter((p) => p !== me).map((p) => ({ id: p.id, name: p.name, team: p.team, delta: 0, eliminated: false })),
      ...enemies.map((p, i) => ({ id: p.id, name: p.name, team: p.team, delta: -losses[i], eliminated: p.eliminated })),
    ], { defender: me.name });
    this.checkWipe(now);
    return null;
  }

  // ---------- host tools, timer, end ----------

  adjust(playerId, delta, reactivate) {
    const p = this.players.get(playerId);
    if (!p) fail('Player not found.');
    if (delta) {
      p.points += Math.round(delta);
      p.eliminated = p.points <= 0;
      this.notify(p, `The host adjusted your points by ${delta > 0 ? '+' : ''}${fmt(delta)}.`, 'info');
      this.record(`Host adjusted ${p.name} by ${fmt(delta)}.`);
    }
    if (reactivate && !p.eliminated) { p.active = true; this.notify(p, 'The host reactivated you.', 'info'); }
    this.checkWipe(Date.now());
  }

  checkWipe(now) {
    if (this.phase !== 'running') return;
    for (const t of TEAMS) {
      if (this.teamPlayers(t).every((p) => p.eliminated)) {
        this.end('elimination', now, other(t));
        return;
      }
    }
  }

  teamTotal(t) {
    return this.teamPlayers(t).filter((p) => !p.eliminated).reduce((a, p) => a + p.points, 0);
  }

  end(reason, now, winner) {
    if (this.phase === 'over') return;
    this.paused = false;
    this.pauseRequests.clear();
    for (const p of this.players.values()) p.battleId = null;
    this.battles.clear();
    const totals = { orange: this.teamTotal('orange'), teal: this.teamTotal('teal') };
    if (!winner) winner = totals.orange === totals.teal ? null : totals.orange > totals.teal ? 'orange' : 'teal';
    this.phase = 'over';
    this.result = { reason, winner, totals, endedAt: now };
    this.record(winner ? `${TEAM_NAMES[winner]} wins!` : "It's a draw.");
    for (const p of this.players.values()) this.notify(p, 'Game over.', 'end');
  }

  // Called a few times a second by the server. Returns true if anything changed.
  tick(now = Date.now()) {
    if (this.phase !== 'running' || this.paused) return false;
    let changed = false;
    if (this.phase === 'running' && now >= this.endsAt) { this.end('time', now); changed = true; }
    return changed;
  }

  // ---------- events & views ----------

  notify(p, text, kind) {
    p.events.push({ id: this.nextEventId++, text, kind });
    if (p.events.length > 20) p.events.shift();
  }

  record(text) {
    this.log.push({ at: Date.now(), text });
    if (this.log.length > 300) this.log.shift();
  }

  publicPlayer(p, withPoints) {
    const o = { id: p.id, name: p.name, team: p.team, active: p.active, eliminated: p.eliminated, inBattle: !!p.battleId };
    if (withPoints) o.points = p.points;
    return o;
  }

  battleView(b) {
    const view = { id: b.id, initiator: b.initiator, sides: {} };
    for (const t of TEAMS) {
      const list = b.sides[t].map((id) => this.players.get(id)).filter(Boolean);
      view.sides[t] = {
        names: list.map((p) => p.name),
        lead: list[0]?.name,
        hands: list.slice(1).map((p) => p.name),
        players: list.map((p) => ({ id: p.id, name: p.name })),
        leadId: list[0]?.id,
        ready: !!list[0] && b.ready.has(list[0].id),
        total: list.reduce((a, p) => a + p.points, 0),
      };
    }
    return view;
  }

  // A snapshot of a finished battle, used for the result animation.
  saveResult(kind, sides, winner, changes, extra = {}) {
    const r = { id: ++this.resultCount, kind, sides, winner, changes, ...extra };
    this.lastResult = r;
    this.results.push(r);
    if (this.results.length > 10) this.results.shift();
    for (const c of changes) { const p = this.players.get(c.id); if (p) p.lastResult = r; }
    return r;
  }

  hostExtras() {
    return {
      items: this.items.map((i) => ({ value: i.value, code: i.code, found: !!i.foundBy, foundBy: i.foundBy && this.players.get(i.foundBy)?.name })),
      badges: [...this.players.values()].map((p) => ({ name: p.name, team: p.team, code: p.code })),
    };
  }

  viewFor(secret, now = Date.now()) {
    const sess = this.sessions.get(secret);
    if (!sess) return null;
    const over = this.phase === 'over';
    const v = {
      game: this.code, phase: this.phase, minutes: this.minutes, endsAt: this.endsAt, serverNow: now,
      teamNames: TEAM_NAMES, rules: { teamPoints: RULES.teamPoints, minPoints: RULES.minPoints },
      role: sess.kind, isHost: this.isHost(sess),
      result: this.result,
      paused: this.paused, pausedAt: this.pausedAt,
      pause: this.phase === 'running' ? this.pauseVotes() : null,
      resumeVote: this.paused ? this.resumeVotes() : null,
      totals: { orange: this.teamTotal('orange'), teal: this.teamTotal('teal') },
    };
    if (over) {
      v.finalPlayers = [...this.players.values()].map((p) => this.publicPlayer(p, true));
      v.items = this.items.map((i) => ({ value: i.value, foundBy: i.foundBy && this.players.get(i.foundBy)?.name }));
    }
    if (v.isHost) v.host = this.hostExtras();
    v.debug = this.debug;
    if (this.debug && v.isHost) {
      v.debugInfo = {
        players: [...this.players.values()].map((p) => ({ ...this.publicPlayer(p, true), code: p.code, bot: p.bot })),
        battles: [...this.battles.values()].map((b) => this.battleView(b)),
        log: this.log.slice(-10),
      };
    }
    v.canDebug = this.phase === 'lobby' && v.isHost && ![...this.players.values()].some((p) => p.id !== this.hostId && !p.bot);

    if (sess.kind === 'player') {
      const me = this.players.get(sess.id);
      if (!me) return null;
      v.me = { ...this.publicPlayer(me, true), code: me.code };
      v.team = this.teamPlayers(me.team).map((p) => this.publicPlayer(p, true));
      v.teamTotal = this.teamTotal(me.team);
      v.enemies = this.teamPlayers(other(me.team)).map((p) => this.publicPlayer(p, false));
      v.events = me.events;
      v.iRequestedPause = this.pauseRequests.has(me.id);
      v.iRequestedResume = this.resumeRequests.has(me.id);
      v.lastResult = me.lastResult || null;
      // Battles you weren't in: who fought, who won, your teammates' changes and
      // any eliminations. Enemy point changes stay hidden.
      v.news = this.results
        .filter((r) => !r.changes.some((c) => c.id === me.id))
        .map((r) => ({
          id: r.id, kind: r.kind, winner: r.winner, defender: r.defender || null,
          sides: Object.fromEntries(TEAMS.map((t) => [t, { lead: r.sides[t].lead, hands: r.sides[t].hands }])),
          mine: r.changes.filter((c) => c.team === me.team).map((c) => ({ name: c.name, delta: c.delta, eliminated: c.eliminated })),
          out: r.changes.filter((c) => c.eliminated).map((c) => c.name),
        }));
      // A playing host can settle stuck battles; they see names only, no points.
      if (v.isHost) {
        v.hostBattles = [...this.battles.values()].map((b) => ({
          id: b.id,
          names: TEAMS.map((t) => b.sides[t].map((id) => this.players.get(id)?.name).filter(Boolean).join(' + ')),
        }));
      }
      const b = me.battleId && this.battles.get(me.battleId);
      if (b) v.battle = this.battleView(b);
      // Teammates' open battles you could join by holding hands.
      v.joinable = [...this.battles.values()]
        .filter((x) => x.sides[me.team].length && !x.sides[me.team].includes(me.id))
        .map((x) => ({
          battleId: x.id,
          lead: this.players.get(x.sides[me.team][0])?.name,
          vs: x.sides[other(me.team)].map((id) => this.players.get(id)?.name).join(' + '),
        }));
    } else if (sess.kind === 'host') {
      v.players = [...this.players.values()].map((p) => this.publicPlayer(p, true));
      v.battles = [...this.battles.values()].map((b) => this.battleView(b));
      v.log = this.log.slice(-40);
    }
    // Spectating hosts (and the host in debug mode) see every battle's result.
    if (sess.kind === 'host' || (this.debug && v.isHost)) v.lastResult = this.lastResult;
    return v;
  }
}

module.exports = { Game, GameError, RULES, TEAMS, split };
