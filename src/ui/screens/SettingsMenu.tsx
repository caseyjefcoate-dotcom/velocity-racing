import { useEffect, useState } from 'react';
import { ScreenHeader, Row, Segmented, Toggle, Slider } from '../components';
import { settingsStore, CAMERA_LABELS, CAMERA_MODES } from '../../state/settings';
import { useStore } from '../../state/store';
import { describePreset, type PresetName } from '../../graphics/GraphicsSettings';
import { detectDevice } from '../../engine/DeviceProfile';
import type { Game } from '../../engine/Game';

type Tab = 'graphics' | 'controls' | 'audio' | 'assists';

export function SettingsMenu({ game, onBack, inRace }: { game: Game; onBack: () => void; inRace?: boolean }) {
  const s = useStore(settingsStore);
  const [tab, setTab] = useState<Tab>('graphics');
  const device = detectDevice();
  const active = game.configFor(s.preset);
  const [live, setLive] = useState({ fps: 0, scale: 1, calls: 0, tris: 0 });
  useEffect(() => {
    const id = setInterval(() => {
      const t = game.telemetry;
      setLive({ fps: t.fps, scale: t.renderScale, calls: t.drawCalls, tris: t.triangles });
    }, 500);
    return () => clearInterval(id);
  }, [game]);

  return (
    <div className={`screen panel-screen ${inRace ? 'overlay' : ''}`}>
      <ScreenHeader title="SETTINGS" onBack={onBack} />
      <div className="panel">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'graphics', label: 'Graphics' },
            { value: 'assists', label: 'Driving' },
            { value: 'controls', label: 'Camera & Controls' },
            { value: 'audio', label: 'Audio' },
          ]}
        />
        {tab === 'graphics' && (
          <>
            <Row label="Quality preset" hint={s.preset === 'AUTO' ? `Auto selected ${active.name}` : undefined}>
              <Segmented<PresetName>
                value={s.preset}
                onChange={(preset) => settingsStore.set({ preset })}
                options={(['AUTO', 'LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as PresetName[]).map((p) => ({ value: p, label: p }))}
              />
            </Row>
            {(() => {
              // advisory only: the chosen preset is always applied
              const rank = { LOW: 0, MEDIUM: 1, HIGH: 2, ULTRA: 3 } as const;
              const chosen = s.preset === 'AUTO' ? null : s.preset;
              if (!chosen || rank[chosen] <= rank[device.recommended]) return null;
              return (
                <div className="preset-warning" role="note">
                  <strong>{chosen} may run slowly on this device.</strong> We recommend {device.recommended} for {device.isChromeOS ? 'this Chromebook' : 'this GPU'}.
                  {chosen === 'ULTRA' ? ' Ultra adds planar wet-track reflections, ambient occlusion and a 4K shadow map.' : ''} Your choice is kept; switch any time.
                </div>
              );
            })()}
            <div className="preset-table">
              {describePreset(active).map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <span>{v}</span>
                </div>
              ))}
            </div>
            <Row label="Dynamic resolution" hint="Lowers render scale when FPS drops below target">
              <Toggle value={s.dynamicResolution} onChange={(dynamicResolution) => settingsStore.set({ dynamicResolution })} />
            </Row>
            <Row label="Motion blur" hint={active.motionBlur ? 'Speed blur toward the screen edges' : 'Available on High and Ultra'}>
              <Toggle value={s.motionBlur} onChange={(motionBlur) => settingsStore.set({ motionBlur })} />
            </Row>
            <Row label="Depth of field" hint={active.depthOfField ? 'Soft background in the menus and garage' : 'Available on High and Ultra'}>
              <Toggle value={s.depthOfField} onChange={(depthOfField) => settingsStore.set({ depthOfField })} />
            </Row>
            <Row label="Show FPS counter">
              <Toggle value={s.showFps} onChange={(showFps) => settingsStore.set({ showFps })} />
            </Row>
            <div className="device-box">
              <div><small>GPU</small><span>{device.gpu}</span></div>
              <div><small>CPU threads</small><span>{device.cores}</span></div>
              <div><small>Device memory</small><span>{device.memoryGB ? `${device.memoryGB} GB+` : 'Not reported'}</span></div>
              <div><small>Recommended</small><span>{device.recommended}{device.isChromeOS ? ' · ChromeOS' : ''}</span></div>
              <div><small>Live</small><span>{live.fps.toFixed(0)} FPS · pixel ratio {live.scale.toFixed(2)} · {live.calls} draws · {(live.tris / 1000).toFixed(0)}k tris</span></div>
            </div>
          </>
        )}
        {tab === 'assists' && (
          <>
            <Row label="Handling" hint={s.handling === 'arcade' ? 'Huge grip: most corners are flat out' : 'Lower grip: braking points matter'}>
              <Segmented value={s.handling} onChange={(handling) => settingsStore.set({ handling })} options={[{ value: 'arcade', label: 'Arcade' }, { value: 'sim', label: 'Sim-lite' }]} />
            </Row>
            <Row label="Steering sensitivity" hint="How quickly and how far the wheels turn (keyboard and gamepad)">
              <Slider
                value={s.steeringSensitivity}
                min={0.2}
                max={1}
                step={0.05}
                onChange={(steeringSensitivity) => settingsStore.set({ steeringSensitivity })}
                format={(v) => `${Math.round(v * 100)}%`}
              />
            </Row>
            <Row label="Braking assist" hint="Lifts and brakes for slow corners: hold throttle and steer">
              <Toggle value={s.brakeAssist} onChange={(brakeAssist) => settingsStore.set({ brakeAssist })} />
            </Row>
            <Row label="Stability assist" hint="Catches slides and damps spins">
              <Toggle value={s.stabilityAssist} onChange={(stabilityAssist) => settingsStore.set({ stabilityAssist })} />
            </Row>
            <Row label="Traction control" hint="Limits wheelspin under power">
              <Toggle value={s.tractionControl} onChange={(tractionControl) => settingsStore.set({ tractionControl })} />
            </Row>
            <Row label="Steering assist" hint="Reduces lock at high speed">
              <Toggle value={s.steeringAssist} onChange={(steeringAssist) => settingsStore.set({ steeringAssist })} />
            </Row>
            <Row label="Speed units">
              <Segmented value={s.units} onChange={(units) => settingsStore.set({ units })} options={[{ value: 'kmh', label: 'km/h' }, { value: 'mph', label: 'mph' }]} />
            </Row>
            <Row label="Minimap">
              <Toggle value={s.showMinimap} onChange={(showMinimap) => settingsStore.set({ showMinimap })} />
            </Row>
          </>
        )}
        {tab === 'controls' && (
          <>
            <Row label="Touch controls" hint="On-screen pedals and steering for phones and tablets">
              <Segmented value={s.touchControls} onChange={(touchControls) => settingsStore.set({ touchControls })} options={[{ value: 'auto', label: 'Auto' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
            </Row>
            <Row label="Touch steering" hint={s.touchSteering === 'tilt' ? 'Hold the phone like a wheel. Tap the tilt bar to re-centre' : 'Hold the arrow buttons to steer'}>
              <Segmented value={s.touchSteering} onChange={(touchSteering) => settingsStore.set({ touchSteering })} options={[{ value: 'buttons', label: 'Buttons' }, { value: 'tilt', label: 'Tilt' }]} />
            </Row>
            <Row label="Auto accelerate" hint="Touch: the car accelerates by itself; just steer and brake">
              <Toggle value={s.autoThrottle} onChange={(autoThrottle) => settingsStore.set({ autoThrottle })} />
            </Row>
            <Row label="Camera">
              <Segmented value={s.cameraMode} onChange={(cameraMode) => settingsStore.set({ cameraMode })} options={CAMERA_MODES.map((m) => ({ value: m, label: CAMERA_LABELS[m] }))} />
            </Row>
            <Row label="Chase camera distance">
              <Slider value={s.cameraDistance} min={0.7} max={1.5} step={0.05} onChange={(cameraDistance) => settingsStore.set({ cameraDistance })} format={(v) => `${Math.round(v * 100)}%`} />
            </Row>
            <Row label="Multiplayer server" hint="Leave blank to use this build's default server">
              <input
                className="text-input"
                value={s.serverUrl}
                placeholder="https://velocity-server.example.workers.dev"
                onChange={(e) => settingsStore.set({ serverUrl: e.target.value.trim() })}
              />
            </Row>
            <div className="controls-table">
              {[
                ['Accelerate', 'W / ↑ / RT'],
                ['Brake / reverse', 'S / ↓ / LT'],
                ['Steer', 'A D / ← → / Left stick'],
                ['Handbrake', 'Space / A button'],
                ['Reset car', 'R'],
                ['Change camera', 'C'],
                ['Box this lap (pit)', 'B'],
                ['Tyres for next stop', 'T'],
                ['Pause', 'Esc / P'],
              ].map(([a, k]) => (
                <div key={a}>
                  <span>{a}</span>
                  <kbd>{k}</kbd>
                </div>
              ))}
            </div>
          </>
        )}
        {tab === 'audio' && (
          <>
            <Row label="Master volume">
              <Slider value={s.masterVolume} min={0} max={1} step={0.05} onChange={(masterVolume) => settingsStore.set({ masterVolume })} format={(v) => `${Math.round(v * 100)}%`} />
            </Row>
            <Row label="Music volume">
              <Slider value={s.musicVolume} min={0} max={1} step={0.05} onChange={(musicVolume) => settingsStore.set({ musicVolume })} format={(v) => `${Math.round(v * 100)}%`} />
            </Row>
            <Row label="Music during races" hint="Menus always have music">
              <Toggle value={s.raceMusic} onChange={(raceMusic) => settingsStore.set({ raceMusic })} />
            </Row>
            <Row label="Interface sounds">
              <Slider value={s.uiVolume} min={0} max={1} step={0.05} onChange={(uiVolume) => settingsStore.set({ uiVolume })} format={(v) => `${Math.round(v * 100)}%`} />
            </Row>
            <Row label="Engine volume">
              <Slider value={s.engineVolume} min={0} max={1} step={0.05} onChange={(engineVolume) => settingsStore.set({ engineVolume })} format={(v) => `${Math.round(v * 100)}%`} />
            </Row>
          </>
        )}
      </div>
    </div>
  );
}
