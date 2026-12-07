'use strict';
// End-to-end check: starts the real server and plays a short game over HTTP.
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;

async function post(p, body) {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}

// Reads the first state message from the event stream.
async function view(game, secret) {
  const r = await fetch(`${BASE}/api/stream?game=${game}&secret=${secret}`);
  const reader = r.body.getReader();
  let buf = '';
  while (!buf.includes('data: {"game"')) buf += new TextDecoder().decode((await reader.read()).value);
  reader.cancel();
  return JSON.parse(buf.slice(buf.indexOf('data: {"game"') + 6).split('\n')[0]);
}

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT } });
  srv.stderr.pipe(process.stderr);
  await new Promise((r) => srv.stdout.once('data', r));
  try {
    const page = await (await fetch(BASE + '/')).text();
    assert.ok(page.includes('King of Clubs'));
    const version = (page.match(/name="app-version" content="(\w+)"/) || [])[1];
    assert.ok(version && version !== '__VERSION__', 'page carries the app version');
    assert.ok(page.includes('/app.js?v=' + version));
    const host = await post('/api/create', { name: 'Host' });   // the host plays, on Orange
    const a = await post('/api/join', { game: host.game, name: 'Arisu', team: 'teal' });
    const b = await post('/api/join', { game: host.game, name: 'Usagi', team: 'orange' });
    await assert.rejects(post('/api/join', { game: host.game, name: 'arisu' }), /taken/);
    await assert.rejects(post('/api/action', { game: host.game, secret: a.secret, type: 'start' }), /Only the host/);
    await post('/api/action', { game: host.game, secret: host.secret, type: 'start' });

    const hv = await view(host.game, host.secret);
    assert.strictEqual(hv.version, version, 'game updates carry the same version');
    assert.strictEqual(hv.phase, 'running');
    const item = hv.host.items[0];
    const r = await post('/api/action', { game: host.game, secret: a.secret, type: 'scan', code: 'KOC:' + item.code });
    assert.match(r.message, /\+500/);

    const bv = await view(host.game, b.secret);
    await post('/api/action', { game: host.game, secret: a.secret, type: 'scan', code: bv.me.code });
    const hb = (await view(host.game, host.secret)).hostBattles;
    assert.deepStrictEqual(hb.map((x) => x.names), [['Usagi', 'Arisu']], 'host sees battles by name');
    assert.ok(!JSON.stringify(hb).includes('5000'), 'and no points');
    await post('/api/action', { game: host.game, secret: a.secret, type: 'ready' });
    await post('/api/action', { game: host.game, secret: b.secret, type: 'ready' });
    const av = await view(host.game, a.secret);
    assert.strictEqual(av.me.points, 11000);
    assert.strictEqual(av.me.active, false);
    assert.strictEqual(av.enemies[0].points, undefined);

    await post('/api/action', { game: host.game, secret: host.secret, type: 'end' });
    const end = await view(host.game, b.secret);
    assert.strictEqual(end.result.winner, 'teal');
    console.log('Server end-to-end: ✓ version stamp, playing host, create, join, item, battle, hidden scores, end');
  } catch (e) {
    console.error('Server end-to-end: ✗', e);
    process.exitCode = 1;
  } finally {
    srv.kill();
  }
})();
