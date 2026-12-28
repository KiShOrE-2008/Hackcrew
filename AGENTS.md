# Hackcrew project notes

- npm workspaces: `client/` (React + Vite + React Router 8 + Tailwind 4) and `server/` (Express 5 + MongoDB driver, run with tsx).
- `npm run dev` starts both; Vite proxies `/api` to Express on port 4000. Env vars live in the root `.env.local` and are loaded only by the server (`server/src/env.ts`).
- The server imports `HackathonView` from `client/src/lib/types.ts` as a type only; keep that file free of runtime code the server would need.
- Server code uses NodeNext module resolution, so relative imports need `.js` extensions.
- Design tokens (colors, fonts, `.btn`, `.field`) are defined in `client/src/index.css`; use them instead of raw Tailwind colors.
- Check with `npm run typecheck` and `npm run lint`. Layout changes: `npm run test:screens` (Playwright, needs `npm run db`); touch-sized controls use the `.tap` / `.tap-area` classes in `client/src/index.css`.
- `mobile/` is the Android app (Capacitor 8): a native shell that loads the deployed site from `HACKCREW_URL`. Android-only behaviour lives in `client/src/lib/native.ts`, loaded only when `isNativeApp()` is true. Build with `npm run android:build` (needs JDK 21 and `ANDROID_HOME`); `npm run android:release` makes the signed APK that `android:publish` puts on the site. A new top-level page also needs a line in the App Links filter in `AndroidManifest.xml`; never add `/api` or `/login` there, or browser sign-in jumps into the app.
- The Express app lives in `server/src/app.ts`; `index.ts` starts it as a normal server, `vercel.ts` exports it for Vercel. `npm run vercel-build` writes `.vercel/output` (Build Output API) via `server/scripts/build-vercel.mjs`. Don't add work that relies on a long-running process without a cron alternative.
- `npm run test:server` runs the server tests (rules, and who can read what; needs a MongoDB, or set `TEST_MONGODB_URI`). Give a second Playwright run its own `E2E_PORT` to test browsers side by side. On a slow disk (a USB drive), MongoDB can stall for many seconds and fail tests at random: start a throwaway `mongod --dbpath <folder on a fast disk> --port 27018` and point `TEST_MONGODB_URI` and `E2E_MONGODB_URI` at it.
- Anything stored per hackathon or project (comments, chat, files, listings) must be added to `server/src/cleanup.ts`, so deleting the hackathon, project or account removes it too.
- `HackathonDoc.joinLink` (the team's join code) and `availability` must never reach the client with the hackathon: `toHackathonView` strips them. Any new private field on the document needs the same.
- `server/src/link-check.ts` is the only place that opens addresses people typed; keep its public-address check on every hop. `LINK_CHECK_ALLOW_LOCAL` is for tests.
- Link preview pictures are drawn in the owner's browser (`client/src/lib/previewCard.ts`); raise `CARD_DESIGN` in `server/src/routes/showcase.ts` when the drawing changes.
- Offline: `client/src/lib/offline.ts` keeps a copy of the account's hackathons, projects and tasks on the device and queues task ticks and card moves; signing out must erase it. Everything else needs the server.
