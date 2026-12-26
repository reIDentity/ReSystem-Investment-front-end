import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Chrome } from "@/components/site/Chrome";
import { Footer } from "@/components/site/Footer";
import { LandingData } from "@/components/site/LandingData";
import { ProjectPage } from "@/components/site/ProjectPage";
import { SiteProvider } from "@/components/site/SiteProvider";
import { getLandingSeed } from "@/lib/platform/landing-server";
import { getPublicProject } from "@/lib/platform/public-project-server";
import { projectArtworkUrl } from "@/lib/platform/media";
import { approvalOrigin, platformEnabled } from "@/lib/platform/server";
import { SHARE_IMAGE, SITE_ORIGIN, shareOpenGraph, shareTwitter } from "@/lib/share-metadata";

type Props = { params: Promise<{ slug: string }> };
// Resolve redirects before streaming, including the legacy UUID URL's HTTP 308.
export const instant = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await getPublicProject((await params).slug);
  if (!found) notFound();
  const { project, canonical } = found;
  const url = new URL(canonical, SITE_ORIGIN).toString();
  const title = `${project.title} — reSystem Investment`;
  const description = project.description.replace(/\s+/g, " ").trim().slice(0, 160);
  const image = project.media?.find(m => m.mimeType.startsWith("image/") && /^[a-zA-Z0-9]{32,120}$/.test(m.cid));
  const images = [image ? { url: new URL(projectArtworkUrl(project.id, image.cid), SITE_ORIGIN).toString(), alt: project.title } : SHARE_IMAGE];
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { ...shareOpenGraph, title, description, url, images },
    twitter: { ...shareTwitter, title, description, images },
  };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const found = await getPublicProject(slug);
  if (!found) notFound();
  if (`/projects/${slug}` !== found.canonical) permanentRedirect(found.canonical);
  const seed = await getLandingSeed(found.project);
  return (
    <>
      <LandingData {...seed}>
        <SiteProvider key={found.project.id} initial={found.project.id} signIn={{ mobileConnect: platformEnabled(), linkOrigin: approvalOrigin() }}>
          <Chrome home={false} current="explore" />
          <ProjectPage name={found.project.title} />
        </SiteProvider>
      </LandingData>
      <Footer />
    </>
  );
}
