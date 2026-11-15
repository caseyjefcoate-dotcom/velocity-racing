import { useState } from 'react';
import { ScreenHeader, Row, Segmented, MenuButton } from '../components';
import { TrackPicker } from '../TrackPicker';
import { LAYOUTS, type TimeOfDay } from '../../track/TrackDefinition';
import type { RaceConfig, RaceMode, RivalDef } from '../../modes/RaceTypes';
import { TEAM_LIVERIES, aiDriverName } from '../../models/Liveries';
import { profileStore, carUpgrades } from '../../state/profile';
import { getCar } from '../../vehicle/CarCatalog';
import { COMPOUNDS, COMPOUND_ORDER, type Compound, type TyreWearSetting } from '../../vehicle/Tyres';
import { recordsStore, settingsStore } from '../../state/settings';
import { useStore } from '../../state/store';
import { WEATHER_OPTIONS, type Weather } from '../../graphics/Weather';

export function PlayMenu({ onBack, onStart }: { onBack: () => void; onStart: (c: RaceConfig) => void }) {
  const settings = useStore(settingsStore);
  const records = useStore(recordsStore);
  const profile = useStore(profileStore);
  const car = getCar(profile.selectedCar);
  const [mode, setMode] = useState<Exclude<RaceMode, 'career' | 'online'>>('quick');
  const [layoutId, setLayout] = useState(LAYOUTS[0].id);
  const [tod, setTod] = useState<TimeOfDay>('day');
  const [weather, setWeather] = useState<Weather>('clear');
  const [laps, setLaps] = useState(3);
  const [opponents, setOpponents] = useState(7);
  const [difficulty, setDifficulty] = useState(0.92);
  const [tyreWear, setTyreWear] = useState<TyreWearSetting>('normal');
  const [startCompound, setStartCompound] = useState<Compound>('medium');

  const start = () => {
    const rivals: RivalDef[] = TEAM_LIVERIES.filter((l) => l.id !== settings.garageLivery)
      .slice(0, opponents)
      .map((l, i) => ({ id: `ai-${l.id}`, name: aiDriverName(i), liveryId: l.id, skill: 0.9 + ((i * 29) % 10) * 0.01 }));
    onStart({
      mode,
      layoutId,
      timeOfDay: tod,
      weather,
      laps,
      playerName: settings.driverName,
      playerLivery: settings.garageLivery,
      upgrades: carUpgrades(profile.selectedCar),
      playerCar: profile.selectedCar,
      // one-make racing: the AI drives the same car as you
      aiCar: profile.selectedCar,
      rivals,
      difficulty,
      handling: settings.handling,
      tyreWear,
      startCompound,
    });
  };

  return (
    <div className="screen panel-screen">
      <ScreenHeader title="PLAY" sub="Single player" onBack={onBack} />
      <div className="panel">
        <Row label="Car" hint="Change car, livery and upgrades in the Garage">
          <span className="car-chip">{car.make} {car.name}</span>
        </Row>
        <Row label="Mode">
          <Segmented value={mode} onChange={setMode} options={[{ value: 'quick', label: 'Quick Race' }, { value: 'timetrial', label: 'Time Trial' }]} />
        </Row>
        <div className="field">
          <span>Circuit</span>
          <TrackPicker value={layoutId} onChange={setLayout} bestLaps={records.bestLaps} />
        </div>
        <Row label="Time of day">
          <Segmented value={tod} onChange={setTod} options={[{ value: 'day', label: 'Day' }, { value: 'sunset', label: 'Sunset' }]} />
        </Row>
        <Row label="Weather" hint={weather === 'rain' ? 'Wet track look and spray. Grip is unchanged' : undefined}>
          <Segmented value={weather} onChange={setWeather} options={WEATHER_OPTIONS} />
        </Row>
        <Row label="Tyre wear" hint={tyreWear === 'off' ? 'Tyres never wear: no need to pit' : 'Worn tyres lose grip. Press B to pit, T to pick tyres'}>
          <Segmented value={tyreWear} onChange={setTyreWear} options={[{ value: 'off', label: 'Off' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }]} />
        </Row>
        <Row label="Starting tyres" hint="Soft: fastest, wears quickest · Hard: slowest, lasts longest">
          <Segmented value={startCompound} onChange={setStartCompound} options={COMPOUND_ORDER.map((c) => ({ value: c, label: COMPOUNDS[c].label }))} />
        </Row>
        {mode === 'quick' && (
          <>
            <Row label="Laps">
              <Segmented value={laps} onChange={setLaps} options={[1, 3, 5, 10].map((n) => ({ value: n, label: String(n) }))} />
            </Row>
            <Row label="Opponents">
              <Segmented value={opponents} onChange={setOpponents} options={[0, 3, 7, 11].map((n) => ({ value: n, label: String(n) }))} />
            </Row>
            <Row label="AI difficulty">
              <Segmented
                value={difficulty}
                onChange={setDifficulty}
                options={[
                  { value: 0.8, label: 'Easy' },
                  { value: 0.92, label: 'Medium' },
                  { value: 1, label: 'Hard' },
                ]}
              />
            </Row>
          </>
        )}
        {mode === 'timetrial' && <p className="note">Rolling start, unlimited laps. Personal bests are saved on this device.</p>}
        <div className="panel-actions">
          <MenuButton primary sfx="confirm" label={mode === 'quick' ? 'START RACE' : 'START TIME TRIAL'} onClick={start} />
        </div>
      </div>
    </div>
  );
}
