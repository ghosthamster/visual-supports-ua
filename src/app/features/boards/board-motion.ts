/**
 * Checks whether the user prefers reduced motion via the browser media query.
 * Safe in SSR and test environments where `matchMedia` may be absent.
 */
export function prefersReducedMotion(doc?: Document | null): boolean {
  const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  if (!win || typeof win.matchMedia !== 'function') {
    return false;
  }
  return win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
