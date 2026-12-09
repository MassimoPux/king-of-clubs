'use strict';
// Rule tests. Run with: npm test
const assert = require('assert');
const { Game, RULES } = require('../game');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

// Builds a started game. spec = { orange: [[name, points], ...], teal: [...] }
function setup(spec, t0 = 1000) {
  const g = new Game('1234', t0);
  const host = g.createHost('Host', false).secret;
  const s = {};
  for (const team of ['orange', 'teal']) {
    for (const [name] of spec[team]) s[name] = g.addPlayer(name, team).secret;
    const alloc = {};
    for (const [name, pts] of spec[team]) alloc[pid(g, name)] = pts;
    g.handle(s[spec[team][0][0]], { type: 'setAllocation', allocation: alloc }, t0);
  }
  g.handle(host, { type: 'start' }, t0);
  return { g, s, host };
}
const pid = (g, name) => [...g.players.values()].find((p) => p.name === name).id;
const P = (g, name) => g.players.get(pid(g, name));
const code = (g, name) => P(g, name).code;
const scan = (g, s, who, c, t) => g.handle(s[who], { type: 'scan', code: c }, t);
// The lead on each side of `who`'s battle taps Ready.
function readyAll(g, s, who, t) {
  const b = g.battles.get(P(g, who).battleId);
  for (const team of ['orange', 'teal']) {
    if (g.battles.has(b.id)) g.handle(s[g.players.get(b.sides[team][0]).name], { type: 'ready' }, t);
  }
}

console.log('King of Clubs rules');

test('lobby splits 10,000 evenly and rejects bad splits', () => {
  const g = new Game('1', 0);
  g.createHost('H', false);
  const a = g.addPlayer('A', 'orange').secret;
  g.addPlayer('B', 'orange');
  g.addPlayer('C', 'orange');
  const pts = g.teamPlayers('orange').map((p) => p.points);
  assert.deepStrictEqual(pts, [3334, 3333, 3333]);
  const ids = g.teamPlayers('orange').map((p) => p.id);
  assert.throws(() => g.handle(a, { type: 'setAllocation', allocation: { [ids[0]]: 9850, [ids[1]]: 100, [ids[2]]: 50 } }), /at least 100/);
  assert.throws(() => g.handle(a, { type: 'setAllocation', allocation: { [ids[0]]: 100, [ids[1]]: 100, [ids[2]]: 100 } }), /must be exactly/);
  g.handle(a, { type: 'setAllocation', allocation: { [ids[0]]: 9800, [ids[1]]: 100, [ids[2]]: 100 } });
  assert.strictEqual(P(g, 'A').points, 9800);
});

test('start needs players on both teams', () => {
  const g = new Game('1', 0);
  const h = g.createHost('H', false).secret;
  g.addPlayer('A', 'orange');
  assert.throws(() => g.handle(h, { type: 'start' }), /Teal team needs/);
});

test('battle waits until everyone is ready; higher points wins 500; both go inactive', () => {
  const { g, s } = setup({ orange: [['A', 6000], ['A2', 4000]], teal: [['B', 3000], ['B2', 7000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);
  assert.ok(P(g, 'A').battleId);
  g.tick(999999);
  assert.ok(P(g, 'A').battleId, 'no timer: battle stays open');
  g.handle(s.A, { type: 'ready' }, 3000);
  g.handle(s.A, { type: 'ready' }, 3100);           // un-ready
  g.handle(s.B, { type: 'ready' }, 3200);
  assert.ok(P(g, 'A').battleId, 'A un-readied, so still open');
  g.handle(s.A, { type: 'ready' }, 3300);
  const r = g.viewFor(s.A).lastResult;
  assert.strictEqual(r.kind, 'battle');
  assert.strictEqual(r.winner, 'orange');
  assert.deepStrictEqual([r.sides.orange.total, r.sides.teal.total], [6000, 3000]);
  assert.strictEqual(P(g, 'A').points, 6500);
  assert.strictEqual(P(g, 'B').points, 2500);
  assert.strictEqual(P(g, 'A').active, false);
  assert.strictEqual(P(g, 'B').active, false);
});

test('tie: no points move', () => {
  const { g, s } = setup({ orange: [['A', 5000], ['A2', 5000]], teal: [['B', 5000], ['B2', 5000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);
  readyAll(g, s, 'A', 2100);
  assert.strictEqual(P(g, 'A').points, 5000);
  assert.strictEqual(P(g, 'B').points, 5000);
  assert.strictEqual(P(g, 'A').active, false);
});

test('inactive players cannot battle or be battled; own base reactivates', () => {
  const { g, s } = setup({ orange: [['A', 6000], ['A2', 4000]], teal: [['B', 3000], ['B2', 7000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);
  readyAll(g, s, 'A', 2100);
  assert.throws(() => scan(g, s, 'A', code(g, 'B2'), 2200), /You are inactive/);
  assert.throws(() => scan(g, s, 'B2', code(g, 'A'), 2200), /A is inactive/);
  g.handle(s.A, { type: 'atBase' }, 2300);
  assert.strictEqual(P(g, 'A').active, true);
});

test('holding hands: points combine and 500 splits across winners and losers', () => {
  const { g, s } = setup({ orange: [['A', 3000], ['A2', 3000], ['A3', 4000]], teal: [['B', 5000], ['B2', 5000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);         // A 3000 vs B 5000
  scan(g, s, 'A2', code(g, 'A'), 2500);        // A2 holds A's hand → 6000
  scan(g, s, 'A3', code(g, 'A'), 2600);        // A3 joins → 10000
  assert.throws(() => scan(g, s, 'B2', code(g, 'A'), 2700), /already in a battle/);
  const v = g.viewFor(s.B);
  assert.strictEqual(v.battle.sides.orange.lead, 'A');
  assert.deepStrictEqual(v.battle.sides.orange.hands, ['A2', 'A3']);
  assert.strictEqual(v.battle.sides.orange.total, 10000, 'both sides see the totals');
  assert.throws(() => g.handle(s.A2, { type: 'ready' }, 2750), /A readies up for your side/);
  g.handle(s.A, { type: 'ready' }, 2800);
  assert.ok(P(g, 'A').battleId, 'waits for the other side');
  g.handle(s.B, { type: 'ready' }, 2900);         // both leads ready: settles
  assert.deepStrictEqual(['A', 'A2', 'A3'].map((n) => P(g, n).points), [3167, 3167, 4166]);
  assert.strictEqual(P(g, 'B').points, 4500);
  assert.ok(['A', 'A2', 'A3', 'B'].every((n) => !P(g, n).active));
  assert.strictEqual(P(g, 'B2').active, true);
});

test('losing side splits the 500 loss; anyone at 0 or below is eliminated', () => {
  const { g, s } = setup({ orange: [['A', 9800], ['A2', 200]], teal: [['B', 100], ['B2', 9900]] });
  scan(g, s, 'B', code(g, 'A2'), 2000);        // B 100 vs A2 200
  readyAll(g, s, 'B', 2100);
  assert.strictEqual(P(g, 'B').points, -400);
  assert.strictEqual(P(g, 'B').eliminated, true);
  assert.throws(() => g.handle(s.B, { type: 'atBase' }, 2200), /eliminated/);
  assert.strictEqual(g.teamTotal('teal'), 9900, 'eliminated points drop out of the team total');
});

test('raiding the enemy base gives 10,000 new points, with a 30-second cooldown', () => {
  const { g, s } = setup({ orange: [['A', 10000]], teal: [['B', 10000]] });
  assert.strictEqual(RULES.baseClaimCooldownMs, 30000);
  g.handle(s.A, { type: 'raid' }, 2000);
  assert.strictEqual(P(g, 'A').points, 20000);
  assert.strictEqual(P(g, 'B').points, 10000);
  assert.strictEqual(P(g, 'A').active, false, 'raiding makes you inactive');
  assert.throws(() => g.handle(s.A, { type: 'raid' }, 2500), /inactive/);
  assert.throws(() => g.handle(s.A, { type: 'challenge', playerId: pid(g, 'B') }, 2500), /inactive/);
  g.handle(s.A, { type: 'atBase' }, 3000);
  assert.throws(() => g.handle(s.A, { type: 'raid' }, 20000), /Wait/);
  g.handle(s.A, { type: 'raid' }, 2000 + RULES.baseClaimCooldownMs);
  assert.strictEqual(P(g, 'A').points, 30000);
});

test('base defence: a battler on their own base wins and takes 10,000', () => {
  const { g, s } = setup({ orange: [['A', 100], ['A2', 9900]], teal: [['B', 5000], ['B2', 5000]] });
  scan(g, s, 'B', code(g, 'A'), 2000);          // B attacks A, who is on base
  scan(g, s, 'B2', code(g, 'B'), 2100);         // B2 holds B's hand
  g.handle(s.A, { type: 'onBase' }, 2500);
  assert.strictEqual(P(g, 'A').points, 10100);
  assert.deepStrictEqual([P(g, 'B').points, P(g, 'B2').points], [0, 0]);
  assert.ok(P(g, 'B').eliminated && P(g, 'B2').eliminated);
  assert.strictEqual(P(g, 'A').active, true);
  assert.strictEqual(g.result.reason, 'elimination');
  assert.throws(() => g.handle(s.A2, { type: 'onBase' }), /not running/);
});

test('cannot claim base defence outside a battle', () => {
  const { g, s } = setup({ orange: [['A', 10000]], teal: [['B', 10000]] });
  assert.throws(() => g.handle(s.A, { type: 'onBase' }, 2000), /not in a battle/);
});

test('items: one use each, points go to the finder', () => {
  const { g, s } = setup({ orange: [['A', 10000]], teal: [['B', 10000]] });
  const item = g.items[5];
  scan(g, s, 'B', 'KOC:' + item.code.toLowerCase(), 2000);
  assert.strictEqual(P(g, 'B').points, 13000);
  assert.throws(() => scan(g, s, 'A', item.code, 2100), /already claimed/);
});

test('wiping out a team ends the game immediately', () => {
  const { g, s } = setup({ orange: [['A', 10000]], teal: [['B', 10000]] });
  scan(g, s, 'A', g.items[0].code, 1500);     // A 10500 vs B 10000
  // knock B down repeatedly
  let t = 2000;
  while (g.phase === 'running') {
    P(g, 'A').active = true; P(g, 'B').active = true;
    scan(g, s, 'A', code(g, 'B'), t);
    readyAll(g, s, 'A', t + 1);
    t += 100;
  }
  assert.strictEqual(g.result.reason, 'elimination');
  assert.strictEqual(g.result.winner, 'orange');
});

test('timer end: most points wins', () => {
  const { g, s } = setup({ orange: [['A', 10000]], teal: [['B', 10000]] });
  scan(g, s, 'B', g.items[0].code, 2000);
  g.tick(g.endsAt);
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.result.winner, 'teal');
  assert.deepStrictEqual(g.result.totals, { orange: 10000, teal: 10500 });
});

test('players never see enemy individual points outside a battle', () => {
  const { g, s } = setup({ orange: [['A', 10000]], teal: [['B', 10000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);
  const v = g.viewFor(s.A, 2100);
  assert.strictEqual(v.enemies[0].points, undefined);
  assert.strictEqual(v.battle.sides.teal.total, 10000, 'battle totals are shown to both sides');
});

test('inactive players cannot raid or collect items', () => {
  const { g, s } = setup({ orange: [['A', 6000], ['A2', 4000]], teal: [['B', 5000], ['B2', 5000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);
  readyAll(g, s, 'A', 2100);
  assert.throws(() => g.handle(s.A, { type: 'raid' }, 2200), /inactive/);
  assert.throws(() => scan(g, s, 'A', g.items[0].code, 2200), /inactive/);
  assert.strictEqual(g.items[0].foundBy, null, 'item is still there for someone else');
  g.handle(s.A, { type: 'atBase' }, 2300);
  scan(g, s, 'A', g.items[0].code, 2400);
  assert.strictEqual(P(g, 'A').points, 7000);
});

test('players see both team totals but not enemy individual points', () => {
  const { g, s } = setup({ orange: [['A', 10000]], teal: [['B', 6000], ['B2', 4000]] });
  const v = g.viewFor(s.A, 2000);
  assert.deepStrictEqual(v.totals, { orange: 10000, teal: 10000 });
  assert.ok(v.enemies.every((p) => p.points === undefined));
});

test('host pause freezes the clock and blocks readying up', () => {
  const { g, s, host } = setup({ orange: [['A', 6000], ['A2', 4000]], teal: [['B', 5000], ['B2', 5000]] });
  const endsAt = g.endsAt;
  scan(g, s, 'A', code(g, 'B'), 2000);
  g.handle(host, { type: 'pause' }, 3000);
  assert.throws(() => g.handle(s.A2, { type: 'raid' }, 3100), /paused/);
  assert.throws(() => g.handle(s.A, { type: 'ready' }, 3200), /paused/);
  assert.throws(() => g.handle(s.A, { type: 'pause' }, 4000), /Only the host/);
  g.handle(host, { type: 'resume' }, 63000);
  assert.strictEqual(g.endsAt, endsAt + 60000);
  readyAll(g, s, 'A', 64000);
  assert.strictEqual(P(g, 'A').points, 6500);
});

test('pause requests auto-pause once more than half the remaining players ask', () => {
  const { g, s, host } = setup({ orange: [['A', 5000], ['A2', 5000]], teal: [['B', 5000], ['B2', 5000]] });
  g.handle(s.A, { type: 'requestPause' }, 2000);
  g.handle(s.A, { type: 'requestPause' }, 2100);         // withdrawn
  assert.strictEqual(g.pauseVotes().count, 0);
  g.handle(s.A, { type: 'requestPause' }, 2200);
  g.handle(s.B, { type: 'requestPause' }, 2300);
  assert.strictEqual(g.paused, false, '2 of 4 is not enough');
  g.handle(s.B2, { type: 'requestPause' }, 2400);
  assert.strictEqual(g.paused, true, '3 of 4 pauses');
  assert.strictEqual(g.pauseVotes().count, 0, 'requests reset');
  g.handle(host, { type: 'resume' }, 5000);
  assert.strictEqual(g.paused, false);
});

test('players resume by vote once at least 75% of remaining players agree', () => {
  const { g, s, host } = setup({ orange: [['A', 5000], ['A2', 5000]], teal: [['B', 5000], ['B2', 5000]] });
  g.handle(host, { type: 'pause' }, 2000);
  assert.deepStrictEqual(g.resumeVotes(), { count: 0, needed: 3 });
  g.handle(s.A, { type: 'requestResume' }, 3000);
  g.handle(s.B, { type: 'requestResume' }, 3100);
  assert.strictEqual(g.paused, true, '2 of 4 is not enough');
  g.handle(s.B, { type: 'requestResume' }, 3200);         // withdrawn
  g.handle(s.B2, { type: 'requestResume' }, 3300);
  g.handle(s.A2, { type: 'requestResume' }, 4000);
  assert.strictEqual(g.paused, false, '3 of 4 resumes');
  assert.strictEqual(g.endsAt, 1000 + g.minutes * 60000 + 2000, 'clock shifted by pause length');
  assert.throws(() => g.handle(s.A, { type: 'requestResume' }, 4100), /not paused/);
});

test('debug mode: host alone adds bots and plays every role', () => {
  const g = new Game('1', 0);
  const host = g.createHost('Solo', true).secret;
  g.handle(host, { type: 'debugToggle' }, 0);
  assert.throws(() => g.addPlayer('Friend', 'orange'), /debug test game/);
  g.handle(host, { type: 'debugAddBot', team: 'teal' }, 0);
  g.handle(host, { type: 'debugAddBot', team: 'teal' }, 0);
  g.handle(host, { type: 'start' }, 0);
  const [b1, b2] = g.teamPlayers('teal');
  const solo = g.teamPlayers('orange')[0];
  g.handle(host, { type: 'debugAs', playerId: b1.id, action: { type: 'scan', code: g.items[5].code } }, 500); // +3000
  // a bot tags the host, the second bot holds hands
  g.handle(host, { type: 'debugAs', playerId: b1.id, action: { type: 'scan', code: solo.code } }, 1000);
  g.handle(host, { type: 'debugAs', playerId: b2.id, action: { type: 'scan', code: b1.code } }, 1100);
  for (const p of [solo, b1]) g.handle(host, { type: 'debugAs', playerId: p.id, action: { type: 'ready' } }, 1200);
  assert.deepStrictEqual(g.viewFor(host).lastResult.changes.map((c) => c.delta), [250, 250, -500]);
  assert.strictEqual(solo.points, 9500);
  assert.deepStrictEqual([b1.points, b2.points], [8250, 5250]);
  assert.throws(() => g.handle(host, { type: 'debugAs', playerId: b1.id, action: { type: 'debugSkip' } }, 1300), /Not allowed/);
  g.handle(host, { type: 'debugSkip', toEnd: true }, 2000);
  assert.strictEqual(g.endsAt - 2000, 10000);
  g.tick(g.endsAt);
  assert.strictEqual(g.result.winner, 'teal');
});

test('debug mode is refused when someone else is in the lobby, and is host-only', () => {
  const g = new Game('1', 0);
  const host = g.createHost('Solo', true).secret;
  const friend = g.addPlayer('Friend', 'teal').secret;
  assert.throws(() => g.handle(friend, { type: 'debugToggle' }), /Only the host/);
  assert.throws(() => g.handle(host, { type: 'debugToggle' }), /no one else/);
  g.handle(friend, { type: 'leave' });
  g.handle(host, { type: 'debugToggle' });
  g.handle(host, { type: 'debugAddBot', team: 'teal' });
  g.handle(host, { type: 'debugToggle' });
  assert.strictEqual(g.players.size, 1, 'bots removed when debug is turned off');
});

test('host can settle a stuck battle; base defence produces a result', () => {
  const { g, s, host } = setup({ orange: [['A', 6000], ['A2', 4000]], teal: [['B', 5000], ['B2', 5000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);
  g.handle(host, { type: 'forceResolve', battleId: P(g, 'A').battleId }, 2100);
  assert.strictEqual(P(g, 'A').points, 6500);
  scan(g, s, 'A2', code(g, 'B2'), 2200);
  g.handle(s.B2, { type: 'onBase' }, 2300);
  const r = g.viewFor(s.A2).lastResult;
  assert.strictEqual(r.kind, 'defence');
  assert.strictEqual(r.defender, 'B2');
  assert.strictEqual(r.sides.teal.total, null);
  assert.strictEqual(r.sides.orange.total, 4000);
});

test('an outdated page sending the old "Fight now" counts as Ready', () => {
  const { g, s } = setup({ orange: [['A', 6000], ['A2', 4000]], teal: [['B', 5000], ['B2', 5000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);
  g.handle(s.A, { type: 'resolveNow' }, 2100);
  g.handle(s.A, { type: 'resolveNow' }, 2150);   // pressing it twice doesn't un-ready
  assert.ok(P(g, 'A').battleId, 'still waiting for B');
  g.handle(s.B, { type: 'ready' }, 2200);
  assert.strictEqual(P(g, 'A').points, 6500);
});

test('item codes are permanent: identical in every game, found state is per game', () => {
  const g1 = new Game('1111', 0);
  const g2 = new Game('2222', 0);
  assert.deepStrictEqual(g1.items.map((i) => i.code), RULES.items.map((i) => i.code));
  assert.deepStrictEqual(g2.items.map((i) => i.code), g1.items.map((i) => i.code));
  assert.deepStrictEqual(g1.items.map((i) => i.value), [500, 1000, 1500, 2000, 2500, 3000]);
  assert.strictEqual(new Set(RULES.items.map((i) => i.code)).size, 6, 'no duplicate codes');
  const a = setup({ orange: [['A', 10000]], teal: [['B', 10000]] });
  const b = setup({ orange: [['C', 10000]], teal: [['D', 10000]] });
  scan(a.g, a.s, 'A', 'KOC:I45TFW', 2000);
  scan(b.g, b.s, 'C', 'KOC:I45TFW', 2000);   // same printed card, a different game
  assert.strictEqual(P(a.g, 'A').points, 13000);
  assert.strictEqual(P(b.g, 'C').points, 13000);
});

test('bystanders get news of other battles: team changes only, no enemy points', () => {
  const { g, s } = setup({ orange: [['A', 6000], ['A2', 4000]], teal: [['B', 3000], ['B2', 7000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);
  readyAll(g, s, 'A', 2100);
  const forA2 = g.viewFor(s.A2).news;      // teammate of the winner, not in the battle
  assert.strictEqual(forA2.length, 1);
  assert.strictEqual(forA2[0].winner, 'orange');
  assert.deepStrictEqual(forA2[0].mine, [{ name: 'A', delta: 500, eliminated: false }]);
  const forB2 = g.viewFor(s.B2).news;      // teammate of the loser
  assert.deepStrictEqual(forB2[0].mine, [{ name: 'B', delta: -500, eliminated: false }]);
  assert.ok(!JSON.stringify(forB2).includes('6000') && !JSON.stringify(forB2).includes('"delta":500'), 'no enemy points');
  assert.strictEqual(g.viewFor(s.A).news.length, 0, 'fighters get the animation instead');
});

test('bystander news covers hand-holding battles: everyone named, every teammate change', () => {
  const { g, s } = setup({ orange: [['A', 3000], ['A2', 3000], ['A3', 4000]], teal: [['B', 5000], ['B2', 5000]] });
  scan(g, s, 'A', code(g, 'B'), 2000);
  scan(g, s, 'A2', code(g, 'A'), 2100);         // A2 holds A's hand
  readyAll(g, s, 'A', 2200);                    // 6000 vs 5000: orange wins
  const n = g.viewFor(s.A3).news[0];            // A3 watched from elsewhere
  assert.strictEqual(n.sides.orange.lead, 'A');
  assert.deepStrictEqual(n.sides.orange.hands, ['A2']);
  assert.deepStrictEqual(n.mine.map((c) => [c.name, c.delta]), [['A', 250], ['A2', 250]]);
  const e = g.viewFor(s.B2).news[0];            // enemy bystander
  assert.deepStrictEqual(e.mine.map((c) => [c.name, c.delta]), [['B', -500]]);
});

test('tag by name and one-tap hand-holding', () => {
  const { g, s } = setup({ orange: [['A', 3000], ['A2', 3000], ['A3', 4000]], teal: [['B', 5000], ['B2', 5000]] });
  assert.throws(() => g.handle(s.A, { type: 'challenge', playerId: pid(g, 'A2') }, 2000), /on your team/);
  g.handle(s.A, { type: 'challenge', playerId: pid(g, 'B') }, 2000);
  assert.ok(P(g, 'B').battleId, 'battle opens on both phones');
  const j = g.viewFor(s.A2).joinable;
  assert.deepStrictEqual(j.map((x) => [x.lead, x.vs]), [['A', 'B']]);
  assert.strictEqual(g.viewFor(s.B2).joinable[0].lead, 'B', 'enemy teammates can join too');
  g.handle(s.A2, { type: 'joinBattle', battleId: j[0].battleId }, 2100);
  assert.deepStrictEqual(g.viewFor(s.B).battle.sides.orange.hands, ['A2']);
  assert.strictEqual(g.viewFor(s.A2).joinable.length, 0, "can't join twice");
  g.handle(s.A, { type: 'ready' }, 2200);
  assert.strictEqual(g.viewFor(s.B).battle.sides.orange.ready, true);
  g.handle(s.B, { type: 'ready' }, 2300);
  assert.strictEqual(P(g, 'B').points, 4500);   // 6000 vs 5000
  assert.throws(() => g.handle(s.A3, { type: 'joinBattle', battleId: j[0].battleId }, 2400), /already over/);
});

console.log(`\n${passed} passed`);
