/**
 * Safari does not give focus to a button or a link that is clicked or tapped; every other browser
 * does. A dialog opened that way then has nowhere to return the focus to when it closes, and a
 * keyboard or screen-reader user starts again from the top of the page. This gives the clicked
 * control the focus before its own click handlers run, so no dialog needs code of its own.
 *
 * Where the browser moved the focus itself, or the page refused it (`preventDefault` on
 * `mousedown`), nothing happens.
 */
export function focusClickedControls(doc: Document): void {
  let press: { event: MouseEvent; control: HTMLElement; before: Element | null } | undefined;

  doc.addEventListener(
    'mousedown',
    (event) => {
      const control =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>('button, summary, a[href]')
          : null;
      press =
        control && event.button === 0 ? { event, control, before: doc.activeElement } : undefined;
    },
    true,
  );

  doc.addEventListener(
    'click',
    ({ target }) => {
      if (!press) return;
      const { event, control, before } = press;
      press = undefined;
      if (event.defaultPrevented || !(target instanceof Node) || !control.contains(target)) return;
      const active = doc.activeElement;
      // On a Mac the press takes the focus away; on an iPad it stays where it was.
      const untouched =
        !active || active === doc.body || active === before || active.localName === 'dialog';
      if (untouched && active !== control) control.focus({ preventScroll: true });
    },
    true,
  );
}
