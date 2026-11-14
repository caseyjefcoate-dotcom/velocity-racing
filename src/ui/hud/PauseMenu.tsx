import { MenuButton } from '../components';

export function PauseMenu(props: { online?: boolean; onResume: () => void; onRestart: () => void; onSettings: () => void; onQuit: () => void }) {
  return (
    <div className="pause">
      <div className="pause-inner">
        <div className="eyebrow">{props.online ? 'Online race · still running' : 'Paused'}</div>
        <MenuButton primary label="RESUME" onClick={props.onResume} />
        {!props.online && <MenuButton label="RESTART" onClick={props.onRestart} />}
        <MenuButton label="SETTINGS" onClick={props.onSettings} />
        <MenuButton label={props.online ? 'LEAVE ONLINE RACE' : 'QUIT TO MENU'} onClick={props.onQuit} />
      </div>
    </div>
  );
}
