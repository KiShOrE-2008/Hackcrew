/*
 * A hackathon's shared costs and prize split: anyone on the team adds what they paid for, and the team lead sets
 * how the prize is shared. The server only keeps the entries; the page works out who owes whom
 * (client/src/lib/money.ts). Hackcrew never moves money. Mounted on /api/hackathons after its sign-in check.
 */
import { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { collections } from '../db.js';
import { currentUserId } from '../auth-middleware.js';
import { accessFilter, type HackathonDoc } from '../models.js';
import type { Expense, HackathonMoney } from '../../../client/src/lib/types.js';

export const moneyRouter = Router();

const MAX_EXPENSES = 200;
const currency = z.enum(['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'AED']);
const cents = z.number().int().positive('Enter an amount above zero.').max(100_000_000_000);
const expenseSchema = z.object({
  title: z.string().trim().min(1, 'Say what it was for.').max(120),
  amount: cents,
  paidBy: z.string().min(1).max(100),
  splitAmong: z.array(z.string().min(1).max(100)).min(1, 'Pick who it was for.').max(50),
  // Used only for the first expense, when the team has not picked a currency
  currency,
});
const settingsSchema = z.object({
  currency,
  prize: z
    .object({
      amount: cents,
      refundFirst: z.boolean(),
      shares: z.record(z.string().max(100), z.number().int().min(0).max(100)),
    })
    .nullable(),
});

const moneyOf = (doc: HackathonDoc, fallback = 'USD'): HackathonMoney => ({
  currency: doc.money?.currency ?? fallback,
  expenses: doc.money?.expenses ?? [],
  prize: doc.money?.prize ?? null,
});

async function find(id: string, res: Response) {
  const { hackathons } = await collections();
  const doc = ObjectId.isValid(id) ? await hackathons.findOne({ _id: new ObjectId(id), ...accessFilter(currentUserId(res)) }) : null;
  if (!doc) res.status(404).json({ error: 'Hackathon not found.' });
  return doc;
}

moneyRouter.post('/:id/expenses', async (req, res) => {
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const doc = await find(req.params.id, res);
  if (!doc) return;
  const person = (id: string) => {
    const o = doc.operatives.find((x) => x.id === id);
    return o ? [{ id: o.id, name: o.name }] : [];
  };
  const [paidBy] = person(parsed.data.paidBy);
  const splitAmong = [...new Set(parsed.data.splitAmong)].flatMap(person);
  if (!paidBy || splitAmong.length !== new Set(parsed.data.splitAmong).size) {
    res.status(400).json({ error: 'Costs can only be shared among people on the team.' });
    return;
  }
  const expense: Expense = {
    id: `exp-${new ObjectId().toHexString()}`,
    title: parsed.data.title,
    amount: parsed.data.amount,
    paidBy,
    splitAmong,
    addedBy: currentUserId(res).toHexString(),
    createdAt: new Date().toISOString(),
  };
  const { hackathons } = await collections();
  // The first entry sets the team's currency; this does nothing once there is one
  await hackathons.updateOne(
    { _id: doc._id, money: { $exists: false } },
    { $set: { money: { currency: parsed.data.currency, expenses: [], prize: null } } }
  );
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id, [`money.expenses.${MAX_EXPENSES - 1}`]: { $exists: false } },
    { $push: { 'money.expenses': expense } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    res.status(400).json({ error: `A hackathon can have up to ${MAX_EXPENSES} expenses.` });
    return;
  }
  res.status(201).json({ money: moneyOf(updated) });
});

// Remove an expense: whoever added it, or the team lead
moneyRouter.delete('/:id/expenses/:expenseId', async (req, res) => {
  const doc = await find(req.params.id, res);
  if (!doc) return;
  const me = currentUserId(res);
  const expense = doc.money?.expenses.find((e) => e.id === req.params.expenseId);
  if (!expense) {
    res.status(404).json({ error: 'That expense was already removed.' });
    return;
  }
  if (expense.addedBy !== me.toHexString() && !doc.ownerId.equals(me)) {
    res.status(403).json({ error: 'Only the person who added it or the team lead can remove an expense.' });
    return;
  }
  const { hackathons } = await collections();
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id },
    { $pull: { 'money.expenses': { id: expense.id } } },
    { returnDocument: 'after' }
  );
  res.json({ money: moneyOf(updated!) });
});

// The currency and the prize split; the team lead decides
moneyRouter.put('/:id/money', async (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const doc = await find(req.params.id, res);
  if (!doc) return;
  if (!doc.ownerId.equals(currentUserId(res))) {
    res.status(403).json({ error: 'Only the team lead can change the prize split.' });
    return;
  }
  const { prize } = parsed.data;
  const team = new Set(doc.operatives.map((o) => o.id));
  if (prize && !Object.keys(prize.shares).every((id) => team.has(id))) {
    res.status(400).json({ error: 'The prize can only be shared among people on the team.' });
    return;
  }
  if (prize && doc.operatives.every((o) => prize.shares[o.id] === 0)) {
    res.status(400).json({ error: 'Give at least one person a share.' });
    return;
  }
  const { hackathons } = await collections();
  await hackathons.updateOne(
    { _id: doc._id, money: { $exists: false } },
    { $set: { money: { currency: parsed.data.currency, expenses: [], prize: null } } }
  );
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id },
    { $set: { 'money.currency': parsed.data.currency, 'money.prize': prize } },
    { returnDocument: 'after' }
  );
  res.json({ money: moneyOf(updated!) });
});
