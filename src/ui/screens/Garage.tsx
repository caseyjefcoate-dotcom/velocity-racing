import { useEffect, useState } from 'react';
import { ScreenHeader, Segmented } from '../components';
import { liveryThumb } from '../../models/LiveryPainter';
import { getBrand } from '../../models/Brands';
import { LIVERIES } from '../../models/Liveries';
import { settingsStore } from '../../state/settings';
import { useStore } from '../../state/store';
import { UPGRADE_LABELS } from '../../modes/Career';
import { profileStore, buyCar, selectCar, buyLivery, buyUpgrade, UPGRADE_COST } from '../../state/profile';
import { CARS, getCar, carRatings } from '../../vehicle/CarCatalog';
import type { Game } from '../../engine/Game';
import type { Upgrades } from '../../vehicle/CarSpec';
import { playUi } from '../../audio/UiSounds';

type Tab = 'cars' | 'upgrades' | 'liveries';

const UPGRADE_EFFECT: Record<keyof Upgrades, string> = {
  engine: '+3.5% power per level',
  aero: '+5% downforce, +1% drag per level',
  brakes: '+6% brake force per level',
  grip: '+2.5% tyre grip per level',
};

function cr(n: number) {
  return `${n.toLocaleString()} cr`;
}

export function Garage({ game, onBack }: { game: Game; onBack: () => void }) {
  const settings = useStore(settingsStore);
  const profile = useStore(profileStore);
  const [tab, setTab] = useState<Tab>('cars');
  const [previewCar, setPreviewCar] = useState(profile.selectedCar);
  const [previewLivery, setPreviewLivery] = useState(settings.garageLivery);
  const [filter, setFilter] = useState<'all' | 'team' | 'sponsor'>('all');

  // live preview on the 3D showcase car
  useEffect(() => {
    game.preview(previewCar, previewLivery);
  }, [game, previewCar, previewLivery]);
  // back to the equipped car when leaving
  useEffect(() => () => game.showMenu(), [game]);

  const selected = getCar(profile.selectedCar);
  const ups = profile.upgrades[selected.id] ?? { engine: 0, aero: 0, brakes: 0, grip: 0 };

  return (
    <div className="screen garage-screen">
      <ScreenHeader title="GARAGE" sub={`${selected.make} ${selected.name}`} onBack={onBack} />
      <div className="garage-side">
        <div className="wallet">
          <small>Credits</small>
          <strong>{cr(profile.credits)}</strong>
        </div>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'cars', label: 'Cars' },
            { value: 'upgrades', label: 'Upgrades' },
            { value: 'liveries', label: 'Liveries' },
          ]}
        />

        {tab === 'cars' && (
          <div className="panel shop-list">
            {CARS.map((c) => {
              const owned = profile.ownedCars.includes(c.id);
              const isSel = profile.selectedCar === c.id;
              const r = carRatings(c);
              return (
                <div key={c.id} className={`shop-card ${previewCar === c.id ? 'previewing' : ''}`} onClick={() => setPreviewCar(c.id)}>
                  <div className="shop-head">
                    <div>
                      <small>{c.make} · {c.era}</small>
                      <strong>{c.name}</strong>
                    </div>
                    {isSel ? (
                      <span className="tag on">DRIVING</span>
                    ) : owned ? (
                      <button className="buy" onClick={(e) => { e.stopPropagation(); selectCar(c.id); setPreviewCar(c.id); }}>DRIVE</button>
                    ) : (
                      <button className="buy" data-sfx="custom" disabled={profile.credits < c.price} onClick={(e) => { e.stopPropagation(); playUi(buyCar(c.id) ? 'purchase' : 'error'); setPreviewCar(c.id); }}>
                        {cr(c.price)}
                      </button>
                    )}
                  </div>
                  <p className="note">{c.blurb}</p>
                  {c.credit && <p className="credit-line">Model: {c.credit}</p>}
                  <div className="ratings">
                    {(
                      [
                        ['Top speed', r.topSpeed],
                        ['Acceleration', r.acceleration],
                        ['Grip', r.grip],
                        ['Braking', r.braking],
                      ] as const
                    ).map(([label, v]) => (
                      <div key={label} className="rating">
                        <small>{label}</small>
                        <span><i style={{ width: `${v}%` }} /></span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'upgrades' && (
          <div className="panel">
            <div className="eyebrow">Upgrades for {selected.make} {selected.name}</div>
            <p className="note">Upgrades belong to each car. They apply in Quick Race, Time Trial and Career, and Online unless the host picks equal cars.</p>
            {(Object.keys(UPGRADE_LABELS) as (keyof Upgrades)[]).map((k) => {
              const lvl = ups[k];
              const cost = lvl < 3 ? UPGRADE_COST[lvl + 1] : null;
              return (
                <div className="upgrade" key={k}>
                  <div>
                    <strong>{UPGRADE_LABELS[k]}</strong>
                    <small>{UPGRADE_EFFECT[k]}</small>
                    <div className="pips">
                      {[1, 2, 3].map((n) => (
                        <span key={n} className={n <= lvl ? 'on' : ''} />
                      ))}
                    </div>
                  </div>
                  <button className="buy" data-sfx="custom" disabled={cost === null || profile.credits < cost} onClick={() => playUi(buyUpgrade(selected.id, k) ? 'purchase' : 'error')}>
                    {cost === null ? 'MAX' : `${(cost / 1000).toFixed(0)}k cr`}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'liveries' && (
          <div className="panel">
            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'team', label: 'Teams' },
                { value: 'sponsor', label: 'Sponsors' },
              ]}
            />
            <div className="shop-list liveries">
              {LIVERIES.filter((l) => filter === 'all' || l.kind === filter).map((l) => {
                const owned = profile.ownedLiveries.includes(l.id);
                const equipped = settings.garageLivery === l.id;
                return (
                  <div key={l.id} className={`livery-row ${previewLivery === l.id ? 'previewing' : ''}`} onClick={() => setPreviewLivery(l.id)}>
                    <img className="livery-thumb" src={liveryThumb(l)} alt="" />
                    <div className="livery-name">
                      <strong>{l.team}</strong>
                      <small>
                        #{l.number} · {getBrand(l.title).name} <span className="muted">· {getBrand(l.title).category}</span>
                      </small>
                    </div>
                    {equipped ? (
                      <span className="tag on">EQUIPPED</span>
                    ) : owned ? (
                      <button className="buy" onClick={(e) => { e.stopPropagation(); settingsStore.set({ garageLivery: l.id }); setPreviewLivery(l.id); }}>EQUIP</button>
                    ) : (
                      <button
                        className="buy"
                        data-sfx="custom"
                        disabled={profile.credits < l.price}
                        onClick={(e) => {
                          e.stopPropagation();
                          const ok = buyLivery(l.id);
                          playUi(ok ? 'purchase' : 'error');
                          if (ok) settingsStore.set({ garageLivery: l.id });
                          setPreviewLivery(l.id);
                        }}
                      >
                        {l.price === 0 ? 'FREE' : cr(l.price)}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <label className="field">
          <span>Driver name</span>
          <input value={settings.driverName} maxLength={20} onChange={(e) => settingsStore.set({ driverName: e.target.value || 'Player' })} />
        </label>
      </div>
    </div>
  );
}
