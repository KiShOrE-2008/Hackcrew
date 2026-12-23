import type { CapacitorConfig } from '@capacitor/cli';
import { existsSync } from 'node:fs';
import { serverUrl } from './server-url.mjs';

// Notifications need Firebase, set up by putting google-services.json in android/app (see README). Without it the
// push plugin would crash the app, so the site is told whether this build has it through the User-Agent
const hasFirebase = existsSync('android/app/google-services.json');

// The app is a native shell around the deployed site: sign-in, data and updates work exactly as on the web,
// and a new deploy reaches the app without publishing a new version. www/ only holds the offline page.
const config: CapacitorConfig = {
  appId: 'com.hacktrack.app',
  appName: 'Hackcrew',
  webDir: 'www',
  server: {
    url: serverUrl,
    // Plain http is only for testing against a computer on the same network
    cleartext: serverUrl.startsWith('http://'),
    // Shown when the site cannot be reached when the app opens
    errorPath: 'offline.html',
  },
  android: {
    allowMixedContent: false,
  },
  appendUserAgent: hasFirebase ? 'HackcrewApp HackcrewPush' : 'HackcrewApp',
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#18213a',
      showSpinner: false,
    },
  },
};

export default config;
