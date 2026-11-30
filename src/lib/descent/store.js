// Tiny shared store between the 3D director and the DOM overlays.
// `progress` changes every frame, so overlays should subscribe and write to
// refs / gsap instead of using React state for it.
const state = {
  scroll: 0, // 0..1 RAW scroll position inside the pinned descent (written by ScrollTrigger)
  progress: 0, // 0..1 SMOOTHED, rate-limited experience progress (written by the director). Everything animates from this.
  cinematic: true, // cinematic lens is permanently ON (kept as a field for compatibility)
  loadProgress: 0, // 0..1 asset loading
  ready: false, // all assets loaded, first frame rendered
  // download progress of the heavy assets (bytes), written by lib/descent/assets.js
  dlLoaded: 0,
  dlTotal: 0,
  dlDone: false,
  // scroll lock ("guided" pacing) is ON by default for the whole cinematic; the user can turn it off from the start sentence
  guided: true,
  // null until the user turns the scroll lock off ("free"); scrolling never changes it
  mode: null,
  // WebGL / scene failed to start: the page shows a static fallback instead of the pinned descent
  failed: false,
  // the 3D intro header (real extruded letters) could not be built: the HUD shows the flat DOM header instead
  intro3dFailed: false,
  // the opening UI (scroll-lock sentence + sound button) is on screen; the HUD raises it so both fade in together
  introUi: false,
};

const listeners = new Set();

export const descentStore = {
  get: () => state,
  set(patch) {
    Object.assign(state, patch);
    listeners.forEach((fn) => fn(state));
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
