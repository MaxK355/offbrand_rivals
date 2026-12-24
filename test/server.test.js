import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createNullpointServer, sanitizeName } from '../server.js';

function openClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const client = { ws, messages: [], waiters: [], closed: false };
    ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      client.messages.push(msg);
      for (let i = client.waiters.length - 1; i >= 0; i--) {
        const w = client.waiters[i];
        if (w.pred(msg)) {
          clearTimeout(w.timer);
          client.waiters.splice(i, 1);
          w.resolve(msg);
        }
      }
    });
    ws.on('open', () => resolve(client));
    ws.on('error', reject);
    ws.on('close', () => { client.closed = true; });
  });
}

function waitFor(client, pred, timeout = 6000, label = 'message') {
  const existing = client.messages.find(pred);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const entry = { pred, resolve };
    entry.timer = setTimeout(() => {
      const idx = client.waiters.indexOf(entry);
      if (idx >= 0) client.waiters.splice(idx, 1);
      reject(new Error(`timed out waiting for ${label}`));
    }, timeout);
    client.waiters.push(entry);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('sanitizeName strips markup/control chars and caps length', () => {
  assert.equal(sanitizeName('  <b>ACE</b>\n '), 'bACE/b');
  assert.equal(sanitizeName(''), 'OPERATOR');
  assert.equal(sanitizeName('ABCDEFGHIJKLMNOPQRSTUV'), 'ABCDEFGHIJKLMN');
  assert.equal(sanitizeName('  two   words  '), 'two words');
});

test('HTTP serves the app, shared modules, and three.js without exposing server files', async (t) => {
  const app = createNullpointServer({ port: 0, host: '127.0.0.1', quiet: true });
  const { port } = await app.listen();
  t.after(() => app.close());
  const base = `http://127.0.0.1:${port}`;

  const health = await fetch(`${base}/healthz`).then((r) => r.json());
  assert.equal(health.ok, true);
  assert.equal(health.rooms, 0);

  for (const path of ['/', '/styles.css', '/src/main.js', '/shared/weapons.js', '/vendor/three.module.js', '/vendor/three.core.js']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, `${path} should be served`);
    assert.ok((await res.text()).length > 50, `${path} should not be empty`);
  }
  const js = await fetch(`${base}/shared/weapons.js`);
  assert.match(js.headers.get('content-type'), /javascript/);

  for (const path of ['/server.js', '/package.json', '/shared/../server.js', '/vendor/../package.json', '/nope.js']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 404, `${path} must not be served`);
  }
  const post = await fetch(`${base}/`, { method: 'POST', body: 'x' });
  assert.equal(post.status, 405);
});

test('two clients create/join a room, count down, and move over WebSocket', async (t) => {
  const app = createNullpointServer({ port: 0, host: '127.0.0.1', quiet: true });
  const { port } = await app.listen();
  const clients = [];
  t.after(async () => {
    for (const c of clients) c.ws.terminate();
    await app.close();
  });
  const wsBase = `ws://127.0.0.1:${port}/ws`;

  const a = await openClient(`${wsBase}?mode=create&name=${encodeURIComponent('  ACE  ')}`);
  clients.push(a);
  const welcomeA = await waitFor(a, (m) => m.t === 'welcome', 2000, 'welcome A');
  assert.equal(welcomeA.name, 'ACE');
  assert.match(welcomeA.room, /^[A-Z0-9]{4}$/);
  assert.equal(welcomeA.isPublic, false);

  const waiting = await waitFor(a, (m) => m.t === 'snapshot' && m.state === 'waiting', 2000, 'waiting snapshot');
  assert.equal(waiting.players.length, 1);
  assert.equal(waiting.players[0].name, 'ACE');

  const b = await openClient(`${wsBase}?mode=join&room=${welcomeA.room}&name=BRAVO`);
  clients.push(b);
  const welcomeB = await waitFor(b, (m) => m.t === 'welcome', 2000, 'welcome B');
  assert.equal(welcomeB.room, welcomeA.room);
  assert.notEqual(welcomeB.id, welcomeA.id);

  // Both clients "click to engage" (pointer lock) before the match starts.
  a.ws.send(JSON.stringify({ t: 'ready' }));
  b.ws.send(JSON.stringify({ t: 'ready' }));

  const countdown = await waitFor(a, (m) => m.t === 'snapshot' && m.state === 'countdown' && m.players.length === 2, 2000, 'countdown');
  assert.deepEqual(countdown.players.map((p) => p.color).sort(), [0, 1]);

  // A third client trying to join a full/missing room gets a friendly error.
  const bad = await openClient(`${wsBase}?mode=join&room=ZZZZ&name=LOST`);
  clients.push(bad);
  const err = await waitFor(bad, (m) => m.t === 'error', 2000, 'join error');
  assert.match(err.message, /ROOM NOT FOUND/);

  // Wait for the countdown to finish and the match to go live.
  await waitFor(b, (m) => m.t === 'snapshot' && m.state === 'live', 5000, 'live snapshot');

  // Drive A forward at 60 Hz and confirm the server moves them north.
  let seq = 0;
  for (let i = 0; i < 40; i++) {
    seq++;
    a.ws.send(JSON.stringify({
      t: 'input', seq, yaw: 0, pitch: 0,
      up: true, down: false, left: false, right: false,
      jump: false, sprint: false, aim: false, fire: false, trigger: false, reload: false,
    }));
    await sleep(16);
  }
  const moved = await waitFor(
    a,
    (m) => m.t === 'snapshot' && m.you === welcomeA.id && m.ack >= 35,
    3000, 'server-side movement',
  );
  const me = moved.players.find((p) => p.id === welcomeA.id);
  assert.ok(me.z < 15.0, `expected A to walk north, z=${me.z}`);
  assert.ok(moved.ack >= 35, `ack should advance, ack=${moved.ack}`);

  // A slot request is reflected in the next snapshot.
  a.ws.send(JSON.stringify({ t: 'slot', slot: 2 }));
  const armed = await waitFor(
    a,
    (m) => m.t === 'snapshot' && m.players.find((p) => p.id === welcomeA.id)?.slot === 2,
    2000, 'slot switch',
  );
  assert.equal(armed.players.find((p) => p.id === welcomeA.id).slot, 2);

  // When B leaves, A drops back to waiting with reset stats.
  b.ws.close();
  const alone = await waitFor(a, (m) => m.t === 'snapshot' && m.state === 'waiting' && m.players.length === 1, 3000, 'back to waiting');
  assert.equal(alone.players[0].kills, 0);
});

test('quick match groups a second public player into the same room', async (t) => {
  const app = createNullpointServer({ port: 0, host: '127.0.0.1', quiet: true });
  const { port } = await app.listen();
  const clients = [];
  t.after(async () => {
    for (const c of clients) c.ws.terminate();
    await app.close();
  });
  const wsBase = `ws://127.0.0.1:${port}/ws`;

  const a = await openClient(`${wsBase}?mode=quick&name=ONE`);
  clients.push(a);
  const wa = await waitFor(a, (m) => m.t === 'welcome', 2000, 'welcome quick A');
  assert.equal(wa.isPublic, true);
  const b = await openClient(`${wsBase}?mode=quick&name=TWO`);
  clients.push(b);
  const wb = await waitFor(b, (m) => m.t === 'welcome', 2000, 'welcome quick B');
  assert.equal(wb.room, wa.room);
  const snap = await waitFor(b, (m) => m.t === 'snapshot' && m.state === 'countdown' && m.players.length === 2, 2000, 'quick countdown');
  assert.equal(snap.players.length, 2);
});