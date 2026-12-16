// Graphics quality for the light rig and post stack. Low skips bloom, grading and vignette.
// The game save is never involved: this reads ?gfx= and the optional settings field, then the device.
import { getGraphicsQuality, type GraphicsQuality } from '../settings';

export type GfxQuality = GraphicsQuality;

function autoQuality(): GfxQuality {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return 'low';
  if ((nav.deviceMemory ?? 8) <= 3) return 'low';
  if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) return 'medium';
  return 'high';
}

let cached: GfxQuality | null = null;

/** Resolved once per page load. ?gfx=low|medium|high wins, then a saved preference, then the device. */
export function graphicsQuality(): GfxQuality {
  if (cached) return cached;
  const q = new URLSearchParams(location.search).get('gfx');
  cached = q === 'low' || q === 'medium' || q === 'high' ? q : getGraphicsQuality() ?? autoQuality();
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
