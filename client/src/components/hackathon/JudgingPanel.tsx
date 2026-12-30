import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import type { HackathonView, JudgingItem } from '@/lib/types';
import { generateId } from '@/lib/utils';

const USUAL = ['Innovation', 'Technical depth', 'Design and ease of use', 'Real-world impact', 'Presentation'];

interface Props {
  hackathon: HackathonView;
  onChange: (judging: JudgingItem[]) => void;
  onToast: (title: string, message: string, type: 'alert') => void;
}

/** What the judges look for, ticked off as the project comes to show it */
export const JudgingPanel: React.FC<Props> = ({ hackathon, onChange, onToast }) => {
  const items = hackathon.judging ?? [];
  const [name, setName] = useState('');
  const done = items.filter((i) => i.covered).length;

  const save = async (next: JudgingItem[]) => {
    onChange(next);
    try {
      await api.saveJudging(hackathon.id, next);
    } catch (err) {
      onChange(items);
      onToast('Could not save the checklist', err instanceof Error ? err.message : 'Please try again.', 'alert');
    }
  };
  const make = (criterion: string): JudgingItem => ({ id: `j-${generateId()}`, criterion, note: '', covered: false });
  const update = (id: string, changes: Partial<JudgingItem>) => save(items.map((i) => (i.id === id ? { ...i, ...changes } : i)));

  return (
    <section aria-labelledby="judging-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="judging-heading" className="font-display text-lg font-semibold">
          Judging checklist
        </h2>
        {items.length > 0 && (
          <span className="text-sm text-ink-3">
            {done} of {items.length} covered
          </span>
        )}
      </div>
      {items.length === 0 ? (
        <div className="mt-2">
          <p className="text-sm text-ink-2">List what the judges score, then note how your project shows each one.</p>
          <button type="button" onClick={() => save(USUAL.map(make))} className="btn btn-secondary mt-3">
            Start with the usual five
          </button>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-rule">
          {items.map((item) => (
            <li key={item.id} className="py-2.5 space-y-2">
              <div className="flex items-center gap-3">
                <label className="tap flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                  <input type="checkbox" checked={item.covered} onChange={() => update(item.id, { covered: !item.covered })} />
                  <span className="text-sm font-medium break-words min-w-0">{item.criterion}</span>
                </label>
                <button type="button" onClick={() => save(items.filter((i) => i.id !== item.id))} className="icon-btn hover:text-danger" aria-label={`Remove ${item.criterion}`}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <input
                key={item.note}
                defaultValue={item.note}
                maxLength={500}
                aria-label={`How we show ${item.criterion}`}
                placeholder="How do we show this?"
                onBlur={(e) => e.target.value.trim() !== item.note && update(item.id, { note: e.target.value.trim() })}
                className="field"
              />
            </li>
          ))}
        </ul>
      )}
      {items.length < 20 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            void save([...items, make(name.trim())]);
            setName('');
          }}
          className="mt-3 flex gap-2"
        >
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} aria-label="New criterion" placeholder="Add a criterion" className="field min-w-0 flex-1" />
          <button type="submit" disabled={!name.trim()} className="btn btn-secondary">
            Add
          </button>
        </form>
      )}
    </section>
  );
};
