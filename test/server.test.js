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
    const host = await post('/api/create', { name: 'Host', plays: false });
    const a = await post('/api/join', { game: host.game, name: 'Arisu', team: 'red' });
    const b = await post('/api/join', { game: host.game, name: 'Usagi', team: 'blue' });
    await post('/api/base', { game: host.game, team: 'red' });
    await assert.rejects(post('/api/join', { game: host.game, name: 'arisu' }), /taken/);
    await assert.rejects(post('/api/action', { game: host.game, secret: a.secret, type: 'start' }), /Only the host/);
    await post('/api/action', { game: host.game, secret: host.secret, type: 'start' });

    const hv = await view(host.game, host.secret);
    assert.strictEqual(hv.phase, 'running');
    assert.strictEqual(hv.baseDevices.red, 1);
    const item = hv.host.items[0];
    const r = await post('/api/action', { game: host.game, secret: a.secret, type: 'scan', code: 'KOC:' + item.code });
    assert.match(r.message, /\+500/);

    const bv = await view(host.game, b.secret);
    await post('/api/action', { game: host.game, secret: a.secret, type: 'scan', code: bv.me.code });
    await post('/api/action', { game: host.game, secret: a.secret, type: 'resolveNow' });
    const av = await view(host.game, a.secret);
    assert.strictEqual(av.me.points, 11000);
    assert.strictEqual(av.me.active, false);
    assert.strictEqual(av.enemies[0].points, undefined);

    await post('/api/action', { game: host.game, secret: host.secret, type: 'end' });
    const end = await view(host.game, b.secret);
    assert.strictEqual(end.result.winner, 'red');
    console.log('Server end-to-end: ✓ create, join, base, item, battle, hidden scores, end');
  } catch (e) {
    console.error('Server end-to-end: ✗', e);
    process.exitCode = 1;
  } finally {
    srv.kill();
  }
})();
