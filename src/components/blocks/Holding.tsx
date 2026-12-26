import type { CSSProperties } from "react";
import { cellsOf, shareBox } from "@/lib/blocks";
import { plural } from "@/lib/format";
import { Blocks } from "./Blocks";

/** How many shares one block stands for. */
export const sharesPerBlock = (total: number) => Math.max(1, Math.round(total / 100));
/** The blocks not held back as reserved, out of 100. */
export const blocksForSale = (total: number, reserved: number | null) => Math.min(100, Math.max(0, Math.round((1 - (reserved ?? 0) / total) * 100)));
/** Shares that fit in one block are drawn inside it. A block of more than 1,000 shares would have pieces too small to see. */
export const isCloseUp = (total: number, shares: number) => { const perBlock = sharesPerBlock(total); return perBlock > 1 && perBlock <= 1000 && shares <= perBlock; };
/** The line under the drawing. Without it, 1% of a project looks like all of it. */
export function holdingCaption(name: string, total: number, shares: number) {
  const each = `${total % 100 ? "about " : ""}${plural(sharesPerBlock(total), "share")}`;
  return isCloseUp(total, shares) ? `A close look at one block: 1% of ${name}, or ${each}.` : `All 100 blocks of ${name}. Each one is ${each}.`;
}

/** Shares drawn to scale: inside one block when they fit in it, and in the whole project when they don't. */
export function Holding({ total, reserved, shares, label, className = "" }: { total: number; reserved: number | null; shares: number; label?: string; className?: string }) {
  const perBlock = sharesPerBlock(total);
  if (isCloseUp(total, shares)) {
    const size = shareBox(perBlock);
    return <Blocks key="block" className={`holding ${className}`.trim()} id={`shares-${size}`} cells={cellsOf(size)} yaw={38} tone={i => (i < shares ? "blue" : "pale")} label={label} />;
  }
  const sale = blocksForSale(total, reserved);
  const mine = shares / perBlock;
  return (
    <Blocks key="product" className={`holding ${className}`.trim()} shape="solid" yaw={40} slide={{ n: sale, by: [2, 0, 0] }} label={label}
      tone={i => (i < mine ? "blue" : i < sale ? "pale" : "white")}
      block={i => (i < mine && i > mine - 1 ? { style: { "--part": `${Math.max(1, Math.round((mine - i) * 100))}%` } as CSSProperties } : null)} />
  );
}
