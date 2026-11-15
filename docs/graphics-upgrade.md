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
