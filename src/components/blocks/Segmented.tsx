"use client";
import { useId, type CSSProperties, type ReactNode } from "react";

/** A switch between a few options, built on radio inputs. More than three become a row that scrolls. */
export function Segmented<T extends string>({ label, value, onChange, options, dark = false, className = "" }: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly (readonly [value: T, text: ReactNode])[];
  dark?: boolean;
  className?: string;
}) {
  const name = useId();
  const at = Math.max(0, options.findIndex(([v]) => v === value));
  return (
    <fieldset className={`segmented${dark ? " segmented--dark" : ""}${options.length > 3 ? " segmented--many" : ""}${className ? ` ${className}` : ""}`} style={{ "--n": options.length, "--at": at } as CSSProperties}>
      <legend className="sr">{label}</legend>
      <span className="segmented__thumb" aria-hidden="true" />
      {options.map(([v, text]) => (
        <label key={v}>
          <input type="radio" name={name} value={v} checked={v === value} onChange={() => onChange(v)} />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}
