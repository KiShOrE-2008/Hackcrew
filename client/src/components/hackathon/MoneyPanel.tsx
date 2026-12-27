import React, { useMemo, useState } from 'react';
import { ArrowRight, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { HackathonMoney, HackathonView } from '@/lib/types';
import { CURRENCIES, formatMoney, guessCurrency, parseMoney, settle } from '@/lib/money';

interface Props {
  hackathon: HackathonView;
  currentUserId: string | null;
  isOwner: boolean;
  onChange: (money: HackathonMoney) => void;
  onToast: (title: string, message: string, type?: 'success' | 'alert' | 'info') => void;
}

/** Who paid for what, who owes whom, and how the prize is shared. A record only: Hackcrew never moves money */
export const MoneyPanel: React.FC<Props> = ({ hackathon, currentUserId, isOwner, onChange, onToast }) => {
  const team = useMemo(() => hackathon.operatives.map((o) => ({ id: o.id, name: o.name })), [hackathon.operatives]);
  const money: HackathonMoney = hackathon.money ?? { currency: guessCurrency(), expenses: [], prize: null };
  const mine = hackathon.operatives.find((o) => o.userId && o.userId === currentUserId)?.id ?? team[0]?.id ?? '';
  const [form, setForm] = useState<'expense' | 'prize' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState(mine);
  const [among, setAmong] = useState<Set<string>>(() => new Set(team.map((p) => p.id)));
  const [currency, setCurrency] = useState(money.currency);
  const [prize, setPrize] = useState('');
  const [refundFirst, setRefundFirst] = useState(true);
  const [shares, setShares] = useState<Record<string, string>>({});
  const sums = settle(money, team);
  const show = (cents: number) => formatMoney(cents, money.currency);

  const run = async (action: () => Promise<HackathonMoney>) => {
    setBusy(true);
    setError(null);
    try {
      onChange(await action());
      setForm(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const openExpense = () => {
    setTitle('');
    setAmount('');
    setPaidBy(mine);
    setAmong(new Set(team.map((p) => p.id)));
    setError(null);
    setForm('expense');
  };
  const openPrize = () => {
    setCurrency(money.currency);
    setPrize(money.prize ? String(money.prize.amount / 100) : '');
    setRefundFirst(money.prize?.refundFirst ?? true);
    setShares(Object.fromEntries(team.map((p) => [p.id, String(money.prize?.shares[p.id] ?? 1)])));
    setError(null);
    setForm('prize');
  };

  const addExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseMoney(amount);
    if (!value) return setError('Enter an amount like 1250 or 99.50.');
    if (!among.size) return setError('Pick who it was for.');
    void run(() => api.addExpense(hackathon.id, { title: title.trim(), amount: value, paidBy, splitAmong: [...among], currency: money.currency }));
  };
  const savePrize = (e: React.FormEvent) => {
    e.preventDefault();
    const value = prize.trim() ? parseMoney(prize) : 0;
    if (value === null) return setError('Enter an amount like 5000, or leave it empty.');
    const numbers = Object.fromEntries(team.map((p) => [p.id, Number(shares[p.id] ?? 1)]));
    if (Object.values(numbers).some((n) => !Number.isInteger(n) || n < 0 || n > 100)) return setError('Shares are whole numbers from 0 to 100.');
    void run(() => api.saveMoney(hackathon.id, { currency, prize: value ? { amount: value, refundFirst, shares: numbers } : null }));
  };

  return (
    <section aria-labelledby="money-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="money-heading" className="font-display text-lg font-semibold">
          Expenses and prize
        </h2>
        {form === null && (
          <div className="flex flex-wrap gap-1">
            <button type="button" onClick={openExpense} className="btn btn-ghost text-sm">
              <Plus className="w-4 h-4" />
              Add expense
            </button>
            {isOwner && (
              <button type="button" onClick={openPrize} className="btn btn-ghost text-sm">
                Prize split
              </button>
            )}
          </div>
        )}
      </div>

      {form === 'expense' && (
        <form onSubmit={addExpense} className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
            <div>
              <label htmlFor="expense-title" className="field-label">
                What was it for?
              </label>
              <input id="expense-title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Domain name" className="field" />
            </div>
            <div>
              <label htmlFor="expense-amount" className="field-label">
                Amount ({money.currency})
              </label>
              <input id="expense-amount" required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="99.50" className="field tabular-nums" />
            </div>
          </div>
          <div>
            <label htmlFor="expense-payer" className="field-label">
              Paid by
            </label>
            <select id="expense-payer" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} className="field">
              {team.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <fieldset>
            <legend className="field-label">Split equally among</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {team.map((p) => (
                <label key={p.id} className="tap inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={among.has(p.id)}
                    onChange={(e) => {
                      const next = new Set(among);
                      if (e.target.checked) next.add(p.id);
                      else next.delete(p.id);
                      setAmong(next);
                    }}
                    className="w-4 h-4"
                  />
                  {p.name}
                </label>
              ))}
            </div>
          </fieldset>
          <Buttons busy={busy} label="Add expense" onCancel={() => setForm(null)} />
        </form>
      )}

      {form === 'prize' && (
        <form onSubmit={savePrize} className="mt-3 space-y-3">
          <div className="grid gap-3 grid-cols-[1fr_7rem]">
            <div>
              <label htmlFor="prize-amount" className="field-label">
                Prize money
              </label>
              <input id="prize-amount" inputMode="decimal" value={prize} onChange={(e) => setPrize(e.target.value)} placeholder="Leave empty for none" className="field tabular-nums" />
            </div>
            <div>
              <label htmlFor="money-currency" className="field-label">
                Currency
              </label>
              <select id="money-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className="field">
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
          <label className="tap flex items-center gap-2 text-sm">
            <input type="checkbox" checked={refundFirst} onChange={(e) => setRefundFirst(e.target.checked)} className="w-4 h-4" />
            Pay back the team's costs first, then split the rest
          </label>
          <fieldset>
            <legend className="field-label">Shares (1 each is an equal split, 2 gets twice as much)</legend>
            <ul className="space-y-2">
              {team.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 text-sm">
                  <label htmlFor={`share-${p.id}`} className="min-w-0 truncate">
                    {p.name}
                  </label>
                  <input
                    id={`share-${p.id}`}
                    inputMode="numeric"
                    value={shares[p.id] ?? '1'}
                    onChange={(e) => setShares({ ...shares, [p.id]: e.target.value })}
                    className="field w-20 tabular-nums"
                  />
                </li>
              ))}
            </ul>
          </fieldset>
          <Buttons busy={busy} label="Save split" onCancel={() => setForm(null)} />
        </form>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}

      {money.expenses.length === 0 && !money.prize ? (
        form === null && <p className="mt-3 text-sm text-ink-3">Add what teammates paid for (hosting, hardware, food) and see who owes whom.</p>
      ) : (
        <div className="mt-4 space-y-4 text-sm">
          {money.expenses.length > 0 && (
            <ul className="divide-y divide-rule" aria-label="Expenses">
              {money.expenses.map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{e.title}</span>
                    <span className="block text-xs text-ink-3">
                      {e.paidBy.name} paid, for {e.splitAmong.length === team.length ? 'everyone' : e.splitAmong.map((p) => p.name).join(', ')}
                    </span>
                  </span>
                  <span className="tabular-nums">{show(e.amount)}</span>
                  {(isOwner || e.addedBy === currentUserId) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        confirm(`Remove "${e.title}"?`) &&
                        api
                          .removeExpense(hackathon.id, e.id)
                          .then(onChange)
                          .catch((err) => onToast('Could not remove it', err instanceof Error ? err.message : 'Please try again.', 'alert'))
                      }
                      className="icon-btn hover:text-danger"
                      aria-label={`Remove the expense ${e.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {money.prize && (
            <div>
              <h3 className="font-semibold">Prize of {show(sums.prize)}</h3>
              {sums.covered > 0 && <p className="text-xs text-ink-3">{show(sums.covered)} pays back costs first.</p>}
              <ul className="mt-1 space-y-1">
                {sums.rows
                  .filter((r) => r.refund + r.prize > 0)
                  .map((r) => (
                    <li key={r.id} className="flex justify-between gap-3">
                      <span className="truncate">{r.name}</span>
                      <span className="tabular-nums">{show(r.refund + r.prize)}</span>
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {money.expenses.length > 0 && (
            <div>
              <h3 className="font-semibold">To settle up</h3>
              {sums.transfers.length === 0 ? (
                <p className="text-ink-3">Nobody owes anybody.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {sums.transfers.map((t) => (
                    <li key={`${t.from.id}-${t.to.id}`} className="flex flex-wrap items-center gap-1.5">
                      {t.from.name}
                      <ArrowRight className="w-3.5 h-3.5 text-ink-3" aria-hidden="true" />
                      <span className="sr-only">pays</span>
                      {t.to.name}
                      <span className="ml-auto tabular-nums font-medium">{show(t.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-ink-3">Total costs {show(sums.costs)}. Pay each other however you like; this only keeps count.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

const Buttons: React.FC<{ busy: boolean; label: string; onCancel: () => void }> = ({ busy, label, onCancel }) => (
  <div className="flex gap-2">
    <button type="submit" disabled={busy} className="btn btn-primary">
      {busy ? 'Saving…' : label}
    </button>
    <button type="button" onClick={onCancel} disabled={busy} className="btn btn-secondary">
      Cancel
    </button>
  </div>
);
