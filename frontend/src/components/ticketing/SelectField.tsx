import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { MAX_ANSWER_LENGTH, OTHER, type AudienceOption } from '@/lib/audience';
import { cn } from '@/lib/utils';

/** Verplichte keuzelijst op de publieke inschrijfpagina. */
export function SelectField({
  name,
  label,
  options,
  onChange,
  otherPlaceholder,
}: {
  name: string;
  label: string;
  options: readonly AudienceOption[];
  onChange?: (value: string) => void;
  /** Vraagt bij de keuze 'Andere' om toelichting in een veld met de naam `${name}Other`. */
  otherPlaceholder?: string;
}) {
  const [value, setValue] = useState('');
  const groups = [...new Set(options.map((option) => option.group))];

  return (
    <div className="field">
      <label htmlFor={name}>
        {label} <span className="text-accent">*</span>
      </label>
      <div className="relative">
        <select
          id={name}
          name={name}
          required
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            onChange?.(event.target.value);
          }}
          className={cn('appearance-none pr-10', !value && 'text-[#94a3b8]')}
        >
          <option value="" disabled>
            Kies een optie…
          </option>
          {groups.map((group) => {
            const items = options
              .filter((option) => option.group === group)
              .map((option) => (
                <option key={option.value} value={option.value} className="text-ink">
                  {option.label ?? option.value}
                </option>
              ));
            return group ? (
              <optgroup key={group} label={group} className="text-ink">
                {items}
              </optgroup>
            ) : (
              items
            );
          })}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
      </div>
      {otherPlaceholder && value === OTHER ? (
        <input
          name={`${name}Other`}
          required
          autoFocus
          maxLength={MAX_ANSWER_LENGTH}
          placeholder={otherPlaceholder}
          aria-label={`${label}: ${otherPlaceholder}`}
        />
      ) : null}
    </div>
  );
}
