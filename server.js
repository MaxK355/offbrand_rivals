import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAX_PLAYERS, TICK_RATE } from './shared/constants.js';
import { Room } from './server/game.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const SHARED_DIR = path.join(ROOT, 'shared');
const THREE_DIR = path.join(ROOT, 'node_modules', 'three', 'build');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function sanitizeName(raw) {
  if (typeof raw !== 'string') return 'OPERATOR';
  const cleaned = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  const cut = [...cleaned].slice(0, 14).join('');
  return cut || 'OPERATOR';
}

function resolveStatic(pathname) {
  let rel;
  if (pathname === '/' || pathname === '/index.html') rel = { base: PUBLIC_DIR, file: 'index.html' };
  else if (pathname === '/vendor/three.module.js') rel = { base: THREE_DIR, file: 'three.module.js' };
  else if (pathname === '/vendor/three.core.js') rel = { base: THREE_DIR, file: 'three.core.js' };
  else if (pathname.startsWith('/shared/')) rel = { base: SHARED_DIR, file: pathname.slice('/shared/'.length) };
  else rel = { base: PUBLIC_DIR, file: pathname.slice(1) };
  const full = path.resolve(rel.base, rel.file);
  if (full !== rel.base && !full.startsWith(rel.base + path.sep)) return null;
  return full;
}

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method not allowed');
    return;
  }
  const file = resolveStatic(pathname);
  if (!file) { res.writeHead(403); res.end('Forbidden'); return; }
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new Error('not a file');
    const data = await fs.readFile(file);
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

export function createNullpointServer({ port = 8787, host = '0.0.0.0', quiet = false } = {}) {
  const rooms = new Map();
  let nextPlayerId = 1;

  function makeRoomCode() {
    for (let attempt = 0; attempt < 200; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
    // Extremely unlikely fallback: longer code.
    return `R${Date.now().toString(36).toUpperCase().slice(-5)}`;
  }

  function createRoom(isPublic) {
    const code = makeRoomCode();
    const room = new Room(code, { isPublic });
    rooms.set(code, room);
    return room;
  }

  function findQuickRoom() {
    let candidate = null;
    for (const room of rooms.values()) {
      if (!room.isPublic) continue;
      if (room.state === 'ended') continue;
      if (room.players.size >= MAX_PLAYERS) continue;
      if (!candidate || room.players.size > candidate.players.size) candidate = room;
    }
    return candidate;
  }

  const httpServer = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400); res.end('Bad request'); return;
    }
    if (pathname === '/healthz') {
      const body = JSON.stringify({
        ok: true,
        rooms: rooms.size,
        players: [...rooms.values()].reduce((n, r) => n + r.players.size, 0),
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(body);
      return;
    }
    serveStatic(req, res, pathname).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end('Internal error');
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  function rejectSocket(ws, message) {
    try {
      ws.send(JSON.stringify({ t: 'error', message }));
    } catch { /* ignore */ }
    setTimeout(() => {
      try { ws.close(4001, 'rejected'); } catch { /* ignore */ }
    }, 120);
  }

  httpServer.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== '/ws') { socket.destroy(); return; }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const now = Date.now() / 1000;
      const mode = url.searchParams.get('mode') || 'quick';
      const codeParam = (url.searchParams.get('room') || '').trim().toUpperCase();
      const name = sanitizeName(url.searchParams.get('name'));
      let room = null;

      if (mode === 'join') {
        room = rooms.get(codeParam) || null;
        if (!room) return rejectSocket(ws, 'ROOM NOT FOUND — check the invite code.');
      } else if (mode === 'create') {
        room = createRoom(false);
      } else {
        room = findQuickRoom() || createRoom(true);
      }

      if (room.players.size >= MAX_PLAYERS) {
        return rejectSocket(ws, `ROOM ${room.code} IS FULL (${MAX_PLAYERS}/${MAX_PLAYERS}).`);
      }

      const id = `p${nextPlayerId++}`;
      const player = room.addPlayer(id, name, now, { primary: url.searchParams.get('primary') });
      if (!player) return rejectSocket(ws, 'ROOM IS FULL.');
      player.ws = ws;
      // Heartbeat: sockets that stop answering pings (killed tab, dropped
      // network) are terminated so their seat in the room is freed.
      ws.isAlive = true;
      ws.on('pong', () => { ws.isAlive = true; });

      ws.send(JSON.stringify({
        t: 'welcome', id, room: room.code, isPublic: room.isPublic, name,
      }));

      ws.on('message', (data) => {
        let msg;
        try { msg = JSON.parse(data.toString()); } catch { return; }
        if (!msg || typeof msg !== 'object') return;
        const t = Date.now() / 1000;
        const current = rooms.get(room.code);
        if (!current || current.players.get(id) !== player) return;
        if (msg.t === 'input') current.handleInput(player, msg, t);
        else if (msg.t === 'slot') current.setSlot(player, msg.slot, t);
        else if (msg.t === 'ready') current.setReady(player, t);
      });

      ws.on('close', () => {
        const current = rooms.get(room.code);
        if (!current) return;
        const currentPlayer = current.players.get(id);
        if (currentPlayer !== player) return;
        current.removePlayer(id, Date.now() / 1000);
        if (current.players.size === 0) rooms.delete(room.code);
      });

      ws.on('error', () => { /* close handler cleans up */ });
    });
  });

  let timer = null;
  let heartbeatTicks = 0;
  function tick() {
    const now = Date.now() / 1000;
    // Every 3 seconds, ping every socket and drop the ones that went silent.
    if (++heartbeatTicks % (3 * TICK_RATE) === 0) {
      for (const client of wss.clients) {
        if (client.isAlive === false) {
          try { client.terminate(); } catch { /* ignore */ }
          continue;
        }
        client.isAlive = false;
        try { client.ping(); } catch { /* ignore */ }
      }
    }
    for (const room of rooms.values()) {
      if (room.players.size === 0) { rooms.delete(room.code); continue; }
      room.tick(now);
      const events = room.takeEvents();
      const snapshot = room.makeSnapshot(now, events);
      for (const player of room.players.values()) {
        const ws = player.ws;
        if (!ws || ws.readyState !== 1) continue;
        const payload = JSON.stringify({ ...snapshot, you: player.id, ack: player.lastSeq });
        try { ws.send(payload); } catch { /* disconnected */ }
      }
    }
  }

  return {
    httpServer,
    rooms,
    createRoom,
    listen() {
      return new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          httpServer.off('error', reject);
          if (timer) clearInterval(timer);
          timer = setInterval(tick, 1000 / TICK_RATE);
          const address = httpServer.address();
          if (!quiet) console.log(`NULLPOINT server → http://localhost:${address.port}`);
          resolve(address);
        });
      });
    },
    close() {
      return new Promise((resolve) => {
        if (timer) clearInterval(timer);
        timer = null;
        for (const client of wss.clients) {
          try { client.terminate(); } catch { /* ignore */ }
        }
        wss.close();
        httpServer.close(() => resolve());
        if (typeof httpServer.closeAllConnections === 'function') httpServer.closeAllConnections();
      });
    },
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.PORT) || 8787;
  const host = process.env.HOST || '0.0.0.0';
  const app = createNullpointServer({ port, host });
  app.listen().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
  const shutdown = () => { app.close().then(() => process.exit(0)); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}