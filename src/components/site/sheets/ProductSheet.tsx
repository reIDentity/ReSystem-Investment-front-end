"use client";
import { Go } from "@/components/blocks/Pixel";
import { Sheet } from "@/components/blocks/Sheet";
import { ProjectDetail, saleWords } from "@/components/project/ProjectDetail";
import { useSite } from "../SiteProvider";

export function ProductSheet({ open: isOpen }: { open: boolean }) {
  const { product, open, close } = useSite();
  if (!product) return null;
  return (
    <Sheet open={isOpen} onClose={close} title={product.name}
      footer={product.open
        ? <button type="button" className="btn btn--blue btn--wide" onClick={() => open("invest")}>Invest in {product.name}<Go /></button>
        : <p className="fine">{saleWords(product) ?? "Sale status unavailable"}. {product.name} can’t be bought right now.</p>}>
      <ProjectDetail key={product.id} product={product} />
    </Sheet>
  );
}
