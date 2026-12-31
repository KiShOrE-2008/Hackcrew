import React, { useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useCoarsePointer } from '@/lib/useCoarsePointer';
import { getInitials } from '@/lib/utils';
import { Popover } from './Popover';

export interface MenuOption {
  value: string;
  label: string;
  // Shows the label's initials beside it, for people
  person?: boolean;
}

interface MenuProps {
  id: string;
  // What is being chosen, for screen readers
  label: string;
  value: string;
  options: MenuOption[];
  onChange: (value: string) => void;
  className?: string;
  // No field box: the className draws the control (the coloured status pickers)
  bare?: boolean;
}

const Face: React.FC<{ option: MenuOption }> = ({ option }) =>
  option.person ? (
    <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[0.625rem] font-semibold text-accent">
      {getInitials(option.label)}
    </span>
  ) : null;

/** A dropdown in the app's own look; on touch screens, the phone's own picker */
export const Menu: React.FC<MenuProps> = ({ id, label, value, options, onChange, className = '', bare = false }) => {
  const touch = useCoarsePointer();
  const popup = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const chosen = options.find((o) => o.value === value) ?? options[0];

  const box = bare ? '' : 'field hover:bg-sunken';
  if (touch) {
    return (
      <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={`${bare ? '' : 'field'} ${className}`}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  const onOpen = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) return;
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    list.current?.focus();
  };

  const close = () => {
    document.getElementById(popup)?.hidePopover();
    button.current?.focus();
  };

  const pick = (option: MenuOption) => {
    onChange(option.value);
    close();
  };

  const move = (to: number) => {
    const next = (to + options.length) % options.length;
    setActive(next);
    document.getElementById(`${popup}-${next}`)?.scrollIntoView({ block: 'nearest' });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') move(active + 1);
    else if (e.key === 'ArrowUp') move(active - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(options.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') pick(options[active]);
    else if (e.key === 'Tab') return close();
    else if (e.key.length === 1) {
      // Typing a first letter jumps to the next name that starts with it
      const found = options.map((_, i) => (active + 1 + i) % options.length).find((i) => options[i].label.toLowerCase().startsWith(e.key.toLowerCase()));
      if (found !== undefined) move(found);
    } else return;
    e.preventDefault();
  };

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        popoverTarget={popup}
        value={value}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${chosen?.label ?? ''}`}
        className={`${box} inline-flex items-center gap-2 text-left cursor-pointer ${className}`}
      >
        {chosen && <Face option={chosen} />}
        <span className="min-w-0 flex-1 truncate">{chosen?.label}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 ${bare ? '' : 'text-ink-3'} transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      <Popover id={popup} anchor={button} onOpenChange={onOpen} className="p-1 max-w-[18rem]">
        <ul
          ref={list}
          role="listbox"
          aria-label={label}
          tabIndex={-1}
          aria-activedescendant={open ? `${popup}-${active}` : undefined}
          onKeyDown={onKey}
          className="max-h-64 overflow-y-auto outline-none"
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${popup}-${i}`}
              role="option"
              aria-selected={o.value === value}
              onClick={() => pick(o)}
              onPointerMove={() => setActive(i)}
              className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm cursor-pointer ${i === active ? 'bg-sunken' : ''}`}
            >
              <Face option={o} />
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              <Check className={`h-4 w-4 shrink-0 text-accent ${o.value === value ? '' : 'invisible'}`} aria-hidden="true" />
            </li>
          ))}
        </ul>
      </Popover>
    </>
  );
};
