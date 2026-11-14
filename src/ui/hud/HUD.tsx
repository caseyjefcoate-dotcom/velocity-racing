import { useEffect, useMemo, useRef, useState } from 'react';
import type { Game, Telemetry } from '../../engine/Game';
import { formatLap } from '../../modes/RaceTypes';
import { settingsStore } from '../../state/settings';
import { useStore } from '../../state/store';
import { COMPOUNDS, type Compound } from '../../vehicle/Tyres';

const LEDS = 15;

interface SlowState {
  position: number;
  carCount: number;
  lap: number;
  laps: number;
  last: number | null;
  best: number | null;
  sectors: (number | null)[];
  bestSectors: (number | null)[];
  standings: Telemetry['standings'];
  lights: number;
  phase: string;
  lightsOut: boolean;
  wrongWay: boolean;
  fps: number;
  preset: string;
  scale: number;
  compound: Compound;
  tyreWear: number;
  tyreWearOn: boolean;
  nextCompound: Compound;
  pitPhase: string;
  pitRequested: boolean;
  pitService: number;
  pitStops: number;
  lastStopTime: number;
}

/**
 * Race HUD. Fast-changing values (speed, rpm, lap clock, minimap) are written
 * straight to the DOM each frame; slower values refresh at ~6 Hz via React.
 */
export function HUD({ game, toast }: { game: Game; toast: { text: string; key: number } | null }) {
  const settings = useStore(settingsStore);
  const speedRef = useRef<HTMLDivElement>(null);
  const gearRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<HTMLDivElement>(null);
  const ledRef = useRef<HTMLDivElement>(null);
  const thrRef = useRef<HTMLDivElement>(null);
  const brkRef = useRef<HTMLDivElement>(null);
  const tcRef = useRef<HTMLDivElement>(null);
  const slipRef = useRef<HTMLDivElement>(null);
  const baRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<SVGGElement>(null);
  const [slow, setSlow] = useState<SlowState | null>(null);
  const [showToast, setShowToast] = useState(false);
  const map = useMemo(() => game.minimapPath(), [game, slow?.laps]);
  const unitsRef = useRef(settings.units);
  unitsRef.current = settings.units;

  useEffect(() => {
    if (!toast) return;
    setShowToast(true);
    const id = setTimeout(() => setShowToast(false), 2200);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    let raf = 0;
    let lastSlow = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const t = game.telemetry;
      const mph = unitsRef.current === 'mph';
      if (speedRef.current) speedRef.current.textContent = String(Math.round(t.speed * (mph ? 2.23694 : 3.6)));
      if (gearRef.current) gearRef.current.textContent = t.gear === -1 ? 'R' : t.speed < 0.5 && t.throttle < 0.05 ? 'N' : String(t.gear);
      if (clockRef.current) clockRef.current.textContent = formatLap(Math.max(0, t.lapTime));
      if (ledRef.current) {
        const frac = Math.max(0, (t.rpm - 6000) / (t.redline - 6000));
        const lit = Math.round(frac * LEDS);
        const kids = ledRef.current.children;
        const flash = frac > 0.97 && Math.floor(now / 60) % 2 === 0;
        for (let i = 0; i < kids.length; i++) (kids[i] as HTMLElement).className = i < lit && !flash ? `on z${i < 5 ? 0 : i < 10 ? 1 : 2}` : '';
      }
      if (thrRef.current) thrRef.current.style.transform = `scaleY(${t.throttle})`;
      if (brkRef.current) brkRef.current.style.transform = `scaleY(${t.brake})`;
      if (tcRef.current) tcRef.current.style.opacity = t.tc ? '1' : '0.25';
      if (slipRef.current) slipRef.current.style.opacity = t.slipstream ? '1' : '0';
      if (baRef.current) baRef.current.style.opacity = t.brakeAssist ? '1' : '0';
      if (dotsRef.current) {
        const kids = dotsRef.current.children;
        for (let i = 0; i < kids.length && i < t.dots.length; i++) {
          const d = t.dots[i];
          kids[i].setAttribute('cx', d.x.toFixed(1));
          kids[i].setAttribute('cy', d.z.toFixed(1));
        }
      }
      if (now - lastSlow > 160) {
        lastSlow = now;
        setSlow({
          position: t.position,
          carCount: t.carCount,
          lap: t.lap,
          laps: t.laps,
          last: t.lastLap,
          best: t.bestLap,
          sectors: [...t.sectors],
          bestSectors: [...t.bestSectors],
          standings: t.standings,
          lights: t.lights,
          phase: t.phase,
          lightsOut: t.lightsOut,
          wrongWay: t.wrongWay,
          fps: t.fps,
          preset: t.preset,
          scale: t.renderScale,
          compound: t.compound,
          tyreWear: t.tyreWear,
          tyreWearOn: t.tyreWearOn,
          nextCompound: t.nextCompound,
          pitPhase: t.pitPhase,
          pitRequested: t.pitRequested,
          pitService: t.pitService,
          pitStops: t.pitStops,
          lastStopTime: t.lastStopTime,
        });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game]);

  const isTT = slow ? !isFinite(slow.laps) : false;
  const dots = game.telemetry.dots;

  return (
    <div className="hud">
      {slow && (
        <>
          <div className="hud-topleft">
            {!isTT && (
              <div className="hud-pos">
                <span className="big">P{slow.position}</span>
                <span className="small">/{slow.carCount}</span>
              </div>
            )}
            <div className="hud-lap">
              <small>LAP</small>
              <strong>{isTT ? slow.lap : `${slow.lap}/${slow.laps}`}</strong>
            </div>
          </div>

          {!isTT && slow.standings.length > 1 && (
            <div className="tower">
              {slow.standings.slice(0, 12).map((r, i) => (
                <div key={r.name} className={`tower-row ${r.isPlayer ? 'me' : ''}`}>
                  <span className="tpos">{i + 1}</span>
                  <span className="tbar" style={{ background: r.color }} />
                  <span className="tname">{r.name.split(' ').slice(-1)[0].slice(0, 3).toUpperCase()}</span>
                  <span className="tgap">{i === 0 ? 'LEADER' : r.gap}</span>
                </div>
              ))}
            </div>
          )}

          <div className="hud-timing">
            <div className="clock" ref={clockRef}>0:00.000</div>
            <div className="sectors">
              {slow.sectors.map((s, i) => {
                const best = slow.bestSectors[i];
                const cls = s === null ? '' : best !== null && s <= best + 1e-6 ? 'pb' : 'slow';
                return (
                  <div key={i} className={`sector ${cls}`}>
                    <small>S{i + 1}</small>
                    <span>{s === null ? '--.---' : s.toFixed(3)}</span>
                  </div>
                );
              })}
            </div>
            <div className="laprow"><small>LAST</small><span>{formatLap(slow.last)}</span></div>
            <div className="laprow"><small>BEST</small><span>{formatLap(slow.best)}</span></div>
          </div>

          {slow.phase === 'countdown' && (
            <div className="start-lights">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="light-pod">
                  <span className={i < slow.lights ? 'on' : ''} />
                  <span className={i < slow.lights ? 'on' : ''} />
                </div>
              ))}
            </div>
          )}
          {slow.lightsOut && <div className="go-banner">GO</div>}
          {slow.wrongWay && <div className="wrong-way">WRONG WAY</div>}
          <div className="tyre-panel">
            <span className="tyre-badge" style={{ borderColor: COMPOUNDS[slow.compound].color, color: COMPOUNDS[slow.compound].color }}>
              {COMPOUNDS[slow.compound].letter}
            </span>
            <div className="tyre-info">
              <small>{COMPOUNDS[slow.compound].label} tyres{slow.pitStops ? ` · ${slow.pitStops} stop${slow.pitStops > 1 ? 's' : ''}` : ''}</small>
              {slow.tyreWearOn ? (
                <span className="tyre-bar">
                  <i style={{ width: `${Math.round((1 - slow.tyreWear) * 100)}%`, background: slow.tyreWear > 0.65 ? '#ff3b30' : slow.tyreWear > 0.4 ? '#ffd60a' : '#22c55e' }} />
                </span>
              ) : (
                <small>Wear off</small>
              )}
              <small>
                Next <b style={{ color: COMPOUNDS[slow.nextCompound].color }}>{COMPOUNDS[slow.nextCompound].label}</b> · T change · B {slow.pitRequested ? 'cancel' : 'box'}
              </small>
            </div>
          </div>
          {slow.pitPhase === 'none' && slow.pitRequested && <div className="pit-banner box">BOX THIS LAP</div>}
          {(slow.pitPhase === 'entry' || slow.pitPhase === 'lane' || slow.pitPhase === 'exit') && (
            <div className="pit-banner">PIT LANE · LIMITER {settings.units === 'mph' ? '50 MPH' : '80 KM/H'}</div>
          )}
          {slow.pitPhase === 'service' && (
            <div className="pit-banner service">
              PIT STOP <span>{Math.max(0, slow.pitService).toFixed(1)}s</span> · fitting {COMPOUNDS[slow.nextCompound].label}
            </div>
          )}
          {showToast && toast && (
            <div className="toast" key={toast.key}>
              {toast.text}
              <span>{formatLap(slow.last)}</span>
            </div>
          )}
          {settings.showFps && (
            <div className="fps">
              {slow.fps.toFixed(0)} FPS · {slow.preset} · {slow.scale.toFixed(2)}x
            </div>
          )}
          {slow.phase === 'finished' && <div className="go-banner chequered">FINISH</div>}
        </>
      )}

      <div className="dash">
        <div className="leds" ref={ledRef}>
          {Array.from({ length: LEDS }, (_, i) => (
            <i key={i} />
          ))}
        </div>
        <div className="dash-main">
          <div className="pedal">
            <div className="pedal-fill brake" ref={brkRef} />
          </div>
          <div className="speed-block">
            <div className="speed" ref={speedRef}>0</div>
            <div className="unit">{settings.units === 'mph' ? 'MPH' : 'KM/H'}</div>
          </div>
          <div className="gear" ref={gearRef}>N</div>
          <div className="pedal">
            <div className="pedal-fill throttle" ref={thrRef} />
          </div>
        </div>
        <div className="dash-flags">
          <div className="tc" ref={tcRef}>{settings.tractionControl ? 'TC' : 'TC OFF'}</div>
          <div className="flag-ba" ref={baRef}>BRAKE ASSIST</div>
        </div>
      </div>
      <div className="slipstream" ref={slipRef}>
        SLIPSTREAM
      </div>

      {settings.showMinimap && (
        <svg className="minimap" viewBox={map.viewBox}>
          <path d={map.d} className="mm-track-outline" />
          <path d={map.d} className="mm-track" />
          <g ref={dotsRef}>
            {dots.map((d, i) => (
              <circle key={i} r={d.player ? 22 : 15} fill={d.color} stroke={d.player ? '#d1121b' : '#000'} strokeWidth={d.player ? 9 : 5} />
            ))}
          </g>
        </svg>
      )}
    </div>
  );
}
