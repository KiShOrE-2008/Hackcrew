import React, { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, ExternalLink, Laptop, MessageSquare, Send, Smartphone, Trash2 } from 'lucide-react';
import { api, type PushSettings, type PushTopic } from '@/lib/api';
import { disablePush, enablePush, pushState, type PushState } from '@/lib/push';
import { isNativeApp, isIos } from '@/lib/pwa';
import { DiscordAccount } from './DiscordAccount';
import { Spinner } from './Loading';

const TOPICS: { id: PushTopic; label: string; hint: string }[] = [
  { id: 'deadlines', label: 'Deadlines', hint: 'Before a submission closes (the days you picked for each hackathon)' },
  { id: 'invites', label: 'Invitations and teammates', hint: 'Invited to a team or project, and when someone joins yours' },
  { id: 'friends', label: 'Friend requests', hint: 'Someone wants to be your friend, or accepted your request' },
  { id: 'tasks', label: 'Cards and mentions', hint: 'A teammate gives you a card, or mentions you in a comment' },
  { id: 'chat', label: 'Team chat', hint: 'When you are mentioned, and new messages while you are away (at most one every few minutes)' },
  {
    id: 'activity',
    label: 'Your activity',
    hint: 'A summary of your week on Monday mornings, and a nudge on days your streak would end (off unless you turn it on)',
  },
];

/** What to say about this device in each state, and whether "Turn on" makes sense */
function describe(state: PushState): { text: string; canEnable: boolean } {
  const app = isNativeApp();
  switch (state) {
    case 'on':
      return { text: 'On for this device.', canEnable: false };
    case 'off':
      return { text: 'Off for this device.', canEnable: true };
    case 'blocked':
      return {
        text: app
          ? 'Blocked for Hackcrew in Android. Open Settings → Apps → Hackcrew → Notifications, allow them, then come back.'
          : 'Blocked in this browser. Click the icon left of the address, allow Notifications for this site, then reload the page.',
        canEnable: false,
      };
    case 'unsupported':
      return { text: "This browser can't show notifications. Chrome, Edge, Firefox, Brave and Safari can.", canEnable: false };
    case 'needs-install':
      return {
        text: app
          ? "This version of the app can't receive notifications. Download the latest one from the Get the app section of the home page."
          : isIos()
            ? 'On iPhone and iPad, add Hackcrew to your Home Screen first (Share → Add to Home Screen), open it from there, then turn notifications on here.'
            : "This browser can't show notifications.",
        canEnable: false,
      };
    case 'not-configured':
      return { text: "Notifications aren't set up on this server yet.", canEnable: false };
  }
}

const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }> = ({
  checked,
  onChange,
  label,
  disabled,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`tap-area relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
      checked ? 'bg-accent' : 'bg-rule-strong'
    }`}
  >
    <span className={`inline-block h-5 w-5 rounded-full bg-surface shadow transition-transform ${checked ? 'translate-x-5.5' : 'translate-x-0.5'}`} />
  </button>
);

interface Props {
  userId: string;
  onToast: (title: string, message: string, type?: 'success' | 'alert' | 'info') => void;
}

/** The profile's Notifications section: this device, what to be told about, and every device that is linked */
export const NotificationSettings: React.FC<Props> = ({ userId, onToast }) => {
  const [state, setState] = useState<PushState | null>(null);
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [telegramReady, setTelegramReady] = useState(false);
  const [telegramLink, setTelegramLink] = useState<{ url: string; bot: string; minutes: number } | null>(null);

  const load = useCallback(() => {
    pushState()
      .then(setState)
      .catch(() => setState('unsupported'));
    api
      .pushConfig()
      .then((c) => setTelegramReady(c.telegram))
      .catch(() => {});
    api
      .pushSettings()
      .then(setSettings)
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load your notification settings.'));
  }, []);
  useEffect(load, [load]);

  const telegram = settings?.devices.find((d) => d.kind === 'telegram') ?? null;
  // While the link is open, look for the chat to appear: when the person comes back here, and every few seconds
  const waiting = telegramLink !== null && !telegram;
  useEffect(() => {
    if (!waiting) return;
    const look = () => {
      if (document.visibilityState === 'visible') api.pushSettings().then(setSettings).catch(() => {});
    };
    const timer = setInterval(look, 4000);
    document.addEventListener('visibilitychange', look);
    // The link stops working after this, so stop asking and offer a new one
    const expire = setTimeout(() => setTelegramLink(null), telegramLink.minutes * 60 * 1000);
    return () => {
      clearInterval(timer);
      clearTimeout(expire);
      document.removeEventListener('visibilitychange', look);
    };
  }, [waiting, telegramLink]);

  const connectTelegram = () => run('telegram', async () => setTelegramLink(await api.telegramLink()));

  const run = async (what: string, action: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const turnOn = () =>
    run('enable', async () => {
      const next = await enablePush(userId).catch(async (err: unknown) => {
        // Brave switches off the push service browsers use, so subscribing fails until it is allowed
        const brave = await (navigator as Navigator & { brave?: { isBrave: () => Promise<boolean> } }).brave?.isBrave().catch(() => false);
        if (brave) {
          throw new Error(
            'Brave blocks notifications from websites by default. Open brave://settings/privacy, turn on "Use Google services for push messaging", restart Brave and try again.'
          );
        }
        throw err instanceof Error && /push service|Registration failed/i.test(err.message)
          ? new Error("This browser's notification service did not answer. Check your connection and try again.")
          : err;
      });
      setState(next);
      if (next === 'on') {
        onToast('Notifications are on', 'This device will tell you about deadlines, invitations and friend requests.');
        setSettings(await api.pushSettings());
      }
    });

  const turnOff = () =>
    run('disable', async () => {
      setState(await disablePush());
      setSettings(await api.pushSettings());
    });

  const test = () =>
    run('test', async () => {
      const { sent, devices } = await api.sendTestPush();
      if (sent > 0) onToast('Test sent', `Sent to ${sent} of your ${devices === 1 ? 'device' : `${devices} devices`}. It should appear in a moment.`);
      else onToast('Nothing was sent', 'No linked device accepted it. Turn notifications off and on again on this device.', 'alert');
    });

  const setTopic = (topic: PushTopic, on: boolean) =>
    run(`topic-${topic}`, async () => {
      setSettings((s) => (s ? { ...s, prefs: { ...s.prefs, [topic]: on } } : s));
      const prefs = await api.setPushPrefs({ [topic]: on });
      setSettings((s) => (s ? { ...s, prefs } : s));
    });

  const removeDevice = (id: string) =>
    run(`device-${id}`, async () => {
      setTelegramLink(null);
      await api.removePushDevice({ id });
      setSettings(await api.pushSettings());
      setState(await pushState());
    });

  const info = state ? describe(state) : null;

  return (
    <section aria-labelledby="notifications-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <h2 id="notifications-heading" className="font-display text-lg font-semibold">
        Notifications
      </h2>
      <p className="mt-2 text-sm text-ink-2 max-w-prose">
        Get deadlines, invitations, friend requests and cards assigned to you on this device, even when Hackcrew is
        closed. Everything also shows in the bell at the top.
      </p>

      {error && (
        <p role="alert" className="mt-4 px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
          {error}
        </p>
      )}

      <div className="mt-5 rounded-xl bg-sunken px-4 py-4">
        {!info ? (
          <Spinner label="Checking this device…" />
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <span
              className={`grid place-items-center w-10 h-10 rounded-full shrink-0 ${
                state === 'on' ? 'bg-ok-soft text-ok' : state === 'off' ? 'bg-accent-soft text-accent' : 'bg-warn-soft text-warn'
              }`}
            >
              {state === 'on' ? <BellRing className="w-5 h-5" /> : state === 'off' ? <Bell className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
            </span>
            <p className="flex-1 min-w-[12rem] text-sm text-ink">
              <span className="font-medium">This device. </span>
              {info.text}
            </p>
            <div className="flex flex-wrap gap-2">
              {info.canEnable && (
                <button type="button" onClick={turnOn} disabled={busy !== null} className="btn btn-primary">
                  {busy === 'enable' ? <Spinner className="w-4 h-4 text-accent-ink" /> : <Bell className="w-4 h-4" />}
                  Turn on notifications
                </button>
              )}
              {state === 'on' && (
                <>
                  <button type="button" onClick={test} disabled={busy !== null} className="btn btn-secondary">
                    {busy === 'test' ? <Spinner className="w-4 h-4" /> : <BellRing className="w-4 h-4" />}
                    Send a test
                  </button>
                  <button type="button" onClick={turnOff} disabled={busy !== null} className="btn btn-ghost">
                    Turn off
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {settings && (telegramReady || telegram) && (
        <div className="mt-3 rounded-xl bg-sunken px-4 py-4 flex flex-wrap items-center gap-x-4 gap-y-3">
          <span
            className={`grid place-items-center w-10 h-10 rounded-full shrink-0 ${telegram ? 'bg-ok-soft text-ok' : 'bg-accent-soft text-accent'}`}
          >
            <Send className="w-5 h-5" />
          </span>
          <p className="flex-1 min-w-[12rem] text-sm text-ink" aria-live="polite">
            <span className="font-medium">Telegram. </span>
            {telegram
              ? 'Connected. Send the bot /deadlines or /tasks to see what is next.'
              : telegramLink
                ? `Open @${telegramLink.bot} and press Start. This page updates by itself. The link works for ${telegramLink.minutes} minutes and only for you.`
                : 'Get the same notifications in a chat, and ask the bot what is due.'}
          </p>
          {telegram ? (
            <button type="button" onClick={() => removeDevice(telegram.id)} disabled={busy !== null} className="btn btn-ghost">
              Disconnect
            </button>
          ) : telegramLink ? (
            <a href={telegramLink.url} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
              <ExternalLink className="w-4 h-4" />
              Open Telegram
            </a>
          ) : (
            <button type="button" onClick={connectTelegram} disabled={busy !== null} className="btn btn-secondary">
              {busy === 'telegram' ? <Spinner className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              Connect Telegram
            </button>
          )}
        </div>
      )}

      {settings && (
        <DiscordAccount
          messagesId={settings.devices.find((d) => d.kind === 'discord')?.id ?? null}
          onChange={async () => setSettings(await api.pushSettings())}
        />
      )}

      <h3 className="mt-6 text-sm font-semibold">Tell me about</h3>
      {!settings ? (
        <div className="mt-3">
          <Spinner label="Loading…" />
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-rule">
          {TOPICS.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-4 py-3">
              <span className="min-w-0">
                <span className="block text-sm font-medium">{t.label}</span>
                <span className="block text-xs text-ink-3">{t.hint}</span>
              </span>
              <Toggle checked={settings.prefs[t.id]} onChange={(v) => setTopic(t.id, v)} label={t.label} disabled={busy === `topic-${t.id}`} />
            </li>
          ))}
        </ul>
      )}

      {settings && settings.devices.length > 0 && (
        <>
          <h3 className="mt-6 text-sm font-semibold">Devices getting notifications</h3>
          <ul className="mt-2 divide-y divide-rule">
            {settings.devices.map((d) => (
              <li key={d.id} className="flex items-center gap-3 py-3">
                {d.kind === 'telegram' ? (
                  <Send className="w-4 h-4 text-ink-3 shrink-0" />
                ) : d.kind === 'discord' ? (
                  <MessageSquare className="w-4 h-4 text-ink-3 shrink-0" />
                ) : d.kind === 'fcm' || /Android|iPhone/.test(d.label) ? (
                  <Smartphone className="w-4 h-4 text-ink-3 shrink-0" />
                ) : (
                  <Laptop className="w-4 h-4 text-ink-3 shrink-0" />
                )}
                <span className="flex-1 min-w-0 text-sm">
                  {d.label}
                  <span className="block text-xs text-ink-3">
                    Since {new Date(d.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => removeDevice(d.id)}
                  disabled={busy !== null}
                  className="icon-btn text-ink-3 hover:text-danger"
                  aria-label={`Stop notifications on ${d.label}`}
                  title="Stop notifications on this device"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
};
