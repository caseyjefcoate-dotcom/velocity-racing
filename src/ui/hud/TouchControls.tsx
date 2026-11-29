import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import type { Game } from '../../engine/Game';
import type { TouchState } from '../../engine/Input';
import { settingsStore } from '../../state/settings';
import { useStore } from '../../state/store';
import { detectDevice } from '../../engine/DeviceProfile';

/**
 * True on phones and tablets: the primary pointer is a finger, or the device
 * is a known mobile. Touchscreen laptops (fine primary pointer) are excluded;
 * their owners can switch touch controls on in Settings.
 */
export function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  return !!window.matchMedia?.('(pointer: coarse)').matches || detectDevice().isMobile;
}

export function useTouchEnabled() {
  const s = useStore(settingsStore);
  return s.touchControls === 'on' || (s.touchControls === 'auto' && isTouchDevice());
}

/** A press-and-hold control: active while any finger is down on it (multi-touch safe). */
function Hold({ className, label, onChange, children }: { className: string; label: string; onChange: (down: boolean) => void; children: ReactNode }) {
  const [down, setDown] = useState(false);
  const pointers = useRef(new Set<number>());
  const update = () => {
    const d = pointers.current.size > 0;
    setDown(d);
    onChange(d);
  };
  const start = (e: RPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    pointers.current.add(e.pointerId);
    try {
      // keep receiving this finger's events even if it slides off the button
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already gone (very quick tap) */
    }
    update();
    navigator.vibrate?.(8);
  };
  const end = (e: RPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    update();
  };
  return (
    <div
      role="button"
      aria-label={label}
      aria-pressed={down}
      className={`touch-btn ${className} ${down ? 'down' : ''}`}
      onPointerDown={start}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>
  );
}

/**
 * On-screen controls for phones and tablets: steering buttons (or tilt),
 * brake and throttle pedals, plus pause / camera / pit / reset / fullscreen.
 * Writes into the same Input as the keyboard, so physics and assists are unchanged.
 */
export function TouchControls({ game }: { game: Game }) {
  const s = useStore(settingsStore);
  const state = useRef<TouchState>({ throttle: 0, brake: 0, steer: 0, handbrake: false });
  const steerDir = useRef({ left: false, right: false });
  /** 'off' | 'needs-tap' (iOS-style permission) | 'on' | 'blocked' */
  const [tiltState, setTiltState] = useState<'off' | 'needs-tap' | 'on' | 'blocked'>('off');

  const push = (patch: Partial<TouchState>) => {
    state.current = { ...state.current, ...patch };
    game.setTouch(patch);
  };
  const steer = (side: 'left' | 'right', down: boolean) => {
    steerDir.current[side] = down;
    const d = steerDir.current;
    push({ steer: (d.right ? 1 : 0) - (d.left ? 1 : 0) });
  };

  const tilt = s.touchSteering === 'tilt';
  const needsPermission = typeof (window as unknown as { DeviceOrientationEvent?: { requestPermission?: unknown } }).DeviceOrientationEvent?.requestPermission === 'function';
  useEffect(() => {
    if (!tilt) {
      void game.setTilt(false);
      setTiltState('off');
      return;
    }
    // browsers that ask permission (iPhone / iPad) only allow it from a tap
    if (needsPermission) {
      setTiltState('needs-tap');
      return;
    }
    let alive = true;
    void game.setTilt(true).then((ok) => alive && setTiltState(ok ? 'on' : 'blocked'));
    return () => {
      alive = false;
    };
  }, [game, tilt, needsPermission]);
  useEffect(() => () => void game.setTilt(false), [game]);
  const enableTilt = async () => {
    const ok = await game.setTilt(true);
    setTiltState(ok ? 'on' : 'blocked');
  };
  // release everything when the controls go away (pause, results, quit)
  useEffect(() => () => game.setTouch({ throttle: 0, brake: 0, steer: 0, handbrake: false }), [game]);

  const fullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => undefined);
      } else await document.exitFullscreen();
    } catch {
      /* not supported (iPhone Safari): ignore */
    }
  };

  return (
    <div className="touch-controls" onContextMenu={(e) => e.preventDefault()}>
      <div className="touch-top">
        <button className="touch-mini" aria-label="Pause" onClick={() => game.touchAction('pause')}>❚❚</button>
        <button className="touch-mini" aria-label="Change camera" onClick={() => game.touchAction('camera')}>CAM</button>
        <button className="touch-mini" aria-label="Request pit stop" onClick={() => game.touchAction('pit')}>PIT</button>
        <button className="touch-mini" aria-label="Reset car to track" onClick={() => game.touchAction('reset')}>↺</button>
        {document.fullscreenEnabled && (
          <button className="touch-mini" aria-label="Full screen" onClick={fullscreen}>⛶</button>
        )}
      </div>

      <div className="touch-left">
        {tilt && tiltState === 'on' ? (
          <button
            className="touch-tilt"
            onClick={() => {
              game.calibrateTilt();
              navigator.vibrate?.(15);
            }}
          >
            TILT TO STEER · tap to centre
          </button>
        ) : (
          <>
            <Hold className="steer" label="Steer left" onChange={(d) => steer('left', d)}>
              <svg viewBox="0 0 24 24" aria-hidden><path d="M15 4 7 12l8 8" /></svg>
            </Hold>
            <Hold className="steer" label="Steer right" onChange={(d) => steer('right', d)}>
              <svg viewBox="0 0 24 24" aria-hidden><path d="m9 4 8 8-8 8" /></svg>
            </Hold>
            {tilt && (
              // until tilt is allowed, the buttons keep working
              <button className="touch-tilt" onClick={enableTilt}>
                {tiltState === 'blocked' ? 'Motion access blocked: allow it in browser settings' : 'TAP TO ENABLE TILT'}
              </button>
            )}
          </>
        )}
      </div>

      <div className="touch-right">
        <Hold className="pedal brake" label="Brake" onChange={(d) => push({ brake: d ? 1 : 0 })}>
          BRAKE
        </Hold>
        {!s.autoThrottle && (
          <Hold className="pedal throttle" label="Throttle" onChange={(d) => push({ throttle: d ? 1 : 0 })}>
            GAS
          </Hold>
        )}
      </div>
    </div>
  );
}

/** Full-screen prompt shown in portrait during a race on touch devices. */
export function RotatePrompt() {
  return (
    <div className="rotate-prompt">
      <svg viewBox="0 0 64 64" aria-hidden>
        <rect x="18" y="8" width="28" height="48" rx="4" />
        <path d="M50 22a18 18 0 0 1 0 20M46 40l4 2 2-4" />
      </svg>
      <strong>Turn your phone sideways</strong>
      <span>VELOCITY plays in landscape</span>
    </div>
  );
}
