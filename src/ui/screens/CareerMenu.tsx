import { useState } from 'react';
import { WEATHER_OPTIONS } from '../../graphics/Weather';
import { ScreenHeader, MenuButton, LiverySwatch } from '../components';
import { CALENDAR, careerStore, resetCareer, standings, startCareer } from '../../modes/Career';
import { useStore } from '../../state/store';
import { TEAM_LIVERIES, getLivery } from '../../models/Liveries';
import { profileStore, carUpgrades } from '../../state/profile';
import { getLayout } from '../../track/TrackDefinition';
import type { RaceConfig } from '../../modes/RaceTypes';
import { settingsStore } from '../../state/settings';

export function CareerMenu({ onBack, onStart, onGarage }: { onBack: () => void; onStart: (c: RaceConfig) => void; onGarage: () => void }) {
  const career = useStore(careerStore);
  const profile = useStore(profileStore);
  const [name, setName] = useState('');
  const [team, setTeam] = useState('velocity');
  const [confirmReset, setConfirmReset] = useState(false);

  if (!career.active) {
    return (
      <div className="screen panel-screen">
        <ScreenHeader title="NEW CAREER" sub="Career" onBack={onBack} />
        <div className="panel">
          <label className="field">
            <span>Driver name</span>
            <input value={name} maxLength={20} placeholder="Your name" onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="field">
            <span>Choose your team</span>
            <div className="team-grid">
              {TEAM_LIVERIES.map((l) => (
                <button key={l.id} className={`team-card ${team === l.id ? 'active' : ''}`} onClick={() => setTeam(l.id)}>
                  <LiverySwatch primary={l.primary} secondary={l.secondary} accent={l.accent} />
                  <span>{l.team}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="note">
            {CALENDAR.length} rounds per season against 11 rivals. Earn points and prize money, then spend it on upgrades in the Garage.
          </p>
          <div className="panel-actions">
            <MenuButton primary label="START CAREER" onClick={() => startCareer(name, team)} />
          </div>
        </div>
      </div>
    );
  }

  const round = CALENDAR[career.round];
  const table = standings(career);
  const team0 = getLivery(career.teamId);
  const begin = () =>
    onStart({
      mode: 'career',
      layoutId: round.layoutId,
      timeOfDay: round.timeOfDay,
      weather: round.weather ?? 'clear',
      laps: round.laps,
      playerName: career.driverName,
      playerLivery: career.teamId,
      upgrades: carUpgrades(profile.selectedCar),
      playerCar: profile.selectedCar,
      aiCar: 'vf26',
      tyreWear: 'normal',
      startCompound: 'medium',
      rivals: career.rivals,
      difficulty: 0.9 + Math.min(0.1, career.season * 0.02),
      careerRound: career.round,
      handling: settingsStore.get().handling,
    });

  return (
    <div className="screen panel-screen wide">
      <ScreenHeader title={`SEASON ${career.season}`} sub={`${career.driverName} · ${team0.team}`} onBack={onBack} />
      <div className="career-grid">
        <div className="panel">
          <div className="eyebrow">Next event · Round {career.round + 1} of {CALENDAR.length}</div>
          <h2 className="event-title">{round.name}</h2>
          <div className="event-meta">
            <span>{getLayout(round.layoutId).short}</span>
            <span>{round.timeOfDay === 'day' ? 'Day' : 'Sunset'}</span>
            <span>{WEATHER_OPTIONS.find((w) => w.value === (round.weather ?? 'clear'))?.label}</span>
            <span>{round.laps} laps</span>
          </div>
          <div className="stat-row">
            <div><small>Credits</small><strong>{profile.credits.toLocaleString()} cr</strong></div>
            <div><small>Titles</small><strong>{career.titles}</strong></div>
            <div><small>Races</small><strong>{career.history.length}</strong></div>
          </div>
          {career.lastSeasonChampion && <p className="note">Last season champion: {career.lastSeasonChampion}</p>}
          <div className="panel-actions">
            <MenuButton primary sfx="confirm" label="RACE" detail={round.name} onClick={begin} />
            <MenuButton label="GARAGE" detail="Upgrade your car" onClick={onGarage} />
          </div>
          <div className="calendar">
            {CALENDAR.map((r, i) => (
              <div key={i} className={`cal-item ${i < career.round ? 'done' : i === career.round ? 'current' : ''}`}>
                <span>R{i + 1}</span>
                <span>{r.name}</span>
                <span>{r.laps}L</span>
              </div>
            ))}
          </div>
          <div className="danger-zone">
            {confirmReset ? (
              <>
                <span>Delete this career save?</span>
                <button className="link danger" onClick={() => { resetCareer(); setConfirmReset(false); }}>Yes, delete</button>
                <button className="link" onClick={() => setConfirmReset(false)}>Cancel</button>
              </>
            ) : (
              <button className="link" onClick={() => setConfirmReset(true)}>Reset career</button>
            )}
          </div>
        </div>
        <div className="panel">
          <div className="eyebrow">Drivers' championship</div>
          <table className="standings">
            <tbody>
              {table.map((r, i) => (
                <tr key={r.id} className={r.isPlayer ? 'me' : ''}>
                  <td className="pos">{i + 1}</td>
                  <td><span className="team-dot" style={{ background: getLivery(r.liveryId).primary }} /></td>
                  <td>{r.name}</td>
                  <td className="muted">{getLivery(r.liveryId).team}</td>
                  <td className="pts">{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
