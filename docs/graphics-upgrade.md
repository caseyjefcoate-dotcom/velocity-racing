# Graphics upgrade (Nov 2026)

## What changed

**Cars**
- VF-26 rebuilt: 10-spoke rims, rim lips, brake discs that glow under heavy braking (High/Ultra), calipers and duct drums that steer with the wheels. Sidewall lettering uses a fictional "VELOCITY RACE" brand.
- New aero parts: 4-element front wing, nose pillars, bargeboards, sidepod louvres, DRS pod, swan neck, endplate louvres, halo fairing and T-cam.
- Cockpit detail: steering wheel with display, driver shoulders and HANS collar.
- Materials: procedural carbon twill (no UVs needed), clear-coat paint, rubber tyres, gunmetal rims and mirror glass. Liveries render at 2x on High/Ultra.
- The Aurion gets the same material upgrades. Its geometry is the CC-BY model and is unchanged.

**Lighting and weather**
- Procedural sky dome with fbm clouds.
- Weather presets: Sunny, Cloudy, Overcast, Rain, each combined with Day or Sunset. Each preset drives the sun, ambient light, image-based lighting, haze, exposure and shadow strength.
- Exponential haze tinted per circuit.
- IBL is rebuilt from the same sky, so car paint reflects the clouds.
- Rain: GPU rain streaks, wet asphalt with puddles (world-space mask), and planar reflections on High (35% resolution) and Ultra (60%). Spray behind cars on High/Ultra.
- Post-processing: GTAO ambient occlusion on Ultra; subtle bloom; a colour grade with vignette on High/Ultra. Contact-shadow blob under every car on all presets.
- Weather is cosmetic only: grip and physics are unchanged. Weather is selectable in Play, in Career rounds and in online lobbies (optional `weather` field in the protocol).

**Circuits**
- Rolling terrain beyond the barriers (Medium and above), plus smooth distant hills on High and Ultra.
- Vegetation rebuilt with baked AO vertex colours, cell-chunked instancing and LOD: layered conifers, clustered broadleaf trees, palms, cacti, rocks, undergrowth and grass tufts.
- New textures: varied grass, worn tarmac run-off, shaded gravel, ribbed kerbs and weathered concrete barriers.
- Instanced 3D spectators in the grandstands (High/Ultra, culled beyond 200 m).
- Pit building: lit garages, fins and a control tower.
- Trackside furniture: 300/200/100 m braking boards, marshal posts, TV camera towers.
- Per-theme villages: farmhouses, desert blocks, chalets, coastal villas. Animated sea on the coast.

## Performance

Benchmarked with `__game.benchmark(layout)` in a dev build (Radeon RX 9070 XT, 1286x905 canvas). GPU time is measured with timer queries and averaged over 20 views of an AI lap.

| Kestrel GP | GPU ms before → after | Draw calls | Triangles | World build |
|---|---|---|---|---|
| Low | 0.07 → 0.07 | 224 → 251 | 47k → 64k | 68 → 79 ms |
| Medium | 0.24 → 0.27 | 331 → 397 | 249k → 332k | 121 → 159 ms |
| High | 0.64 → 0.76 | 369 → 463 | 437k → 720k | 177 → 310 ms |
| Ultra | 0.82 → 1.68 | 376 → 937 | 468k → 1.76M | 345 → 621 ms |

Most of Ultra's extra draw calls come from GTAO, which renders the scene again for normals. Low and Medium stay close to the old cost. All existing presets remain (Auto, Low, Medium, High, Ultra), and dynamic resolution is unchanged. Choosing a preset above the device recommendation shows an advisory warning only; the choice is always applied.

## Round 2 (Nov 28) — not yet deployed

- **Cinematic pass (High/Ultra):**
  - Speed blur and lens fringing toward the screen edges.
  - Lens-flare ghosts when the sun is visible and unobstructed.
  - Sun shafts (Ultra only).
  - Film grain and the colour grade.
- **Surface detail (High/Ultra):** procedural normal maps on asphalt, kerbs and grass/sand.
- **Wind (Medium+):** trees and grass tufts sway in the wind.
- **Skid marks (Medium+):** laid when a car slides or locks up.
- **Rain lights:** rear rain lights flash in the rain.
- **Chromebook-only re-tune (Low/Medium), applied only on ChromeOS:**
  - Hardware MSAA is off; the freed budget pays for higher resolution (Low 0.6 → 0.7, Medium 0.8 → 0.85).
  - Low gets 512 px textures with 4x anisotropy.
  - Your car casts a real shadow through a one-draw proxy; scenery casts none.
  - Measured with `benchmark(layout, presets, views, true)` (MSAA cannot be emulated). Low stays at 238 draw calls (was 236) and gains a car shadow. Medium drops 380 → 295 draw calls and 324k → 163k triangles at a higher resolution.
- **Economy:** the Aurion AR-22 now costs 375,000 cr (was 75,000). Race pay is unchanged.

## Mobile version (Nov 28) — not yet deployed

- Touch controls appear automatically on phones and tablets; Settings → Camera & Controls lets you set them Auto, On or Off.
  - Controls: steering arrows, BRAKE and GAS pedals, and mini buttons for pause, camera, pit, reset and full screen.
  - Multi-touch, with pointer capture and haptic ticks.
- Tilt steering (optional): ±28° of roll is full lock, with a dead zone; tap the bar to re-centre. On iPhone/iPad it asks for motion permission from a tap, and the arrow buttons work until it is allowed.
- Auto accelerate (optional): the car drives itself forward; you only steer and brake.
- Landscape: a rotate prompt appears in portrait; full screen and a landscape lock where the browser allows it; the HUD is rearranged to keep thumbs clear; menus are phone-sized.
- Graphics: phones and tablets get their own re-tune — no MSAA, pixel ratio capped, car-only shadow proxy, lighter scenery on Medium; High and Ultra are capped at 1.5x pixel ratio.

## Round 3: "DV LIBRA" look (Nov 29), not yet deployed

- **Tone mapping:** AgX filmic curve (replaces ACES). Highlights roll off naturally, colour stays natural and grass doesn't go neon. Exposure is re-balanced per lighting profile.
- **Times of day:** Day, Golden hour (new), Sunset, Evening (new: deep-blue dusk, afterglow, circuit floodlights on plus an overhead fill light).
  - The online lobby protocol accepts the new values. The live server must be redeployed before it stops clamping them to Day.
- **Clouds:**
  - Cumulus are domain-warped and self-shadowed: a light march toward the sun gives dark bases, lit tops and silver edges.
  - Thin cirrus streaks on clear and cloudy days.
  - Overcast is a textured, billowing deck instead of a flat grey sheet.
  - Low uses a cheap one-pass version.
- **Live car reflections (High/Ultra):** a reflection probe follows your car and re-renders the track, stands, pit building, terrain and sky one cube face at a time (High: 128 px, one face every other frame; Ultra: 192 px, one face per frame). It is pre-filtered (PMREM) so glossy and rough parts both blur correctly. Trees, crowds, cars and other instanced detail are skipped. Shaders are pre-compiled while loading.
  - Measured on Kestrel: probe faces draw 115 objects. It adds about 0.5 ms CPU on High and about 1 ms on Ultra, with no hitches (worst GPU frame on Ultra 2.9 ms).
- **Venue:** floodlight towers around the lap (lamps glow at Evening); a paddock behind the pits with team transporters and motorhomes in team colours, plus hospitality units.
- **Post:** optional depth of field (menus/garage only) and optional motion blur (speed blur), each with a Settings toggle. The colour grade gets slightly more contrast to suit AgX.
- **Auto quality:** on AUTO, if the 90th-percentile frame time stays above 25 ms (under 40 fps) with dynamic resolution already at its floor, the game drops one preset, saves it for next time and shows a notice. Manual presets are never changed.
- **UI:** broadcast design pass:
  - frosted-glass menu panels with fine edge highlights
  - accent-bar menu buttons
  - glass HUD panels (no blur, to keep it cheap on Chromebooks)
  - a "LAP ORDER" timing tower
  - animated toasts
  - a richer loading screen with tips

| Kestrel GP (1024x768 test canvas) | GPU ms avg / worst | CPU ms | Draw calls | Triangles |
|---|---|---|---|---|
| Low | 0.06 / 0.36 | 0.58 | 262 | 62k |
| Medium | 0.12 / 0.25 | 0.85 | 413 | 329k |
| High | 0.41 / 0.98 | 1.66 | 480 | 716k |
| Ultra | 1.11 / 2.86 | 3.23 | 972 | 1.75M |

## Your model pack (Nov 29) — not yet deployed

- **Two new cars** (Garage):
  - **Vireo FR-7**, 250,000 cr, from "Formula Racer" by vinish.dev (CC BY 4.0).
  - **Orrin OR-1**, 500,000 cr, from "Formula Car V1" by tevy.dev (CC0).
  - Paint takes your livery colours; wheels spin and steer.
  - Distant cars use a one-draw merged version with simple wheels.
  - The OR-1 file is meshopt-compressed with KTX2 textures: the game now ships a meshopt decoder and the Basis transcoder (`public/libs/basis`).
- **Circuit props** (vinish.dev, CC BY 4.0, credited on the Credits screen):
  - **Start Light Gantry:** replaces the built-in gantry, scaled to the track width; its 5 lamps run the start sequence.
  - **Chequered Flag:** on the gantry posts and on the barriers at the finish line.
  - **Race Track Kerb:** outer flat kerbs on tight corners (High/Ultra), instanced per 200 m.
  - **Tyre Barrier:** belted tyre blocks along the gravel traps on Ultra, instanced per 200 m chunk; cheap cylinders beyond 110 m and on other presets (each block is ~9.5k triangles).
  - If any prop fails to load, the built-in version is used.
- **Full 8-car grid on Chromebook Low (desktop GPU timing):**

| Car | GPU time | Draw calls | Triangles |
|---|---|---|---|
| VF-26 | 0.11 ms | 604 | 147k |
| Vireo | 0.17 ms | 340 | 292k |
| Orrin | 0.22 ms | 385 | 386k |

  The VF-26 remains the lightest car for weak devices.
