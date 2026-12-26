import "server-only";
import { cacheLife } from "next/cache";
import { Buffer } from "node:buffer";
import { getPublicCatalogue, readPublicApi } from "./public-project-server";
import { loadLanding } from "./landing-data";
import type { PublicLandingSnapshot } from "./landing-public";
import type { Project } from "./types";

export async function getInitialLandingCatalogue() {
  const projects = await getPublicCatalogue();
  return { projects, fetchedAt: Date.now() };
}

/** The value if it arrives in time, otherwise nothing. The work itself carries on and fills the shared cache. */
const within = <T,>(work: Promise<T>, ms: number) => new Promise<T | undefined>(resolve => {
  const timer = setTimeout(resolve, ms, undefined);
  work.then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(undefined); });
});

/**
 * What a public page starts with: the shared snapshot when it is ready in time, otherwise the published records without figures.
 * An outage must not hold the page back, so the browser's own loading and retry states take over after a few seconds.
 * A project's own page passes the record it has just read: the shared answers can be missing, or older than the project itself.
 */
export async function getLandingSeed(known?: Project) {
  const complete = (projects: readonly Project[]) => !known || projects.some(project => project.id === known.id);
  const initialSnapshot = await within(getLandingPublicSnapshot(), 2500);
  if (initialSnapshot && complete(initialSnapshot.items.map(item => item.project))) return { initialSnapshot };
  const initialCatalogue = await within(getInitialLandingCatalogue(), 1000);
  if (known && !complete(initialCatalogue?.projects ?? [])) return { initialCatalogue: { projects: [known], fetchedAt: Date.now() } };
  return { initialCatalogue };
}

/** Only anonymous published facts are shared; no request/session input is read. */
export async function getLandingPublicSnapshot(): Promise<PublicLandingSnapshot> {
  "use cache";
  cacheLife({ stale: 0, revalidate: 15, expire: 30 });
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
  const facts = new Map<string, unknown>();
  let bytes = 0;
  try {
    const projects = await getPublicCatalogue();
    bytes = Buffer.byteLength(JSON.stringify(projects));
    if (bytes > 8 * 1024 * 1024) throw new Error("Public snapshot exceeds limit");
    const snapshot = await loadLanding(async path => {
      if (path === "projects" || path.startsWith("projects?cursor=")) {
        const cursor = new URLSearchParams(path.split("?", 2)[1]).get("cursor");
        const start = cursor ? projects.findIndex(p => p.id === cursor) + 1 : 0;
        if (cursor && start === 0) throw new Error("Invalid catalogue cursor");
        const items = projects.slice(start, start + 50);
        return { items, nextCursor: start + items.length < projects.length ? items.at(-1)!.id : null };
      }
      signal.throwIfAborted();
      const value = await readPublicApi(path, signal);
      bytes += Buffer.byteLength(JSON.stringify(value));
      if (bytes > 8 * 1024 * 1024) { controller.abort(); throw new Error("Public snapshot exceeds limit"); }
      facts.set(path, value);
      return value;
    });
    if (controller.signal.aborted) throw new Error("Public snapshot exceeds limit");
    const result = { fetchedAt: snapshot.fetchedAt, items: snapshot.projects.map(({ project }) => ({ project, chain: facts.get(`projects/${project.id}/${project.deploymentMode === "MULTICHAIN" ? "supply" : "chain"}`) ?? null, revenue: facts.get(`projects/${project.id}/${project.deploymentMode === "MULTICHAIN" ? "multichain/revenue" : "revenue"}`) ?? null })) };
    if (Buffer.byteLength(JSON.stringify(result)) > 8 * 1024 * 1024) throw new Error("Public snapshot exceeds limit");
    return result;
  } finally { controller.abort(); }
}
