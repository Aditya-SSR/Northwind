# Northwind Aerospace

A cinematic landing page for **Northwind Aerospace**, a fictional propulsion company. The hero is one unbroken, scroll-driven 3D shot: the camera descends from orbit past a rocket, a fighter jet and an airliner, and into the clouds. On each vehicle the skin dissolves to reveal its engine (the NX-X1 "Aurora", the NX-F120 "Tempest" and the NX-900 turbofan), then the page continues into the rest of the site.

Built with Next.js 16 (App Router, Turbopack), three.js 0.185, GSAP + ScrollTrigger and Lenis.

> **Desktop only.** The descent is a heavy WebGL experience. Below 1024px or on coarse pointers `DesktopGate` shows a notice and nothing of it is mounted or downloaded. If WebGL fails to start, or the user prefers reduced motion, a static hero is shown instead.

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm run build && npm start
```


## Architecture (`src/lib/descent/`)

| File | Role |
| --- | --- |
| `acts.js` | Single source of truth for timing: the act table (`intro`, `earth`, `rocket`, `atmo`, `fighter`, `descent`, `airliner`, `finale`) as fractions of progress, altitude keyframes, pinned scroll length (14 viewport heights) and the pacing limits (`MIN_DURATION_SEC`, `MAX_SPEED`, `LEASH`). |
| `store.js` | Tiny shared store between the 3D director and the DOM overlays: raw `scroll`, smoothed `progress`, `ready`, download progress (`dlLoaded`, `dlTotal`, `dlDone`), `guided` / `mode`, `failed`. Overlays subscribe and write to refs or gsap instead of using React state, since `progress` changes every frame. |
| `director.js` | One scene, one camera. Displayed progress follows scroll with smoothing and a speed limiter, so a full descent always takes at least 95 s. The camera follows a Hermite spline baked from vehicle-relative offsets, and the director drives vehicles, sky, title cards and post. Vehicle length is 10 units; rocket at y = 0, fighter at y = -230, airliner at y = -380. |
| `sky*.js` | Environment, driven by the single number `p`. `sky.js` holds the colour/lighting script and PMREM environments; `sky-earth.js` is the NASA Blue Marble globe with night lights, a cloud shell and a Rayleigh/Mie atmosphere; `sky-clouds.js` is a raymarched volumetric cloud deck; `sky-stars.js`, `sky-glow.js` (re-entry veil) and `sky-noise.js`/`sky-glsl.js` support them. |
| `post.js` | The "cinematic lens": MSAA scene pass with depth of field, bloom, anamorphic streak, chromatic aberration, ACES output. |
| `titlecard.js` | Glass SDF title cards (Monument Extended) placed behind the vehicles. |
| `contrail.js` | Vapour contrail ribbon for the fighter. |
| `stubVehicle.js` | Placeholder vehicle the director falls back to if a vehicle module fails. |
| `assets.js` | Heavy-asset prefetcher (see below). |

DOM side: `components/descent/DescentExperience.jsx` pins the section and wires Lenis + ScrollTrigger to the store, `DescentHUD.jsx` renders the altitude bar and act captions, `DesktopGate.jsx` gates the whole thing, and `components/preloader.jsx` shows real download progress.

### Vehicles

Every vehicle module returns the same contract:

```js
{ root, engine, engineAnchor, length: 10, setReveal(0..1), setThrust(0..1),
  update(dt, t), dispose(), labels: [{ name, position, text }] }
```

Root-local space: nose +Z, +Y up, centred at the origin, length exactly 10.

- **Rocket** (`rocket.js`, `rocket-engine.js`, `rocket-plume.js`): NASA Saturn V hull, re-skinned and stripped of all livery, with panel seams and graphite/orange bands computed in-shader. The source F-1 engines are replaced by the procedural NX-X1 Aurora cluster (5 bells, turbopumps, manifold, gimbal actuators) and additive shader plumes.
- **Fighter** (`fighter.js`, `fighter-*.js`): fully procedural.
- **Airliner** (`airliner.js`, `airliner-engine.js`): CC0 regional jet, re-skinned (landing gear and original engine internals removed) with twin procedural NX-900 turbofans (instanced swept fan blades, compressor, glowing combustor, turbine, exhaust).

### Reveal shader

`reveal.js` exports `applyReveal(shell, { axis, range, root, ... })`. It patches every Standard/Physical material under `shell` so a region of the hull dissolves (noise mixed with a sweep along `axis`, within `range` in root-local space) with a glowing orange burn edge, and paints back faces as a dark inner hull so the hollow shell reads as a cut-away. It is applied only to the hull/cowling, never to the engine. `setProgress(p)` sets the amount and `update()` must run once per frame.

### Asset pipeline

Heavy assets live in `public/` with versioned names (`-v1`):

| Asset | Source | Shipped size |
| --- | --- | --- |
| `models/airliner-v1.glb` | CC0 regional jet | 1.18 MB (from 6.33 MB) |
| `models/rocket-v1.glb` | NASA Saturn V | 0.46 MB (from 0.93 MB) |
| `textures/earth-day-4k-v1.webp` | NASA Blue Marble (4096x2048) | 1.04 MB (from 1.46 MB) |
| `textures/earth-night-4k-v1.webp` | NASA night lights (4096x2048) | 0.50 MB (from 0.72 MB) |
| `fonts/MonumentExtended-Regular-v1.woff2` | Monument Extended | 21 KB |

**Prefetcher (`assets.js`).** `prefetchAssets()` is idempotent and never rejects. It streams every manifest entry with `fetch` + `response.body.getReader()` (4 in parallel), publishes `dlLoaded` / `dlTotal` / `dlDone` to the store as bytes arrive (the preloader shows "xx.x MB / yy.y MB"), keeps each file as a blob URL, and installs `THREE.DefaultLoadingManager.setURLModifier` so `GLTFLoader` and `TextureLoader` read the already-downloaded bytes instead of requesting them again. `assetUrl(path)` returns the blob URL when available (used for the title-card font). If a download fails, that asset is left to the normal network request. Every consumer must load through `DefaultLoadingManager` (any `new GLTFLoader()` / `TextureLoader()` does by default).

When you change an asset: bump its version suffix, update the path in the consumer, and update `MANIFEST` in `assets.js` (the `size` is only a fallback until the response's `Content-Length` arrives).

**Caching.** In production, `next.config.mjs` serves `/models`, `/textures`, `/fonts` and `/cards` with `Cache-Control: public, max-age=31536000, immutable`; that is why filenames are versioned.

**Re-running the compression** (originals are not stored in the repo; download them from the sources below):

```bash
npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
node scripts/optimize-models.mjs rocket-source.glb   public/models/rocket-v1.glb
node scripts/optimize-models.mjs airliner-source.glb public/models/airliner-v1.glb airliner
node scripts/optimize-textures.mjs earth-day-4k.jpg   public/textures/earth-day-4k-v1.webp
node scripts/optimize-textures.mjs earth-night-4k.jpg public/textures/earth-night-4k-v1.webp
```

Models: textures, animations and UVs are stripped (the app re-skins every material), the airliner's landing gear and original engine internals are removed, then everything goes through prune, dedup, meshopt reorder and lossless `EXT_meshopt_compression`. The GLBs therefore need `MeshoptDecoder` (`loader.setMeshoptDecoder(MeshoptDecoder)`, already done in `rocket.js` and `airliner.js`). Textures: 4:4:4 WebP at q90 (about 42 to 45 dB PSNR against the JPEG sources).

## Asset credits (no attribution required)

- Earth imagery: NASA Blue Marble / Black Marble (public domain).
- Rocket hull: NASA Saturn V 3D model (public domain).
- Airliner airframe: CC0 regional-jet model.
- All branding, liveries, flags and markings are removed from the shipped files; the engines, plumes, fighter and everything else are procedural.

All company, vehicle and performance names and numbers are fictional.
