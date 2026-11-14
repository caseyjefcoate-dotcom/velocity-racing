import { ScreenHeader, MenuButton } from '../components';
import { formatLap, type RaceResult } from '../../modes/RaceTypes';
import type { CareerAward } from '../../modes/Career';
import type { Reward } from '../../modes/Rewards';
import { POINTS } from '../../modes/Career';
import { getLivery } from '../../models/Liveries';
import { getLayout } from '../../track/TrackDefinition';

export function Results({ result, award, reward, onContinue, onRetry }: { result: RaceResult; award: CareerAward | null; reward: Reward | null; onContinue: () => void; onRetry: () => void }) {
  const me = result.rows.find((r) => r.isPlayer)!;
  const isTT = result.config.mode === 'timetrial';
  return (
    <div className="screen panel-screen wide">
      <ScreenHeader title={isTT ? 'SESSION COMPLETE' : `P${me.position}`} sub={`${getLayout(result.config.layoutId).short} · Results`} />
      <div className="panel">
        {reward && reward.credits > 0 && (
          <div className="award">
            {reward.lines.map(([label, cr]) => (
              <div key={label}><small>{label}</small><strong>+{cr.toLocaleString()} cr</strong></div>
            ))}
            <div><small>Total earned</small><strong className="earned">+{reward.credits.toLocaleString()} cr</strong></div>
          </div>
        )}
        {award && (
          <div className="award">
            <div><small>Points</small><strong>+{award.points}</strong></div>
            <div><small>Prize money</small><strong>+{award.credits.toLocaleString()} cr</strong></div>
            {award.seasonComplete && <div><small>Champion</small><strong>{award.champion}</strong></div>}
          </div>
        )}
        <table className="standings results">
          <thead>
            <tr>
              <th>POS</th>
              <th />
              <th>DRIVER</th>
              <th>TEAM</th>
              <th>TIME</th>
              <th>BEST LAP</th>
              {result.config.mode === 'career' && <th>PTS</th>}
            </tr>
          </thead>
          <tbody>
            {result.rows.map((r) => (
              <tr key={r.id} className={r.isPlayer ? 'me' : ''}>
                <td className="pos">{r.position}</td>
                <td><span className="team-dot" style={{ background: getLivery(r.liveryId).primary }} /></td>
                <td>{r.name}</td>
                <td className="muted">{getLivery(r.liveryId).team}</td>
                <td>{r.gapText}</td>
                <td className={result.fastestLapId === r.id ? 'fastest' : ''}>{formatLap(r.bestLap)}</td>
                {result.config.mode === 'career' && <td className="pts">{(POINTS[r.position - 1] ?? 0) + (result.fastestLapId === r.id && r.position <= 10 ? 1 : 0)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="panel-actions">
          <MenuButton primary label={result.config.mode === 'online' ? 'BACK TO LOBBY' : 'CONTINUE'} onClick={onContinue} />
          {(result.config.mode === 'quick' || result.config.mode === 'timetrial') && <MenuButton sfx="confirm" label="RACE AGAIN" onClick={onRetry} />}
        </div>
      </div>
    </div>
  );
}
