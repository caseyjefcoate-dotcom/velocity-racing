import { Store } from '../state/store';
import { settingsStore } from '../state/settings';
import {
  PROTOCOL_VERSION,
  type ClientMsg,
  type GridEntry,
  type LobbySettings,
  type LobbyState,
  type LobbySummary,
  type ServerMsg,
  type WirePose,
} from '../../shared/protocol';

export type NetStatus = 'idle' | 'connecting' | 'connected' | 'error';

export interface NetState {
  status: NetStatus;
  error: string | null;
  selfId: string | null;
  lobby: LobbyState | null;
  ping: number | null;
}

export const netStore = new Store<NetState>({ status: 'idle', error: null, selfId: null, lobby: null, ping: null });

/**
 * Multiplayer server base URL. Priority: Settings override, then the
 * VITE_MP_URL build variable, then the local `wrangler dev` server in dev builds.
 */
export function serverBase(): string {
  const custom = settingsStore.get().serverUrl.trim();
  if (custom) return custom.replace(/\/+$/, '');
  const env = (import.meta.env.VITE_MP_URL as string | undefined)?.trim();
  if (env) return env.replace(/\/+$/, '');
  return import.meta.env.DEV ? 'http://127.0.0.1:8787' : '';
}

export async function listLobbies(): Promise<LobbySummary[]> {
  const res = await fetch(`${serverBase()}/api/lobbies`);
  if (!res.ok) throw new Error(`Server error ${res.status}`);
  return res.json();
}

export async function createLobby(name: string, isPublic: boolean): Promise<string> {
  const res = await fetch(`${serverBase()}/api/lobbies`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, public: isPublic }),
  });
  if (!res.ok) throw new Error(`Could not create lobby (${res.status})`);
  return ((await res.json()) as { code: string }).code;
}

export interface StartPayload {
  grid: GridEntry[];
  settings: LobbySettings;
  hostId: string;
}

/** One WebSocket connection to one lobby. */
class NetClient {
  private ws: WebSocket | null = null;
  private pingTimer = 0;
  onStart: ((p: StartPayload) => void) | null = null;
  onPose: ((from: string, poses: WirePose[]) => void) | null = null;
  onLeft: ((ids: string[]) => void) | null = null;

  get connected() {
    return netStore.get().status === 'connected';
  }

  get isHost() {
    const s = netStore.get();
    return !!s.lobby && s.lobby.hostId === s.selfId;
  }

  join(code: string, name: string, livery: string, car: string) {
    this.leave();
    const base = serverBase();
    if (!base) {
      netStore.set({ status: 'error', error: 'No multiplayer server configured.' });
      return;
    }
    const wsUrl = `${base.replace(/^http/, 'ws')}/api/lobbies/${encodeURIComponent(code.toUpperCase())}/ws`;
    netStore.set({ status: 'connecting', error: null, lobby: null, selfId: null, ping: null });
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch (e) {
      netStore.set({ status: 'error', error: (e as Error).message });
      return;
    }
    this.ws = ws;
    ws.onopen = () => this.send({ t: 'hello', v: PROTOCOL_VERSION, name, livery, car });
    ws.onmessage = (ev) => this.onMessage(ev.data);
    ws.onerror = () => {
      if (this.ws === ws && netStore.get().status === 'connecting') netStore.set({ status: 'error', error: 'Could not reach the lobby. Check the code and server.' });
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      clearInterval(this.pingTimer);
      const s = netStore.get();
      if (s.status !== 'error') {
        netStore.set({ status: 'error', error: ev.reason ? `Disconnected (${ev.reason})` : s.status === 'connected' ? 'Disconnected from lobby.' : 'Lobby not found.', lobby: null });
      }
    };
    this.pingTimer = window.setInterval(() => this.send({ t: 'ping', ts: performance.now() }), 2000);
  }

  leave() {
    clearInterval(this.pingTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) ws.close(1000, 'leave');
    netStore.set({ status: 'idle', error: null, lobby: null, selfId: null, ping: null });
  }

  send(msg: ClientMsg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private onMessage(raw: unknown) {
    if (typeof raw !== 'string') return;
    let msg: ServerMsg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    switch (msg.t) {
      case 'welcome':
        netStore.set({ status: 'connected', selfId: msg.id, lobby: msg.lobby, error: null });
        break;
      case 'lobby':
        netStore.set({ lobby: msg.lobby });
        break;
      case 'start':
        this.onStart?.({ grid: msg.grid, settings: msg.settings, hostId: msg.hostId });
        break;
      case 'pose':
        this.onPose?.(msg.from, msg.poses);
        break;
      case 'left':
        this.onLeft?.(msg.ids);
        break;
      case 'pong':
        netStore.set({ ping: Math.round(performance.now() - msg.ts) });
        break;
      case 'error':
        netStore.set({ status: 'error', error: msg.message });
        break;
    }
  }
}

export const net = new NetClient();
