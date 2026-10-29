type TelegramWebApp = {
  initData: string;
  version?: string;
  ready?: () => void;
  expand?: () => void;
  disableVerticalSwipes?: () => void;
  viewportHeight?: number;
  viewportStableHeight?: number;
  isVersionAtLeast?: (version: string) => boolean;
  onEvent?: (eventType: 'viewportChanged', handler: () => void) => void;
  offEvent?: (eventType: 'viewportChanged', handler: () => void) => void;
};

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

function isVersionAtLeast(version: string | undefined, required: string) {
  if (!version) return false;
  const currentParts = version.split('.').map(part => Number.parseInt(part, 10) || 0);
  const requiredParts = required.split('.').map(part => Number.parseInt(part, 10) || 0);
  const length = Math.max(currentParts.length, requiredParts.length);

  for (let index = 0; index < length; index += 1) {
    const current = currentParts[index] ?? 0;
    const minimum = requiredParts[index] ?? 0;
    if (current !== minimum) return current > minimum;
  }
  return true;
}

export function initializeTelegramMiniApp() {
  if (typeof window === 'undefined') return () => {};

  const webApp = window.Telegram?.WebApp;
  if (!webApp) return () => {};

  webApp.ready?.();
  webApp.expand?.();

  const supportsSwipeControl = webApp.isVersionAtLeast
    ? webApp.isVersionAtLeast('7.7')
    : isVersionAtLeast(webApp.version, '7.7');
  if (supportsSwipeControl) webApp.disableVerticalSwipes?.();

  const updateViewportHeight = () => {
    const height = webApp.viewportStableHeight || webApp.viewportHeight || window.innerHeight;
    if (Number.isFinite(height) && height > 0) {
      document.documentElement.style.setProperty('--tg-viewport-stable-height', `${height}px`);
    }
  };

  updateViewportHeight();
  webApp.onEvent?.('viewportChanged', updateViewportHeight);
  window.addEventListener('resize', updateViewportHeight);

  return () => {
    webApp.offEvent?.('viewportChanged', updateViewportHeight);
    window.removeEventListener('resize', updateViewportHeight);
  };
}
