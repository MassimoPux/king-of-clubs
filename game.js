'use strict';
// King of Clubs — game rules engine. Pure logic, no networking.
const crypto = require('crypto');

const RULES = {
  teamPoints: 10000,        // each team's starting pool
  minPoints: 100,           // minimum points per player at the start
  battleSteal: 500,         // points the winner of a battle takes
  baseBonus: 10000,         // new points for touching the enemy base
  defenderSteal: 10000,     // taken by a defender touching an enemy while holding their own base
  itemValues: [500, 1000, 1500, 2000, 2500, 3000],
  joinWindowMs: 8000,       // time for teammates to "hold hands" into a battle
  baseClaimCooldownMs: 15000, // stops accidental double-scans of the enemy base
  holdTimeoutMs: 3000,      // base pad counts as released if the device stops checking in
  defaultMinutes: 30,
};

const TEAMS = ['red', 'blue'];
const TEAM_NAMES = { red: 'Red', blue: 'Blue' };
const other = (t) => (t === 'red' ? 'blue' : 'red');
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
    this.sessions = new Map(); // secret -> { kind: 'player'|'host'|'base', id?, team? }
    this.codes = new Map();    // scannable code -> { kind, ... }
    this.bases = {};
    for (const t of TEAMS) {
      const c = this.newCode('B');
      this.bases[t] = { team: t, code: c, holder: null, holdUntil: 0, devices: 0 };
      this.codes.set(c, { kind: 'base', team: t });
    }
    this.items = RULES.itemValues.map((value, idx) => {
      const c = this.newCode('I');
      this.codes.set(c, { kind: 'item', idx });
      return { value, code: c, foundBy: null };
    });
    this.battles = new Map();
    this.log = [];
    this.hostId = null;
    this.startedAt = null;
    this.endsAt = null;
    this.result = null;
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

  addPlayer(name, team) {
    if (this.phase !== 'lobby') fail('This game has already started.');
    name = String(name || '').trim().slice(0, 20);
    if (!name) fail('Enter a name.');
    for (const p of this.players.values()) {
      if (p.name.toLowerCase() === name.toLowerCase()) fail('That name is taken in this game.');
    }
    if (!TEAMS.includes(team)) team = this.teamSize('red') <= this.teamSize('blue') ? 'red' : 'blue';
    let id;
    do { id = randStr(6); } while (this.players.has(id));
    const code = this.newCode('P');
    const player = {
      id, name, team, code, points: 0, active: true, eliminated: false,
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

  addBase(team) {
    if (!TEAMS.includes(team)) fail('Pick a team for this base.');
    const secret = newSecret();
    this.sessions.set(secret, { kind: 'base', team });
    this.bases[team].devices++;
    return { secret };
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
        if (sess.kind === 'base') this.bases[sess.team].devices = Math.max(0, this.bases[sess.team].devices - 1);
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
        needPlayer(); phase('running');
        return { broadcast: true, message: this.scan(me, body.code, now) };
      case 'resolveNow': {
        needPlayer(); phase('running');
        const b = me.battleId && this.battles.get(me.battleId);
        if (!b) fail('You are not in a battle.');
        this.resolveBattle(b, now);
        return { broadcast: true };
      }
      case 'hold':
        if (sess.kind !== 'base') fail('Only a base device can do that.');
        phase('running');
        return { broadcast: this.hold(sess.team, body.playerId, now) };
      case 'release':
        if (sess.kind !== 'base') fail('Only a base device can do that.');
        if (this.bases[sess.team].holder) { this.bases[sess.team].holder = null; return { broadcast: true }; }
        return {};
      default:
        fail('Unknown action.');
    }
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
    if (target.kind === 'base') return this.scanBase(me, target.team, now);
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
      for (const id of [...theirBattle.sides.red, ...theirBattle.sides.blue]) {
        const p = this.players.get(id);
        if (p !== me) this.notify(p, `${me.name} joined the battle with ${them.name}.`, 'battle');
      }
      return `You joined ${them.name}'s battle.`;
    }

    if (me.battleId) fail('You are already in a battle.');
    if (theirBattle) fail(`${them.name} is already in a battle.`);
    if (!me.active) fail('You are inactive. Touch your base to reactivate.');
    if (!them.active) fail(`${them.name} is inactive. You can't battle them.`);

    const meDef = this.isHolding(me, now);
    const themDef = this.isHolding(them, now);
    if (meDef !== themDef) {
      return this.resolveDefender(meDef ? me : them, meDef ? them : me);
    }

    const id = randStr(8);
    const b = { id, sides: { red: [], blue: [] }, initiator: me.id, startedAt: now, resolveAt: now + RULES.joinWindowMs };
    b.sides[me.team].push(me.id);
    b.sides[them.team].push(them.id);
    this.battles.set(id, b);
    me.battleId = id;
    them.battleId = id;
    this.notify(them, `${me.name} started a battle with you!`, 'battle');
    this.record(`Battle: ${me.name} vs ${them.name}.`);
    return `Battle started with ${them.name}.`;
  }

  scanBase(me, team, now) {
    if (team === me.team) {
      if (me.active) return 'You are already active.';
      me.active = true;
      this.record(`${me.name} reactivated at base.`);
      return 'Reactivated. You can battle again.';
    }
    if (now - me.lastBaseClaim < RULES.baseClaimCooldownMs) {
      const s = Math.ceil((RULES.baseClaimCooldownMs - (now - me.lastBaseClaim)) / 1000);
      fail(`Already claimed. Wait ${s}s before claiming the base again.`);
    }
    me.lastBaseClaim = now;
    me.points += RULES.baseBonus;
    this.record(`${me.name} touched the ${TEAM_NAMES[team]} base (+${fmt(RULES.baseBonus)}).`);
    for (const p of this.teamPlayers(team)) {
      if (!p.eliminated) this.notify(p, `${me.name} touched your base!`, 'alert');
    }
    return `+${fmt(RULES.baseBonus)} for touching the enemy base!`;
  }

  scanItem(me, item) {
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
    const red = side('red');
    const blue = side('blue');
    const sum = (list) => list.reduce((a, p) => a + p.points, 0);
    const rs = sum(red);
    const bs = sum(blue);
    const all = [...red, ...blue];
    for (const p of all) { p.battleId = null; p.active = false; }
    const names = (list) => list.map((p) => p.name).join(' + ');
    const summary = `${names(red)} (${fmt(rs)}) vs ${names(blue)} (${fmt(bs)})`;

    if (rs === bs) {
      for (const p of all) this.notify(p, `Tie: ${summary}. No points change.`, 'result');
      this.record(`Tie: ${summary}.`);
      return;
    }
    const [winners, losers] = rs > bs ? [red, blue] : [blue, red];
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
    this.checkWipe(now);
  }

  isHolding(p, now) {
    const base = this.bases[p.team];
    return base.holder === p.id && base.holdUntil > now;
  }

  resolveDefender(def, att) {
    att.points -= RULES.defenderSteal;
    def.points += RULES.defenderSteal;
    att.active = false;
    def.active = true; // still touching base
    if (att.points <= 0) att.eliminated = true;
    this.notify(def, `Base defence! You took ${fmt(RULES.defenderSteal)} from ${att.name}.`, 'win');
    this.notify(att, `${def.name} was holding their base. −${fmt(RULES.defenderSteal)}${att.eliminated ? '. You are eliminated.' : ''}`, att.eliminated ? 'eliminated' : 'loss');
    this.record(`${def.name} defended their base against ${att.name} (${fmt(RULES.defenderSteal)}).`);
    if (att.eliminated) this.record(`${att.name} was eliminated.`);
    this.checkWipe(Date.now());
    return `Base defence: ${def.name} beat ${att.name}.`;
  }

  hold(team, playerId, now) {
    const p = this.players.get(playerId);
    if (!p || p.team !== team) fail('Choose who is guarding first.');
    if (p.eliminated) fail(`${p.name} has been eliminated.`);
    const base = this.bases[team];
    const changed = base.holder !== p.id || base.holdUntil <= now || !p.active;
    base.holder = p.id;
    base.holdUntil = now + RULES.holdTimeoutMs;
    if (!p.active) { p.active = true; this.notify(p, 'Reactivated at base.', 'info'); }
    return changed;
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
    for (const p of this.players.values()) p.battleId = null;
    this.battles.clear();
    for (const t of TEAMS) this.bases[t].holder = null;
    const totals = { red: this.teamTotal('red'), blue: this.teamTotal('blue') };
    if (!winner) winner = totals.red === totals.blue ? null : totals.red > totals.blue ? 'red' : 'blue';
    this.phase = 'over';
    this.result = { reason, winner, totals, endedAt: now };
    this.record(winner ? `${TEAM_NAMES[winner]} wins!` : "It's a draw.");
    for (const p of this.players.values()) this.notify(p, 'Game over.', 'end');
  }

  // Called a few times a second by the server. Returns true if anything changed.
  tick(now = Date.now()) {
    if (this.phase !== 'running') return false;
    let changed = false;
    for (const b of [...this.battles.values()]) {
      if (now >= b.resolveAt && this.phase === 'running') { this.resolveBattle(b, now); changed = true; }
    }
    for (const t of TEAMS) {
      const base = this.bases[t];
      if (base.holder && base.holdUntil <= now) { base.holder = null; changed = true; }
    }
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

  battleView(b, viewerTeam) {
    const side = (t) => b.sides[t].map((id) => this.players.get(id)).filter(Boolean);
    const view = { id: b.id, resolveAt: b.resolveAt, initiator: b.initiator, sides: {} };
    for (const t of TEAMS) {
      const list = side(t);
      view.sides[t] = { names: list.map((p) => p.name), ids: list.map((p) => p.id) };
      if (!viewerTeam || viewerTeam === t) view.sides[t].total = list.reduce((a, p) => a + p.points, 0);
    }
    return view;
  }

  hostExtras() {
    return {
      items: this.items.map((i) => ({ value: i.value, code: i.code, found: !!i.foundBy, foundBy: i.foundBy && this.players.get(i.foundBy)?.name })),
      bases: TEAMS.map((t) => ({ team: t, code: this.bases[t].code, devices: this.bases[t].devices })),
      badges: [...this.players.values()].map((p) => ({ name: p.name, team: p.team, code: p.code })),
    };
  }

  viewFor(secret, now = Date.now()) {
    const sess = this.sessions.get(secret);
    if (!sess) return null;
    const over = this.phase === 'over';
    const v = {
      game: this.code, phase: this.phase, minutes: this.minutes, endsAt: this.endsAt, serverNow: now,
      teamNames: TEAM_NAMES, rules: { teamPoints: RULES.teamPoints, minPoints: RULES.minPoints, joinWindowMs: RULES.joinWindowMs },
      role: sess.kind, isHost: this.isHost(sess),
      result: this.result,
      baseDevices: { red: this.bases.red.devices, blue: this.bases.blue.devices },
    };
    if (over) {
      v.finalPlayers = [...this.players.values()].map((p) => this.publicPlayer(p, true));
      v.items = this.items.map((i) => ({ value: i.value, foundBy: i.foundBy && this.players.get(i.foundBy)?.name }));
    }
    if (v.isHost) v.host = this.hostExtras();

    if (sess.kind === 'player') {
      const me = this.players.get(sess.id);
      if (!me) return null;
      v.me = { ...this.publicPlayer(me, true), code: me.code };
      v.team = this.teamPlayers(me.team).map((p) => this.publicPlayer(p, true));
      v.teamTotal = this.teamTotal(me.team);
      v.enemies = this.teamPlayers(other(me.team)).map((p) => this.publicPlayer(p, false));
      v.events = me.events;
      v.guarding = this.isHolding(me, now);
      const b = me.battleId && this.battles.get(me.battleId);
      if (b) v.battle = this.battleView(b, me.team);
    } else if (sess.kind === 'base') {
      const base = this.bases[sess.team];
      v.base = {
        team: sess.team, code: base.code,
        holder: base.holder && base.holdUntil > now ? this.players.get(base.holder)?.name : null,
      };
      v.team = this.teamPlayers(sess.team).map((p) => this.publicPlayer(p, false));
    } else if (sess.kind === 'host') {
      v.players = [...this.players.values()].map((p) => this.publicPlayer(p, true));
      v.battles = [...this.battles.values()].map((b) => this.battleView(b, null));
      v.totals = { red: this.teamTotal('red'), blue: this.teamTotal('blue') };
      v.guards = Object.fromEntries(TEAMS.map((t) => {
        const b = this.bases[t];
        return [t, b.holder && b.holdUntil > now ? this.players.get(b.holder)?.name : null];
      }));
      v.log = this.log.slice(-40);
    }
    return v;
  }
}

module.exports = { Game, GameError, RULES, TEAMS, split };
