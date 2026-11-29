import { ScreenHeader } from '../components';
import { CARS } from '../../vehicle/CarCatalog';
import { BRANDS } from '../../models/Brands';
import { TRACKS } from '../../audio/Music';

export function Credits({ onBack }: { onBack: () => void }) {
  return (
    <div className="screen panel-screen">
      <ScreenHeader title="CREDITS" sub="VELOCITY" onBack={onBack} />
      <div className="panel credits-panel">
        <section>
          <div className="eyebrow">3D models</div>
          {CARS.filter((c) => c.credit).map((c) => (
            <p key={c.id}>
              <strong>{c.make} {c.name}</strong> — {c.credit}. Converted, optimised and repainted for VELOCITY (detail levels, livery panels).
            </p>
          ))}
          <p>
            Circuit props: "Start Light Gantry", "Chequered Flag", "Tyre Barrier" and "Race Track Kerb" by vinish.dev
            (vinish.dev/free-3d-models), licensed CC BY 4.0 (creativecommons.org/licenses/by/4.0).
          </p>
          <p>VELOCITY VF-26, circuits, scenery and buildings — original, built in code for this game.</p>
        </section>
        <section>
          <div className="eyebrow">Music &amp; sound</div>
          <p>
            Original music ({Object.values(TRACKS).map((t) => `"${t.title}"`).join(', ')}), engine, tyre and interface sounds are synthesised live
            in your browser. No recorded samples.
          </p>
        </section>
        <section>
          <div className="eyebrow">Software</div>
          <p>Three.js (MIT), React (MIT), Vite (MIT). Fonts: Barlow and Barlow Condensed by Jeremy Tribby (SIL Open Font License).</p>
        </section>
        <section>
          <div className="eyebrow">Brands</div>
          <p>
            Every team, sponsor and brand in VELOCITY is fictional ({BRANDS.length} brands: {BRANDS.map((b) => b.name).join(', ')}). Any resemblance to
            real companies is coincidental.
          </p>
        </section>
      </div>
    </div>
  );
}
