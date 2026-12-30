import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/** A password box with a button that shows what was typed */
export const PasswordField: React.FC<{
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'new-password' | 'current-password';
  minLength?: number;
  // Shown on the label's line, e.g. a "Forgot password?" link
  aside?: React.ReactNode;
}> = ({ id, label, value, onChange, autoComplete, minLength, aside }) => {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <div className="flex justify-between items-baseline gap-3">
        <label htmlFor={id} className="field-label">
          {label}
        </label>
        {aside}
      </div>
      <div className="relative">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          required
          minLength={minLength}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="field pr-10"
        />
        <button
          type="button"
          onClick={() => setShown(!shown)}
          className="absolute inset-y-0 right-0 px-3 text-ink-3 hover:text-ink cursor-pointer rounded-r-lg"
          aria-label={`${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
        >
          {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};

/** Length matters most; mixing kinds of character helps a little */
function strength(password: string) {
  if (password.length < 8) return { score: 0, text: 'Too short: use at least 8 characters.' };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((k) => k.test(password)).length;
  const score = (password.length >= 12 ? 2 : 1) + (kinds >= 3 || password.length >= 16 ? 1 : 0);
  return { score, text: ['', 'Weak: make it longer.', 'Okay.', 'Strong.'][score] };
}

/** A hint under a new password; the server has the final say (it also refuses common passwords) */
export const PasswordStrength: React.FC<{ value: string }> = ({ value }) => {
  const { score, text } = strength(value);
  if (!value) return <p className="text-xs text-ink-3">At least 8 characters. A few unrelated words work well.</p>;
  return (
    <div>
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span key={n} className={`h-1 flex-1 rounded-full ${n <= score ? (score === 1 ? 'bg-danger' : 'bg-ok') : 'bg-sunken'}`} />
        ))}
      </div>
      <p className="mt-1 text-xs text-ink-3" role="status">{text}</p>
    </div>
  );
};
