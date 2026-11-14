// VELOCITY multiplayer server — Node.js flavour, for AWS (EC2, ECS, Lightsail)
// or any VPS. Same routes and lobby rules as the Cloudflare Worker.
//
//   PORT=8080 node dist/node-server.mjs
//
// Single process, lobbies in memory. Put it behind HTTPS (CloudFront, an ALB,
// or Caddy/nginx) so browsers on https:// pages can connect with wss://.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { PROTOCOL_VERSION, type LobbySummary } from '../../shared/protocol';
import { LobbyCore, cleanName, randomCode } from './LobbyCore';

const PORT = Number(process.env.PORT ?? 8080);
const lobbies = new Map<string, LobbyCore>();
const directory = new Map<string, LobbySummary & { updated: number }>();

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...CORS });
  res.end(JSON.stringify(data));
}

function readBody(req: IncomingMessage, limit = 4096): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > limit) req.destroy();
    });
    req.on('end', () => resolve(data));
    req.on('error', () => resolve(''));
  });
}

function getLobby(code: string, name: string, isPublic: boolean) {
  const core = new LobbyCore(code, name, isPublic, (summary) => {
    if (summary) directory.set(code, { ...summary, updated: Date.now() });
    else directory.delete(code);
  });
  lobbies.set(code, core);
  return core;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }
  if (url.pathname === '/api/health' || url.pathname === '/') return json(res, { ok: true, protocol: PROTOCOL_VERSION, lobbies: lobbies.size });
  if (url.pathname === '/api/lobbies' && req.method === 'GET') {
    const out = [...directory.values()]
      .filter((l) => l.updated > Date.now() - 15 * 60_000)
      .map(({ updated: _u, ...l }) => l)
      .sort((a, b) => Number(a.phase === 'racing') - Number(b.phase === 'racing') || b.players - a.players)
      .slice(0, 50);
    return json(res, out);
  }
  if (url.pathname === '/api/lobbies' && req.method === 'POST') {
    let body: { name?: unknown; public?: unknown } = {};
    try {
      body = JSON.parse((await readBody(req)) || '{}');
    } catch {
      /* ignore */
    }
    const name = cleanName(body.name, 'VELOCITY Lobby');
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = randomCode();
      const existing = lobbies.get(code);
      if (existing && existing.connectionCount > 0) continue;
      if (existing) existing.reset(name, body.public !== false);
      else getLobby(code, name, body.public !== false);
      return json(res, { code });
    }
    return json(res, { error: 'Could not allocate a lobby code' }, 503);
  }
  json(res, { error: 'Not found' }, 404);
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 16_384 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const m = url.pathname.match(/^\/api\/lobbies\/([A-Z0-9]{5})\/ws$/);
  const core = m ? lobbies.get(m[1]) : undefined;
  if (!core) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
    const conn = core.open({ send: (t) => ws.send(t), close: (c, r) => ws.close(c, r) });
    ws.on('message', (data, isBinary) => {
      if (!isBinary) core.message(conn, data.toString());
    });
    ws.on('close', () => core.close(conn));
    ws.on('error', () => core.close(conn));
  });
});

// tidy up lobbies nobody has used for a while
setInterval(() => {
  const cutoff = Date.now() - 30 * 60_000;
  for (const [code, core] of lobbies) {
    const listed = directory.get(code);
    if (core.connectionCount === 0 && (!listed || listed.updated < cutoff)) lobbies.delete(code);
  }
}, 5 * 60_000).unref();

server.listen(PORT, () => console.log(`VELOCITY server listening on :${PORT}`));
