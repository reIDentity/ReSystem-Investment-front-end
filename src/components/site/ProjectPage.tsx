"use client";
import Link from "next/link";
import { Go } from "@/components/blocks/Pixel";
import { ProjectDetail, saleWords } from "@/components/project/ProjectDetail";
import { useSite } from "./SiteProvider";

/** One project on its own page. `name` is what the server already knows while the figures are on their way. */
export function ProjectPage({ name }: { name: string }) {
  const { products, product, stale, loading, retry, open } = useSite();
  const again = <button type="button" className="btn btn--text" onClick={retry}>Try again</button>;
  return (
    <main className="page wrap">
      <Link className="back" href="/#explore">All products</Link>
      <h1 className="display">{product?.name ?? name}</h1>
      {stale ? <p className="note page__state" role="status">Prices and sales could not be refreshed. {again}</p> : null}
      {product ? <>
        <h2 className="sr">About {product.name}</h2>
        <ProjectDetail product={product} action={product.open
          ? <button type="button" className="btn btn--blue detail__buy" onClick={() => open("invest")}>Invest in {product.name}<Go /></button>
          : stale ? null : <p className="note">{saleWords(product) ?? "Sale status unavailable"}. {product.name} can’t be bought right now.</p>} />
      </> : products ? (
        <p className="lead" role="status">This project is not published or is no longer available.</p>
      ) : (
        <p className="lead" role="status">{loading ? "Loading project information…" : <>Project information is temporarily unavailable. {again}</>}</p>
      )}
    </main>
  );
}
