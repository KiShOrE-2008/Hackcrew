import { HackathonMoney, MoneyPerson } from './types';

/*
 * The sums behind the team's shared costs and prize split. Everything is in whole cents, and every split adds up
 * exactly: leftover cents go to the largest remainders, so nobody's share is lost to rounding.
 */

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'AED'];

/** The usual currency where the browser is, for a team that has not picked one */
export function guessCurrency(timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '') {
  if (/^Asia\/(Kolkata|Calcutta)$/.test(timeZone)) return 'INR';
  if (timeZone === 'Europe/London') return 'GBP';
  if (timeZone.startsWith('Europe/')) return 'EUR';
  if (timeZone.startsWith('Australia/')) return 'AUD';
  if (timeZone === 'Asia/Singapore') return 'SGD';
  if (timeZone === 'Asia/Dubai') return 'AED';
  return 'USD';
}

export const formatMoney = (cents: number, currency: string) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);

/** "1,250.50" as cents, or null when it is not an amount above zero */
export function parseMoney(text: string) {
  const clean = text.replace(/[,\s]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(clean)) return null;
  const cents = Math.round(Number(clean) * 100);
  return cents > 0 ? cents : null;
}

/** Splits an amount by weight into whole cents that add up to it exactly */
export function splitCents(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => total * (w / sum));
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => ({ i, rest: e - Math.floor(e) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  // Very large sums can round the other way
  for (let i = 0; left < 0; i = (i + 1) % parts.length) {
    if (parts[i] === 0) continue;
    parts[i]--;
    left++;
  }
  for (const { i } of order) {
    if (left <= 0) break;
    if (weights[i] === 0) continue;
    parts[i]++;
    left--;
  }
  return parts;
}

export interface MoneyRow extends MoneyPerson {
  // What they paid for the team, and their part of the costs
  paid: number;
  owed: number;
  // From the prize: costs paid back first (when chosen), then their share of the rest
  refund: number;
  prize: number;
  // What is still between teammates: above zero gets money back, below zero owes
  balance: number;
}

/** Everyone's sums, and the fewest-first list of payments that settles the costs */
export function settle(money: HackathonMoney, team: MoneyPerson[]) {
  // The team, plus anyone who left but is still on an expense
  const people = new Map(team.map((p) => [p.id, p]));
  for (const e of money.expenses) for (const p of [e.paidBy, ...e.splitAmong]) if (!people.has(p.id)) people.set(p.id, p);
  const ids = [...people.keys()];
  const paid = new Map(ids.map((id) => [id, 0]));
  const owed = new Map(ids.map((id) => [id, 0]));
  for (const e of money.expenses) {
    paid.set(e.paidBy.id, paid.get(e.paidBy.id)! + e.amount);
    splitCents(e.amount, e.splitAmong.map(() => 1)).forEach((part, i) => {
      const id = e.splitAmong[i].id;
      owed.set(id, owed.get(id)! + part);
    });
  }
  const costs = money.expenses.reduce((n, e) => n + e.amount, 0);
  const prize = money.prize?.amount ?? 0;

  // Costs the prize covers go back to whoever paid; only what it does not cover is left to settle
  const covered = money.prize?.refundFirst ? Math.min(prize, costs) : 0;
  const refunds = splitCents(covered, ids.map((id) => paid.get(id)!));
  const stillOwed = splitCents(costs - covered, ids.map((id) => owed.get(id)!));
  // Only current teammates share the prize
  const onTeam = new Set(team.map((p) => p.id));
  const winnings = splitCents(prize - covered, ids.map((id) => (onTeam.has(id) ? (money.prize?.shares[id] ?? 1) : 0)));

  const rows: MoneyRow[] = ids.map((id, i) => ({
    ...people.get(id)!,
    paid: paid.get(id)!,
    owed: owed.get(id)!,
    refund: refunds[i],
    prize: winnings[i],
    balance: paid.get(id)! - refunds[i] - stillOwed[i],
  }));

  // Biggest debt to biggest credit, until everyone is even
  const transfers: { from: MoneyPerson; to: MoneyPerson; amount: number }[] = [];
  const left = rows.map((r) => ({ id: r.id, name: r.name, balance: r.balance }));
  for (;;) {
    left.sort((a, b) => a.balance - b.balance);
    const from = left[0];
    const to = left[left.length - 1];
    if (!from || from.balance >= 0 || to.balance <= 0) break;
    const amount = Math.min(-from.balance, to.balance);
    transfers.push({ from: { id: from.id, name: from.name }, to: { id: to.id, name: to.name }, amount });
    from.balance += amount;
    to.balance -= amount;
  }
  return { rows, transfers, costs, prize, covered };
}
