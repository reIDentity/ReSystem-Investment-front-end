"use client";
import Link from "next/link";
import { Notice } from "@/components/site/Notice";

/** `retry` reads the project again on the server. Next's `reset` would only draw the same failed answer once more. */
export default function ProjectError({ retry }: { retry: () => void }) {
  return (
    <Notice title="Project information is temporarily unavailable" text="Please try again shortly.">
      <button type="button" className="btn btn--ink" onClick={retry}>Try again</button>
      <Link className="btn btn--line" href="/#explore">All products</Link>
    </Notice>
  );
}
