/* Servidor local sin dependencias. GET de eventos y POST de acciones en el mismo origen. */
const http = require('http');
const { randomBytes } = require('crypto');
const { createReadStream, promises: { stat } } = require('fs');
const { networkInterfaces } = require('os');
const { extname, resolve, sep } = require('path');

const root = resolve(__dirname, '..');
const port = Number(process.env.PORT || 8765);
const rooms = new Map(), peers = new Map();
const grace = 6500;
const maxFrame = 256000;
const mime = {
  '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8',
  '.css': 'text/css;charset=utf-8', '.png': 'image/png', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpg': 'image/jpeg',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json'
};

function addresses() {
  const ips = Object.values(networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal);
  return ips.map(i => `http://${i.address}:${server.address().port}/`);
}
function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}
async function bytes(req, limit) {
  let chunks = [], size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) { chunks = []; break; }
    chunks.push(chunk);
  }
  if (size > limit) throw Error('Solicitud demasiado grande.');
  return Buffer.concat(chunks);
}
async function body(req, limit = 252000) {
  return JSON.parse((await bytes(req, limit)).toString('utf8'));
}
function sendVideo(peer, frame) {
  const stream = peer && peer.video;
  if (!stream || stream.destroyed || stream.pendingFrame) return;
  const header = Buffer.alloc(4);
  header.writeUInt32BE(frame.length, 0);
  if (!stream.write(Buffer.concat([header, frame]))) {
    stream.pendingFrame = true;
    stream.once('drain', () => { stream.pendingFrame = false; });
  }
}
function send(peer, message) {
  if (!peer || !peer.stream || peer.stream.destroyed) return;
  if (message.type === 'frame' && peer.stream.writableLength > 236000) return;
  peer.stream.write(`data: ${JSON.stringify(message)}\n\n`);
}
function lobby(room) {
  const message = { type: 'lobby', players: room.players.map(p => (p && p.selection) || null), mode: room.mode };
  room.players.forEach(p => send(p, message));
}
function closeRoom(room) {
  rooms.delete(room.code);
  for (const p of room.players.filter(Boolean)) {
    peers.delete(p.token);
    if (p.stream) p.stream.end();
    if (p.video) p.video.end();
  }
}
function left(peer) {
  const { room, role } = peer;
  if (!peers.delete(peer.token)) return;
  if (peer.stream) peer.stream.end();
  if (peer.video) peer.video.end();
  if (room.result) return;
  const other = room.players[1 - role];
  send(other, { type: 'left', role });
  if (role === 0) closeRoom(room);
  else if (!room.run) { room.players.length = 1; lobby(room); }
}
function newPeer(room, role) {
  const peer = { room, role, token: randomBytes(24).toString('hex'), seen: Date.now() };
  peers.set(peer.token, peer);
  room.players[role] = peer;
  return peer;
}
function chooseRole(data) {
  if (data.version !== 1) return null;
  if (data.action === 'create' && rooms.size < 64) {
    let code;
    do { code = randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
    const room = { code, version: data.version, players: [], mode: 'dungeon', expires: Date.now() + 7200000 };
    rooms.set(code, room);
    return newPeer(room, 0);
  }
  if (data.action === 'join') {
    const room = rooms.get(String(data.code).trim().toUpperCase());
    if (room && room.version === data.version && !room.run && room.players.length === 1) {
      const peer = newPeer(room, 1);
      lobby(room);
      return peer;
    }
  }
  return null;
}
function handle(peer, data) {
  const { room, role } = peer, other = room.players[1 - role];
  const relay = packet => send(other, packet);
  if (data.type === 'leave') { left(peer); return true; }
  if (room.result) return role === 0 && data.type === 'result';
  if (!room.run) {
    if (data.type === 'select' && Number.isInteger(data.dex) && data.dex >= 1 && data.dex <= 1025 &&
        typeof data.skin === 'string' && /^(?:[0-9]{1,4}-[a-z]{3,8}|shiny)?$/.test(data.skin)) {
      peer.selection = { dex: data.dex, skin: data.skin, ready: data.ready === true };
    } else if (role === 0 && data.type === 'mode' && ['dungeon', 'arena'].includes(data.mode)) {
      room.mode = data.mode;
    } else if (role === 0 && data.type === 'start' && room.players.length === 2 &&
               room.players.every(p => p.stream && p.selection && p.selection.ready)) {
      room.run = randomBytes(16).toString('hex');
      room.started = { type: 'start', run: room.run, players: room.players.map(p => p.selection), mode: room.mode };
      room.players.forEach(p => send(p, room.started));
      return true;
    } else return false;
    lobby(room);
    return true;
  }
  if (role === 1 && data.type === 'input' && [data.x, data.y].every(n => Number.isFinite(n) && Math.abs(n) <= 1) &&
      Number.isInteger(data.cycle) && data.cycle >= 0 && data.cycle <= 100000) {
    relay({ type: 'input', x: data.x, y: data.y, cycle: data.cycle });
  } else if (role === 1 && data.type === 'power' && Number.isInteger(data.slot) && data.slot >= 0 && data.slot < 4 &&
             Number.isSafeInteger(data.sequence) && data.sequence > 0) {
    if (data.sequence <= (room.powerSequence || 0)) return true;
    room.powerSequence = data.sequence;
    relay({ type: 'power', slot: data.slot });
  } else if (role === 0 && data.type === 'loadout' && validLoadout(data)) {
    room.loadout = { type: 'loadout', active: data.active, slots: data.slots };
    relay(room.loadout);
  } else if (role === 1 && data.type === 'pick' && Number.isInteger(data.choice) && Number.isInteger(data.index) &&
             data.index >= 0 && data.index < 3) {
    relay({ type: 'pick', choice: data.choice, index: data.index });
  } else if (role === 0 && data.type === 'frame' && typeof data.frame === 'string' &&
             data.frame.length <= 236000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data.frame)) {
    relay({ type: 'frame', frame: data.frame });
  } else if (role === 0 && data.type === 'choice' && Number.isSafeInteger(data.choice) && data.choice > 0 && Array.isArray(data.cards) &&
             data.cards.length <= 3 && data.cards.every(c => c && typeof c.title === 'string' && c.title.length < 200 &&
             typeof c.desc === 'string' && c.desc.length < 330)) {
    const previous = room.choice;
    const closing = !data.cards.length && data.waiting !== true;
    // Un cierre atrasado de P1 no puede tapar la elección siguiente de P2.
    if (previous && (data.choice < previous.choice ||
        (data.choice === previous.choice && (!closing || (!previous.waiting && !previous.cards.length))))) return true;
    room.choice = { type: 'choice', choice: data.choice, cards: data.cards.map(c => ({ title: c.title, desc: c.desc })),
      waiting: data.waiting === true };
    relay(room.choice);
  } else if (role === 0 && data.type === 'result' && Array.isArray(data.loot) &&
             data.loot.length === 2 && data.loot.every(validLoot) &&
             [data.seconds, data.kills, data.bosses].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 2000000)) {
    room.result = { type: 'result', run: room.run, loot: data.loot,
      seconds: data.seconds, kills: data.kills, bosses: data.bosses };
    room.expires = Date.now() + 300000;
    room.players.forEach(p => send(p, room.result));
  } else return false;
  return true;
}

function validLoadout(data) {
  return Array.isArray(data.slots) && data.slots.length <= 4 && Number.isInteger(data.active) &&
    data.active >= 0 && data.active < Math.max(1, data.slots.length) &&
    data.slots.every(slot => slot && typeof slot.id === 'string' && /^[a-z0-9-]{1,60}$/.test(slot.id) &&
      typeof slot.name === 'string' && slot.name.length <= 100 && Number.isInteger(slot.level) &&
      slot.level >= 1 && slot.level <= 100);
}

function validLoot(loot) {
  return loot && [loot.coins, loot.t1, loot.t10].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1000000);
}

async function serve(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  if (pathname.startsWith('/lan/')) {
    if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return json(res, 403, {});
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (req.method === 'GET' && pathname === '/lan/info') return json(res, 200, { version: 1, addresses: addresses() });
    if (req.method === 'POST' && pathname === '/lan/room') {
      const data = await body(req, 4000), peer = chooseRole(data);
      return peer ? json(res, 200, { role: peer.role, code: peer.room.code, token: peer.token, addresses: addresses() }) :
        json(res, 409, { error: 'Sala inexistente, llena o en partida. Comprueba el código y la versión.' });
    }
    const peer = peers.get(req.method === 'GET' ? url.searchParams.get('token') : req.headers['x-room-token']);
    if (!peer) return json(res, 410, { error: 'La sala se ha cerrado.' });
    peer.seen = Date.now();
    if (req.method === 'GET' && pathname === '/lan/events') {
      const reconnect = Boolean(peer.connected);
      peer.connected = true;
      if (peer.stream) peer.stream.end();
      res.writeHead(200, {
        'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-store', 'X-Accel-Buffering': 'no'
      });
      res.write('retry: 900\n: conectado\n\n');
      peer.stream = res;
      res.on('close', () => { if (peer.stream === res) { peer.stream = null; peer.seen = Date.now(); } });
      if (peer.room.result) send(peer, peer.room.result);
      else if (reconnect && peer.room.run && peer.role === 1) {
        if (peer.room.loadout) send(peer, peer.room.loadout);
        if (peer.room.choice) send(peer, peer.room.choice);
      }
      else if (!peer.room.run) lobby(peer.room);
      return;
    }
    if (req.method === 'GET' && pathname === '/lan/video' && peer.role === 1 && peer.room.run && !peer.room.result) {
      if (peer.video) peer.video.end();
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no'
      });
      res.flushHeaders();
      peer.video = res;
      res.on('close', () => { if (peer.video === res) peer.video = null; });
      return;
    }
    if (req.method === 'POST' && pathname === '/lan/video' && peer.role === 0 && peer.room.run && !peer.room.result) {
      const frame = await bytes(req, maxFrame);
      if (frame.length < 4 || frame[0] !== 0xff || frame[1] !== 0xd8) return json(res, 400, {});
      const number = Number(req.headers['x-frame-number']);
      // Si dos envíos terminan fuera de orden, conserva el fotograma más reciente.
      if (!Number.isSafeInteger(number) || number > (peer.room.frameNumber || 0)) {
        if (Number.isSafeInteger(number)) peer.room.frameNumber = number;
        sendVideo(peer.room.players[1], frame);
      }
      res.writeHead(204).end();
      return;
    }
    if (req.method === 'POST' && pathname === '/lan/send') {
      const ok = handle(peer, await body(req));
      return json(res, ok ? 200 : 409, {});
    }
    return json(res, 404, {});
  }
  if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, {});
  const relative = decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = resolve(root, relative.endsWith('/') || !relative ? relative + 'index.html' : relative);
  const type = mime[extname(file)];
  if (!file.startsWith(root + sep) || relative.split('/').some(part => part.startsWith('.')) || !type) return json(res, 404, {});
  const info = await stat(file).catch(() => null);
  if (!info || !info.isFile()) return json(res, 404, {});
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff' });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(file);
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

const server = http.createServer((req, res) => serve(req, res).catch(() => {
  if (!res.headersSent && !res.destroyed) json(res, 400, { error: 'Solicitud inválida.' });
  else if (!res.destroyed) res.end();
}));
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) if (now > room.expires) closeRoom(room);
  for (const peer of peers.values()) {
    if (peer.stream) peer.stream.write(': activo\n\n');
    else if (now - peer.seen > grace) left(peer);
  }
}, 1500).unref();
if (require.main === module) server.listen(port, '0.0.0.0', () => {
  console.log(`PokéSurvivor LAN · http://localhost:${server.address().port}/`);
  for (const address of addresses()) console.log(`  Otros dispositivos: ${address}`);
});

module.exports = { server };
