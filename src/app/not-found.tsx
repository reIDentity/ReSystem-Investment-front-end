import type { Metadata } from "next";
import Link from "next/link";
import { Go } from "@/components/blocks/Pixel";
import { Notice } from "@/components/site/Notice";

export const metadata: Metadata = { title: "Page not found — reSystem Investment" };

export default function NotFound() {
  return (
    <Notice title="This page isn’t here." text="The product may have been renamed or closed. Everything open to investors is on the home page.">
      <Link className="btn btn--ink" href="/#explore">Explore opportunities<Go /></Link>
    </Notice>
  );
}
