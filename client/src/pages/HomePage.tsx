import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  Bell,
  CalendarPlus,
  CheckCircle2,
  GitPullRequest,
  ListChecks,
  Moon,
  Smartphone,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { Wordmark } from '@/components/Navbar';
import { AndroidDownload } from '@/components/AndroidDownload';
import { useStartDemo } from '@/components/DemoProgress';

const GITHUB_URL = 'https://github.com/SoWmIyA-R-2007/Hackcrew';

/** Marks [data-reveal] elements visible as they scroll into view, once each */
function useReveal() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const els = root.current?.querySelectorAll<HTMLElement>('[data-reveal]') ?? [];
    if (!('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('is-visible');
            observer.unobserve(e.target);
          }
        }),
      { threshold: 0.15, rootMargin: '0px 0px -40px 0px' }
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);
  return root;
}

const delay = (ms: number) => ({ '--reveal-delay': `${ms}ms` }) as React.CSSProperties;
const at = (s: number) => ({ '--at': `${s}s` }) as React.CSSProperties;

// --- Hero: an animated schedule like the one on the dashboard ---------------------------------------------

const HERO_ROWS = [
  { name: 'Climate Challenge', left: 4, width: 34, fill: 100, bar: 'bg-ok', soft: 'bg-ok-soft', marks: [2, 40] },
  { name: 'AI Innovators', left: 26, width: 46, fill: 62, bar: 'bg-accent', soft: 'bg-accent-soft', marks: [22, 78] },
  { name: 'CyberOps Summit', left: 44, width: 40, fill: 30, bar: 'bg-accent', soft: 'bg-accent-soft', marks: [88] },
  { name: 'FinTech Sprint', left: 66, width: 30, fill: 0, bar: 'bg-ink-3', soft: 'bg-sunken', marks: [62] },
];

const HeroSchedule: React.FC = () => (
  <div className="relative">
    <div className="relative rounded-2xl border border-rule bg-surface shadow-[0_24px_60px_-28px_rgba(24,33,58,0.35)] p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <p className="font-display font-semibold">Schedule</p>
        <p className="text-xs text-ink-3">4 hackathons · 2 overlap this month</p>
      </div>
      <div className="relative mt-9 space-y-3.5" aria-hidden="true">
        {/* Today */}
        <span className="animate-today absolute -top-2 -bottom-2 w-0.5 -translate-x-1/2 bg-highlight z-10" style={{ ['--today' as string]: '58%' }}>
          <span className="absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-highlight px-1.5 text-[0.6875rem] font-semibold text-highlight-ink">
            Today
          </span>
        </span>
        {HERO_ROWS.map((r, i) => (
          <div key={r.name} className="grid grid-cols-[6.5rem_1fr] sm:grid-cols-[8rem_1fr] items-center gap-3">
            <span className="truncate text-xs sm:text-sm text-ink-2">{r.name}</span>
            <div className="relative h-5">
              <span
                className={`animate-grow-x absolute inset-y-0 rounded-full overflow-hidden ${r.soft}`}
                style={{ left: `${r.left}%`, width: `${r.width}%`, animationDelay: `${200 + i * 120}ms` }}
              >
                <span className={`absolute inset-y-0 left-0 ${r.bar}`} style={{ width: `${r.fill}%` }} />
              </span>
              {r.marks.map((m, j) => (
                <span
                  key={m}
                  className="animate-pop absolute top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-ink border-2 border-surface"
                  style={{ left: `${m}%`, animationDelay: `${900 + i * 120 + j * 80}ms` }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>

    {/* Notes the app would show */}
    <div
      className="animate-float absolute left-4 sm:left-8 -bottom-10 flex items-center gap-2.5 rounded-xl border border-rule bg-surface px-3.5 py-2.5 shadow-lg"
      style={{ ['--float-delay' as string]: '1.3s' }}
      aria-hidden="true"
    >
      <span className="grid place-items-center w-8 h-8 rounded-full bg-warn-soft text-warn">
        <Bell className="w-4 h-4" />
      </span>
      <span className="text-sm leading-tight">
        <span className="block font-medium">AI Innovators</span>
        <span className="block text-xs text-ink-3">Submission due in 3 days</span>
      </span>
    </div>
    <div
      className="animate-float absolute right-4 sm:right-8 -top-9 flex items-center gap-2.5 rounded-xl border border-rule bg-surface px-3.5 py-2.5 shadow-lg"
      style={{ ['--float-delay' as string]: '1.8s' }}
      aria-hidden="true"
    >
      <span className="flex -space-x-2">
        {['AV', 'SR', 'KP'].map((n, i) => (
          <span
            key={n}
            className={`grid place-items-center w-7 h-7 rounded-full ring-2 ring-surface text-[0.6875rem] font-semibold ${
              ['bg-accent-soft text-accent', 'bg-ok-soft text-ok', 'bg-warn-soft text-warn'][i]
            }`}
          >
            {n}
          </span>
        ))}
      </span>
      <span className="text-xs">
        <span className="font-medium">Devon</span> joined your team
      </span>
    </div>
  </div>
);

// --- Feature scenes ----------------------------------------------------------------------------------------

const Card: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`rounded-2xl border border-rule bg-surface p-5 sm:p-6 ${className}`}>{children}</div>
);

/** A card moves across the board and its pull request gets merged on the way */
const BoardScene: React.FC = () => (
  <Card className="scene">
    <div className="grid grid-cols-3 gap-2 text-xs font-semibold text-ink-2" aria-hidden="true">
      {['To do', 'In progress', 'Done'].map((c) => (
        <span key={c} className="px-1">
          {c}
        </span>
      ))}
    </div>
    <div className="relative mt-2 grid grid-cols-3 gap-2" aria-hidden="true">
      {[0, 1, 2].map((c) => (
        <div key={c} className="rounded-xl bg-sunken p-1.5 space-y-1.5 min-h-40">
          {c === 0 && <div className="rounded-lg bg-surface border border-rule h-12" />}
          {c === 1 && <div className="rounded-lg bg-surface border border-rule h-9" />}
          {c === 2 && (
            <>
              <div className="rounded-lg bg-surface border border-rule h-9 opacity-70" />
              <div className="rounded-lg bg-surface border border-rule h-9 opacity-70" />
            </>
          )}
        </div>
      ))}
      {/* The travelling card: one column wide */}
      <div className="animate-card-travel absolute left-0 bottom-1.5 w-[calc((100%-1rem)/3)] px-1.5">
        <div className="rounded-lg bg-surface border border-accent shadow-md p-2">
          <p className="text-[0.6875rem] sm:text-xs font-medium leading-snug">Login with Google</p>
          <span className="animate-pr-merge mt-1.5 inline-flex items-center gap-1 rounded px-1 py-0.5 text-[0.625rem] sm:text-[0.6875rem] font-medium">
            <GitPullRequest className="w-3 h-3" /> #42
          </span>
        </div>
      </div>
    </div>
  </Card>
);

/** A friend request turns into a teammate */
const CrewScene: React.FC = () => (
  <Card className="scene space-y-3">
    <div className="animate-step flex items-center gap-3 rounded-xl bg-sunken px-3 py-2.5" style={at(0)}>
      <span className="grid place-items-center w-9 h-9 rounded-full bg-accent-soft text-accent">
        <UserPlus className="w-4 h-4" />
      </span>
      <p className="text-sm">
        You invited <span className="font-medium">@devon</span> to <span className="font-medium">Team Nova</span>
      </p>
    </div>
    <div className="animate-step flex items-center gap-3 rounded-xl bg-sunken px-3 py-2.5" style={at(1.2)}>
      <span className="grid place-items-center w-9 h-9 rounded-full bg-warn-soft text-warn text-xs font-semibold">DM</span>
      <p className="text-sm flex-1">
        Not friends yet, so Devon gets a <span className="font-medium">friend request</span> first
      </p>
    </div>
    <div className="animate-step flex items-center gap-3 rounded-xl bg-sunken px-3 py-2.5" style={at(2.4)}>
      <span className="grid place-items-center w-9 h-9 rounded-full bg-ok-soft text-ok">
        <CheckCircle2 className="w-4 h-4" />
      </span>
      <p className="text-sm">
        Devon accepts and the team invitation arrives
      </p>
    </div>
    <div className="animate-step flex items-center justify-between gap-3 rounded-xl border border-ok bg-ok-soft px-3 py-2.5" style={at(3.6)}>
      <p className="text-sm font-medium text-ok">Team Nova · 4 members</p>
      <span className="flex -space-x-2">
        {['AV', 'SR', 'KP', 'DM'].map((n) => (
          <span key={n} className="grid place-items-center w-7 h-7 rounded-full ring-2 ring-ok-soft bg-surface text-[0.6875rem] font-semibold text-ink-2">
            {n}
          </span>
        ))}
      </span>
    </div>
  </Card>
);

/** Reminder emails arrive 7, 3 and 1 days before the deadline */
const ReminderScene: React.FC = () => (
  <Card className="scene space-y-2.5">
    {[
      { days: 7, note: 'Repository and demo video still missing' },
      { days: 3, note: '5 tasks open, 2 assigned to you' },
      { days: 1, note: 'Ready to submit? Everything is checked' },
    ].map((r, i) => (
      <div key={r.days} className="animate-step flex items-start gap-3 rounded-xl border border-rule px-3 py-2.5" style={at(i * 1.3)}>
        <span className={`grid place-items-center w-9 h-9 rounded-full shrink-0 ${r.days === 1 ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn'}`}>
          <Bell className="w-4 h-4" />
        </span>
        <span className="text-sm">
          <span className="block font-medium">
            AI Innovators is due in {r.days} {r.days === 1 ? 'day' : 'days'}
          </span>
          <span className="block text-ink-3">{r.note}</span>
        </span>
      </div>
    ))}
  </Card>
);

/** The profile heatmap filling in, week by week */
const HEAT = Array.from({ length: 26 * 7 }, (_, i) => {
  const week = Math.floor(i / 7);
  // Bursts of activity around hackathon weekends, like a real year
  const burst = [3, 4, 9, 10, 11, 16, 20, 21, 24].includes(week);
  const v = (i * 37) % 11;
  return burst ? (v > 7 ? 4 : v > 3 ? 3 : 2) : v > 8 ? 1 : 0;
});

const HeatScene: React.FC = () => (
  <Card className="scene">
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="grid place-items-center w-10 h-10 rounded-full bg-accent-soft text-accent text-sm font-semibold">AV</span>
        <div>
          <p className="font-medium leading-tight">@alex-vance</p>
          <p className="text-xs text-ink-3">hack-crew.vercel.app/u/alex-vance</p>
        </div>
      </div>
      <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-highlight px-2.5 py-1 text-xs font-semibold text-highlight-ink">
        <Trophy className="w-3.5 h-3.5" /> 2nd place
      </span>
    </div>
    <div className="mt-4 grid grid-flow-col grid-rows-7 gap-[3px]" style={{ gridTemplateColumns: 'repeat(26, minmax(0, 1fr))' }} aria-hidden="true">
      {HEAT.map((level, i) => (
        <span
          key={i}
          className={`animate-heat aspect-square rounded-[2px] ${['bg-heat-0', 'bg-heat-1', 'bg-heat-2', 'bg-heat-3', 'bg-heat-4'][level]}`}
          style={at(Math.floor(i / 7) * 0.06)}
        />
      ))}
    </div>
  </Card>
);

const SHOWCASE = [
  {
    eyebrow: 'Project board',
    title: 'Split the build, watch it move',
    text: 'Every project gets a board with Backlog, To do, In progress, In review and Done, plus milestones and an activity log. Link a public GitHub repository and a card moves to Done by itself when its pull request is merged.',
    scene: <BoardScene />,
  },
  {
    eyebrow: 'Your crew',
    title: 'Invite friends by username',
    text: 'Add friends once, then bring them into any hackathon or project in one click. Invite someone who is not your friend yet and they get a friend request first; the invitation arrives as soon as they accept. Their email is never shown to the team.',
    scene: <CrewScene />,
  },
  {
    eyebrow: 'Reminders',
    title: 'Never miss a submission',
    text: 'Everyone on the team is emailed 7, 3 and 1 days before the deadline (you choose the days), with what is still open. Reminders stop once you submit. Export every deadline to Google Calendar or any calendar app.',
    scene: <ReminderScene />,
  },
  {
    eyebrow: 'Public profile',
    title: 'Show what you have built',
    text: 'Your profile turns a year of hackathons into a heatmap, with the results, prizes and projects you choose to share. Send the link with your résumé; anyone can open it without an account.',
    scene: <HeatScene />,
  },
];

const MORE = [
  { icon: ListChecks, title: 'Submission checklist', text: 'Repository, demo video, deck and project page, checked off before the deadline.' },
  { icon: CalendarPlus, title: 'Every key date', text: 'Registration, kickoff, submission, shortlist and finals, one tap to your calendar.' },
  { icon: Trophy, title: 'Results and stats', text: 'Placements, prizes and your win rate across every hackathon you entered.' },
  { icon: Users, title: 'Shared with the team', text: 'Teammates see and edit the same hackathon; nobody overwrites anyone else.' },
  { icon: Smartphone, title: 'On your phone', text: 'Install it from the browser or use the Android app; it opens like any other app.' },
  { icon: Moon, title: 'Light and dark', text: 'Follows your system setting, on every screen size from phones to wide monitors.' },
];

const STEPS = [
  { title: 'Add your hackathons', text: 'Dates, problem statement, tracks and links, or start from the demo.' },
  { title: 'Bring your crew', text: 'Invite teammates by username and split the work into tasks and cards.' },
  { title: 'Ship and look back', text: 'Submit on time, record the result, and share your profile.' },
];

// --- Page --------------------------------------------------------------------------------------------------

export default function HomePage() {
  const root = useReveal();
  const demo = useStartDemo('/dashboard');

  useEffect(() => {
    document.title = 'Hackcrew: hackathons, teams and deadlines in one place';
    return () => {
      document.title = 'Hackcrew';
    };
  }, []);


  const ctas = (centered = false) => (
    <div className={`flex flex-col sm:flex-row gap-3 ${centered ? 'sm:justify-center' : ''}`}>
      <Link to="/login?mode=signup" className="btn btn-primary h-12 px-6 text-base">
        Create your free account <ArrowRight className="w-4 h-4" />
      </Link>
      <button type="button" onClick={demo.start} disabled={demo.starting} className="btn btn-secondary h-12 px-6 text-base">
        Try the demo, no account needed
      </button>
    </div>
  );

  return (
    <div ref={root} className="min-h-dvh bg-paper text-ink overflow-x-clip">
      <header className="sticky top-0 z-40 bg-paper/85 backdrop-blur border-b border-rule">
        <div className="max-w-6xl 2xl:max-w-7xl mx-auto h-16 px-4 sm:px-6 flex items-center gap-4">
          <Link to="/" className="tap-area shrink-0 rounded-md" aria-label="Hackcrew home">
            <Wordmark />
          </Link>
          <nav aria-label="Sections" className="hidden md:flex items-center gap-1 text-sm">
            {[
              ['#features', 'Features'],
              ['#how', 'How it works'],
              ['#app', 'Get the app'],
            ].map(([href, label]) => (
              <a key={href} href={href} className="tap px-3 h-8 inline-flex items-center rounded-lg text-ink-2 hover:text-ink hover:bg-sunken">
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/login" className="btn btn-ghost">
              Sign in
            </Link>
            <Link to="/login?mode=signup" className="btn btn-primary hidden min-[360px]:inline-flex">
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 pt-12 sm:pt-20 pb-20 sm:pb-28 grid lg:grid-cols-[1.05fr_1fr] gap-14 lg:gap-12 items-center">
          <div>
            <p className="animate-rise inline-flex items-center gap-2 rounded-full border border-rule bg-surface px-3 py-1 text-xs font-medium text-ink-2">
              <span className="w-1.5 h-1.5 rounded-full bg-ok" /> Free for hackathon teams
            </p>
            <h1 className="mt-5 font-display text-[2.5rem] leading-[1.05] sm:text-6xl font-semibold tracking-tight">
              Every hackathon your crew enters, on{' '}
              <span className="marker px-1 -mx-1 whitespace-nowrap">one timeline</span>.
            </h1>
            <p className="mt-5 text-lg text-ink-2 max-w-xl">
              Hackcrew keeps your deadlines, problem statements, tasks and teammates together, so the team knows what is
              due, who is on it and how close you are to submitting.
            </p>
            <div className="mt-8">{ctas()}</div>
            {demo.error ? (
              <p className="mt-3 text-sm text-danger" role="alert">
                {demo.error}
              </p>
            ) : (
              <p className="mt-3 text-sm text-ink-3">No card, no setup. The demo account deletes itself after 24 hours.</p>
            )}
          </div>
          <div className="px-3 sm:px-8 lg:px-0">
            <HeroSchedule />
          </div>
        </section>

        {/* Showcase */}
        <section id="features" className="scroll-mt-20 border-t border-rule bg-surface/40">
          <div className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
            <div data-reveal className="max-w-2xl">
              <p className="text-sm font-semibold text-accent">What it does</p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-semibold tracking-tight">
                From the first registration to the final pitch
              </h2>
            </div>
            <div className="mt-16 space-y-20 sm:space-y-28">
              {SHOWCASE.map((s, i) => (
                <div key={s.title} data-reveal className="grid lg:grid-cols-2 gap-8 lg:gap-16 items-center">
                  <div className={i % 2 ? 'lg:order-2' : ''}>
                    <p className="text-sm font-semibold text-accent">{s.eyebrow}</p>
                    <h3 className="mt-2 font-display text-2xl sm:text-3xl font-semibold tracking-tight">{s.title}</h3>
                    <p className="mt-4 text-ink-2 leading-relaxed">{s.text}</p>
                  </div>
                  <div className={i % 2 ? 'lg:order-1' : ''}>{s.scene}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Everything else */}
        <section className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
          <h2 data-reveal className="font-display text-3xl sm:text-4xl font-semibold tracking-tight max-w-2xl">
            And the small things that save a weekend
          </h2>
          <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {MORE.map((m, i) => (
              <div key={m.title} data-reveal style={delay((i % 3) * 90)} className="rounded-2xl border border-rule bg-surface p-5 hover:border-rule-strong transition-colors">
                <span className="grid place-items-center w-10 h-10 rounded-xl bg-accent-soft text-accent">
                  <m.icon className="w-5 h-5" />
                </span>
                <h3 className="mt-4 font-semibold">{m.title}</h3>
                <p className="mt-1.5 text-sm text-ink-2 leading-relaxed">{m.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-20 border-y border-rule bg-surface/40">
          <div className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
            <h2 data-reveal className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-center">
              Up and running in three steps
            </h2>
            <ol data-reveal className="relative mt-14 grid md:grid-cols-3 gap-10 md:gap-6">
              <span className="scene hidden md:block absolute top-5 left-[16.6%] right-[16.6%] h-0.5 bg-rule" aria-hidden="true">
                <span className="animate-draw absolute inset-0 bg-accent" />
              </span>
              {STEPS.map((s, i) => (
                <li key={s.title} className="relative text-center">
                  <span className="relative z-10 mx-auto grid place-items-center w-10 h-10 rounded-full bg-accent text-accent-ink font-display font-semibold">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 font-semibold text-lg">{s.title}</h3>
                  <p className="mt-1.5 text-ink-2 max-w-xs mx-auto">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* The app */}
        <section id="app" className="scroll-mt-20 max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
          <div data-reveal className="grid md:grid-cols-[1fr_auto] gap-10 items-center rounded-3xl bg-ink text-paper px-6 sm:px-12 py-12">
            <div>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">On your laptop at the venue, on your phone on the way</h2>
              <p className="mt-4 text-paper/75 max-w-xl leading-relaxed">
                Hackcrew works in any modern browser. Install it from the browser menu to open it from your home screen
                like an app, or download the Android app. Your hackathons are saved to your account, so they follow you
                to every device.
              </p>
              <div className="mt-6">
                <AndroidDownload tone="onDark" />
              </div>
            </div>
            <div className="flex md:flex-col gap-3" aria-hidden="true">
              {[
                { icon: Smartphone, label: 'Android & iPhone' },
                { icon: CalendarPlus, label: 'Calendar export' },
                { icon: Bell, label: 'Email reminders' },
              ].map((b) => (
                <span key={b.label} className="inline-flex items-center gap-2 rounded-xl bg-paper/10 px-3 py-2 text-sm">
                  <b.icon className="w-4 h-4" /> <span className="hidden min-[420px]:inline">{b.label}</span>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Final call */}
        <section className="max-w-3xl mx-auto px-4 sm:px-6 pb-24 text-center">
          <div data-reveal>
            <svg width="44" height="36" viewBox="0 0 22 18" className="scene mx-auto [&_rect]:[transform-box:fill-box]" aria-hidden="true">
              <rect x="0" y="1" width="12" height="4" rx="2" className="fill-accent animate-grow-x" />
              <rect x="5" y="7" width="15" height="4" rx="2" className="fill-ink animate-grow-x" style={{ animationDelay: '120ms' }} />
              <rect x="2" y="13" width="9" height="4" rx="2" className="fill-ink-3 animate-grow-x" style={{ animationDelay: '240ms' }} />
            </svg>
            <h2 className="mt-6 font-display text-3xl sm:text-5xl font-semibold tracking-tight">Your next hackathon starts here</h2>
            <p className="mt-4 text-ink-2 text-lg">Set up your team in a couple of minutes. It is free.</p>
            <div className="mt-8">{ctas(true)}</div>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-ink-3">
          <Wordmark />
          <nav aria-label="Footer" className="flex flex-wrap justify-center gap-x-5 gap-y-2">
            <Link to="/login" className="hover:text-ink">
              Sign in
            </Link>
            <Link to="/login?mode=signup" className="hover:text-ink">
              Create an account
            </Link>
            <a href="#app" className="hover:text-ink">
              Android app
            </a>
            <a href={GITHUB_URL} className="hover:text-ink" target="_blank" rel="noreferrer">
              GitHub
            </a>
          </nav>
        </div>
      </footer>
      {demo.overlay}
    </div>
  );
}
