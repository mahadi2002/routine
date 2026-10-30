/** Browser facts that change how safe data on this device is. No React; pass `nav` in tests. */

export interface PlatformInfo {
  /** iPhone or iPad Safari engine (every iOS browser is WebKit). */
  ios: boolean;
  /** Opened from the home screen / as an installed app. */
  standalone: boolean;
}

type Nav = Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & { standalone?: boolean; platform?: string };

export function platformInfo(nav: Nav = navigator, standaloneQuery = () => matchMedia('(display-mode: standalone)').matches): PlatformInfo {
  // iPadOS reports itself as a Mac; touch support gives it away.
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  return { ios, standalone: nav.standalone === true || standaloneQuery() };
}

/**
 * Safari deletes a website's stored data after 7 days without a visit, unless it was added to the
 * home screen. Signed-in data is also on the server, so only local-only data is at risk.
 */
export function dataAtRisk(p: PlatformInfo, signedIn: boolean): boolean {
  return p.ios && !p.standalone && !signedIn;
}

/** Asks the browser not to clear this site's storage under pressure. Chrome and Safari answer without a prompt. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}
