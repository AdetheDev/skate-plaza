import type { Texture } from 'three';

/** A phone or tablet: fingers are the main pointer. */
export const isTouch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/**
 * Phones close a tab that uses too much graphics memory, so there every image is
 * redrawn at no more than `max` pixels a side. Other devices keep the original.
 * Call it after setting flipY; the images have no alpha to lose.
 */
export function fit<T extends Texture>(t: T, max: number): T {
  if (!isTouch) return t;
  const i = t.image as HTMLImageElement, big = Math.max(i.width, i.height);
  if (big <= max) return t;
  const c = document.createElement('canvas'), k = max / big;
  c.width = Math.round(i.width * k); c.height = Math.round(i.height * k);
  const g = c.getContext('2d');
  if (!g) return t;
  g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height);
  t.image = c; t.needsUpdate = true;
  return t;
}

/** A tall screen would crop the sides, so open the lens. `f` is a vertical angle in degrees. */
export function tallFov(f: number, aspect: number, amount = 0.55): number {
  if (aspect >= 1.2) return f;
  return (Math.atan(Math.tan((f * Math.PI) / 360) * Math.pow(1.2 / aspect, amount)) * 360) / Math.PI;
}
