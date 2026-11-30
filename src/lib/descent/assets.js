import * as THREE from "three";
import { descentStore } from "./store";

/**
 * Heavy-asset prefetcher.
 *
 * Streams every heavy asset once (fetch + ReadableStream) while reporting real
 * byte progress into descentStore { dlLoaded, dlTotal, dlDone }, keeps each
 * download as a blob URL, and installs a URL modifier on
 * THREE.DefaultLoadingManager so GLTFLoader / TextureLoader / ImageLoader read
 * the bytes that are already in memory instead of hitting the network again.
 *
 * - idempotent: every call returns the same promise
 * - never rejects: an asset that fails to download is simply left to the loader
 *   (normal network request) and counted as finished
 *
 * Filenames are versioned (-v1); bump the suffix when an asset changes so the
 * long-lived immutable cache headers in next.config.mjs stay correct.
 */

/**
 * `size` = fallback byte size (the real file size) used until the response
 * headers give a Content-Length. `keep: false` = DOM-only asset (<img> / CSS):
 * downloaded to warm the HTTP cache but not held as a blob.
 */
// Card images for the page below the descent (DOM <img>, so only warmed into the HTTP cache).
// Add one { url: "/cards/<name>-v1.webp", size: <bytes>, keep: false } per file once public/cards exists.
const CARD_IMAGES = [
  { url: "/cards/01-aurora.webp", size: 179766, keep: false },
  { url: "/cards/02-tempest.webp", size: 61712, keep: false },
  { url: "/cards/03-nx900.webp", size: 92458, keep: false },
  { url: "/cards/04-support.webp", size: 52978, keep: false },
  { url: "/cards/05-future.webp", size: 90434, keep: false },
];

const MANIFEST = [
  { url: "/models/airliner-v1.glb", size: 1175804 },
  { url: "/textures/earth-day-4k-v1.webp", size: 1036938 },
  { url: "/textures/earth-night-4k-v1.webp", size: 501264 },
  { url: "/models/rocket-v1.glb", size: 457296 },
  { url: "/fonts/MonumentExtended-Regular-v1.woff2", size: 21140 },
  { url: "/fonts/monument-extended.typeface-v1.json", size: 8613 },
  ...CARD_IMAGES,
];

const CONCURRENCY = 4;

const blobMap = new Map(); // normalised url -> blob: url
let promise = null;

/** Normalise absolute / relative / same-origin urls to one key. */
function normalize(url) {
  if (typeof url !== "string" || url.startsWith("blob:") || url.startsWith("data:")) return url;
  try {
    const u = new URL(url, window.location.href);
    return u.origin === window.location.origin ? u.pathname + u.search : u.href;
  } catch {
    return url;
  }
}

/** Blob URL of an already-downloaded asset, else the plain path. */
export function assetUrl(path) {
  if (typeof window === "undefined") return path;
  return blobMap.get(normalize(path)) ?? path;
}

async function download(entry, onBytes, onTotal) {
  let received = 0;
  try {
    const res = await fetch(entry.url);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    // Content-Length is the wire size; with Content-Encoding the stream is decoded,
    // so only trust it for identity-encoded responses.
    const len = Number(res.headers.get("content-length"));
    if (len > 0 && !res.headers.get("content-encoding")) onTotal(len);
    const reader = res.body.getReader();
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      onBytes(received);
    }
    if (entry.keep !== false) {
      const blob = new Blob(chunks, { type: res.headers.get("content-type") || undefined });
      blobMap.set(normalize(entry.url), URL.createObjectURL(blob));
    }
    onTotal(received); // settle on the true decoded size
    onBytes(received);
  } catch {
    // leave it to the loaders: count it as done so the bar can finish
    onTotal(Math.max(received, entry.size));
    onBytes(Math.max(received, entry.size));
  }
}

export function prefetchAssets() {
  if (promise) return promise;
  if (typeof window === "undefined") return Promise.resolve();

  promise = (async () => {
    try {
      THREE.DefaultLoadingManager.setURLModifier((url) => blobMap.get(normalize(url)) ?? url);

      const total = MANIFEST.map((m) => m.size);
      const loaded = MANIFEST.map(() => 0);
      const publish = (done = false) => {
        descentStore.set({
          dlTotal: total.reduce((a, b) => a + b, 0),
          dlLoaded: Math.min(
            loaded.reduce((a, b) => a + b, 0),
            total.reduce((a, b) => a + b, 0)
          ),
          dlDone: done,
        });
      };
      publish();

      let next = 0;
      const worker = async () => {
        while (next < MANIFEST.length) {
          const i = next++;
          await download(
            MANIFEST[i],
            (n) => {
              loaded[i] = n;
              if (n > total[i]) total[i] = n;
              publish();
            },
            (t) => {
              total[i] = t;
              publish();
            }
          );
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, MANIFEST.length) }, worker));
      publish(true);
    } catch {
      descentStore.set({ dlDone: true });
    }
  })();
  return promise;
}
