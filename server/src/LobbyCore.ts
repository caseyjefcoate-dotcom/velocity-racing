// Transport-independent lobby rules, shared by the Cloudflare Durable Object
// (cloudflare.ts) and the plain Node.js server for AWS / any VPS (node.ts).

import {
  DEFAULT_SETTINGS,
  MAX_GRID,
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  sanitizeSettings,
  type ClientMsg,
  type GridEntry,
  type LobbyPlayer,
  type LobbySettings,
  type LobbyState,
  type LobbySummary,
  type ServerMsg,
} from '../../shared/protocol';
import { LIVERIES, TEAM_LIVERIES, aiDriverName } from '../../src/models/Liveries';
import { LAYOUTS } from '../../src/track/TrackDefinition';
import { CAR_IDS } from '../../src/vehicle/CarCatalog';

export const LAYOUT_IDS = LAYOUTS.map((l) => l.id);
export const LIVERY_IDS = LIVERIES.map((l) => l.id);
const TEAM_IDS = TEAM_LIVERIES.map((l) => l.id);
export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_MSG_BYTES = 16_384;

export function cleanName(v: unknown, fallback: string) {
  const s = typeof v === 'string' ? v.replace(/[^\p{L}\p{N} _\-.']/gu, '').trim().slice(0, 20) : '';
  return s || fallback;
}

export function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

/** What the core needs from a socket. */
export interface Socket {
  send(text: string): void;
  close(code: number, reason: string): void;
}

export interface Conn {
  socket: Socket;
  player: LobbyPlayer | null;
  poseCount: number;
  poseWindow: number;
}

export class LobbyCore {
  private conns = new Set<Conn>();
  private hostId = '';
  private phase: 'lobby' | 'racing' = 'lobby';
  private settings: LobbySettings = { ...DEFAULT_SETTINGS };
  private aiIds: string[] = [];
  private nextId = 1;

  constructor(
    public code: string,
    public name: string,
    public isPublic: boolean,
    /** Called whenever the public listing should change (null = remove). */
    private report: (summary: LobbySummary | null) => void,
  ) {}

  get playerCount() {
    return this.players().length;
  }

  get connectionCount() {
    return this.conns.size;
  }

  /** Re-initialise for a new host session (reused code). */
  reset(name: string, isPublic: boolean) {
    this.name = name;
    this.isPublic = isPublic;
    this.phase = 'lobby';
    this.settings = { ...DEFAULT_SETTINGS };
    this.aiIds = [];
  }

  open(socket: Socket): Conn {
    const conn: Conn = { socket, player: null, poseCount: 0, poseWindow: Date.now() };
    this.conns.add(conn);
    return conn;
  }

  private send(conn: Conn, msg: ServerMsg) {
    try {
      conn.socket.send(JSON.stringify(msg));
    } catch {
      /* socket already closed */
    }
  }

  private broadcast(msg: ServerMsg, except?: Conn) {
    const text = JSON.stringify(msg);
    for (const c of this.conns) {
      if (c === except || !c.player) continue;
      try {
        c.socket.send(text);
      } catch {
        /* ignore */
      }
    }
  }

  private players(): LobbyPlayer[] {
    return [...this.conns].filter((c) => c.player).map((c) => c.player!);
  }

  state(): LobbyState {
    return {
      code: this.code,
      name: this.name,
      public: this.isPublic,
      hostId: this.hostId,
      phase: this.phase,
      players: this.players(),
      settings: this.settings,
    };
  }

  private publish() {
    this.broadcast({ t: 'lobby', lobby: this.state() });
    const players = this.playerCount;
    this.report(
      players > 0 && this.isPublic
        ? { code: this.code, name: this.name, players, max: MAX_PLAYERS, phase: this.phase, layoutId: this.settings.layoutId }
        : null,
    );
  }

  message(conn: Conn, raw: unknown) {
    if (typeof raw !== 'string' || raw.length > MAX_MSG_BYTES) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!conn.player) {
      if (msg.t !== 'hello') return;
      if (msg.v !== PROTOCOL_VERSION) {
        this.send(conn, { t: 'error', message: 'Game version mismatch: refresh the page.' });
        conn.socket.close(4000, 'version');
        return;
      }
      if (this.playerCount >= MAX_PLAYERS) {
        this.send(conn, { t: 'error', message: 'Lobby is full.' });
        conn.socket.close(4001, 'full');
        return;
      }
      if (this.phase === 'racing') {
        this.send(conn, { t: 'error', message: 'A race is in progress. Try again when it ends.' });
        conn.socket.close(4002, 'racing');
        return;
      }
      const id = `p${this.nextId++}`;
      conn.player = {
        id,
        name: cleanName(msg.name, 'Driver'),
        livery: LIVERY_IDS.includes(msg.livery) ? msg.livery : LIVERY_IDS[0],
        car: CAR_IDS.includes(msg.car) ? msg.car : CAR_IDS[0],
      };
      if (!this.hostId || !this.players().some((p) => p.id === this.hostId)) this.hostId = id;
      this.send(conn, { t: 'welcome', id, lobby: this.state() });
      this.publish();
      return;
    }

    const me = conn.player;
    const isHost = me.id === this.hostId;
    switch (msg.t) {
      case 'ping':
        this.send(conn, { t: 'pong', ts: msg.ts });
        break;
      case 'livery':
        if (this.phase === 'lobby' && LIVERY_IDS.includes(msg.livery)) {
          me.livery = msg.livery;
          this.publish();
        }
        break;
      case 'car':
        if (this.phase === 'lobby' && CAR_IDS.includes(msg.car)) {
          me.car = msg.car;
          this.publish();
        }
        break;
      case 'settings':
        if (isHost && this.phase === 'lobby') {
          this.settings = sanitizeSettings(msg.settings ?? {}, LAYOUT_IDS);
          this.publish();
        }
        break;
      case 'start':
        if (isHost && this.phase === 'lobby') this.startRace();
        break;
      case 'end':
        if (isHost && this.phase === 'racing') {
          this.phase = 'lobby';
          this.aiIds = [];
          this.publish();
        }
        break;
      case 'pose': {
        if (this.phase !== 'racing' || !Array.isArray(msg.poses)) return;
        // rate limit: ~40 messages/s per connection
        const now = Date.now();
        if (now - conn.poseWindow > 1000) {
          conn.poseWindow = now;
          conn.poseCount = 0;
        }
        if (++conn.poseCount > 40) return;
        // a client may only move its own car (and the AI cars, if it is the host)
        const poses = msg.poses
          .filter((p) => Array.isArray(p) && (p[0] === me.id || (isHost && this.aiIds.includes(p[0]))) && Array.isArray(p[1]) && p[1].length === 11)
          .map((p) => [p[0], p[1].map((n) => (typeof n === 'number' && isFinite(n) ? n : 0))] as [string, number[]]);
        if (poses.length) this.broadcast({ t: 'pose', from: me.id, poses }, conn);
        break;
      }
    }
  }

  private startRace() {
    const players = this.players();
    const used = new Set(players.map((p) => p.livery));
    const free = TEAM_IDS.filter((l) => !used.has(l));
    const aiCount = Math.min(this.settings.aiCount, MAX_GRID - players.length);
    const ai: GridEntry[] = Array.from({ length: aiCount }, (_, i) => ({
      id: `ai${i + 1}`,
      name: aiDriverName(i + 2),
      liveryId: free[i % Math.max(1, free.length)] ?? TEAM_IDS[i % TEAM_IDS.length],
      carId: 'vf26',
      kind: 'ai',
      skill: 0.9 + ((i * 29) % 10) * 0.01,
    }));
    const humans: GridEntry[] = players
      .map((p) => ({ id: p.id, name: p.name, liveryId: p.livery, carId: p.car, kind: 'player' as const, skill: 1 }))
      .sort(() => Math.random() - 0.5);
    // spread humans evenly through the grid, AI fills the gaps
    const total = humans.length + ai.length;
    const slots: (GridEntry | null)[] = new Array(total).fill(null);
    humans.forEach((h, i) => {
      slots[Math.floor(((i + 0.5) * total) / humans.length)] = h;
    });
    const grid: GridEntry[] = slots.map((s) => s ?? ai.shift()!);
    this.aiIds = grid.filter((g) => g.kind === 'ai').map((g) => g.id);
    this.phase = 'racing';
    this.broadcast({ t: 'start', grid, settings: this.settings, hostId: this.hostId });
    this.publish();
  }

  close(conn: Conn) {
    if (!this.conns.delete(conn) || !conn.player) return;
    const id = conn.player.id;
    const left = [id];
    if (id === this.hostId) {
      const next = this.players()[0];
      this.hostId = next ? next.id : '';
      // the host simulated the AI cars; they stop with it
      if (this.phase === 'racing') left.push(...this.aiIds);
    }
    if (this.phase === 'racing') this.broadcast({ t: 'left', ids: left });
    if (this.playerCount === 0) {
      this.phase = 'lobby';
      this.aiIds = [];
    }
    this.publish();
  }
}
