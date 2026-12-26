import React, { useEffect, useMemo, useState } from 'react';

/**
 * Phone numbers are stored as "+<dial code> <digits grouped by spaces>",
 * e.g. "+1 312 555 0100" or "+94 77 123 4567". No dashes, so the format
 * reads the same for every country.
 */

interface Country {
  iso: string;
  name: string;
  dial: string;
  groups: number[];         // digit grouping of the national number
  min: number;              // valid national-number lengths
  max: number;
}

// Countries Blue Lotus Foods buys from or sells to; anything else uses "Other".
export const COUNTRIES: Country[] = [
  { iso: 'US', name: 'United States', dial: '1', groups: [3, 3, 4], min: 10, max: 10 },
  { iso: 'CA', name: 'Canada', dial: '1', groups: [3, 3, 4], min: 10, max: 10 },
  { iso: 'MX', name: 'Mexico', dial: '52', groups: [2, 4, 4], min: 10, max: 10 },
  { iso: 'IN', name: 'India', dial: '91', groups: [5, 5], min: 10, max: 10 },
  { iso: 'LK', name: 'Sri Lanka', dial: '94', groups: [2, 3, 4], min: 9, max: 9 },
  { iso: 'MV', name: 'Maldives', dial: '960', groups: [3, 4], min: 7, max: 7 },
  { iso: 'BD', name: 'Bangladesh', dial: '880', groups: [4, 6], min: 10, max: 10 },
  { iso: 'PK', name: 'Pakistan', dial: '92', groups: [3, 7], min: 10, max: 10 },
  { iso: 'AE', name: 'United Arab Emirates', dial: '971', groups: [2, 3, 4], min: 9, max: 9 },
  { iso: 'OM', name: 'Oman', dial: '968', groups: [4, 4], min: 8, max: 8 },
  { iso: 'ID', name: 'Indonesia', dial: '62', groups: [3, 4, 4], min: 9, max: 12 },
  { iso: 'VN', name: 'Vietnam', dial: '84', groups: [3, 3, 3], min: 9, max: 10 },
  { iso: 'TH', name: 'Thailand', dial: '66', groups: [2, 3, 4], min: 9, max: 9 },
  { iso: 'MY', name: 'Malaysia', dial: '60', groups: [2, 4, 4], min: 9, max: 10 },
  { iso: 'SG', name: 'Singapore', dial: '65', groups: [4, 4], min: 8, max: 8 },
  { iso: 'PH', name: 'Philippines', dial: '63', groups: [3, 3, 4], min: 10, max: 10 },
  { iso: 'CN', name: 'China', dial: '86', groups: [3, 4, 4], min: 11, max: 11 },
  { iso: 'JP', name: 'Japan', dial: '81', groups: [2, 4, 4], min: 9, max: 10 },
  { iso: 'AU', name: 'Australia', dial: '61', groups: [3, 3, 3], min: 9, max: 9 },
  { iso: 'NZ', name: 'New Zealand', dial: '64', groups: [2, 3, 4], min: 8, max: 10 },
  { iso: 'FJ', name: 'Fiji', dial: '679', groups: [3, 4], min: 7, max: 7 },
  { iso: 'EC', name: 'Ecuador', dial: '593', groups: [2, 3, 4], min: 9, max: 9 },
  { iso: 'PE', name: 'Peru', dial: '51', groups: [3, 3, 3], min: 9, max: 9 },
  { iso: 'CL', name: 'Chile', dial: '56', groups: [1, 4, 4], min: 9, max: 9 },
  { iso: 'BR', name: 'Brazil', dial: '55', groups: [2, 5, 4], min: 10, max: 11 },
  { iso: 'GB', name: 'United Kingdom', dial: '44', groups: [4, 6], min: 10, max: 10 },
  { iso: 'ZA', name: 'South Africa', dial: '27', groups: [2, 3, 4], min: 9, max: 9 },
  { iso: 'KE', name: 'Kenya', dial: '254', groups: [3, 6], min: 9, max: 9 },
];
const OTHER: Country = { iso: 'OTHER', name: 'Other', dial: '', groups: [3, 3, 3, 3], min: 6, max: 14 };
const DEFAULT = COUNTRIES[0];
// Longest dial code first so "+960" is not read as "+96…"
const BY_DIAL = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);

const digitsOf = (s: string) => (s || '').replace(/\D/g, '');

/** Group digits per the country's pattern; extra digits stay on the last group. */
export function groupDigits(digits: string, groups: number[]): string {
  const out: string[] = [];
  let i = 0;
  for (let g = 0; g < groups.length && i < digits.length; g++) {
    const last = g === groups.length - 1;
    const take = last ? digits.length - i : groups[g];
    out.push(digits.slice(i, i + take));
    i += take;
  }
  return out.join(' ');
}

/** Split a stored value into country + national digits. Reads old "+1-617-555-0111" values too. */
export function parsePhone(value: string | null | undefined): { country: Country; national: string; otherDial: string } {
  const raw = (value || '').trim();
  if (!raw) return { country: DEFAULT, national: '', otherDial: '' };
  const all = digitsOf(raw);
  if (raw.startsWith('+')) {
    const match = BY_DIAL.find(c => all.startsWith(c.dial));
    if (match) return { country: match, national: all.slice(match.dial.length), otherDial: '' };
    // Unknown code: take the first group as the dial code
    const first = raw.slice(1).split(/[^\d]+/)[0] || all.slice(0, 3);
    return { country: OTHER, national: all.slice(first.length), otherDial: first };
  }
  return { country: DEFAULT, national: all, otherDial: '' };   // no code: assume US
}

/** Display form for lists: "+1 617 555 0111". */
export function formatPhone(value: string | null | undefined): string {
  if (!value) return '';
  const { country, national, otherDial } = parsePhone(value);
  const dial = country.iso === 'OTHER' ? otherDial : country.dial;
  if (!national) return value.replace(/-/g, ' ');
  // Stored without a country code: show the digits grouped, don't invent a "+1"
  if (!value.trim().startsWith('+')) return groupDigits(national, [3, 3, 4]);
  return `+${dial} ${groupDigits(national, country.groups)}`;
}

/** Error message for a stored/typed value, or null if it is empty or valid. */
export function phoneError(value: string | null | undefined, iso?: string): string | null {
  if (!value || !digitsOf(value)) return null;
  const p = parsePhone(value);
  const country = (iso && COUNTRIES.find(c => c.iso === iso && c.dial === p.country.dial)) || p.country;
  if (country.iso === 'OTHER' && !p.otherDial) return 'Enter the country code';
  const n = p.national.length;
  if (n < country.min || n > country.max) {
    const len = country.min === country.max ? `${country.min}` : `${country.min}-${country.max}`;
    return `${country.name} numbers have ${len} digits (after +${country.iso === 'OTHER' ? p.otherDial : country.dial})`;
  }
  return null;
}

interface PhoneInputProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  /** Tailwind classes for the inputs (border, padding, font size) */
  inputClass?: string;
  id?: string;
}

/** Country-code dropdown + number field that formats as you type (spaces, no dashes). */
const PhoneInput: React.FC<PhoneInputProps> = ({ value, onChange, className = '', inputClass = '', id }) => {
  const parsed = useMemo(() => parsePhone(value), [value]);
  // Remember the chosen country so +1 Canada stays Canada while typing
  const [iso, setIso] = useState(parsed.country.iso);
  const [otherDial, setOtherDial] = useState(parsed.otherDial);

  useEffect(() => {
    // An empty value says nothing about the country - keep what the user picked
    if (!digitsOf(value)) return;
    if (parsed.country.dial !== COUNTRIES.find(c => c.iso === iso)?.dial || (parsed.country.iso === 'OTHER') !== (iso === 'OTHER')) {
      setIso(parsed.country.iso);
    }
    if (parsed.country.iso === 'OTHER') setOtherDial(parsed.otherDial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const country = iso === 'OTHER' ? OTHER : (COUNTRIES.find(c => c.iso === iso) ?? DEFAULT);
  const dial = iso === 'OTHER' ? otherDial : country.dial;

  const emit = (national: string, d: string = dial) => {
    const digits = digitsOf(national).slice(0, country.max);
    onChange(digits ? `+${d} ${groupDigits(digits, country.groups)}` : '');
  };

  const err = phoneError(value, iso);
  // Shared input styles are often full-width; here the dropdown and code box size to content
  const box = inputClass.replace(/\bw-full\b/g, '').trim();

  return (
    <div className={className}>
      <div className="flex gap-1.5">
        <select
          aria-label="Country code"
          value={iso}
          onChange={e => {
            const next = e.target.value;
            setIso(next);
            const c = next === 'OTHER' ? OTHER : COUNTRIES.find(x => x.iso === next)!;
            const digits = parsed.national.slice(0, c.max);
            const d = next === 'OTHER' ? otherDial : c.dial;
            onChange(digits && d ? `+${d} ${groupDigits(digits, c.groups)}` : '');
          }}
          className={`${box} w-[5.5rem] shrink-0 pr-1`}
        >
          {COUNTRIES.map(c => <option key={c.iso} value={c.iso}>{c.iso} +{c.dial}</option>)}
          <option value="OTHER">Other</option>
        </select>
        {iso === 'OTHER' && (
          <input
            aria-label="Country dial code"
            inputMode="numeric"
            placeholder="+code"
            value={otherDial ? `+${otherDial}` : ''}
            onChange={e => {
              const d = digitsOf(e.target.value).slice(0, 4);
              setOtherDial(d);
              if (parsed.national) onChange(d ? `+${d} ${groupDigits(parsed.national, OTHER.groups)}` : '');
            }}
            className={`${box} w-20 shrink-0`}
          />
        )}
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder={groupDigits('5'.repeat(country.min), country.groups)}
          value={groupDigits(parsed.national, country.groups)}
          onChange={e => emit(e.target.value)}
          disabled={iso === 'OTHER' && !otherDial}
          title={iso === 'OTHER' && !otherDial ? 'Enter the country code first' : undefined}
          onPaste={e => {
            // Pasting a full international number picks its country too
            const text = e.clipboardData.getData('text');
            if (text.trim().startsWith('+')) {
              e.preventDefault();
              const p = parsePhone(text);
              setIso(p.country.iso);
              if (p.country.iso === 'OTHER') setOtherDial(p.otherDial);
              const d = p.country.iso === 'OTHER' ? p.otherDial : p.country.dial;
              const digits = p.national.slice(0, p.country.max);
              onChange(digits ? `+${d} ${groupDigits(digits, p.country.groups)}` : '');
            }
          }}
          className={`${box} flex-1 min-w-0 ${err ? 'border-red-400 bg-red-50' : ''}`}
        />
      </div>
      {err && <p className="text-[11px] text-red-600 mt-0.5">{err}</p>}
    </div>
  );
};

export default PhoneInput;
