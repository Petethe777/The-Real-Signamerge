import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'sm_install_dismissed';
const DISMISS_DAYS = 14;

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Safari on iPhone and iPad (other iOS browsers cannot install web apps). */
const isIosSafari = () => {
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && /safari/i.test(ua) && !/crios|fxios|edgios|chrome/i.test(ua);
};
const recentlyDismissed = () => {
  try { const t = Number(localStorage.getItem(DISMISS_KEY)); return !!t && Date.now() - t < DISMISS_DAYS * 864e5; } catch { return false; }
};

/** Update, offline and "install the app" messages. Renders nothing unless one is needed. */
export function PwaHelpers() {
  const { pathname } = useLocation();
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [iosTip, setIosTip] = useState(false);
  const [hideInstall, setHideInstall] = useState(false);

  // A new version of the app is ready (checked on load and once an hour while the app stays open)
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) { if (reg) setInterval(() => { reg.update().catch(() => {}); }, 60 * 60 * 1000); },
  });

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallEvent); };      // Android and desktop Chrome / Edge
    window.addEventListener('beforeinstallprompt', onPrompt);
    if (isIosSafari()) setIosTip(true);                                                              // iPhone / iPad have no install button
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const dismissInstall = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ } setHideInstall(true); };
  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice.catch(() => null);
    setInstallEvent(null); dismissInstall();
  };

  // Only invite people to install once they are inside the app, not on the public pages
  const inApp = /^\/(dashboard|discover|buy-credits)/.test(pathname);
  const showInstall = inApp && !hideInstall && (installEvent !== null || iosTip);

  return (
    <>
      {!online && (
        <div className="pwa-bar pwa-bar--top" role="status">
          <span>You are offline. You can browse, but searching, unlocking and payments need a connection.</span>
        </div>
      )}
      {needRefresh && (
        <div className="pwa-bar pwa-bar--bottom" role="status">
          <span>A new version of SignalMerge is ready.</span>
          <span className="pwa-actions">
            <button type="button" className="pwa-no" onClick={() => setNeedRefresh(false)}>Later</button>
            <button type="button" className="pwa-go" onClick={() => updateServiceWorker(true)}>Refresh</button>
          </span>
        </div>
      )}
      {!needRefresh && showInstall && (
        <div className="pwa-bar pwa-bar--bottom" role="status">
          <span>
            {installEvent
              ? 'Install SignalMerge on your phone for one-tap access.'
              : 'Install SignalMerge: tap the Share button, then “Add to Home Screen”.'}
          </span>
          <span className="pwa-actions">
            <button type="button" className="pwa-no" onClick={dismissInstall}>Not now</button>
            {installEvent && <button type="button" className="pwa-go" onClick={install}>Install</button>}
          </span>
        </div>
      )}
    </>
  );
}
