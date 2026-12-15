import { useState } from 'react';
import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { FeedbackAnswer, FeedbackField } from '@/types/feedback';

type Props = {
  field: FeedbackField;
  value: FeedbackAnswer | undefined;
  onChange: (value: FeedbackAnswer | undefined) => void;
  error?: string;
  disabled?: boolean;
};

const inputCls =
  'w-full rounded-xl border border-[#d8dee8] bg-white px-3.5 py-3 text-[15px] text-[#041c3a] outline-none transition focus:border-[#ed6425] focus:ring-[3px] focus:ring-[#ed6425]/20 disabled:opacity-60';

/** Rendert één vraag van een feedbackformulier (publiek én preview). */
export function FeedbackFieldInput({ field, value, onChange, error, disabled }: Props) {
  const labelId = `${field.id}-label`;
  return (
    <fieldset className="space-y-2.5" aria-labelledby={labelId} disabled={disabled}>
      <legend id={labelId} className="text-[15px] font-semibold text-[#041c3a]">
        {field.label || <span className="text-slate-400">(vraag zonder tekst)</span>}
        {field.required && <span className="ml-1 text-[#ed6425]" aria-label="verplicht">*</span>}
      </legend>
      {field.help && <p className="-mt-1 text-sm text-slate-500">{field.help}</p>}

      {field.type === 'stars' && (
        <StarInput max={field.max ?? 5} value={typeof value === 'number' ? value : undefined} onChange={onChange} />
      )}

      {field.type === 'scale' && (
        <ScaleInput
          min={field.min ?? 0}
          max={field.max ?? 10}
          minLabel={field.minLabel}
          maxLabel={field.maxLabel}
          value={typeof value === 'number' ? value : undefined}
          onChange={onChange}
        />
      )}

      {field.type === 'short_text' && (
        <input
          className={inputCls}
          value={typeof value === 'string' ? value : ''}
          maxLength={5000}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {field.type === 'email' && (
        <input
          type="email"
          className={inputCls}
          value={typeof value === 'string' ? value : ''}
          placeholder="naam@voorbeeld.be"
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {field.type === 'long_text' && (
        <textarea
          className={cn(inputCls, 'min-h-[110px] resize-y')}
          value={typeof value === 'string' ? value : ''}
          maxLength={5000}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {field.type === 'choice' && (
        <div className="grid gap-2">
          {(field.options ?? []).map((opt) => (
            <label
              key={opt}
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[15px] transition',
                value === opt ? 'border-[#ed6425] bg-[#ed6425]/5' : 'border-[#d8dee8] bg-white hover:border-[#041c3a]/30',
              )}
            >
              <input
                type="radio"
                name={field.id}
                checked={value === opt}
                onChange={() => onChange(opt)}
                className="h-4 w-4 accent-[#ed6425]"
              />
              {opt}
            </label>
          ))}
          {!field.required && typeof value === 'string' && (
            <button
              type="button"
              onClick={() => onChange(undefined)}
              className="justify-self-start text-xs text-slate-400 hover:underline"
            >
              Keuze wissen
            </button>
          )}
        </div>
      )}

      {field.type === 'checkboxes' && (
        <div className="grid gap-2">
          {(field.options ?? []).map((opt) => {
            const list = Array.isArray(value) ? value : [];
            const checked = list.includes(opt);
            return (
              <label
                key={opt}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[15px] transition',
                  checked ? 'border-[#ed6425] bg-[#ed6425]/5' : 'border-[#d8dee8] bg-white hover:border-[#041c3a]/30',
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onChange(checked ? list.filter((o) => o !== opt) : [...list, opt])}
                  className="h-4 w-4 accent-[#ed6425]"
                />
                {opt}
              </label>
            );
          })}
        </div>
      )}

      {error && <p className="text-sm font-medium text-red-600">{error}</p>}
    </fieldset>
  );
}

function StarInput({
  max,
  value,
  onChange,
}: {
  max: number;
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-1" onMouseLeave={() => setHover(null)}>
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n} van ${max} sterren`}
          aria-pressed={value === n}
          onMouseEnter={() => setHover(n)}
          onClick={() => onChange(n)}
          className="rounded-md p-1 transition hover:scale-110 focus-visible:outline-2 focus-visible:outline-[#ed6425]"
        >
          <Star
            className={cn(
              'h-8 w-8 transition-colors',
              n <= shown ? 'fill-[#ed6425] text-[#ed6425]' : 'fill-transparent text-slate-300',
            )}
          />
        </button>
      ))}
      {value !== undefined && (
        <span className="ml-2 text-sm font-medium text-slate-500">
          {value}/{max}
        </span>
      )}
    </div>
  );
}

function ScaleInput({
  min,
  max,
  minLabel,
  maxLabel,
  value,
  onChange,
}: {
  min: number;
  max: number;
  minLabel?: string;
  maxLabel?: string;
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  const count = max - min + 1;
  // Grote schalen (bv. score op 100): slider i.p.v. knoppen
  if (count > 11) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-4">
          <input
            type="range"
            min={min}
            max={max}
            value={value ?? Math.round((min + max) / 2)}
            onChange={(e) => onChange(Number(e.target.value))}
            className="w-full accent-[#ed6425]"
          />
          <span className="w-16 text-right text-lg font-bold text-[#041c3a]">
            {value ?? '–'}
            <span className="text-sm font-normal text-slate-400">/{max}</span>
          </span>
        </div>
        <ScaleLabels minLabel={minLabel} maxLabel={maxLabel} />
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {Array.from({ length: count }, (_, i) => min + i).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => onChange(n)}
            className={cn(
              'h-11 min-w-11 flex-1 rounded-lg border text-[15px] font-semibold transition',
              value === n
                ? 'border-[#ed6425] bg-[#ed6425] text-white'
                : 'border-[#d8dee8] bg-white text-[#041c3a] hover:border-[#ed6425]/60',
            )}
          >
            {n}
          </button>
        ))}
      </div>
      <ScaleLabels minLabel={minLabel} maxLabel={maxLabel} />
    </div>
  );
}

function ScaleLabels({ minLabel, maxLabel }: { minLabel?: string; maxLabel?: string }) {
  if (!minLabel && !maxLabel) return null;
  return (
    <div className="flex justify-between gap-4 text-xs text-slate-500">
      <span>{minLabel}</span>
      <span className="text-right">{maxLabel}</span>
    </div>
  );
}
