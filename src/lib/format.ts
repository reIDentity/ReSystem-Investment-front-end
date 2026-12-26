// Plain-number display helpers for the block screens. Atomic amounts stay with `money.ts` and `portal.ts`.
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const exact = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** What a figure shows while the platform has not confirmed it. */
export const UNKNOWN = "—";

export const count = (n: number) => whole.format(n);
/** 25 → "25", 12.5 → "12.50", 12.345 → "12.345": every decimal USDT can have, so a price reads the same here and at checkout. */
export const usdt = (n: number) => {
  const amount = Number(n.toFixed(6));
  return (Number.isInteger(amount) ? whole : exact).format(amount);
};
export const usd = (n: number) => (n > 0 && n < 0.01 ? "< $0.01" : `$${cents.format(n)}`);
export const percent = (n: number) => {
  if (n === 0) return "0%";
  if (n < 0.01) return "<0.01%";
  return `${Number(n.toFixed(2))}%`;
};
export const plural = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? "" : "s"}`;
/** "2026-12-25" → "25 Dec". Written out by hand so the server and every browser agree. */
export const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""}`.trim();
/** "25 Dec" and "25 Dec 2026" in the reader's own time zone, the same in every browser language. */
export const dayMonth = (at: string) => { const date = new Date(at); return `${date.getDate()} ${MONTHS[date.getMonth()]}`; };
export const day = (at: string | null | undefined) => (at && !Number.isNaN(Date.parse(at)) ? `${dayMonth(at)} ${new Date(at).getFullYear()}` : UNKNOWN);
/** The time on the reader's own clock, with the 12 or 24 hours they are used to. */
export const time = (at: string) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
export const clock = (ms: number) => {
  const iso = new Date(ms).toISOString();
  return `${shortDate(iso)}, ${iso.slice(11, 16)} UTC`;
};
