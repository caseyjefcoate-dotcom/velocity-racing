import type { ReactNode } from 'react';

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className={`logo ${small ? 'logo-small' : ''}`}>
      <span className="logo-mark" />
      <span className="logo-text">VELOCITY</span>
    </div>
  );
}

export function ScreenHeader({ title, sub, onBack }: { title: string; sub?: string; onBack?: () => void }) {
  return (
    <header className="screen-header">
      {onBack && (
        <button className="back-btn" onClick={onBack} aria-label="Back">
          ‹ BACK
        </button>
      )}
      <div>
        {sub && <div className="eyebrow">{sub}</div>}
        <h1>{title}</h1>
      </div>
    </header>
  );
}

export function MenuButton(props: { label: string; detail?: string; onClick?: () => void; disabled?: boolean; primary?: boolean; sfx?: string }) {
  return (
    <button className={`menu-btn ${props.primary ? 'primary' : ''}`} onClick={props.onClick} disabled={props.disabled} data-sfx={props.sfx}>
      <span className="menu-btn-label">{props.label}</span>
      {props.detail && <span className="menu-btn-detail">{props.detail}</span>}
    </button>
  );
}

export function Segmented<T extends string | number>(props: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {props.options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === props.value}
          className={o.value === props.value ? 'active' : ''}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="row-label">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      <div className="row-control">{children}</div>
    </div>
  );
}

export function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`toggle ${value ? 'on' : ''}`} data-sfx="toggle" role="switch" aria-checked={value} onClick={() => onChange(!value)}>
      <span />
    </button>
  );
}

export function Slider(props: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <div className="slider">
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} />
      <span>{props.format ? props.format(props.value) : props.value}</span>
    </div>
  );
}

export function LiverySwatch({ primary, secondary, accent }: { primary: string; secondary: string; accent: string }) {
  return (
    <span className="swatch">
      <span style={{ background: primary }} />
      <span style={{ background: secondary }} />
      <span style={{ background: accent }} />
    </span>
  );
}
