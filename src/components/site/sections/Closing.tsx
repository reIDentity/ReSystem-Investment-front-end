"use client";
import { Blocks, type Tone } from "@/components/blocks/Blocks";
import { Go, Pixel } from "@/components/blocks/Pixel";
import { ART, type ArtName } from "@/lib/blocks";
import { usdt } from "@/lib/format";
import { QUESTIONS, STEPS } from "@/lib/site-content";
import { useSite } from "../SiteProvider";
import { useLowestPrice } from "./Ownership";

// One artwork per step, in the colours of its panel: artwork, accent, the rest.
const LOOK: [ArtName, Tone, Tone][] = [["scan", "ink", "white"], ["fund", "blue", "white"], ["buy", "ink", "white"], ["claim", "blue", "char"]];

export function Art({ name, accent, rest }: { name: ArtName; accent: Tone; rest: Tone }) {
  const { cells, yaw, pitch, by, accent: n } = ART[name];
  return <Blocks id={name} cells={cells} yaw={yaw} pitch={pitch} slide={by && { n, by }} tone={i => (i < n ? accent : rest)} />;
}

export function HowItWorks() {
  return (
    <section id="how" className="how">
      <h2 className="title wrap">Four steps, from sign-in to claim.</h2>
      <ol>
        {STEPS.map(({ title, text }, i) => (
          <li key={title}>
            <Art name={LOOK[i][0]} accent={LOOK[i][1]} rest={LOOK[i][2]} />
            <div>
              <h3><span className="num">{i + 1}</span>{title}</h3>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Questions() {
  const lowest = useLowestPrice();
  return (
    <section id="questions" className="faq">
      <div className="wrap faq__grid">
        <h2 className="title">Before you invest</h2>
        <div>
          {QUESTIONS.map(({ q, a }, i) => (
            <details key={q} name="faq">
              <summary>{q}<Pixel icon="plus" /></summary>
              <p>{i === 1 && lowest !== null ? `The lowest order open right now is ${usdt(lowest)} USDT. ${a}` : a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Account() {
  const { products, product, open } = useSite();
  const lowest = useLowestPrice();
  const buyable = product?.open ? product : products?.find(p => p.open);
  return (
    <section id="account" className="account on-blue">
      <div className="wrap account__grid">
        <Blocks shape="key" yaw={28} pitch={25} />
        <div>
          <h2 className="title">Your account is your reID.</h2>
          <p className="lead">Sign in to see your shares, the revenue allocated to you, and what you can claim.{lowest === null ? "" : ` Shares start at ${usdt(lowest)} USDT.`}</p>
          <div className="account__cta">
            <button type="button" className="btn btn--ink" onClick={() => open("connect")}>Sign in with reID<Go /></button>
            {buyable ? <button type="button" className="btn btn--line" onClick={() => open("invest", buyable.id)}>Buy shares</button> : <a className="btn btn--line" href="#explore">See the products</a>}
          </div>
        </div>
      </div>
    </section>
  );
}
