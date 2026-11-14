# VELOCITY

Browser Formula racing game — React + TypeScript + Vite + Three.js (WebGL), with online lobbies on Cloudflare Workers.

```
npm install
npm --prefix server install
npm run server:dev   # multiplayer server on http://127.0.0.1:8787 (wrangler dev, runs locally)
npm run dev          # game on http://localhost:5173
npm run build        # regenerates the car GLB, type-checks, outputs dist/
npm run server:test  # end-to-end lobby checks against the running server
```

## Handling

- **Arcade** (default): very high grip and downforce, so most of the lap is flat out (~73% full throttle for the AI on Kestrel Valley vs ~46% in Sim-lite).
- **Braking assist** (default on): lifts and brakes for the few slow corners. Hold throttle and steer.
- **Slipstream**: running within ~40 m behind another car cuts drag by up to 35%.
- **Sim-lite**: the original lower-grip tune where braking points matter.

## Circuits

All original, defined in `src/track/TrackDefinition.ts` (control points; point 0 is the start line on a long straight so the pit lane fits). Each has a landscape theme (`src/track/Themes.ts`) that sets the ground, flora, hills, haze and water.

| Circuit | Theme | Length | Character |
| --- | --- | --- | --- |
| Kestrel Valley GP / Reverse | Parkland | 4.8 km | Two hairpins, chicane, esses |
| Sandhaven / Reverse | Desert (sand, cacti, rocks, mesas) | 5.0 km | Stop-and-go, twisty infield |
| Alpenring | Alpine (pines, snowy peaks) | 4.5 km | Fast sweepers, mostly flat out |
| Port Marena | Coastal (marina, sea, palms, yachts) | 4.15 km | Switchback hairpin, fast seafront |

When adding a circuit, check that no two sections are close enough for their barriers to overlap, that ~500 m before and ~250 m after the line is straight (pit lane), and that the AI laps it cleanly.
## Tyres and pit stops

- **Compounds**: Soft (+4% grip, wears 1.7× faster), Medium, Hard (−4% grip, 0.6× wear). Worn tyres lose up to 22% grip. Tyre wear can be Off / Normal / High per race (and per online lobby).
- **Pit lane** alongside the main straight (`PIT` in `src/track/Track.ts`): entry after the final corner, a pit wall alongside the garages, exit before Turn 1, 80 km/h limit, 24 painted garage boxes.
- **Pitting**: press **B** ("box this lap") or steer into the pit entry. An autopilot drives the lane at the limiter, stops in your box, fits the tyres chosen with **T**, and rejoins. A stop costs about 25 s.
- **AI strategy**: AI cars box when their tyres pass ~55–67% wear and more than one lap remains, picking hard/medium/soft by laps left.

## Cars, credits and the Garage

- **Credits** are earned in every mode: Quick Race and Online pay by finishing position, field size and difficulty; Time Trial pays per lap plus a personal-best bonus; Career pays prize money per round and a title bonus. New players start with 50,000 cr.
- **Cars** (`src/vehicle/CarCatalog.ts`): VELOCITY VF-26 (free starter) and the Aurion AR-22 (75,000 cr; more power, grip and downforce). Quick Race is one-make (the AI drives your car); Career AI drives the VF-26.
- **Upgrades** (power unit, aero, brakes, tyres) are bought per car, 3 levels each.
- **Liveries** (`src/models/Liveries.ts`): 12 team liveries + 14 sponsor editions. Each has a painted pattern (arrow, fade, split, stripes, flash, halftone, shards, band, pinstripe), a title sponsor, two minor sponsors and a race number.
- **Brands** (`src/models/Brands.ts`, art in `BrandArt.ts`): 15 fictional brands with procedural logos (icon + wordmark). Used on cars and every trackside board.
- **How liveries are painted**: livery panels on every car use side-projected UVs (u = nose → tail, v = ground → top), so `LiveryPainter.ts` draws one side-view pattern that fits any car. Logos and numbers are separate decal planes at each car's `decals` anchors, so text reads correctly on both sides.

### Adding a car

Prepared ("rigged") cars are GLBs with LOD roots, each holding `body` + `wheel_FL/FR/RL/RR` and materials named `livery_primary`, `livery_secondary`, `livery_accent`, `halo`, `tyre`, `tyre_band`, `rim`, `carbon`… `tools/build-f22-glb.mjs` shows the conversion of a downloaded model: it maps parts to livery roles, normalises size and orientation, writes side-projected UVs and builds three LODs with three.js's SimplifyModifier. Arbitrary GLBs can also be normalised at load time (`kind: 'glb'` in the catalogue).

### Third-party assets

- `public/models/cars/f22.glb` is derived from **"F1 2022 (free)" by 3dblenderlol** (Sketchfab), licensed **CC-BY-4.0**. Attribution is shown in the Garage and on the Credits screen; keep it there.
- Everything else (VF-26, circuit, scenery, music, sounds, logos) is original and generated in code.

## Music and sound

- `src/audio/AudioCore.ts`: one AudioContext with music / UI / race buses, a limiter and a shared reverb.
- `src/audio/Music.ts`: a live step sequencer playing two original tracks: "Kestrel Nights" (menus, 96 BPM) and "Full Throttle" (races, 128 BPM), each with intro / groove / breakdown / drop sections. Crossfades between screens.
- `src/audio/UiSounds.ts`: hover, click, back, toggle, slider tick, start-race "engage", purchase chime, error buzz, lap / personal-best chimes, victory fanfare and pit radio beeps.
- Settings → Audio: master, music, interface sounds, engine volume, and music during races on/off.
## Online play

The server (`server/`) is a Cloudflare Worker with two Durable Objects:

- `Lobby`: one per 5-character join code. Holds players and settings and relays car poses (15 Hz). Only the host changes settings or starts the race. Clients can only move their own car (the host also moves the AI). Max 8 humans, 12 cars.
- `Directory`: the public lobby list.

Each browser simulates its own car; remote cars are interpolated. AI cars run in the host's browser. If the host leaves mid-race, its AI cars retire and the next player becomes host.

The same lobby rules (`server/src/LobbyCore.ts`) also run as a plain **Node.js server** (`server/src/node.ts`) for AWS or any VPS. See [docs/DEPLOY-AWS.md](docs/DEPLOY-AWS.md) (Elastic Beanstalk + CloudFront, console only). `npm --prefix server run package:aws` builds the upload zip.

### Deploying on Cloudflare

1. `cd server && npx wrangler login` (your Cloudflare account), then `npx wrangler deploy`. Note the `https://velocity-server.<you>.workers.dev` URL.
2. Build the game with that URL: copy `.env.example` to `.env.production`, set `VITE_MP_URL`, and run `npm run build`.
3. Upload `dist/` to Cloudflare Pages (e.g. the `slipstream-racing` project).

Players can also point the game at another server in Settings → Camera & Controls → Multiplayer server.

## Layout

| Folder | What lives there |
| --- | --- |
| `tools/` | `build-car-glb.mjs` authors the original VF-26 car (two LODs) and writes `public/models/vf26.glb` |
| `shared/` | Network protocol types shared by client and server |
| `server/` | Cloudflare Worker + Durable Objects (lobbies, directory), smoke test |
| `src/engine/` | `Game` orchestrator, render pipeline + dynamic resolution, device detection, input, perf monitor |
| `src/graphics/` | Graphics presets (LOW–ULTRA), environment (sky, sun, fog, IBL), procedural textures |
| `src/vehicle/` | Car spec, Arcade / Sim-lite handling, physics (slip-angle tyres, downforce, gearbox, assists, draft) |
| `src/models/` | GLB loading, shared geometry, livery materials, LOD, wheel/suspension animation |
| `src/track/` | Circuit layouts, track data (racing line, speed profiles, run-off), surface + scenery builders |
| `src/camera/` | Chase / T-cam / cockpit cameras |
| `src/audio/` | Synthesised engine, tyre and wind audio (Web Audio) |
| `src/modes/` | Race session (timing, slipstream, braking assist, remote cars), AI drivers, career save |
| `src/net/` | WebSocket lobby client |
| `src/ui/` | Menus, lobby browser/room, garage, settings, HUD |

## Controls

W/↑ throttle · S/↓ brake (hold at standstill to reverse) · A/D/←/→ steer · Space handbrake · R reset · C camera · Esc pause/menu. Gamepads work too.

## Known limits

- No server-side physics validation: a modified client could report a fake position or lap time. Fine for friends; needs server checks before public competitive play.
- Online races can't be paused; the menu blocks your input while the race continues.
- Drivable pit lane / pit stops are not built (the pit lane is scenery).
