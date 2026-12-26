/*
 * Puts the signed APK that `npm run android:release` made on the website, as /download/hackcrew.apk, with
 * hackcrew.json next to it (version, size, date) for the download buttons. Commit both and deploy.
 * Refuses an APK built without an https HACKCREW_URL: that one only works on your own Wi-Fi or in the emulator.
 * Also refuses one without release signing: phones could not update to it, and links would not open in it.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const mobile = fileURLToPath(new URL('../', import.meta.url));
const apk = `${mobile}android/app/build/outputs/apk/release/app-release.apk`;
const outDir = fileURLToPath(new URL('../../client/public/download/', import.meta.url));

const built = JSON.parse(readFileSync(`${mobile}android/app/src/main/assets/capacitor.config.json`, 'utf8'));
const site = built.server?.url ?? '';
if (!site.startsWith('https://')) {
  console.error(`The last build opens ${site || 'no site'}, which other people cannot reach.`);
  console.error('Build it for the deployed site first:  HACKCREW_URL=https://your-site npm run android:release');
  process.exit(1);
}
// Gradle names it app-release-unsigned.apk when keystore.properties is missing
if (!existsSync(apk)) {
  console.error('There is no signed release build. Set up mobile/android/keystore.properties (see README), then:');
  console.error('  HACKCREW_URL=https://your-site npm run android:release');
  process.exit(1);
}

const gradle = readFileSync(`${mobile}android/app/build.gradle`, 'utf8');
const version = /versionName\s+"([^"]+)"/.exec(gradle)?.[1] ?? '';

mkdirSync(outDir, { recursive: true });
copyFileSync(apk, `${outDir}hackcrew.apk`);
const size = statSync(apk).size;
writeFileSync(
  `${outDir}hackcrew.json`,
  `${JSON.stringify({ version, size, site, builtAt: new Date().toISOString().slice(0, 10) }, null, 2)}\n`
);
console.log(`Published Hackcrew ${version} (${(size / 1024 / 1024).toFixed(1)} MB, opens ${site}) to client/public/download/`);
