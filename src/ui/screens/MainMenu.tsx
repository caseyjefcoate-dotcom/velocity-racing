import type { Screen } from '../../App';
import { Logo, MenuButton } from '../components';
import { careerStore } from '../../modes/Career';
import { useStore } from '../../state/store';
import { recordsStore } from '../../state/settings';
import { profileStore } from '../../state/profile';
import { getCar } from '../../vehicle/CarCatalog';
import { formatLap } from '../../modes/RaceTypes';

export function MainMenu({ go }: { go: (s: Screen) => void }) {
  const career = useStore(careerStore);
  const records = useStore(recordsStore);
  const profile = useStore(profileStore);
  const car = getCar(profile.selectedCar);
  const best = records.bestLaps['kestrel-gp'];
  return (
    <div className="screen main-menu">
      <div className="main-left">
        <Logo />
        <p className="tagline">Formula racing. Built for the browser.</p>
        <p className="studio-line">A DriveAxis Studio game</p>
        <nav className="main-nav">
          <MenuButton primary label="PLAY" detail="Quick race · Time trial" onClick={() => go('play')} />
          <MenuButton
            label="CAREER"
            detail={career.active ? `Season ${career.season} · Round ${career.round + 1}` : 'Start your championship'}
            onClick={() => go('career')}
          />
          <MenuButton label="MULTIPLAYER" detail="Online lobbies" onClick={() => go('multiplayer')} />
          <MenuButton label="GARAGE" detail={`${profile.credits.toLocaleString()} cr · Cars, upgrades, liveries`} onClick={() => go('garage')} />
          <MenuButton label="SETTINGS" detail="Graphics · Controls · Audio" onClick={() => go('settings')} />
        </nav>
      </div>
      <div className="main-footer">
        <span>{car.make} {car.name} · {profile.credits.toLocaleString()} cr</span>
        <span>Personal best {formatLap(best)}</span>
        <button className="link credits-link" onClick={() => go('credits')}>Credits</button>
        <span>W/S throttle · brake &nbsp;·&nbsp; A/D steer &nbsp;·&nbsp; Space handbrake &nbsp;·&nbsp; R reset &nbsp;·&nbsp; B pit &nbsp;·&nbsp; C camera</span>
      </div>
    </div>
  );
}
