# Hackcrew

Keep every hackathon you have registered for in one place. Hackcrew puts all your submission deadlines on one timeline, keeps each problem statement next to its task list, and tracks who on the team owns what.

## Features

- **Home page**: new visitors to `/` see what Hackcrew does, with short animated previews of the timeline, the project board, team invitations, reminders and the profile heatmap, and can create an account or open the demo. Signed-in people go straight to their hackathons. Animations play only while a section is on screen and are turned off for people who ask their system for reduced motion.
- **Schedule timeline**: every hackathon as a bar from kickoff to submission deadline, filled to its task progress, with a marker for today and diamonds for registration, shortlist and final presentation dates. Hackathons that passed their deadline without a submission are outlined in red.
- **Hackathon list**: sorted so unfinished work and the nearest deadline come first, with search and filters (in progress, overdue, submitted or done, high priority).
- **Hackathon page**: time used against tasks done, then four tabs (Plan, Build, Submit, Afterwards) that open on the stage the team is in, with key dates, team and reminders alongside. A deleted task can be undone for a few seconds. Status can be changed in one click; every other detail is editable.
- **Teams**: invite teammates by email. Once they accept they can see and edit the hackathon too; only the person who added it can delete it or manage the team. If two people edit at the same moment, the second save is refused and the latest version is loaded, so nobody's work is silently overwritten.
- **Tasks**: assign each task to someone on the team and give it a due date. **My tasks** lists everything assigned to you across all hackathons and projects, grouped by when it is due.
- **Project tracker**: track what you are building, for a hackathon or on your own, on a board with Backlog, To do, In progress, In review and Done columns. Cards have a priority, an assignee, a due date and a milestone; milestones show how many of their cards are done; an activity log records every change. Invite friends, teammates or anyone by username to collaborate. See [Projects](#projects).
- **GitHub link**: a project whose code link is a public GitHub repository shows its latest commits and pull requests. Link a card to a pull request and it moves to Done when the pull request is merged. See [GitHub](#github).
- **Key dates**: registration deadline, kickoff, submission deadline, shortlist announcement and final presentation. Each can be added to Google Calendar in one click, and every date can be downloaded as a calendar file (one hackathon or all of them).
- **Submission checklist**: repository, demo video, pitch deck and project page links, with a "Ready to submit" check. **Check the links** opens each one without signing in, as judges will, and points out a repository that is still private or a link that is broken.
- **Join by QR code, short code or link**: the team lead shows a code that lets the whole team join by themselves. It lasts 7 days, can be replaced or turned off, and stops working when the lead removes someone.
- **When are we free?**: everyone marks the hours they can work, and the hackathon page shows the times the whole team shares.
- **Certificates**: kept with each hackathon's result as a link, or as a picture or PDF when file uploads are set up, and shown on the public profile if you choose.
- **Search everything** (Ctrl+K or Cmd+K): hackathons, tasks, projects and people in one box.
- **Link previews**: a published project page shares with a picture of its name, first screenshot and award.
- **Results and stats**: record the outcome, placement and prize of each hackathon. **Stats** shows hackathons per month, tracks entered, results and win rate.
- **Reminder emails**: everyone on the team with an account is emailed before the submission deadline (7, 3 and 1 days by default, adjustable per hackathon). They stop once it is submitted. **Email the team** sends a status update with progress, open tasks and missing links, plus an optional note.
- **Notifications**: worked out from your data: deadlines in the coming week, deadlines missed, upcoming key dates, your tasks and project cards that are due, cards someone assigned to you, milestones coming up, being added to a project, and teammates joining.
- **Device notifications**: deadlines, invitations, teammates joining, friend requests and cards assigned to you arrive on your phone or computer even when Hackcrew is closed, in browsers and in the Android app. Each kind can be switched off. See [Notifications](#notifications).
- **Telegram bot**: connect a chat to get the same notifications in Telegram and ask it `/deadlines` or `/tasks`. See [Telegram bot](#telegram-bot).
- **Discord bot**: connect a channel to a hackathon or project to get finished tasks, new teammates and (for hackathons) deadline reminders there. Add tasks with `/add`, finish or take them with a button in `/tasks`, see who has what with `/status`, and get your own notifications as private messages. See [Discord bot](#discord-bot).
- **AI helpers**: tasks from the problem statement, a write-up draft and pitch practice questions, only when someone presses the button. See [AI helpers](#ai-helpers).
- **Activity heatmap and public profile**: your profile page shows a year-long heatmap of the days you were taking part in hackathons. You can turn on a public profile at `/u/<your-name>` and share the link: anyone can open it without an account and see the heatmap and the hackathons you choose, with your team role, position (team lead or member), result and prize. See [Public profiles](#public-profiles).
- **Usernames**: every account has a unique username (like `@kishore-k-v`), chosen at sign-up or made from the name. Sign in with it instead of your email; teammates see it on the team list; it is your public profile address. Change it under **Profile → Details**.
- **Friends**: add friends by username (they accept or decline), then invite them to any of your teams or projects with one click. You can also invite anyone by typing their username in a Team or People panel: friends get the invitation straight away, anyone else gets a friend request first and the invitation once they accept. Their email is never shown to the team.
- **Profile links**: GitHub, LinkedIn, LeetCode, Unstop, Devpost, HackerRank, CodeChef, Codeforces, Kaggle, X and a personal website, shown on your public profile.
- **Accounts**: email and password, Google, or GitHub. New accounts confirm their email address; forgotten passwords can be reset by email. Each user only sees hackathons they own or were invited to.
- **Last-day help**: a live clock on the site in the final 24 hours, and phone and Discord alerts at 24, 6, 3 and 1 hour (the hourly ones need the scheduled job in `.github/workflows/reminders.yml`, or a server that stays running).
- **Team tools**: "I'm stuck" on a task, a judging checklist, a morning plan in Discord, chat messages turned into tasks, and reusing a team from another hackathon.
- **Profile page** (click your initials in the header): change your name, set or change your password (asked for once after a first Google or GitHub sign-in), connect or disconnect Google and GitHub, change your email address (when email sending is set up), see and sign out each signed-in device or all of them, or permanently delete your account and its hackathons.
- **Demo login**: one click opens a private, sample-filled account that deletes itself after 24 hours (see [Demo login](#demo-login)).
- **Import**: hackathons saved in the browser by older versions of the app can be imported into an account.
- **Rate limits**: repeated wrong passwords, mass sign-ups, email floods and scripts hammering the API are slowed down, with a message saying how long to wait. See [Rate limits](#rate-limits).
- **Error pages**: clear screens for a missing page or item (404), no access (403), an ended session (401, which returns you to the same page after signing in), no connection (retries by itself when you are back online), the server or database being down (503/500), too many requests (429), a new version after a deploy, and unexpected crashes (with technical details).
- **Every screen size**: the same app on phones (from 320px wide), tablets, laptops and large screens, with bigger tap targets on touch screens. See [Screen sizes and browsers](#screen-sizes-and-browsers).
- **Loading**: a thin bar along the top while pages or data load, and skeletons shaped like the page. Both appear only when there is a noticeable wait, so fast pages never flicker. Pages are downloaded on demand, so the app starts faster.
- **Installable app**: install Hackcrew on a phone, tablet or computer and open it from the home screen or app list like any other app, full screen, with shortcuts to My tasks, Projects and Friends. It opens even without a connection and tells you when a new version is ready. See [Install as an app](#install-as-an-app).
- **Android app**: a real Android app (APK for sharing, AAB for Google Play) with its own icon and splash screen. It opens your deployed site, so it always matches the website, and has Android touches: the back button, links opening in the browser, calendar export through the share sheet, and Google and GitHub sign-in through the phone's browser. See [Android app](#android-app).
- Light and dark mode follow the system setting.

## Tech stack

| Part | Built with |
| --- | --- |
| `client/` | React 19, Vite, React Router 8, Tailwind CSS 4, lucide icons |
| `server/` | Node, Express 5, MongoDB driver, Zod validation, bcrypt passwords, `jose` signed session cookies |
| Database | MongoDB (Atlas or local) |

The repo uses npm workspaces, so one `npm install` at the root sets up both parts.

## Getting started

You need Node.js 22.22 or newer (required by React Router 8) and a MongoDB database.

1. Get the code and install dependencies:

   ```bash
   git clone https://github.com/KiShOrE-2008/Hackcrew.git
   cd Hackcrew
   npm install
   ```

2. Create `.env.local` in the repo root by copying `.env.example`, then fill it in (see [Environment variables](#environment-variables)). At minimum set `MONGODB_URI` and `SESSION_SECRET`.

3. Choose a database:
   - **MongoDB Atlas (recommended)**: in Atlas, open your cluster, choose **Connect → Drivers**, and copy the connection string into `MONGODB_URI`. Under **Network Access**, allow the IP address of every machine that runs the server. The free tier is enough.
   - **Local MongoDB**: set `MONGODB_URI=mongodb://127.0.0.1:27017`, then keep this running in its own terminal:

     ```bash
     npm run db
     ```

     It stores data in `.mongo-data/` (git-ignored). Alternatively start the system service with `sudo systemctl start mongodb`.

4. Start the app:

   ```bash
   npm run dev
   ```

   Open http://localhost:5173. Create an account, or click **Try the demo, no account needed**. The server log should show `Connected to MongoDB at …` when it starts.

Collections and indexes are created automatically the first time the server connects.

## Environment variables

All variables live in the root `.env.local` and are read only by the server (`server/src/env.ts`). Never commit `.env.local`; it is git-ignored.

| Variable | Required | Description |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string, Atlas (`mongodb+srv://…`) or local (`mongodb://127.0.0.1:27017`). |
| `MONGODB_DB` | No | Database name. Default `hacktrack`. |
| `SESSION_SECRET` | Yes | Random string of at least 32 characters used to sign session cookies. Generate one with `openssl rand -base64 32`. |
| `APP_URL` | No | Public address of the app, used to build the Google and GitHub redirect URIs. Default `http://localhost:5173`. |
| `GOOGLE_CLIENT_ID` | No | Enables "Continue with Google" together with the secret below. |
| `GOOGLE_CLIENT_SECRET` | No | See [Google sign-in](#google-sign-in). |
| `GITHUB_CLIENT_ID` | No | Enables "Continue with GitHub" together with the secret below. |
| `GITHUB_CLIENT_SECRET` | No | See [GitHub sign-in](#github-sign-in). |
| `API_PORT` | No | Port of the API server in development. Default `4000`. Vite forwards `/api` requests to it. |
| `PORT` | No | Port the server listens on in production. Most hosts set it for you. Default `4000`. |
| `BREVO_API_KEY` | No | Sends email through [Brevo](https://www.brevo.com) (free plan, about 300 emails a day, no domain needed). See [Email](#email). |
| `RESEND_API_KEY` | No | Sends email through [Resend](https://resend.com) instead (needs a domain you own). Without either key, emails are printed in the server terminal. |
| `EMAIL_FROM` | No | Sender, as `Name <address>`. With Brevo, the address must be a sender verified in your Brevo account; with Resend, it must be on a verified domain. Default `Hackcrew <onboarding@resend.dev>`. |
| `EMAIL_TRANSPORT` | No | `log` prints emails instead of sending them, whatever keys are set. `brevo` or `resend` picks the service when both keys are set (otherwise Brevo wins). |
| `BREVO_API_URL` | No | Brevo API address. Default `https://api.brevo.com/v3`; only change it for tests. |
| `REMINDER_INTERVAL_MINUTES` | No | How often the server checks for reminder emails to send. Default `15`; `0` turns the built-in check off. |
| `TELEGRAM_BOT_TOKEN` | No | Turns on the Telegram bot. See [Telegram bot](#telegram-bot). |
| `DISCORD_BOT_TOKEN`, `DISCORD_PUBLIC_KEY` | No | Turn on the Discord bot. See [Discord bot](#discord-bot). |
| `GROQ_API_KEY` | No | Turns on the AI helpers. See [AI helpers](#ai-helpers). |
| `GROQ_MODELS` | No | Groq models to use, in order; the second is tried when the first fails or is at its limit. Default `openai/gpt-oss-120b,openai/gpt-oss-20b`. |
| `CRON_SECRET` | No | Lets a scheduled job call `POST /api/cron/reminders` (see [Deploying](#deploying)). |
| `GITHUB_TOKEN` | No | GitHub token used to read project repositories. Without it the server can make 60 GitHub requests an hour; with it, 5,000. It needs no scopes. |
| `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY` | No | Turn on picking repositories from a connected GitHub, private ones included. See [GitHub repositories](#github-repositories). |
| `GITHUB_APP_WEBHOOK_SECRET` | No | Lets GitHub report pushes and merges as they happen, so projects update without a refresh. |
| `GITHUB_API_URL` | No | GitHub API address. Default `https://api.github.com`; only change it for GitHub Enterprise or tests. |

### Email

Without an email API key (or with `EMAIL_TRANSPORT=log`), every email the app would send (verification links, password resets, invites, reminders, team updates) is printed in the terminal running `npm run dev`, between `[mail]` and `[/mail]`. Copy links from there while developing. Demo accounts never send email.

When the server starts it says which service it uses, for example `Emails are sent through Brevo from Hackcrew <you@gmail.com>.`

**Brevo (free, no domain needed).** The free plan sends about 300 emails a day.

1. Create a free account at [brevo.com](https://www.brevo.com).
2. Under **Senders, Domains & Dedicated IPs → Senders**, add the address emails should come from (your Gmail works) and click the confirmation link Brevo emails you.
3. Under **SMTP & API → API Keys**, create an API key.
4. In `.env.local`, set:

   ```
   BREVO_API_KEY=xkeysib-...
   EMAIL_FROM=Hackcrew <the-address-you-verified@gmail.com>
   ```

   and remove `EMAIL_TRANSPORT=log` if it is there. Restart `npm run dev`.

Emails sent "from" a Gmail or Outlook address through Brevo can land in spam at first, because those providers have not authorised Brevo to send for them. Ask teammates to mark the first one as **Not spam**. For the best delivery, use an address on a domain you own and authenticate that domain in Brevo.

**Resend (needs a domain).** Create a Resend account, verify a domain you own, set `RESEND_API_KEY` and `EMAIL_FROM` (an address on that domain), and remove `EMAIL_TRANSPORT`.

Each recipient gets their own copy, so team emails never show teammates each other's addresses.

## Google sign-in

1. In Google Cloud Console, go to **APIs & Services → Credentials** and create an **OAuth client ID** of type **Web application**.
2. Add this **Authorized redirect URI**: `<APP_URL>/api/auth/google/callback`. In development that is `http://localhost:5173/api/auth/google/callback`. Add your deployed address too when you deploy.
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and restart the server.

Until these are set, the Google button shows a message saying Google sign-in is not set up; email and password still work.

**Connecting Google to an existing account.** On the profile page, **Connect Google** sends you to Google and back, then links that Google account to the account you are signed in to. Your password keeps working, so you can sign in either way. If the Google account uses the same email as your Hackcrew account, your email also counts as verified. **Disconnect** removes the link again, as long as the account still has a password. A Google account can only be connected to one Hackcrew account.

**Signing in with Google when an account already uses that email.** Password sign-up does not confirm that people own their email address, so Google is treated as the proof. When a Google sign-in uses the email of an account whose email was never verified, the Google user takes that account over: its password and any Google or GitHub link are removed, and every session already signed in to it is signed out. This stops anyone from registering someone else's email in advance (and even connecting their own Google account to it) and keeping access once the real owner arrives. An account whose email is verified keeps its existing Google link, and a different Google account cannot claim it.

## GitHub sign-in

1. On GitHub, go to **Settings → Developer settings → OAuth Apps → New OAuth App** (https://github.com/settings/developers).
2. Set **Homepage URL** to `<APP_URL>` and add the redirect URI `<APP_URL>/api/auth/github/callback`. Add the local one too (`http://localhost:5173/api/auth/github/callback`); an OAuth app takes up to 10. Leave wildcard matching and Device Flow off.
3. Register it, click **Generate a new client secret**, put the client ID and secret in `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, and restart the server.

It asks GitHub for `read:user user:email`: the profile, and the email addresses with whether GitHub has verified them. Only the account's **verified primary email** is used, even when it is private on GitHub, so GitHub proves the email the same way Google does, and the rules above (connecting, disconnecting, taking over an unverified account) apply in the same way. A new account made with GitHub gets the GitHub username as its username when it is free, and its GitHub profile link. Disconnecting either provider is allowed while the account still has a password or the other provider.

## GitHub repositories

A **GitHub App** (separate from the sign-in OAuth app above) lets people pick their repositories for projects. They choose on GitHub which ones to share.

1. Open [this prefilled form](https://github.com/settings/apps/new?name=Hackcrew&url=https%3A%2F%2Fhack-crew.vercel.app&callback_urls[]=https%3A%2F%2Fhack-crew.vercel.app%2Fapi%2Fgithub%2Fcallback&request_oauth_on_install=true&public=true&webhook_active=true&webhook_url=https%3A%2F%2Fhack-crew.vercel.app%2Fapi%2Fgithub%2Fwebhook&contents=read&metadata=read&pull_requests=read&events[]=push&events[]=pull_request). For another address, replace `hack-crew.vercel.app` in it. App names are unique on GitHub, so you may need a different name.
2. It should show: callback URL `<APP_URL>/api/github/callback`; **Request user authorization (OAuth) during installation** on; webhook active with URL `<APP_URL>/api/github/webhook`; repository permissions **Contents**, **Metadata** and **Pull requests** all read-only; events **Push** and **Pull request**; installable on **any account**.
3. Type a **webhook secret** (`openssl rand -hex 32`) and create the app.
4. On the app's page, copy the **Client ID**, click **Generate a new client secret**, and under **Private keys** click **Generate a private key**, which downloads a `.pem` file.
5. Set the variables and redeploy:

| Variable | Value |
| --- | --- |
| `GITHUB_APP_SLUG` | The last part of the app's public address, `github.com/apps/<slug>` |
| `GITHUB_APP_CLIENT_ID` | Client ID |
| `GITHUB_APP_CLIENT_SECRET` | Client secret |
| `GITHUB_APP_PRIVATE_KEY` | The `.pem` file's text, or that file base64-encoded on one line (`base64 -w0 file.pem`) |
| `GITHUB_APP_WEBHOOK_SECRET` | The webhook secret from step 3 |

For local development register a second app with `http://localhost:5173` addresses and the webhook off (GitHub cannot reach your computer).

How access works:

- GitHub has no permission for commits alone: reading them needs **Contents: read**, which would also allow reading code. Hackcrew only requests details, languages, commits and pull requests.
- No GitHub token is stored. Someone's own token is used once when they connect, to learn which repositories are theirs. After that the app makes one-hour tokens limited to the repository being read.
- A private repository is read only when someone on the project picked it from their own GitHub. A link alone is never enough, so nobody can use a teammate's access. Everyone on the project then sees its description, commit messages and pull request titles. Its link is left off public profiles.
- In an organisation, only repositories the person can open are listed, and their access is checked again at each read.
- Disconnecting (Profile → Security), leaving the project, or removing the app on GitHub ends the access. What was read from private repositories is cleared.

## Demo login

**Try the demo, no account needed** on the login page creates a private, throwaway account filled with three sample hackathons and a sample project (ReviewPilot) linked to the first one. Their dates are relative to today, so one is always due in 4 days, one in 12, and one is finished.

- Every click gets its own copy, so visitors can change anything without affecting each other.
- A banner reminds demo users that the account is temporary, with a link to create a real one.
- MongoDB deletes demo accounts, their hackathons and their projects automatically after 24 hours, using a TTL index on `expiresAt`. No cron job is needed.
- Each IP address can start up to 30 demos per hour.

This is the easiest way to let a team or judges try the app: deploy it and share the link.

## Usernames

- 3–30 letters, numbers and dashes, starting and ending with a letter or number. Stored in lower case, so `Kishore` and `kishore` are the same name. A few words that clash with app pages (such as `admin`, `api` and `me`) are reserved.
- Chosen at sign-up; the form suggests one from your name. Accounts created with Google or GitHub, or as a demo, get one automatically (GitHub accounts get their GitHub username when it is free).
- Accounts created before usernames existed get one automatically the next time the server starts (made from the name, with `-2`, `-3`… added when it is taken). The server log says how many it added.
- Sign in with your email, your username, or `@username`.

## Friends

- Open **Friends** in the header. Type a username (suggestions appear as you type) and send a request. It becomes a friendship once they accept. If they had already asked you, sending one back accepts theirs.
- On a hackathon you added, the Team panel has one **Add teammates** box: it lists friends who are not on the team yet, and takes a name, a username or an email address. Everyone joins as a Developer; change the role on their row. The Friends page also has an **Invite to a team** menu next to each friend.
- A friend invited this way gets a notification and an email. They can **Join team** or **Decline** from the **Team invitations** section of their Friends page. On the team list they appear as `@username`, and their email address is not shown.
- **Invite by username** in a hackathon's Team panel or a project's People panel: type any username (friends are suggested first). A friend gets the invitation straight away. Anyone else gets a friend request first; the request tells them what they were invited to, and the invitation reaches them (with the email, for teams) once they accept. Until then the team or project lists them as **Friend request sent**. Declining or cancelling the friend request withdraws the invitation too.
- Removing a friend or deleting an account removes the friendship and any pending team invites. Demo accounts cannot add friends.

## Projects

Open **Projects** in the header, or **Start a project tracker** in the Project panel of a hackathon page. Starting from a hackathon fills in its name, kickoff and submission dates and submission links, and can invite the teammates who joined with an account.

- **Board**: five columns, Backlog, To do, In progress, In review and Done. Drag a card to another column, or open it and change **Column** (the way to move cards on a phone). Inside a column, cards are sorted by priority, then due date. **Add a card** at the bottom of each column adds one by title. Filter the board by person, milestone or text.
- **Cards**: title, notes, priority, assignee, due date (a day; it counts as late from the next day) and milestone. **Take it** assigns a card to you. Ticking a project card off under **My tasks** moves it to Done.
- **Progress**: the share of cards in Done, one bar split by column, overdue cards, cards finished in the last 7 days, and how many open cards each person has.
- **Milestones**: checkpoints with a due date, each showing how many of its cards are done. Tick one off when it is reached. Deleting a milestone keeps its cards.
- **Activity**: every change to cards, milestones, people and status, newest first (the latest 100 are kept).
- **People**: the owner invites people: friends and teammates from the linked hackathon with one click, or anyone by username (see [Friends](#friends)). They join once they accept from the **Invitations** section of their Friends page, and can decline instead. The owner can withdraw an invitation. Everyone on the project can edit it and move cards; only the owner can invite or remove people or delete the project. Collaborators can leave, and their cards become unassigned.
- **Status**: Idea, Building, Paused, Shipped or Archived.
- **On your profile**: projects stay off your public profile until you tick **Show publicly** next to them on the Profile page. Only the name, pitch, status, tech stack, code and demo links, and the hackathon it was built for (unless that hackathon is hidden) are shown. Archived projects are never shown.

Deleting a hackathon keeps its projects but unlinks them. Deleting your account deletes the projects you own and takes you off the others.

### GitHub

Pick a repository with **Choose from GitHub** in the New project or Edit form (needs the [GitHub App](#github-repositories)), or set the project's **Code repository** link (Edit) to a public one, such as `https://github.com/you/project`. The project page shows:

- stars, language, default branch and last push;
- the latest commits on the default branch;
- open pull requests, and ones merged or closed in the last two weeks, with the card each is linked to.

Open a card and pick its **Pull request**. When that pull request is merged, the card moves to Done and the activity log says so, written as "GitHub". Linking a pull request that is already merged finishes the card straight away.

The repository is read when the project page opens (if the last read is more than five minutes old) and when someone clicks **Refresh**, at most once every 30 seconds per project. A repository picked from someone's connected GitHub also updates by itself on every push and pull request. Private repositories work only when picked that way. For public links, without `GITHUB_TOKEN` the whole server shares GitHub's limit of 60 requests an hour, and each read uses three, so set a token if many people use the app.

## Profile links

Under **Profile → Links**, type a username or paste a full link for each platform. A username becomes the platform's usual profile link (for example `octocat` becomes `https://github.com/octocat`). A pasted link must point to that platform's site, and every link is saved as `https://`. Website accepts any https address. Clear a field to remove the link. Links appear on your public profile.

## Public profiles

Profiles are private until you turn yours on under **Profile → Public profile**, where you can add an optional bio. The address is `/u/<your username>`, so changing your username moves it. Then **Share** copies the link or opens your device's share menu.

- **Shown publicly:** name, bio, when you joined, profile links, the projects you choose (see [Projects](#projects)), the activity heatmap, and for each hackathon you have not hidden: title, team name, track, dates, your role on the team list, your position (team lead if you added it, member if you were invited), the result with placement and prize, the certificates you chose to show, and the project page link.
- **Never shown:** your email, problem statements, tasks, notes, other submission links (such as a private repository), or anything about your teammates.
- Untick **Show publicly** next to a hackathon to leave it off. Hackathons you leave or that are deleted disappear automatically.
- **Make private** turns the link off straight away. A private profile looks exactly like one that does not exist.
- Demo accounts cannot have a public profile.

The heatmap counts, for each day of the last year, how many hackathons you were part of from kickoff to the later of the submission deadline and the final presentation (at most 60 days per hackathon), so it fills in from the dates you already track.

## Verification and reset emails with Firebase

Without an email service, Firebase Authentication can send the two account emails for free: **confirm your email** and **reset your password** (Spark plan: 1,000 verification and 150 reset emails a day). Team invitations, reminders and "Email the team" still need Brevo or Resend; without one, people hear about those through notifications and the bell.

Accounts stay in MongoDB. Each gets a Firebase user with the same id, only so Firebase has an address to email; deleting the account deletes it too. The links in Firebase's emails open `/auth-action`, where confirming takes one click (email scanners that open links would otherwise use the one-time code up) and a reset shows Hackcrew's own new-password form. If the links still go to Firebase's own page, verification is noticed anyway the next time the app loads; password reset does need the custom page.

Setup (Firebase console, same project as the Android app):

1. **Build → Authentication → Get started.** Under **Sign-in method**, enable **Email/Password** (Firebase needs it to send these emails; Hackcrew still checks passwords itself).
2. **Authentication → Templates**: click the pencil on any template, **Customize action URL**, and enter `https://<your site>/auth-action` (one URL for every template). For local testing use `http://localhost:5173/auth-action` and change it back before going live.
3. **Authentication → Settings → Authorized domains**: add your site's domain (for example `hack-crew.vercel.app`).
4. Optional: **Project settings → General → Public-facing name** `Hackcrew`, so the emails say Hackcrew; the templates' sender name and subject can be edited too.
5. Set `FIREBASE_WEB_API_KEY` (Project settings → General → Web API Key) in `.env.local` and Vercel, next to `FIREBASE_SERVICE_ACCOUNT`.

Firebase is used automatically when no email service is set up; `AUTH_EMAILS=firebase` uses it even with Brevo, `AUTH_EMAILS=own` never. The server log says "Verification and password reset emails are sent by Firebase" when it is on.

## Notifications

Besides the bell (worked out from your data each time it opens), Hackcrew can notify your devices, even when it is closed:

| When | Who is told | Topic |
| --- | --- | --- |
| A submission deadline is near (the days chosen for each hackathon) | Everyone on the team | Deadlines |
| Invited to a team or a project | The person invited | Invitations |
| Someone joins a team or project | Everyone already on it | Invitations |
| Someone asks to be your friend, or accepts your request | The other person | Friend requests |
| A teammate assigns you a card | The person assigned | Cards |

Turn them on under **Profile → Notifications** on each device: that page shows this device's state (on, off, blocked, and what to do about it), a **Send a test** button, a switch per topic, and every linked device with a button to remove it. The bell offers it too. Signing out unlinks the device; signing back in as the same person links it again. **Sign out of all devices** and deleting the account stop every device.

How it works: `server/src/push.ts` keeps one record per device (`push_devices`) and sends with a 5-second limit, forgetting devices the push service says are gone. Browsers use Web Push through the service worker (`client/public/sw.js`; in development a push-only copy that caches nothing). Only real push services (Google, Mozilla, Apple, Microsoft) are accepted as addresses, so the server cannot be pointed at other sites. The Android app cannot use Web Push inside its web view, so it uses Firebase Cloud Messaging; tapping a notification opens its page, and one that arrives while the app is open shows as a banner.

### Browsers (Web Push)

1. Make a key pair once: `npx web-push generate-vapid-keys` (from the `server` folder).
2. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (`mailto:you@example.com`) in `.env.local` and in Vercel. Keep the same pair: a new one means everyone turns notifications on again.

Works in Chrome, Edge, Firefox, Samsung Internet, Safari on Mac, and on iPhone/iPad (iOS 16.4+) only from the web app added to the Home Screen. **Brave** blocks it until you turn on *Use Google services for push messaging* at `brave://settings/privacy`; the page says so if it fails there.

### Android app (Firebase Cloud Messaging)

1. Create a free project at [console.firebase.google.com](https://console.firebase.google.com) (Google Analytics is not needed).
2. **Add app → Android**, package name `com.hacktrack.app`. Download `google-services.json` and put it in `mobile/android/app/`. It is not secret, but it is specific to your project.
3. **Project settings → Service accounts → Generate new private key.** Put the downloaded JSON in `FIREBASE_SERVICE_ACCOUNT` in `.env.local` and Vercel (one line of JSON, or `base64 -w0 key.json`). This one is secret: never commit it.
4. Raise the app version, rebuild the APK (`google-services.json` is picked up automatically) and publish it with `npm run android:publish`.

An APK built without `google-services.json` still works, but says notifications need the newer app: the push plugin would crash without Firebase, so the site only uses it in builds that have it (they add `HackcrewPush` to the User-Agent, see `mobile/capacitor.config.ts`).

### Telegram bot

People connect a private chat under **Profile → Notifications → Connect Telegram** and get the same notifications there. The bot also answers `/deadlines` (what is due next), `/tasks` (tasks and cards assigned to you), `/stop` (disconnect) and `/help`.

1. In Telegram, open [@BotFather](https://t.me/BotFather), send `/newbot` and choose a name and username.
2. Set the token it gives you as `TELEGRAM_BOT_TOKEN` in Vercel and redeploy. It is secret: whoever has it controls the bot.

There is nothing else to register: the first time someone connects, the server points Telegram at `/api/telegram/webhook` and sets the command menu. In development (`APP_URL` not https) the server asks Telegram for messages instead; if the token already belongs to a live site it leaves that alone, so use a second bot for local testing.

The code is in `server/src/telegram.ts` (calls to Telegram) and `server/src/telegram-bot.ts` (commands). A chat is stored as a device in `push_devices`, one per account. The connecting link works once, for 15 minutes. Groups are refused, because one person's tasks would be shown to everyone.

### Discord bot

The team lead connects a channel from the hackathon's page, and the owner from the project's page (**Discord → Connect a channel**), and people link their own account under **Profile → Notifications**. Both give a one-time code to send the bot with `/connect` or `/link`. The bot cannot read messages, and its answers are only shown to whoever asked.

| Command | What it does |
| --- | --- |
| `/add` | Adds a task to this channel's hackathon or project, or to the one named with `in` (Discord suggests yours as you type). |
| `/tasks` | Your open tasks with **Done** buttons, and tasks nobody has taken with **I'll take** buttons. |
| `/status` | Progress, time left, who has what, and what nobody has taken. |
| `/deadlines` | What is due next. |
| `/connect`, `/link`, `/unlink` | Connect this channel; link or unlink your account. |

Every command and button checks that the person can still open that hackathon or project, and saves the same way as the website. One channel can be connected to several; `/add` and `/status` then ask for `in`.

After linking, **Get private messages** sends the person the same notifications as their other devices, with the same topic switches. It is off until they press it. Discord only delivers these to people who share a server with the bot and allow direct messages there; when it refuses, private messages are switched off. They are stored as a device in `push_devices`.

1. On [discord.com/developers/applications](https://discord.com/developers/applications), choose **New Application** and name it Hackcrew.
2. Under **General Information**, copy the **Public Key** into `DISCORD_PUBLIC_KEY`.
3. Under **Bot**, choose **Reset Token** and copy the token into `DISCORD_BOT_TOKEN`. It is secret: whoever has it controls the bot. Leave **Public Bot** on, or only you can add it to servers.
4. Set both in Vercel and redeploy.

Leave **Interactions Endpoint URL** empty: the first time someone asks for a code (and with the daily `/api/cron/reminders` call), the server registers the commands and points Discord at `/api/discord/interactions`. Discord can only reach a public https address, so commands do not work on localhost. The code is in `server/src/discord.ts` (calls to Discord, channel updates), `server/src/discord-bot.ts` (answering Discord, connecting and linking) and `server/src/discord-tasks.ts` (task commands and buttons).

### AI helpers

1. On [console.groq.com/keys](https://console.groq.com/keys), create an API key.
2. Set it as `GROQ_API_KEY` in Vercel and redeploy.

Groq's free plan has a small daily limit for the whole site, listed on your [limits page](https://console.groq.com/settings/limits). Each person gets 10 answers a day, and demo accounts none. The versions without AI keep working when the limit is reached. People's names, email addresses, chat, commits and links are never added to what is sent; email addresses typed into a description are removed. The code is in `server/src/groq.ts` and `server/src/routes/ai.ts`.

## Adding a hackathon from a link

**Add hackathon** has a box for an Unstop or Devpost link. It only fills in the form; nothing is saved until the person adds the hackathon.

- **Unstop**: the server reads the name, format, registration deadline, team size and rounds from Unstop's public address. The person picks the round that ends with the submission. That address is not documented, so it can stop working; the form can always be filled in by hand.
- **Devpost**: its terms do not allow other sites to read its pages, so the person pastes the page's text. The deadline is found in the browser, or with AI when `GROQ_API_KEY` is set.

## Rate limits

Limits that protect accounts are counted in MongoDB (the `rate_limits` collection, cleaned up automatically), so they still apply after the server restarts or wakes from sleep. Anyone over a limit gets a `429` answer with a `Retry-After` header, and the app says how long to wait, for example "Too many failed sign-in attempts. Try again in 14 minutes."

| What | Limit |
| --- | --- |
| Wrong passwords for one account from one network | 10 per 15 minutes. Signing in correctly resets it |
| Wrong passwords for one account from anywhere | 50 per hour |
| Wrong passwords from one network, any account | 100 per 15 minutes |
| Wrong current password when changing it | 10 per 15 minutes per account |
| New accounts from one network | 30 per hour |
| Password reset requests from one network | 20 per hour |
| Verification and reset emails to one address | 5 per hour |
| Emailed links and Android sign-in codes checked from one network | 30 per 15 minutes |
| Demo accounts from one network | 30 per hour |
| All API requests | 600 per 5 minutes per signed-in account (per network when signed out) |
| Emailing the team | Once every 10 minutes per hackathon |
| GitHub refresh | Once every 30 seconds per project |
| Event details read from Unstop links | 20 per 10 minutes per account |

Limits per network are generous because everyone at a hackathon venue may share one Wi-Fi address; the per-account limits are what stop password guessing. The overall API limit is kept in memory (it runs on every request), so a restart gives a fresh allowance. To change any number, edit the constants at the top of `server/src/routes/auth.ts` and in `server/src/rate-limit.ts`.

## Scripts

Run these from the repo root.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API server (port 4000) and the React dev server (port 5173) together. |
| `npm run db` | Runs a local MongoDB on port 27017 with data in `.mongo-data/`. Only needed without Atlas. |
| `npm run build` | Builds the React app into `client/dist` and typechecks the server. |
| `npm start` | Runs the production server, which serves the API and the built app from one port. |
| `npm run typecheck` | Typechecks the client and the server. |
| `npm run lint` | Lints the client. |

## Deploying

Hackcrew runs on **Vercel** (website and API together, no server to keep awake) or as a single Node service on **Render**, Railway or any host. Both need a MongoDB that the host can reach, such as a free MongoDB Atlas cluster.

### Vercel

1. In MongoDB Atlas, create a free cluster in **Mumbai (aws ap-south-1)**, a database user, and allow `0.0.0.0/0` under **Network Access** (Vercel has no fixed IP addresses). Copy the connection string.
2. On [vercel.com](https://vercel.com), **Add New → Project** and import the GitHub repository. Leave the build settings alone: `vercel.json` sets them (`npm ci`, then `npm run vercel-build`).
3. Under **Environment Variables**, set `MONGODB_URI`, `SESSION_SECRET` (`openssl rand -base64 32`), `CRON_SECRET` (any long random string), `BREVO_API_KEY` and `EMAIL_FROM`, and, for Google and GitHub sign-in, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. `APP_URL` is optional: it defaults to the project's production address (`https://<project>.vercel.app`); set it if you add your own domain.
4. Deploy. Then register `https://<your address>/api/auth/google/callback` with Google and `https://<your address>/api/auth/github/callback` with GitHub, and rebuild the Android app with `HACKCREW_URL` set to the same address.

How it runs there: `npm run vercel-build` builds the site and bundles the Express app into one function (`server/scripts/build-vercel.mjs`, output in `.vercel/output`). Vercel serves the site from its CDN and runs the function for every `/api` request, in the `bom1` (Mumbai) region by default; set `VERCEL_FUNCTION_REGION` to put it next to a database elsewhere. Reminder emails are sent by a Vercel Cron job every day at 08:00 India time (once a day is the free plan's limit; reminders are days apart, so that is enough), which calls `/api/cron/reminders` with `CRON_SECRET`. For more frequent checks, add an outside scheduler such as cron-job.org with the `curl` command below.

Differences from a normal server: there is no background timer (the cron job replaces it), and the overall API limit is counted separately by each running copy of the function. The sign-in, sign-up and email limits are stored in MongoDB, so they apply in full. The free Hobby plan is for personal, non-commercial projects.

To check the Vercel build locally, run `npm run vercel-build` and look in `.vercel/output`.

### Render or another Node host

```bash
npm run build
npm start
```

Express serves both the API and the built React app from one port, so the app deploys as a single Node service (for example on Render or Railway). Built files in `/assets` are cached for a year (their names change with every build); the page, `sw.js` and the manifest are revalidated on every load, so a deploy reaches installed apps straight away.

- Set `NODE_ENV=production` (the `start` script does this), `MONGODB_URI`, `SESSION_SECRET` and `APP_URL` on the host.
- Serve it over **HTTPS**. In production the session cookie is marked `Secure`, so sign-in will not stick over plain HTTP.
- With Atlas, allow the host's outgoing IP addresses under **Network Access** (or `0.0.0.0/0` if the host has no fixed IP).
- Register `<APP_URL>/api/auth/google/callback` with Google and `<APP_URL>/api/auth/github/callback` with GitHub if you use them.
- Set `BREVO_API_KEY` (or `RESEND_API_KEY`) and `EMAIL_FROM` so verification, reset, invite and reminder emails are delivered.
- Reminder emails are checked every 15 minutes while the server is running. If your host puts the server to sleep, also set `CRON_SECRET` and have a scheduled job (for example cron-job.org, the host's cron feature or GitHub Actions) call this every 15 minutes (`GET` works too):

  ```bash
  curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-app.example.com/api/cron/reminders
  ```

  Each reminder is claimed in the database before it is sent, so running both never sends one twice.

## Screen sizes and browsers

The layout adapts to the width of the window rather than to particular devices:

| Width | Layout |
| --- | --- |
| Under 640px (phones) | One column. The main menu sits in its own scrollable row under the header. The project board shows one column at a time: swipe between columns or tap the column tabs above it |
| 640–1023px (tablets, narrow windows) | Two-column areas where they fit; the main menu stays in its own row so the header buttons never run off the screen |
| 1024–1440px | The full menu in the header; content stops at a readable width and is centred |
| Over 1440px (large monitors) | The same design, scaled up smoothly with the width (about 111% at 1920px, 125% from 2560px), and the page grows from 1152px to 1280px wide (from 1536px) so it uses the screen instead of sitting small in the middle |

On touch screens (phones and tablets, whatever their width) buttons, menu links and chips are at least 44px tall, small toggles answer to a tap around them, and text fields use 16px text so iPhone Safari does not zoom the page in. Text sizes are in `rem`, so they follow the text size people choose in their browser or phone settings. Full-height pages use the visible screen height (`dvh`), so mobile address bars do not cover the bottom.

### Supported browsers

The last two to three years of Chrome, Edge, Firefox, Safari (macOS and iOS) and Samsung Internet: in practice Chrome/Edge 111+, Safari 16.4+ (iOS 16.4+), Firefox 128+ and Samsung Internet 22+. These are the versions Tailwind CSS 4 needs. Older browsers get a notice at the bottom of the page asking them to update, because the styles cannot be drawn there. The Android app uses the phone's Chrome-based WebView, which updates through Google Play.

### Checking layouts

`npm run test:screens` opens every page in Chromium, Firefox and WebKit (the engine of Safari) at phone, tablet, laptop, desktop and large-monitor widths (320 to 2560px) and fails if a page scrolls sideways, anything sticks out of the screen or a touch target is too small. It also swipes and taps through the project board on a phone. It needs a MongoDB: `npm run db` first (or point `E2E_MONGODB_URI` at another database), and a one-time `npx playwright install` to download the browsers. Screenshots of every page and size are saved in `test-results/screens/`.

## Install as an app

Hackcrew is a Progressive Web App: no app store, nothing to pay, and it works on Android, iPhone, iPad, Windows, macOS, Linux and ChromeOS. Once it is deployed over HTTPS:

- **Android, or Chrome and Edge on a computer:** click **Install app** in the header (or the install icon in the address bar) and confirm.
- **iPhone and iPad:** open the site in Safari, tap **Install app** in the header for the steps, or tap **Share → Add to Home Screen** directly.

The installed app opens full screen from its own icon, and a long press on the icon offers shortcuts to My tasks, Projects and Friends.

How it behaves:

- **Updates:** each deploy is picked up when the app is opened or comes back to the foreground. A small notice says a new version is ready; **Reload now** switches to it. Nothing changes in the middle of someone's work.
- **Offline:** the app itself is saved on the device, so it opens without a connection and shows a "Can't reach Hackcrew" screen that retries by itself when the connection is back.
- **Privacy:** account data (hackathons, tasks, projects, profiles) is never stored by the app's offline cache; it always comes from the server.

The offline part (`client/public/sw.js`) only runs in a production build. To try it locally, run `npm run build` and then `npm start`, and open `http://localhost:4000` (browsers allow it on `localhost` without HTTPS). After changing `sw.js`, raise `VERSION` at its top so old caches are cleared.

## Android app

The `mobile/` folder builds Hackcrew as an Android app with [Capacitor](https://capacitorjs.com). The app is a native shell that opens your deployed Hackcrew site, so sign-in, data and every new deploy work exactly as on the web without publishing a new app version.

What the app adds on top of the website:

- Its own launcher icon (including Android's adaptive and round shapes) and a splash screen.
- The Android back button closes an open dialog, goes back a page, or leaves the app from the first page.
- Hackcrew links tapped in other apps open in the app. See [Links that open in the app](#links-that-open-in-the-app).
- Links to other sites open in the phone's browser; calendar exports open Android's share sheet (Google Calendar, Drive, …).
- The status bar follows the light or dark theme.
- A built-in "Can't reach Hackcrew" screen when there is no connection, which reconnects by itself.
- **Google and GitHub sign-in:** Google blocks its sign-in page inside apps, so the app opens it (and GitHub's) in the phone's browser. When it finishes, the browser hands a one-time code back to the app (`com.hacktrack.app://auth`). The code only works together with a secret the app kept (PKCE), expires after 2 minutes and works once. Connecting Google or GitHub to an existing account is done on the website.

### Build it

You need JDK 21 and the Android SDK (installing [Android Studio](https://developer.android.com/studio) gives you both), and `ANDROID_HOME` pointing at the SDK.

```bash
HACKCREW_URL=https://your-hackcrew-site.example.com npm run android:build
```

The APK is written to `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. Install it with `adb install` on a phone connected by USB, or send the file to a phone and open it (allow installing from that app when Android asks).

`HACKCREW_URL` is the deployed site the app opens; it is baked in when you build, so rebuild if it changes. Use your HTTPS address for real use. Other commands: `npm run android:sync` (apply changes to the Android project) and `npm run android:open` (open it in Android Studio to run it on an emulator or phone).

### Try it before deploying

- **Android emulator:** run `npm run dev`, then build without `HACKCREW_URL`. The app opens `http://10.0.2.2:5173`, which is the emulator's way of reaching your computer.
- **Phone on the same Wi-Fi:** run `npm run dev:phone` (the normal dev servers, reachable from other devices), find your computer's Wi-Fi address (`ip -4 addr` on Linux, `ipconfig` on Windows), then build with `HACKCREW_URL=http://<that address>:5173 npm run android:build`. Keep `npm run dev:phone` running while you use the app, and keep the phone on the same Wi-Fi. If the phone still can't connect, open `http://<that address>:5173` in the phone's browser: if that fails too, your computer's firewall is blocking port 5173. Plain `http` is allowed only for this kind of testing; always use `https` for real use, and Google and GitHub sign-in only work on the deployed site.

A build without `HACKCREW_URL` only works in the emulator; on a real phone it shows "Can't reach Hackcrew". The build prints a warning when that happens, and the app's offline screen shows the address it tried.

### Offer it as a download on the website

The home page (in the "Get the app" section) and the profile page show a **Download for Android** button with the version and size, and short install steps (allow your browser to install unknown apps; Play Protect may warn because the app is not from the Play Store). The button only appears once an APK has been published, and never inside the Android app itself. iPhone visitors are told how to add the website to their home screen instead.

To publish a new version:

1. Raise `versionCode` (by one) and `versionName` in `mobile/android/app/build.gradle`, so phones treat it as an update.
2. Build it for the deployed site, then publish it:

   ```bash
   HACKCREW_URL=https://hack-crew.vercel.app npm run android:release
   npm run android:publish
   ```

   `android:publish` copies the APK to `client/public/download/hackcrew.apk` with `hackcrew.json` (version, size, date) next to it, and refuses a build that does not open an `https` site.
3. Commit both files and deploy. The download is served with the Android package type, is never cached by the app's offline support, and is checked for a newer build on every download.

The published APK is signed with the release key (next section). Updates install over the old app only when they are signed with the same key. Version 1.2 and older were signed with a debug key, so people who have one of those uninstall it once before installing 1.3 or newer.

**Telling people with an older app.** The app loads its pages from the site, so once a new version is deployed, older apps show a notice with the steps for that phone: a normal update from 1.3 or newer, a reinstall from 1.2 or older. To reach people who have not opened the app, press **Notify older apps** on the admin page (`/admin`, for accounts in `ADMIN_EMAILS`). It goes to phones with notifications on, once per version.

Each version adds a few MB to the git history; for many versions, attaching the APK to a GitHub release is lighter.

### The signing key

`mobile/android/hackcrew-release.jks` is the key and `mobile/android/keystore.properties` holds its password. Both are git-ignored: **back up both files somewhere safe and private.** Without them nobody can update the app; everyone would have to uninstall and install a new one. To make a key for a new project:

```bash
keytool -genkeypair -keystore mobile/android/hackcrew-release.jks -alias hackcrew -keyalg RSA -keysize 4096 -validity 10950
```

and write `keystore.properties`:

```
storeFile=hackcrew-release.jks
storePassword=...
keyAlias=hackcrew
keyPassword=...
```

### Links that open in the app

With the app installed (1.3 or newer, Android 12 or newer for the automatic check), tapping a Hackcrew link in another app opens that page in the app instead of the browser. Two things must agree:

- `client/public/.well-known/assetlinks.json` on the site names the app and the SHA-256 fingerprint of its signing key. If the key changes, or Google Play signs the app (Play Console → App integrity shows that key), add that fingerprint.
- The `autoVerify` link filter in `AndroidManifest.xml` lists the pages. A new top-level page needs a line there and a new app version. `/api`, `/login` and `/download` are left out so Google and GitHub sign-in in the browser are not interrupted; for the same reason those sign-ins return through `/login?next=`.

Android checks the site when the app is installed, so deploy the site first. To see the result: `adb shell pm get-app-links com.hacktrack.app` should say `verified`. Some apps show links in their own built-in browser first, and typing the address in a browser always stays there.

### Publish on Google Play

1. Set up the signing key as above; it serves as the upload key.
2. Raise `versionCode` (and `versionName`) in `mobile/android/app/build.gradle` for every upload, then run:

   ```bash
   HACKCREW_URL=https://your-hackcrew-site.example.com npm run android:release
   ```

3. Upload `mobile/android/app/build/outputs/bundle/release/app-release.aab` in the [Google Play Console](https://play.google.com/console) (a one-time $25 developer account). A signed APK for sharing directly is in `outputs/apk/release/`.

To change the icon or splash screen, edit the SVGs in `mobile/assets/` and run `sh mobile/assets/generate.sh` (needs ImageMagick).

## Project structure

```
client/
  index.html                Page shell and fonts
  vite.config.ts            Dev server; forwards /api to the Express server
  src/
    main.tsx                Routes; signed-out visitors are sent to /login
    index.css               Design tokens (colours, fonts) and shared .btn / .field styles
    pages/                  Home page (/), Dashboard, hackathon page, Projects, project page, My tasks, Stats, Friends, profile,
                            public profile, login, invite,
                            email confirmation, forgot and reset password, not found
    components/             Timeline, list rows, add/edit form, task checklist, notifications, header
    components/hackathon/   Hackathon page sections: dates, team, reminders, submission, result, project
    components/ErrorScreen.tsx  Error screens for every kind of failure, and the inline "could not load" message
    components/Loading.tsx  Loading bar, app start screen, spinner and page skeletons
    components/project/     Project page sections: board, card editor, milestones, people, activity, details, GitHub
    lib/project.ts          Board columns, project statuses and date helpers
    lib/api.ts              Every request the client makes to the server
    lib/types.ts            Hackathon types shared with the server
    lib/pwa.ts              Service worker registration, install prompt and update notice
    lib/native.ts           Android app only: back button, links, calendar sharing, status bar, Google and GitHub sign-in
  public/
    manifest.webmanifest    App name, icons, colours and shortcuts for installing
    sw.js                   Service worker: offline app shell and updates (production builds only)
    icons/                  App icons (any and maskable) and the iPhone home screen icon
mobile/
  capacitor.config.ts       App id, name, the site it opens (HACKCREW_URL) and splash settings
  scripts/prepare.mjs       Writes the built-in offline page with the site address
  assets/                   Icon and splash sources, and generate.sh to render them
  android/                  The Android Studio project (Capacitor), including signing for Play
server/
  scripts/build-vercel.mjs  Packages the site and the API for Vercel (npm run vercel-build)
  src/
    app.ts                  Express app, error handling, serves client/dist in production
    index.ts                Starts the server, the reminder timer and the username backfill
    vercel.ts               Entry point on Vercel: the same app as one serverless function
    env.ts                  Loads .env.local and exposes settings
    db.ts                   MongoDB connection and indexes
    models.ts               Document types and request validation
    session.ts              Signed session cookies
    auth-middleware.ts      Rejects requests without a valid session
    sample-data.ts          Sample hackathons for new accounts and demos, and the demo project
    mailer.ts, emails.ts    Sending email (Brevo, Resend or the log) and every email's wording
    tokens.ts               Single-use links for email confirmation and password reset
    rate-limit.ts           Rate limits counted in MongoDB, and the overall API limit
    reminders.ts            Finds and sends due reminder emails
    calendar.ts             Builds .ics calendar files
    oauth-account.ts        Rules for linking Google and GitHub accounts
    usernames.ts            Username rules, suggestions and the start-up backfill
    routes/auth.ts          Sign up, sign in, email confirmation, password reset, profile, demo, Google, GitHub
    routes/hackathons.ts    Hackathons, tasks, team, team emails, calendar files, My tasks
    routes/invites.ts       Viewing and accepting team invites
    routes/notifications.ts Notifications worked out from deadlines, tasks and team activity
    routes/cron.ts          Endpoint for scheduled reminder runs
    routes/profile.ts       Profile settings and public profiles
    routes/friends.ts       Friend requests and friend lists
    routes/projects.ts      Projects, board cards, milestones, invitations, GitHub sync, project My tasks
    github.ts               Reads public GitHub repositories
    held-invites.ts         Invitations that wait until a friend request is accepted
    social-links.ts         Profile link platforms and link checks
```

## API

All endpoints are under `/api`, take and return JSON, and report problems as `{ "error": "message" }`. Signing in sets an HTTP-only `session` cookie, which the hackathon endpoints require.

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/auth/signup` | Create an account (`name`, `email`, `password` of 8+ characters, optional `username`) and sign in. |
| `POST` | `/api/auth/login` | Sign in with `login` (email or username) and `password`. |
| `POST` | `/api/auth/logout` | Sign out. |
| `GET` | `/api/auth/me` | The signed-in user, or 401. |
| `PATCH` | `/api/auth/me` | Change your display name (`name`) and/or `username`. |
| `DELETE` | `/api/auth/me` | Delete your account and its hackathons. Needs `confirmEmail` (your email, or `delete` for demo accounts) and `password` for password accounts. |
| `POST` | `/api/auth/password` | Change your password (`currentPassword`, `newPassword`). Signs out your other devices. |
| `POST` | `/api/auth/logout-all` | Sign out of every device. |
| `POST` | `/api/auth/demo` | Start a demo session in a new throwaway account. |
| `GET` | `/api/auth/google` | Start Google sign-in (browser redirect). With `?link=1`, connect Google to the signed-in account instead; with `?app=<PKCE challenge>`, sign in to the Android app. |
| `DELETE` | `/api/auth/google` | Disconnect Google from your account (only if it also has a password or GitHub). |
| `GET` | `/api/auth/google/callback` | Where Google returns after sign-in. |
| `GET` | `/api/auth/github` | Start GitHub sign-in; takes the same `?link=1` and `?app=` options as Google. |
| `DELETE` | `/api/auth/github` | Disconnect GitHub from your account (only if it also has a password or Google). |
| `GET` | `/api/auth/github/callback` | Where GitHub returns after sign-in. |
| `POST` | `/api/auth/app-login` | Android app: finish a Google or GitHub sign-in with the one-time `token` from the browser and the app's `verifier`. |
| `GET` | `/api/hackathons` | List your hackathons, newest first. |
| `POST` | `/api/hackathons` | Create a hackathon. |
| `POST` | `/api/hackathons/import` | Create up to 100 hackathons at once (`{ "hackathons": [...] }`). |
| `POST` | `/api/hackathons/samples` | Add the sample hackathons to your account. |
| `GET` | `/api/hackathons/:id` | Get one hackathon. |
| `PUT` | `/api/hackathons/:id` | Replace a hackathon's editable fields. |
| `DELETE` | `/api/hackathons/:id` | Delete a hackathon (owner only). |
| `PATCH` | `/api/hackathons/:id/tasks/:taskId` | Tick a task on or off (`completed`). |
| `POST` | `/api/hackathons/:id/team` | Invite a teammate by `email`, a friend by `friendId`, or anyone by `username`, with a `role` (owner only). With `username`, someone who is not a friend gets a friend request first (`awaitingFriend: true`). |
| `DELETE` | `/api/hackathons/:id/team/:operativeId` | Remove a teammate (owner), or leave the team (yourself). |
| `POST` | `/api/hackathons/:id/email-team` | Email everyone on the team a status update (`note` optional; once per 10 minutes). |
| `GET` | `/api/hackathons/:id/calendar.ics` | Calendar file with the hackathon's key dates. |
| `GET` | `/api/hackathons/calendar.ics` | Calendar file with every key date of all your hackathons. |
| `GET` | `/api/hackathons/my-tasks` | Tasks assigned to you across all hackathons. |
| `GET` | `/api/invites/:token` | What an invite is for (works signed out). |
| `POST` | `/api/invites/:token/accept` | Join the team with the signed-in account. |
| `GET` | `/api/notifications` | Your notifications. |
| `POST` | `/api/notifications/read-all` | Mark all notifications read. |
| `POST` | `/api/auth/resend-verification` | Email the confirmation link again. |
| `POST` | `/api/auth/verify-email` | Confirm an email address (`token`). |
| `POST` | `/api/auth/forgot-password` | Email a password reset link (`email`). Always answers the same way. |
| `POST` | `/api/auth/reset-password` | Set a new password (`token`, `newPassword`) and sign out other devices. |
| `POST` | `/api/cron/reminders` | Send due reminder emails. Needs `Authorization: Bearer <CRON_SECRET>`. |
| `POST` | `/api/telegram/link` | A one-time link that connects a Telegram chat to your account. |
| `POST` | `/api/telegram/webhook` | Where Telegram delivers messages; needs the secret header set when the webhook was registered. |
| `GET`, `POST`, `DELETE` | `/api/discord`, `/api/discord/link` | Your linked Discord account: see it, get a code, unlink it. |
| `POST` | `/api/discord/messages` | Get your notifications as private Discord messages; remove the device to stop them. |
| `GET`, `POST`, `DELETE` | `/api/hackathons/:id/discord`, `/api/projects/:id/discord` | The Discord channel of a hackathon or project: see it, get a code (lead or owner), disconnect it (lead or owner). |
| `POST` | `/api/discord/interactions` | Where Discord sends commands and button presses; needs Discord's signature. |
| `GET` | `/api/ai` | Whether the AI helpers are on, and how many answers you have left today. |
| `POST` | `/api/ai/tasks/:hackathonId`, `/api/ai/write-up/:projectId`, `/api/ai/questions/:projectId` | An AI suggestion; nothing is saved. |
| `GET` | `/api/profile/me` | Your profile settings and every hackathon you are on, with which ones are hidden. |
| `PATCH` | `/api/profile/me` | Change `isPublic`, `handle`, `bio`, `hiddenHackathonIds`, `shownProjectIds` or `links` (platform id to username or URL; empty string removes). |
| `GET` | `/api/friends` | Your friends and pending requests either way. |
| `GET` | `/api/friends/search?q=` | People whose username starts with `q` (2+ characters). |
| `POST` | `/api/friends/requests` | Send a friend request (`username`). |
| `POST` | `/api/friends/requests/:id/accept` | Accept a request sent to you. |
| `DELETE` | `/api/friends/requests/:id` | Decline a request, or cancel one you sent. |
| `DELETE` | `/api/friends/:userId` | Remove a friend. |
| `GET` | `/api/invites/mine` | Team invites sent to your account by friends. |
| `POST` | `/api/invites/by-id/:id/accept` | Join a team from a friend's invite. |
| `DELETE` | `/api/invites/by-id/:id` | Decline a friend's team invite. |
| `GET` | `/api/profile/:handle` | A public profile; works without signing in, 404 if it is private or unknown. |
| `GET` | `/api/projects` | Your projects, most recently changed first. `?hackathonId=` narrows to one hackathon. |
| `POST` | `/api/projects` | Create a project (`title`, optional `tagline`, `description`, `status`, `hackathonId`, `techStack`, `links`, `startDate`, `targetDate`, and `addTeammates` to add the hackathon's teammates). |
| `GET` | `/api/projects/my-tasks` | Project cards assigned to you. |
| `GET` | `/api/projects/:id` | One project with its board, milestones, people and activity. |
| `PATCH` | `/api/projects/:id` | Change any of the project's details. |
| `DELETE` | `/api/projects/:id` | Delete a project (owner only). |
| `POST` | `/api/projects/:id/tasks` | Add a card (`title`, optional `column`, `priority`, `assigneeId`, `dueDate`, `milestoneId`, `notes`). |
| `PATCH` | `/api/projects/:id/tasks/:taskId` | Move, assign or edit a card; send only the fields that changed. |
| `DELETE` | `/api/projects/:id/tasks/:taskId` | Delete a card. |
| `POST` | `/api/projects/:id/milestones` | Add a milestone (`title`, optional `dueDate`). |
| `PATCH` | `/api/projects/:id/milestones/:milestoneId` | Rename, re-date or tick off (`done`) a milestone. |
| `DELETE` | `/api/projects/:id/milestones/:milestoneId` | Delete a milestone; its cards stay. |
| `GET` | `/api/projects/:id/candidates` | Friends and linked-hackathon teammates the owner can add. |
| `POST` | `/api/projects/:id/members` | Invite someone (`userId` of a friend or linked-hackathon teammate, or any `username`; owner only). Answers with `awaitingFriend: true` when they get a friend request first. |
| `DELETE` | `/api/projects/:id/members/:userId` | Remove a collaborator (owner), or leave (yourself). |
| `DELETE` | `/api/projects/:id/invites/:userId` | Withdraw an invitation (owner only). |
| `GET` | `/api/projects/invites/mine` | Project invitations waiting for you. |
| `POST` | `/api/projects/:id/invite/accept` | Accept a project invitation and join. |
| `DELETE` | `/api/projects/:id/invite` | Decline a project invitation. |
| `POST` | `/api/projects/:id/github/sync` | Read the linked GitHub repository and move cards whose pull request was merged to Done. Returns the saved copy if it was read in the last 30 seconds. |

`PUT /api/hackathons/:id` must include the `version` it was loaded with. If someone saved a newer version in the meantime, it answers `409` with the latest copy in `hackathon`.

A hackathon you are not on the team of, or a project you are not on, always returns 404.

## Data model

- **`users`**: one document per account with email (unique), name, bcrypt password hash and/or Google and GitHub ids, `emailVerified`, `sessionVersion`, username (`handle`, unique, lower case), public profile settings (`profilePublic`, `bio`, `hiddenHackathonIds`, `profileProjectIds`), and for demo accounts `isDemo` and `expiresAt`. Each session cookie records the `sessionVersion` it was issued for, and the server rejects it once that number changes, which is how all of an account's sessions are signed out at once.
- **`hackathons`**: one document per hackathon, owned by a user (`ownerId`) and shared with the accounts in `memberIds`, with its tasks, team list, submission links, result and reminder settings embedded. `version` increases on every edit. `remindersSent` records which reminder emails went out. Demo hackathons also carry `expiresAt`. Hackathons saved before these fields existed get defaults when they are read.
- **`projects`**: one document per project, owned by a user (`ownerId`) and shared with `memberIds` (with who invited each person in `members`), with its cards (`tasks`), milestones, the latest 100 activity lines, invitations not yet answered (`pendingInvites`, each marked `waitingForFriendship` until a friend request is accepted) and the last copy read from GitHub (`github`) embedded. Cards are changed one at a time with targeted updates, so two people moving different cards never overwrite each other. `hackathonId` links it to a hackathon. Demo projects carry `expiresAt`.
- **`friendships`**: one document per pair of people (`pairKey` is their two ids sorted, unique), `pending` until the other person accepts.
- **`invites`**: pending team invites (invites to an account also record `inviteeUserId`; ones waiting on a friend request carry `waitingForFriendship` and stay hidden from the invitee until it is accepted). Only a hash of the link's token is stored, and invites expire after 14 days.
- **`tokens`**: single-use email confirmation (2 days) and password reset (1 hour) links, also stored as hashes and deleted automatically when they expire.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| "Too many failed sign-in attempts" or another "Try again in …" message | A rate limit was reached; wait the time shown. To clear limits during development, delete the documents in the `rate_limits` collection and restart the server. See [Rate limits](#rate-limits). |
| "The app cannot reach its database right now" on the login page, or `Cannot reach MongoDB` in the server log | MongoDB is not reachable. Locally, run `npm run db`. With Atlas, check `MONGODB_URI` and that your current IP is allowed under **Network Access**. |
| `SESSION_SECRET must be set` | Add a `SESSION_SECRET` of at least 32 characters to `.env.local` and restart. |
| Changes to `.env.local` have no effect | The server reads it only at startup. Stop `npm run dev` and start it again. |
| "Google sign-in is not set up yet" | Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, see [Google sign-in](#google-sign-in). |
| Google shows `redirect_uri_mismatch` | The redirect URI registered with Google must exactly match `<APP_URL>/api/auth/google/callback`. |
| "GitHub sign-in is not set up yet" | Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, see [GitHub sign-in](#github-sign-in). |
| GitHub says "The redirect_uri is not associated with this application" | Add `<APP_URL>/api/auth/github/callback` to the OAuth app's redirect URIs. |
| "Your GitHub account has no verified primary email" | Verify the primary address at github.com/settings/emails, then try again. |
| Signed in but immediately signed out again in production | The site is served over plain HTTP. Use HTTPS. |
| Emails do not arrive | Check the server terminal: with `EMAIL_TRANSPORT=log` or no API key they are printed there. Otherwise look for a "was not sent" line with the service's answer. With Brevo, `EMAIL_FROM` must be a verified sender and the API key must be active; also check the recipient's spam folder. With Resend, the sender must be on a verified domain, and `onboarding@resend.dev` only delivers to your own Resend account address. |
| Reminder emails never arrive | They go only to team members with accounts, only while the hackathon is not submitted, and only once the deadline is within a chosen number of days. If the host sleeps, set up the cron call described under [Deploying](#deploying). |

## Known limitations

- Hackathons can only be linked to Google Calendar one date at a time, or by downloading a calendar file; there is no live calendar sync.
- Notifications are shown in the app only; apart from reminders and team updates there are no notification emails or push notifications.
- Project cards cannot be put in a custom order inside a column (they are sorted by priority, then due date), and project milestones are not in the calendar files yet.
- The board does not update live: changes teammates make appear when the page is reloaded or you make a change yourself.
- GitHub: only public repositories, and merged pull requests are noticed when the project page is opened or refreshed (there is no webhook), so a card can stay in its column until someone opens the project.
