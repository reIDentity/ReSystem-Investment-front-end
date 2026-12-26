"use client";
import { useState } from "react";
import { Blocks } from "@/components/blocks/Blocks";
import { Segmented } from "@/components/blocks/Segmented";
import { UNKNOWN, usdt } from "@/lib/format";
import { COMPARE, type CompareWith } from "@/lib/site-content";
import { useSite } from "../SiteProvider";

/** The lowest price that can be paid right now. */
export function useLowestPrice() {
  const { products } = useSite();
  const prices = products?.filter(p => p.open && p.price !== null).map(p => p.price! * p.minimum) ?? [];
  return prices.length ? Math.min(...prices) : null;
}

export function Ownership() {
  const lowest = useLowestPrice();
  const [other, setOther] = useState<CompareWith>("equity");

  return (
    <section id="ownership" className="ownership">
      <div className="ownership__art">
        <Blocks shape="shop" yaw={33} pitch={25} tone={i => (i < 20 ? "ink" : "white")} />
      </div>
      <div className="ownership__text">
        <h2 className="title">You own a share of what a working product earns from its customers.</h2>
        <p className="lead">That is different from backing a private company, and different from holding a token. Compare them line by line.</p>

        <Segmented label="Compare a product share with" value={other} onChange={setOther} options={Object.entries(COMPARE.columns) as [CompareWith, string][]} />
        <table className="compare">
          <thead>
            <tr><th scope="col"><span className="sr">Question</span></th><th scope="col">Product share</th><th scope="col">{COMPARE.columns[other]}</th></tr>
          </thead>
          <tbody>
            {COMPARE.rows.map(row => (
              <tr key={row.question}>
                <th scope="row">{row.question}</th>
                <td>{row.share ?? (lowest === null ? UNKNOWN : `${usdt(lowest)} USDT`)}</td>
                <td key={other}>{row[other]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
