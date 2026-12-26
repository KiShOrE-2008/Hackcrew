import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { isIos, isNativeApp } from '@/lib/pwa';

interface ApkInfo {
  version: string;
  size: number;
}

// Written by `npm run android:publish` next to the APK; missing until an APK has been published
const APK_URL = '/download/hackcrew.apk';
const INFO_URL = '/download/hackcrew.json';

/** The published Android app's version and size, or null when there is none */
function useApkInfo() {
  const [info, setInfo] = useState<ApkInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(INFO_URL, { cache: 'no-cache' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ApkInfo | null) => {
        if (!cancelled && data?.size) setInfo(data);
      })
      // No APK published yet (the site answers with its page, which is not JSON)
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return info;
}

interface Props {
  // 'onDark' for the dark band on the home page
  tone?: 'default' | 'onDark';
  // Shown as a card with this heading (the profile page); nothing at all is shown when there is no download
  card?: string;
}

/**
 * "Download for Android" with the version, size and how to install a file that does not come from Google Play.
 * Hidden inside the Android app itself; on iPhone it explains Add to Home Screen instead
 */
export const AndroidDownload: React.FC<Props> = ({ tone = 'default', card }) => {
  const info = useApkInfo();
  if (isNativeApp() || !info) return null;
  if (card) {
    return (
      <section aria-labelledby="android-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
        <h2 id="android-heading" className="font-display text-lg font-semibold">
          {card}
        </h2>
        <p className="mt-2 mb-4 text-sm text-ink-2">
          Hackcrew as an app on your Android phone. It uses this same account, so everything here is there too.
        </p>
        <AndroidDownload tone={tone} />
      </section>
    );
  }
  const muted = tone === 'onDark' ? 'text-paper/70' : 'text-ink-3';

  if (isIos()) {
    return (
      <p className={`text-sm ${muted}`}>
        The download is for Android phones. On iPhone, open Hackcrew in Safari, tap <span className="font-medium">Share</span>{' '}
        and choose <span className="font-medium">Add to Home Screen</span>.
      </p>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <a href={APK_URL} download="Hackcrew.apk" className={`btn h-11 px-5 ${tone === 'onDark' ? 'bg-paper text-ink hover:bg-paper/90' : 'btn-primary'}`}>
          <Download className="w-4 h-4" />
          Download for Android
        </a>
        <span className={`text-sm ${muted}`}>
          Version {info.version} · {(info.size / 1024 / 1024).toFixed(1)} MB
        </span>
      </div>
      <details className={`mt-3 text-sm ${muted}`}>
        <summary className="tap inline-flex items-center cursor-pointer underline underline-offset-2">How to install</summary>
        <ol className="mt-2 ml-5 list-decimal space-y-1">
          <li>Open the downloaded file, Hackcrew.apk, from the notification or your Downloads.</li>
          <li>If Android asks, allow your browser to install unknown apps, then tap Install.</li>
          <li>
            Google Play Protect may say it does not recognise the app, because it is not from the Play Store. Choose
            Install anyway.
          </li>
          <li>
            Have version 1.2 or older? Uninstall it first, just this once, or Android refuses the new one. Your account
            and everything in it are kept online.
          </li>
          <li>Open Hackcrew and sign in. Already installed? Installing again updates it and keeps you signed in.</li>
        </ol>
      </details>
    </div>
  );
};
