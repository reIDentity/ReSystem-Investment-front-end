import type { CSSProperties, SVGProps } from "react";
import { SHAPES, type Cell, type ShapeName } from "@/lib/blocks";
import { draw } from "@/lib/iso";

export type Tone = "white" | "blue" | "ink" | "pale" | "char" | "green" | "faint";
type Props = {
  yaw?: number;
  pitch?: number;
  /** Colour of a block by its number. */
  tone?: (i: number) => Tone;
  /** The first `n` blocks form a drawer that moves out by [x, y, z] when `out` is set. */
  slide?: { n: number; by: Cell };
  out?: boolean;
  /** Blocks stand apart enough to move one by one, so their hidden sides are drawn as well. */
  loose?: boolean;
  /** Frames the picture as if the blocks filled this box, so several drawings share one scale. */
  room?: Cell;
  /** What the picture shows. Without it the artwork is decoration and stays hidden from screen readers. */
  label?: string;
  className?: string;
  /** Extra attributes for one block. */
  block?: (i: number) => SVGProps<SVGGElement> | null;
} & ({ shape: ShapeName; id?: string; cells?: undefined } | { shape?: undefined; id: string; cells: readonly Cell[] });

/** A sculpture as flat artwork: sharp at any size, and drawn on the server. */
export function Blocks({ shape, id, cells, tone = () => "white", slide, out = true, loose, room, yaw, pitch, label, className = "", block }: Props) {
  const list = cells ?? SHAPES[shape!];
  const art = draw(`${id ?? shape}${slide ? `-${slide.n}-${slide.by}` : ""}${loose ? "-loose" : ""}`, list, {
    yaw, pitch, loose, room, apart: slide && (i => (i < slide.n ? slide.by : null)),
  });
  const one = (b: (typeof art.blocks)[number]) => (
    <g key={b.i} className={`t-${tone(b.i)}`} {...block?.(b.i)}>
      {b.faces.map(f => <path key={f.k} d={f.d} style={{ "--t": f.tone } as CSSProperties} />)}
    </g>
  );
  const names = `blocks ${className}${slide && !out ? " is-shut" : ""}`.trim();
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  if (!slide) {
    return <svg className={names} viewBox={art.view} {...a11y}><path className="blocks__shadow" d={art.shadow.join("")} />{art.blocks.map(one)}</svg>;
  }
  // Rounded, because Node and browsers can disagree on the last digit of a cosine.
  const [x, y] = art.see(slide.by).map(n => Math.round(n * 1000) / 1000);
  return (
    <svg className={names} viewBox={art.view} style={{ "--x": `${-x}px`, "--y": `${-y}px` } as CSSProperties} {...a11y}>
      <path className="blocks__shadow" d={art.shadow.slice(slide.n).join("")} />
      <path className="blocks__shadow blocks__drawer" d={art.shadow.slice(0, slide.n).join("")} />
      {art.blocks.filter(b => b.i >= slide.n).map(one)}
      <g className="blocks__drawer">{art.blocks.filter(b => b.i < slide.n).map(one)}</g>
    </svg>
  );
}
