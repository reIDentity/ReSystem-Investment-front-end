import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { Chrome } from "@/components/site/Chrome";
import { Footer } from "@/components/site/Footer";
import { LandingData } from "@/components/site/LandingData";
import { SiteProvider } from "@/components/site/SiteProvider";
import { Hero } from "@/components/site/hero/Hero";
import { Calculator } from "@/components/site/sections/Calculator";
import { Account, HowItWorks, Questions } from "@/components/site/sections/Closing";
import { Ownership } from "@/components/site/sections/Ownership";
import { Products } from "@/components/site/sections/Products";
import { Revenue } from "@/components/site/sections/Revenue";
import { getLandingSeed } from "@/lib/platform/landing-server";
import { approvalOrigin, platformEnabled } from "@/lib/platform/server";
import { shareOpenGraph } from "@/lib/share-metadata";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: { ...shareOpenGraph, url: "/" },
};

/** The page with the platform's current figures in it. The browser refreshes them from there. */
async function Published({ children }: { children: ReactNode }) {
  await connection();
  const seed = await getLandingSeed();
  return <LandingData {...seed}><SiteProvider signIn={{ mobileConnect: platformEnabled(), linkOrigin: approvalOrigin() }}>{children}</SiteProvider></LandingData>;
}

export default function Home() {
  const content = (
    <>
      <Chrome />
      <main>
        <Hero />
        <Products />
        <Ownership />
        <Revenue />
        <Calculator />
        <HowItWorks />
        <Questions />
        <Account />
      </main>
    </>
  );
  return (
    <>
      <Suspense fallback={<LandingData><SiteProvider>{content}</SiteProvider></LandingData>}><Published>{content}</Published></Suspense>
      <Footer />
    </>
  );
}
