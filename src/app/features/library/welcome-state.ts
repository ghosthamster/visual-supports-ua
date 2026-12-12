export const WELCOME_DISMISSED_KEY = 'vs-ua-welcome-dismissed';

export function isWelcomeDismissed(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    return store?.getItem(WELCOME_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistWelcomeDismissed(storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem(WELCOME_DISMISSED_KEY, '1');
  } catch {
    // Ignore storage errors (e.g. private browsing or restricted storage).
  }
}

export function shouldShowWelcome(
  boards: readonly unknown[] | undefined,
  dismissed: boolean,
): boolean {
  return boards !== undefined && boards.length === 0 && !dismissed;
}
