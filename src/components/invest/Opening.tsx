import type { ReactNode } from "react";
import { Blocks } from "../blocks/Blocks";
import { Logo } from "../blocks/Logo";

/** A whole screen that says one thing: the dashboard is opening, or the session has ended. */
export function Opening({ children }: { children: ReactNode }) {
  return <main className="iv-opening"><div className="iv-opening__logo"><Logo /></div><Blocks shape="arrow" tone={() => "blue"} yaw={33} pitch={26} />{children}</main>;
}
