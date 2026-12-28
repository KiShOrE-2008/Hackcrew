import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Download, X } from 'lucide-react';
import { updateNeeded } from '@/lib/appVersion';
import { isNativeApp, updateReady } from '@/lib/pwa';

const LATER_KEY = 'hackcrew-app-update-later';
// "Later" hides the notice this long, or until the next version
const LATER_MS = 3 * 24 * 60 * 60 * 1000;

function putOff(version: string) {
  const [v, at] = (localStorage.getItem(LATER_KEY) ?? '').split('|');
  return v === version && Date.now() - Number(at) < LATER_MS;
}

/**
 * Inside the Android app only: says when a newer app is published, with the steps for the version on this phone.
 * The notification sent from the admin page opens ?update=app, which shows it even after "Later"
 */
export const AppUpdateNotice: React.FC = () => {
  const [update, setUpdate] = useState<{ version: string; need: 'update' | 'reinstall' } | null>(null);
  const [closed, setClosed] = useState(false);
  const [failed, setFailed] = useState(false);
  // The website's own "Reload now" notice sits in the same place and goes first
  const [reloadFirst, setReloadFirst] = useState(() => updateReady());
  const [params, setParams] = useSearchParams();
  const asked = params.get('update') === 'app';

  useEffect(() => {
    if (!isNativeApp()) return;
    let live = true;
    const onReady = () => setReloadFirst(true);
    window.addEventListener('pwa-update-ready', onReady);
    Promise.all([
      fetch('/download/hackcrew.json', { cache: 'no-cache' }).then((res) => res.json() as Promise<{ version: string }>),
      import('@/lib/native').then((m) => m.installedVersion()),
    ])
      .then(([{ version }, installed]) => {
        const need = updateNeeded(installed, version);
        if (live && need !== 'none') setUpdate({ version, need });
      })
      // Offline, or nothing published: there is nothing to say
      .catch(() => {});
    return () => {
      live = false;
      window.removeEventListener('pwa-update-ready', onReady);
    };
  }, []);

  if (!update || reloadFirst || (!asked && (closed || putOff(update.version)))) return null;

  const later = () => {
    localStorage.setItem(LATER_KEY, `${update.version}|${Date.now()}`);
    setClosed(true);
    if (asked) {
      const rest = new URLSearchParams(params);
      rest.delete('update');
      setParams(rest, { replace: true });
    }
  };
  const download = () => {
    setFailed(false);
    import('@/lib/native').then((m) => m.downloadApp()).catch(() => setFailed(true));
  };
  const reinstall = update.need === 'reinstall';

  return (
    <section
      aria-labelledby="app-update-heading"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 sm:left-auto sm:right-6 sm:w-96 max-h-[80dvh] overflow-y-auto z-[60] bg-surface border border-rule rounded-2xl shadow-2xl shadow-ink/20 px-5 py-4 flex items-start gap-3 animate-rise"
    >
      <div className="min-w-0 flex-1">
        <h2 id="app-update-heading" className="text-sm font-semibold">
          {reinstall ? 'Please reinstall the Hackcrew app' : `Hackcrew ${update.version} is ready`}
        </h2>
        {reinstall ? (
          <>
            <p className="text-sm text-ink-2 mt-0.5">
              Version {update.version} cannot install over this old one, so it takes a reinstall, just this once. Your account and
              everything saved in it are kept online.
            </p>
            <ol className="mt-2 ml-5 list-decimal space-y-1 text-sm text-ink-2">
              <li>Tap Download and wait for it to finish.</li>
              <li>Uninstall this Hackcrew app.</li>
              <li>Open Hackcrew.apk from your Downloads and install it.</li>
              <li>Sign in again.</li>
            </ol>
          </>
        ) : (
          <p className="text-sm text-ink-2 mt-0.5">Download it, then open Hackcrew.apk to install it. You stay signed in.</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={download} className="tap btn btn-primary text-sm">
            <Download className="w-4 h-4" aria-hidden="true" />
            Download
          </button>
          <button type="button" onClick={later} className="tap btn btn-secondary text-sm">
            Later
          </button>
        </div>
        {failed && (
          <p role="alert" className="mt-2 text-sm text-danger">
            The download could not be opened. Open {window.location.host} in your phone's browser and download it there.
          </p>
        )}
      </div>
      <button type="button" onClick={later} className="tap-area icon-btn w-8 h-8 shrink-0" aria-label="Close">
        <X className="w-4 h-4" />
      </button>
    </section>
  );
};
