"use client";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import useSWR from "swr";
import { decodeLandingSnapshot, fetchLanding, type PublicLandingSnapshot } from "@/lib/platform/landing-public";
import { LANDING_MAX_AGE_MS, LANDING_REFRESH_MS, landingTotals, verifiedLandingProject, type LandingProject, type LandingSnapshot } from "@/lib/platform/landing-data";
import { publishedLandingProject } from "@/lib/platform/landing-project";
import type { Project } from "@/lib/platform/types";

type LandingContext = { projects: LandingProject[] | null; fetchedAt: number | null; loading: boolean; error: boolean; retry: () => void; totals: ReturnType<typeof landingTotals> };
const Context = createContext<LandingContext>({ projects: null, fetchedAt: null, loading: true, error: false, retry() {}, totals: landingTotals(null) });
export type InitialLandingCatalogue = { projects: Project[]; fetchedAt: number };
/**
 * `initialSnapshot` is the shared public snapshot read on the server, checked here exactly like the browser's own read.
 * `initialCatalogue` stands in when that snapshot was not ready in time: published text without any figures.
 */
export function LandingData({ children, initialCatalogue, initialSnapshot }: { children: ReactNode; initialCatalogue?: InitialLandingCatalogue; initialSnapshot?: PublicLandingSnapshot }) {
  // Published content can render before chain/revenue reads. Empty finance slots
  // remain unknown; the seed cannot enable a purchase or invent a return.
  const initial = useMemo<LandingSnapshot | undefined>(() => {
    if (initialSnapshot) {
      // Judged at its own read time, so the server and the browser agree while hydrating.
      try { return decodeLandingSnapshot(initialSnapshot, initialSnapshot.fetchedAt); } catch { return undefined; }
    }
    if (!initialCatalogue || !Number.isSafeInteger(initialCatalogue.fetchedAt) || !initialCatalogue.projects.every(p => publishedLandingProject(p.id, p))) return undefined;
    return { projects: initialCatalogue.projects.map(p => verifiedLandingProject(p, null, null, initialCatalogue.fetchedAt)), fetchedAt: initialCatalogue.fetchedAt };
  }, [initialCatalogue, initialSnapshot]);
  const snapshot = useSWR("public-landing-catalogue", fetchLanding, { refreshInterval: LANDING_REFRESH_MS, revalidateOnFocus: true, shouldRetryOnError: false, dedupingInterval: 15000 });
  const { data: answer, error: failed } = snapshot;
  const active = useMemo<LandingSnapshot | undefined>(() => {
    if (!answer) return initial;
    // A newer answer, including an empty catalogue, always supersedes the initial
    // records. Failed later refreshes never resurrect old initial cards.
    if (!initial || answer.fetchedAt >= initial.fetchedAt) return failed ? undefined : answer;
    // The answer can also be older than this page: remembered from an earlier visit,
    // or shared with every visitor just before a project was published.
    if (initialSnapshot || failed || initial.fetchedAt - answer.fetchedAt >= LANDING_MAX_AGE_MS) return initial;
    // This page came without figures, so recent ones stay and only new projects are added.
    const since = initial.projects.filter(row => !answer.projects.some(item => item.project.id === row.project.id));
    return since.length ? { ...answer, projects: [...answer.projects, ...since] } : answer;
  }, [answer, failed, initial, initialSnapshot]);
  const [expiredAt, setExpiredAt] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    const fetchedAt = active.fetchedAt;
    const timer = setTimeout(() => setExpiredAt(fetchedAt), Math.max(0, fetchedAt + LANDING_MAX_AGE_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [active]);
  const projects = expiredAt === active?.fetchedAt ? null : active?.projects ?? null;
  const totals = useMemo(() => landingTotals(projects), [projects]);
  return <Context.Provider value={{ projects, fetchedAt: projects === null ? null : active?.fetchedAt ?? null, totals, loading: projects === null && snapshot.isLoading, error: !!snapshot.error || (projects === null && !snapshot.isLoading), retry: () => { void snapshot.mutate(); } }}>{children}</Context.Provider>;
}
export const useLanding = () => useContext(Context);
