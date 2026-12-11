// jsdom does not yet implement the native dialog methods.
export function setupDialogs(root: HTMLElement) {
  root.querySelectorAll('dialog').forEach((dialog) => {
    dialog.showModal = () => {
      dialog.open = true;
    };
    dialog.close = () => {
      dialog.open = false;
      dialog.dispatchEvent(new Event('close'));
    };
  });
}

export function button(root: HTMLElement, name: string) {
  const match = Array.from(root.querySelectorAll('button')).find(
    (b) => b.textContent.trim() === name && !b.closest('dialog:not([open])'),
  );
  if (!match) throw new Error('Missing button ' + name);
  return match;
}

export function enter(root: HTMLElement, selector: string, value: string) {
  const control = root.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
  control.value = value;
  control.dispatchEvent(
    new Event(control.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
  );
}
