import Link from "next/link";
import type { ReactNode } from "react";
import { Blocks } from "@/components/blocks/Blocks";
import { Logo } from "@/components/blocks/Logo";
import { ART } from "@/lib/blocks";

/** A whole page that says one thing: an address that does not exist, or a page that could not load. */
export function Notice({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  const { cells, yaw, pitch } = ART.buy;
  return (
    <main className="missing on-blue">
      <Link href="/" aria-label="reSystem Investment home" className="top--clear"><Logo /></Link>
      <Blocks id="missing" cells={cells.slice(1)} yaw={yaw} pitch={pitch} />
      <div>
        <h1 className="display">{title}</h1>
        <p className="lead">{text}</p>
        <div className="missing__cta">{children}</div>
      </div>
    </main>
  );
}
