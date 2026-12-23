/**
 * True in Safari before 18.2 (and other browsers on such an iPhone or iPad, which are Safari
 * inside). It ignores the paper size and margins a page asks for with `@page`.
 *
 * A page cannot test for `@page` itself, and the installed app does not name its version. But
 * these properties came with that same Safari 18.2, so a WebKit without any of them is older.
 */
export function ignoresPageSize(win: Window | null | undefined): boolean {
  const css = (win as (Window & { CSS?: typeof CSS }) | null | undefined)?.CSS;
  if (!win?.navigator.vendor?.startsWith('Apple') || !css?.supports) return false;
  return !(
    css.supports('scrollbar-gutter', 'stable') ||
    css.supports('ruby-align', 'center') ||
    css.supports('text-box-trim', 'trim-both')
  );
}
