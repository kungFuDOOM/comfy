// Graphics quality for the light rig and post stack. Low skips bloom, grading and vignette.
// The game save is never involved: ?gfx= is remembered on the optional settings field, then that
// field, then the device. The choice is fixed for the page; a settings change reloads to apply it.
import { getGraphicsQuality, setGraphicsQuality, type GraphicsQuality } from '../settings';

export type GfxQuality = GraphicsQuality;

function autoQuality(): GfxQuality {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return 'low';
  if ((nav.deviceMemory ?? 8) <= 3) return 'low';
  if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) return 'medium';
  return 'high';
}

let cached: GfxQuality | null = null;

/** Resolved once per page load. ?gfx=low|medium|high wins and is stored for the next visit, then a saved preference, then the device. */
export function graphicsQuality(): GfxQuality {
  if (cached) return cached;
  const q = new URLSearchParams(location.search).get('gfx');
  if (q === 'low' || q === 'medium' || q === 'high') {
    if (getGraphicsQuality() !== q) setGraphicsQuality(q);
    cached = q;
    return cached;
  }
  cached = getGraphicsQuality() ?? autoQuality();
  return cached;
}

export function shadowMapSize(q: GfxQuality): number {
  switch (q) {
    case 'low': return 1024;
    case 'medium': return 1024;
    case 'high': return 2048;
    default: {
      const neverQ: never = q;
      return neverQ;
    }
  }
}

export function msaaSamples(q: GfxQuality): number {
  switch (q) {
    case 'low': return 2;
    case 'medium': return 2;
    case 'high': return 4;
    default: {
      const neverQ: never = q;
      return neverQ;
    }
  }
}

/** 0 skips the vignette. Low skips the whole grade pass. */
export function vignetteStrength(q: GfxQuality): number {
  switch (q) {
    case 'low': return 0;
    case 'medium': return 0.16;
    case 'high': return 0.26;
    default: {
      const neverQ: never = q;
      return neverQ;
    }
  }
}
