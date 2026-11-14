// VELOCITY multiplayer server — Cloudflare Workers flavour.
//   Lobby     — Durable Object, one per join code, wrapping LobbyCore.
//   Directory — Durable Object listing public lobbies for the lobby browser.
// The same rules run on Node.js for AWS / any VPS: see node.ts.
//
// Routes
//   GET  /api/health
//   GET  /api/lobbies               public lobby list
//   POST /api/lobbies               { name, public } -> { code }
//   GET  /api/lobbies/:code/ws      WebSocket upgrade into a lobby

import { PROTOCOL_VERSION, type LobbySummary } from '../../shared/protocol';
import { LobbyCore, cleanName, randomCode } from './LobbyCore';

export interface Env {
  LOBBY: DurableObjectNamespace;
  DIRECTORY: DurableObjectNamespace;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/api/health') return json({ ok: true, protocol: PROTOCOL_VERSION });

    if (url.pathname === '/api/lobbies' && req.method === 'GET') {
      const dir = env.DIRECTORY.get(env.DIRECTORY.idFromName('main'));
      const res = await dir.fetch('https://do/list');
      return json(await res.json());
    }

    if (url.pathname === '/api/lobbies' && req.method === 'POST') {
      let body: { name?: unknown; public?: unknown } = {};
      try {
        body = await req.json();
      } catch {
        /* empty body is fine */
      }
      const name = cleanName(body.name, 'VELOCITY Lobby');
      for (let attempt = 0; attempt < 6; attempt++) {
        const code = randomCode();
        const stub = env.LOBBY.get(env.LOBBY.idFromName(code));
        const res = await stub.fetch('https://do/init', {
          method: 'POST',
          body: JSON.stringify({ code, name, public: body.public !== false }),
        });
        if (res.ok) return json({ code });
      }
      return json({ error: 'Could not allocate a lobby code' }, 503);
    }

    const m = url.pathname.match(/^\/api\/lobbies\/([A-Z0-9]{5})\/ws$/);
    if (m) {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected WebSocket' }, 426);
      const stub = env.LOBBY.get(env.LOBBY.idFromName(m[1]));
      return stub.fetch(new Request('https://do/ws', req));
    }

    return json({ error: 'Not found' }, 404);
  },
};

export class Lobby {
  private core: LobbyCore | null = null;
  private loaded: Promise<void>;

  constructor(private state: DurableObjectState, private env: Env) {
    this.loaded = this.state.blockConcurrencyWhile(async () => {
      const meta = await this.state.storage.get<{ code: string; name: string; public: boolean }>('meta');
      if (meta) this.core = this.makeCore(meta.code, meta.name, meta.public);
    });
  }

  private makeCore(code: string, name: string, isPublic: boolean) {
    return new LobbyCore(code, name, isPublic, (summary) => void this.report(code, summary));
  }

  private async report(code: string, summary: LobbySummary | null) {
    const dir = this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('main'));
    const body = summary ? { op: 'upsert', summary } : { op: 'remove', code };
    try {
      await dir.fetch('https://do/report', { method: 'POST', body: JSON.stringify(body) });
    } catch {
      /* directory is best-effort */
    }
  }

  async fetch(req: Request): Promise<Response> {
    await this.loaded;
    const url = new URL(req.url);
    if (url.pathname === '/init') {
      // refuse to reuse a code that still has people in it
      if (this.core && this.core.connectionCount > 0) return new Response('taken', { status: 409 });
      const body = (await req.json()) as { code: string; name: string; public: boolean };
      if (this.core) this.core.reset(body.name, body.public);
      else this.core = this.makeCore(body.code, body.name, body.public);
      await this.state.storage.put('meta', body);
      return new Response('ok');
    }
    if (url.pathname === '/ws') {
      const core = this.core;
      if (!core) return new Response('Lobby not found', { status: 404 });
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      server.accept();
      const conn = core.open({ send: (t) => server.send(t), close: (c, r) => server.close(c, r) });
      server.addEventListener('message', (ev) => core.message(conn, ev.data));
      server.addEventListener('close', () => core.close(conn));
      server.addEventListener('error', () => core.close(conn));
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response('Not found', { status: 404 });
  }
}

export class Directory {
  constructor(private state: DurableObjectState) {}

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const storage = this.state.storage;
    if (url.pathname === '/report') {
      const body = (await req.json()) as { op: 'upsert'; summary: LobbySummary } | { op: 'remove'; code: string };
      if (body.op === 'upsert') await storage.put(`lobby:${body.summary.code}`, { ...body.summary, updated: Date.now() });
      else await storage.delete(`lobby:${body.code}`);
      return new Response('ok');
    }
    if (url.pathname === '/list') {
      const all = await storage.list<LobbySummary & { updated: number }>({ prefix: 'lobby:' });
      const cutoff = Date.now() - 15 * 60_000;
      const out: LobbySummary[] = [];
      for (const [key, v] of all) {
        if (v.updated < cutoff) {
          await storage.delete(key);
          continue;
        }
        out.push({ code: v.code, name: v.name, players: v.players, max: v.max, phase: v.phase, layoutId: v.layoutId });
      }
      out.sort((a, b) => Number(a.phase === 'racing') - Number(b.phase === 'racing') || b.players - a.players);
      return new Response(JSON.stringify(out.slice(0, 50)), { headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('Not found', { status: 404 });
  }
}
