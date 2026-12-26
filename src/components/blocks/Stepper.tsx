"use client";
import { useState } from "react";
import { count } from "@/lib/format";
import { Pixel } from "./Pixel";

/** Plus, minus and a number field. The field can be empty while typing. */
export function Stepper({ value, min = 1, max, onChange, label }: { value: number; min?: number; max: number; onChange: (value: number) => void; label: string }) {
  // What is being typed, until it is a number again or the field is left.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(value);
  const type = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, String(max).length + 1);
    const n = Number(digits);
    if (digits && n >= min && n <= max) { setDraft(null); onChange(n); }
    else setDraft(digits);
  };
  const leave = () => { if (draft) onChange(Math.min(max, Math.max(min, Number(draft)))); setDraft(null); };
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="cell" onClick={() => { setDraft(null); onChange(value - 1); }} disabled={value <= min} aria-label="One share fewer"><Pixel icon="minus" /></button>
      <input inputMode="numeric" autoComplete="off" value={text} onChange={e => type(e.target.value)} onBlur={leave} aria-label={`${label}, from ${count(min)} to ${count(max)}`} style={{ width: `${Math.max(2, text.length) + 0.8}ch` }} />
      <button type="button" className="cell" onClick={() => { setDraft(null); onChange(value + 1); }} disabled={value >= max} aria-label="One share more"><Pixel icon="plus" /></button>
    </div>
  );
}
