import { useCallback, useEffect, useRef, useState } from 'react';
import { Game, type GameEvent } from './engine/Game';
import type { RaceConfig, RaceResult } from './modes/RaceTypes';
import { applyCareerResult, type CareerAward } from './modes/Career';
import { MainMenu } from './ui/screens/MainMenu';
import { PlayMenu } from './ui/screens/PlayMenu';
import { CareerMenu } from './ui/screens/CareerMenu';
import { MultiplayerMenu } from './ui/screens/MultiplayerMenu';
import { Garage } from './ui/screens/Garage';
import { SettingsMenu } from './ui/screens/SettingsMenu';
import { Results } from './ui/screens/Results';
import { Credits } from './ui/screens/Credits';
import { HUD } from './ui/hud/HUD';
import { PauseMenu } from './ui/hud/PauseMenu';
import { TouchControls, RotatePrompt, useTouchEnabled } from './ui/hud/TouchControls';
import { net, netStore, type StartPayload } from './net/NetClient';
import { carUpgrades, addCredits, migrateProfile, migrateProfileV2 } from './state/profile';
import { careerStore } from './modes/Career';
import { settingsStore } from './state/settings';
import { raceReward, TT_LAP_REWARD, TT_PB_REWARD, type Reward } from './modes/Rewards';
import { audioCore } from './audio/AudioCore';
import { music } from './audio/Music';
import { playUi, type UiSound } from './audio/UiSounds';
import { useStore } from './state/store';

// fold older saves (career wallet, chosen livery) into the shared profile once
migrateProfile(careerStore.get(), settingsStore.get().garageLivery);
// car line-up change: refund removed cars, rename old livery ids
{
  const liv = migrateProfileV2(settingsStore.get().garageLivery);
  if (liv !== settingsStore.get().garageLivery) settingsStore.set({ garageLivery: liv });
}
import type { PoseTuple } from './modes/RaceSession';

/** Builds the local race config for an online race the server just started. */
function onlineConfig(p: StartPayload): RaceConfig | null {
  const selfId = netStore.get().selfId;
  const me = p.grid.find((g) => g.id === selfId);
  if (!selfId || !me) return null;
  return {
    mode: 'online',
    layoutId: p.settings.layoutId,
    timeOfDay: p.settings.timeOfDay,
    weather: p.settings.weather ?? 'clear',
    laps: p.settings.laps,
    playerName: me.name,
    playerLivery: me.liveryId,
    rivals: [],
    difficulty: p.settings.difficulty,
    handling: p.settings.handling,
    playerCar: me.carId,
    aiCar: 'vf26',
    equalCars: p.settings.equalCars,
    tyreWear: p.settings.tyreWear,
    startCompound: 'medium',
    upgrades: carUpgrades(me.carId),
    online: { selfId, hostId: p.hostId, entrants: p.grid },
  };
}

const TIPS = [
  'Press C to switch between chase, T-cam and cockpit views.',
  'Golden hour and Evening make the best photos: try them in Play.',
  'Brake in a straight line, then turn: trail braking comes later.',
  'Graphics on Auto learn from your frame rate and settle on the smoothest preset.',
  'In the rain, the spray from the car ahead hides the braking point: leave a gap.',
  'Press B to box this lap and T to choose your next tyres.',
  'On a phone, try Tilt steering in Settings, or Auto accelerate to just steer and brake.',
];
// one tip per visit
const LOADING_TIP = TIPS[Math.floor(Math.random() * TIPS.length)];

export type Screen = 'main' | 'play' | 'career' | 'multiplayer' | 'garage' | 'settings' | 'credits' | 'race' | 'results';

/** Screen router only; all game logic lives in src/engine and src/modes. */
export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [screen, setScreen] = useState<Screen>('main');
  const [loading, setLoading] = useState<string | null>('Starting engine');
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [pauseSettings, setPauseSettings] = useState(false);
  const [result, setResult] = useState<RaceResult | null>(null);
  const [award, setAward] = useState<CareerAward | null>(null);
  const [reward, setReward] = useState<Reward | null>(null);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const canvas = canvasRef.current!;
    let g: Game;
    const onEvent = (e: GameEvent) => {
      switch (e.type) {
        case 'loading':
          setLoading(e.text);
          break;
        case 'ready':
          setLoading(null);
          break;
        case 'pause':
          if (screenRef.current === 'race') {
            const next = !pausedRef.current;
            g.setPaused(next);
            setPaused(next);
            if (!next) setPauseSettings(false);
          }
          break;
        case 'notice':
          setToast({ text: e.text, key: Date.now() });
          break;
        case 'lap': {
          // time trial pays per lap, with a bonus for a personal best
          const pay = e.mode === 'timetrial' ? TT_LAP_REWARD + (e.personalBest ? TT_PB_REWARD : 0) : 0;
          addCredits(pay);
          const label = e.personalBest ? 'PERSONAL BEST' : 'LAP COMPLETE';
          playUi(e.personalBest ? 'pb' : 'lap');
          setToast({ text: pay ? `${label}  +${pay.toLocaleString()} cr` : label, key: Date.now() });
          break;
        }
        case 'finished': {
          setResult(e.result);
          setAward(e.result.config.mode === 'career' ? applyCareerResult(e.result) : null);
          const won = e.result.rows.find((r) => r.isPlayer)?.position === 1 && e.result.rows.length > 1;
          playUi(won ? 'win' : 'finish');
          const reward = raceReward(e.result);
          addCredits(reward.credits);
          setReward(reward);
          setScreen('results');
          break;
        }
      }
    };
    try {
      g = new Game(canvas, onEvent);
    } catch (err) {
      setError(`WebGL could not start: ${(err as Error).message}`);
      return;
    }
    setGame(g);
    // online wiring: outgoing poses, incoming poses, disconnects, race start
    g.attachNet({ sendPoses: (poses) => net.send({ t: 'pose', poses }) });
    net.onPose = (_from, poses) => poses.forEach(([id, d]) => g.receivePose(id, d as PoseTuple));
    net.onLeft = (ids) => ids.forEach((id) => g.playerLeft(id));
    // host ended the race or we lost the connection: stop waiting for remote cars
    const unsubNet = netStore.subscribe(() => {
      const ns = netStore.get();
      if (g.isOnlineRace && (ns.status !== 'connected' || ns.lobby?.phase === 'lobby')) g.endRemoteCars();
    });
    net.onStart = (p) => {
      const config = onlineConfig(p);
      if (!config) return;
      setPaused(false);
      setPauseSettings(false);
      setResult(null);
      setScreen('race');
      void g.startRace(config);
    };
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = g; // test hook (dev builds only)
    // dev builds only (never in the published game): open with ?testcredits to add 1,000,000 cr for testing
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('testcredits')) {
      addCredits(1_000_000);
      history.replaceState(null, '', location.pathname); // so a reload doesn't add them again
    }
    g.init().catch((err) => {
      console.error(err);
      setError(String(err));
    });
    // first user gesture unlocks audio
    const unlock = () => {
      audioCore.ensure();
      g.audio.unlock();
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      unsubNet();
      net.onStart = net.onPose = net.onLeft = null;
      net.leave();
      g.dispose();
    };
  }, []);

  // ---- interface sounds: one delegated listener for every button in the UI ----
  useEffect(() => {
    let lastHovered: Element | null = null;
    const target = (e: Event) => (e.target as Element | null)?.closest?.('button, .shop-card, .livery-row, [data-sfx]') ?? null;
    const onOver = (e: Event) => {
      const el = target(e);
      if (el && el !== lastHovered && !(el as HTMLButtonElement).disabled) playUi('hover');
      lastHovered = el;
    };
    const onClick = (e: Event) => {
      const el = target(e);
      if (!el) return;
      const sfx = (el as HTMLElement).dataset.sfx;
      if (sfx === 'custom') return; // the handler plays its own sound (purchases)
      if ((el as HTMLButtonElement).disabled) playUi('error');
      else if (el.classList.contains('back-btn')) playUi('back');
      else playUi((sfx as UiSound) || 'click');
    };
    const onInput = (e: Event) => {
      if ((e.target as HTMLInputElement)?.type === 'range') playUi('tick');
    };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('click', onClick, true);
    document.addEventListener('input', onInput);
    return () => {
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('input', onInput);
    };
  }, []);

  // ---- music follows the screen; volumes follow settings ----
  const settings = useStore(settingsStore);
  useEffect(() => {
    audioCore.setVolumes(settings.masterVolume, settings.musicVolume, settings.uiVolume);
  }, [settings.masterVolume, settings.musicVolume, settings.uiVolume]);
  useEffect(() => {
    if (loading && !game) return;
    music.play(screen === 'race' ? (settings.raceMusic ? 'race' : null) : 'menu');
  }, [screen, settings.raceMusic, loading, game]);

  const startRace = useCallback(
    async (config: RaceConfig) => {
      if (!game) return;
      setPaused(false);
      setResult(null);
      setScreen('race');
      await game.startRace(config);
    },
    [game],
  );

  const toMenu = useCallback(
    (s: Screen = 'main') => {
      game?.quitToMenu();
      setPaused(false);
      setPauseSettings(false);
      setScreen(s);
    },
    [game],
  );

  const resume = () => {
    setPaused(false);
    setPauseSettings(false);
    game?.setPaused(false);
  };

  const touch = useTouchEnabled();
  return (
    <div className={`app ${touch ? 'touch' : ''}`}>
      <div className="canvas-wrap">
        <canvas ref={canvasRef} />
      </div>
      {screen !== 'race' && <div className="menu-vignette" />}

      {game && !loading && (
        <>
          {screen === 'main' && <MainMenu go={setScreen} />}
          {screen === 'play' && <PlayMenu onBack={() => setScreen('main')} onStart={startRace} />}
          {screen === 'career' && <CareerMenu onBack={() => setScreen('main')} onStart={startRace} onGarage={() => setScreen('garage')} />}
          {screen === 'multiplayer' && <MultiplayerMenu onBack={() => setScreen('main')} />}
          {screen === 'garage' && <Garage game={game} onBack={() => setScreen('main')} />}
          {screen === 'settings' && <SettingsMenu game={game} onBack={() => setScreen('main')} />}
          {screen === 'credits' && <Credits onBack={() => setScreen('main')} />}
          {screen === 'race' && (
            <>
              <HUD game={game} toast={toast} />
              {touch && !paused && <TouchControls game={game} />}
              {touch && <RotatePrompt />}
              {paused && !pauseSettings && (
                <PauseMenu
                  onResume={resume}
                  onRestart={() => {
                    resume();
                    game.restart();
                  }}
                  onSettings={() => setPauseSettings(true)}
                  online={result === null && net.connected && game.isOnlineRace}
                  onQuit={() => {
                    if (game.isOnlineRace) net.leave();
                    toMenu('main');
                  }}
                />
              )}
              {paused && pauseSettings && <SettingsMenu game={game} inRace onBack={() => setPauseSettings(false)} />}
            </>
          )}
          {screen === 'results' && result && (
            <Results
              result={result}
              award={award}
              reward={reward}
              onContinue={() => {
                // the host re-opens the lobby when it leaves the results screen
                if (result.config.mode === 'online' && net.isHost) net.send({ t: 'end' });
                toMenu(result.config.mode === 'career' ? 'career' : result.config.mode === 'online' ? 'multiplayer' : 'main');
              }}
              onRetry={() => startRace(result.config)}
            />
          )}
        </>
      )}

      {(loading || error) && (
        <div className="loading-screen">
          <div className="loading-inner">
            <div className="logo">
              <span className="logo-mark" />
              <span className="logo-text">VELOCITY</span>
            </div>
            {error ? <p className="error">{error}</p> : <p>{loading}…</p>}
            {!error && <div className="loading-bar"><span /></div>}
            {!error && <p className="loading-tip">{LOADING_TIP}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
