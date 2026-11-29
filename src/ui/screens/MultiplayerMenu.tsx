import { useCallback, useEffect, useRef, useState } from 'react';
import { WEATHER_OPTIONS } from '../../graphics/Weather';
import { TIME_OPTIONS } from '../../track/TrackDefinition';
import { ScreenHeader, MenuButton, Row, Segmented, Toggle, LiverySwatch } from '../components';
import { useStore } from '../../state/store';
import { settingsStore } from '../../state/settings';
import { net, netStore, serverBase, listLobbies, createLobby } from '../../net/NetClient';
import { getLayout } from '../../track/TrackDefinition';
import { TrackPicker } from '../TrackPicker';
import { LIVERIES, getLivery } from '../../models/Liveries';
import { profileStore, selectCar } from '../../state/profile';
import { CARS, getCar } from '../../vehicle/CarCatalog';
import { MAX_GRID, type LobbySettings, type LobbySummary } from '../../../shared/protocol';

export function MultiplayerMenu({ onBack }: { onBack: () => void }) {
  const ns = useStore(netStore);
  const base = serverBase();

  if (!base) {
    return (
      <div className="screen panel-screen">
        <ScreenHeader title="MULTIPLAYER" sub="Online" onBack={onBack} />
        <div className="panel">
          <div className="status-pill offline">No server configured</div>
          <p className="note">
            This build has no multiplayer server address. Set <code>VITE_MP_URL</code> when building, or enter a server URL under Settings → Camera &amp;
            Controls → Multiplayer server.
          </p>
        </div>
      </div>
    );
  }

  if (ns.status === 'connected' && ns.lobby) return <LobbyRoom onLeave={() => net.leave()} />;
  return <LobbyBrowser onBack={onBack} />;
}

function LobbyBrowser({ onBack }: { onBack: () => void }) {
  const settings = useStore(settingsStore);
  const ns = useStore(netStore);
  const [lobbies, setLobbies] = useState<LobbySummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [lobbyName, setLobbyName] = useState(`${settings.driverName}'s lobby`);
  const [isPublic, setPublic] = useState(true);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setListError(null);
    try {
      setLobbies(await listLobbies());
    } catch (e) {
      setLobbies([]);
      setListError(`Server unreachable (${serverBase()}): ${(e as Error).message}`);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, 5000);
    return () => clearInterval(id);
  }, [refresh]);

  const join = (c: string) => net.join(c, settings.driverName, settings.garageLivery, profileStore.get().selectedCar);
  const host = async () => {
    setBusy(true);
    try {
      const c = await createLobby(lobbyName, isPublic);
      join(c);
    } catch (e) {
      netStore.set({ status: 'error', error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen panel-screen wide">
      <ScreenHeader title="MULTIPLAYER" sub="Online lobbies" onBack={onBack} />
      <div className="career-grid">
        <div className="panel">
          <label className="field">
            <span>Driver name</span>
            <input value={settings.driverName} maxLength={20} onChange={(e) => settingsStore.set({ driverName: e.target.value || 'Player' })} />
          </label>
          <div className="eyebrow">Host</div>
          <label className="field">
            <span>Lobby name</span>
            <input value={lobbyName} maxLength={20} onChange={(e) => setLobbyName(e.target.value)} />
          </label>
          <Row label="Public" hint="Show in the lobby list. Private lobbies are join-by-code only.">
            <Toggle value={isPublic} onChange={setPublic} />
          </Row>
          <div className="panel-actions">
            <MenuButton primary label="HOST LOBBY" onClick={host} disabled={busy || ns.status === 'connecting'} />
          </div>
          <div className="eyebrow">Join with code</div>
          <div className="code-join">
            <input
              className="code-input"
              value={code}
              maxLength={5}
              placeholder="ABCDE"
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              onKeyDown={(e) => e.key === 'Enter' && code.length === 5 && join(code)}
            />
            <button className="buy" disabled={code.length !== 5 || ns.status === 'connecting'} onClick={() => join(code)}>
              JOIN
            </button>
          </div>
          {ns.status === 'connecting' && <p className="note">Connecting…</p>}
          {ns.status === 'error' && ns.error && <p className="note error-text">{ns.error}</p>}
        </div>
        <div className="panel">
          <div className="lobby-list-head">
            <div className="eyebrow">Public lobbies</div>
            <button className="link" onClick={refresh}>Refresh</button>
          </div>
          {listError && <p className="note error-text">{listError}</p>}
          {lobbies === null ? (
            <p className="note">Loading…</p>
          ) : lobbies.length === 0 && !listError ? (
            <p className="note">No public lobbies right now. Host one and share the code.</p>
          ) : (
            <div className="lobby-list">
              {lobbies.map((l) => (
                <div key={l.code} className="lobby-row">
                  <div>
                    <strong>{l.name}</strong>
                    <small>
                      {getLayout(l.layoutId).short} · {l.players}/{l.max} drivers · {l.phase === 'racing' ? 'Racing' : 'In lobby'}
                    </small>
                  </div>
                  <button className="buy" disabled={l.phase === 'racing' || l.players >= l.max} onClick={() => join(l.code)}>
                    {l.phase === 'racing' ? 'RACING' : l.players >= l.max ? 'FULL' : 'JOIN'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function LobbyRoom({ onLeave }: { onLeave: () => void }) {
  const ns = useStore(netStore);
  const profile = useStore(profileStore);
  const lobby = ns.lobby!;
  const isHost = lobby.hostId === ns.selfId;
  const me = lobby.players.find((p) => p.id === ns.selfId);
  const s = lobby.settings;
  // merge quick successive edits locally until the server echoes them back
  const pending = useRef<{ at: number; settings: LobbySettings } | null>(null);
  const set = (patch: Partial<LobbySettings>) => {
    const recent = pending.current && performance.now() - pending.current.at < 1500 ? pending.current.settings : s;
    const settings = { ...recent, ...patch };
    pending.current = { at: performance.now(), settings };
    net.send({ t: 'settings', settings });
  };
  const maxAi = Math.max(0, MAX_GRID - lobby.players.length);

  return (
    <div className="screen panel-screen wide">
      <ScreenHeader title={lobby.name.toUpperCase()} sub={`Lobby code ${lobby.code}`} onBack={onLeave} />
      <div className="career-grid">
        <div className="panel">
          <div className="lobby-code">
            <small>Share this code</small>
            <strong>{lobby.code}</strong>
            {ns.ping !== null && <span className="ping">{ns.ping} ms</span>}
          </div>
          <div className="eyebrow">Race settings {isHost ? '' : '(host controls)'}</div>
          <fieldset className="plain" disabled={!isHost}>
            <div className="field">
              <span>Circuit</span>
              <TrackPicker value={s.layoutId} onChange={(layoutId) => isHost && set({ layoutId })} disabled={!isHost} />
            </div>
            <Row label="Time of day">
              <Segmented value={s.timeOfDay} onChange={(timeOfDay) => set({ timeOfDay })} options={TIME_OPTIONS} />
            </Row>
            <Row label="Weather" hint="Visual only: grip is the same in every weather">
              <Segmented value={s.weather ?? 'clear'} onChange={(weather) => set({ weather })} options={WEATHER_OPTIONS} />
            </Row>
            <Row label="Laps">
              <Segmented value={s.laps} onChange={(laps) => set({ laps })} options={[1, 3, 5, 10].map((n) => ({ value: n, label: String(n) }))} />
            </Row>
            <Row label="Handling">
              <Segmented value={s.handling} onChange={(handling) => set({ handling })} options={[{ value: 'arcade', label: 'Arcade (flat out)' }, { value: 'sim', label: 'Sim-lite' }]} />
            </Row>
            <Row label="Equal cars" hint="On: every car has identical stock performance. Off: car choice and upgrades count.">
              <Toggle value={s.equalCars} onChange={(equalCars) => isHost && set({ equalCars })} />
            </Row>
            <Row label="Tyre wear" hint="Worn tyres lose grip; drivers pit with B">
              <Segmented value={s.tyreWear} onChange={(tyreWear) => set({ tyreWear })} options={[{ value: 'off', label: 'Off' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }]} />
            </Row>
            <Row label="AI cars" hint={`Fill the grid (max ${maxAi}). The host's browser drives them.`}>
              <Segmented
                value={Math.min(s.aiCount, maxAi)}
                onChange={(aiCount) => set({ aiCount })}
                options={[0, 2, 4, 6, 8, 10].filter((n) => n <= maxAi).map((n) => ({ value: n, label: String(n) }))}
              />
            </Row>
            <Row label="AI difficulty">
              <Segmented value={s.difficulty} onChange={(difficulty) => set({ difficulty })} options={[{ value: 0.8, label: 'Easy' }, { value: 0.92, label: 'Medium' }, { value: 1, label: 'Hard' }]} />
            </Row>
          </fieldset>
          <div className="panel-actions">
            {isHost ? (
              <MenuButton primary sfx="confirm" label="START RACE" detail={`${lobby.players.length} driver${lobby.players.length > 1 ? 's' : ''} + ${Math.min(s.aiCount, maxAi)} AI`} onClick={() => net.send({ t: 'start' })} disabled={lobby.phase === 'racing'} />
            ) : (
              <p className="note">{lobby.phase === 'racing' ? 'A race is running. You will join the next one.' : 'Waiting for the host to start the race…'}</p>
            )}
            <MenuButton label="LEAVE LOBBY" onClick={onLeave} />
          </div>
        </div>
        <div className="panel">
          <div className="eyebrow">Drivers {lobby.players.length}/8</div>
          <div className="lobby-list">
            {lobby.players.map((p) => {
              const l = getLivery(p.livery);
              return (
                <div key={p.id} className={`lobby-row ${p.id === ns.selfId ? 'me' : ''}`}>
                  <div className="lobby-driver">
                    <LiverySwatch primary={l.primary} secondary={l.secondary} accent={l.accent} />
                    <div>
                      <strong>{p.name}{p.id === ns.selfId ? ' (you)' : ''}</strong>
                      <small>{getCar(p.car).make} {getCar(p.car).name} · {l.team}</small>
                    </div>
                  </div>
                  {p.id === lobby.hostId && <span className="host-badge">HOST</span>}
                </div>
              );
            })}
          </div>
          {me && (
            <>
              <div className="eyebrow">Your car</div>
              <div className="livery-list">
                {CARS.filter((c) => profile.ownedCars.includes(c.id)).map((c) => (
                  <button key={c.id} className={`livery-item ${me.car === c.id ? 'active' : ''}`} onClick={() => {
                    net.send({ t: 'car', car: c.id });
                    selectCar(c.id);
                  }}>
                    <span>{c.make} {c.name}</span>
                  </button>
                ))}
              </div>
              <div className="eyebrow">Your livery</div>
              <div className="livery-list">
                {LIVERIES.filter((l) => profile.ownedLiveries.includes(l.id)).map((l) => (
                  <button key={l.id} className={`livery-item ${me.livery === l.id ? 'active' : ''}`} onClick={() => {
                    net.send({ t: 'livery', livery: l.id });
                    settingsStore.set({ garageLivery: l.id });
                  }}>
                    <LiverySwatch primary={l.primary} secondary={l.secondary} accent={l.accent} />
                    <span>{l.team}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
