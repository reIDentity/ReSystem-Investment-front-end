"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Blocks } from "@/components/blocks/Blocks";
import { blocksForSale, sharesPerBlock } from "@/components/blocks/Holding";
import { Go } from "@/components/blocks/Pixel";
import { count, percent, plural, usdt } from "@/lib/format";
import { SCENES } from "@/lib/site-content";
import { useSite } from "../SiteProvider";
import type { Sculpture, StageLayout } from "./engine";
import { stepAt, stopAt, type Step } from "./story";

const STILL = "(prefers-reduced-motion: reduce)";
const watchMotion = (changed: () => void) => {
  const query = window.matchMedia(STILL);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

export function Hero() {
  const { lead, open } = useSite();
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ground = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const captions = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>("rest");
  const [failed, setFailed] = useState(false);
  // Drawn artwork and no scroll story: for reduced motion, or without WebGL.
  const flat = useSyncExternalStore(watchMotion, () => window.matchMedia(STILL).matches, () => false) || failed;

  // Until the platform says how much is reserved, no block is painted as being for sale.
  const sale = lead && lead.reserved !== null ? blocksForSale(lead.total, lead.reserved) : 0;
  const perBlock = lead ? sharesPerBlock(lead.total) : 1;

  useEffect(() => {
    if (flat) return;
    const [rootEl, stageEl, canvasEl, groundEl, slotEl, captionsEl] = [root.current!, stage.current!, canvas.current!, ground.current!, slot.current!, captions.current!];
    let engine: Sculpture | undefined;
    let gone = false;
    let seen = false;

    // The page layout decides where the sculpture stands.
    const layout = (): StageLayout => {
      const w = stageEl.offsetWidth;
      const h = stageEl.offsetHeight;
      if (w >= 900) return { w, h, rest: { x: w * 0.47, y: h * 0.15, w: w * 0.48, h: h * 0.74 }, figure: { x: w * 0.45, y: h * 0.16, w: w * 0.5, h: h * 0.7 } };
      const { offsetLeft: x, offsetTop: y, offsetWidth, offsetHeight } = slotEl;
      // A phone held sideways has the place for it beside the words. Once the page moves, the header above it is gone.
      if (x > w / 2) return { w, h, rest: { x, y, w: offsetWidth, h: offsetHeight }, figure: { x, y: 16, w: offsetWidth, h: y + offsetHeight - 16 } };
      const edge = w >= 600 ? w * 0.14 : 24;
      const from = 76;
      return {
        w, h,
        rest: { x: edge, y: y + 8, w: w - edge * 2, h: offsetHeight - 26 },
        figure: { x: edge, y: from, w: w - edge * 2, h: captionsEl.offsetTop - from - 34 },
      };
    };

    const progress = () => {
      const r = rootEl.getBoundingClientRect();
      return Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - stageEl.offsetHeight)));
    };
    const read = () => {
      const p = progress();
      engine?.scroll(p);
      setStep(stepAt(p));
      document.documentElement.dataset.tone = stopAt(p) > 5.4 ? "canvas" : "blue";
    };
    const size = new ResizeObserver(() => { engine?.resize(); read(); });
    size.observe(stageEl);
    size.observe(slotEl);
    const view = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; engine?.show(seen); });
    view.observe(stageEl);
    window.addEventListener("scroll", read, { passive: true });

    import("./engine").then(({ createSculpture }) => {
      if (gone) return;
      engine = createSculpture(canvasEl, { layout, ground: groundEl, sale, sharesPerBlock: perBlock });
      engine.scroll(progress(), true);
      engine.show(seen);
    }).catch(() => { if (!gone) setFailed(true); });

    return () => {
      gone = true;
      window.removeEventListener("scroll", read);
      size.disconnect();
      view.disconnect();
      engine?.destroy();
      groundEl.style.clipPath = "";
      delete document.documentElement.dataset.tone;
    };
  }, [sale, perBlock, flat]);

  // The drawn page has no story to follow. It shows the headline, also when it takes over halfway through one.
  const at = flat ? "rest" : step;
  const on = (name: Step) => (at === name ? " is-on" : "");
  const name = lead?.name;
  const forSale = !lead || lead.reserved === null ? { title: "Some blocks are for investors.", text: "The rest are reserved. They can’t be bought." }
    : sale === 100 ? { title: "All 100 blocks are for investors.", text: `None of ${name} is held back.` }
    : { title: `${plural(sale, "block")} ${sale === 1 ? "is" : "are"} for investors.`, text: `The other ${100 - sale} blocks of ${name} are reserved. They can’t be bought.` };
  const oneShare = lead && lead.price !== null
    ? `${perBlock > 1 ? `Each block of ${name} holds ${lead.total % 100 ? "about " : ""}${count(perBlock)} shares. ` : ""}One share is ${percent(100 / lead.total)} of the product and costs ${usdt(lead.price)} USDT.`
    : "Choose a product to see what one share costs.";
  const story: { key: Step; title: string; text: string }[] = [
    ...SCENES.map((scene, i) => ({ key: `scene-${i}` as Step, title: scene.title, text: scene.text })),
    { key: "hundred", title: "Every product is 100 blocks.", text: "They can take any shape. Each one is always exactly 1%." },
    { key: "sale", ...forSale },
  ];

  return (
    <section className={`hero${flat ? " hero--flat" : ""}`} ref={root} id="top" aria-label="Introduction">
      <div className="hero__stage" ref={stage}>
        <div className="hero__ground" ref={ground} aria-hidden="true" />
        {flat ? <Blocks shape="arrow" yaw={27} pitch={25} className="hero__art" /> : <canvas className="hero__canvas" ref={canvas} aria-hidden="true" />}

        <div className={`hero__rest on-blue${on("rest")}`} inert={at !== "rest" ? true : undefined}>
          <h1 className="display">Own a piece <br />of what’s <br />next.</h1>
          <div className="hero__slot" ref={slot} />
          <div className="hero__foot">
            <p>Discover reSystem products, buy project fractions and explore transparent, on-chain revenue allocations.</p>
            <div className="hero__cta">
              <a className="btn btn--ink" href="#explore">Explore opportunities<Go /></a>
              <a className="btn btn--text" href="#how">See how it works</a>
            </div>
          </div>
        </div>

        <div className="hero__captions" ref={captions}>
          {story.map(c => (
            <div key={c.key} className={`hero__caption${c.key === "sale" ? "" : " on-blue"}${on(c.key)}`} aria-hidden={at !== c.key}>
              <h2>{c.title}</h2>
              <p>{c.text}</p>
            </div>
          ))}
          <div className={`hero__caption${on("one")}`} inert={at !== "one" ? true : undefined}>
            <h2>One share could be yours.</h2>
            <p>{oneShare}</p>
            {lead?.open ? <button type="button" className="btn btn--blue" onClick={() => open("invest", lead.id)}>Choose your shares<Go /></button> : <a className="btn btn--blue" href="#explore">See the products<Go /></a>}
          </div>
        </div>
      </div>

      {flat ? (
        <div className="hero__still wrap">
          <Blocks shape="solid" yaw={40} slide={{ n: sale, by: [2, 0, 0] }} tone={i => (i < sale ? "blue" : "white")} label={sale ? `${sale} of 100 blocks of ${name} are for investors` : "One product, drawn as 100 blocks"} />
          <div>
            <h2 className="title">Every product is 100 blocks.</h2>
            <p className="lead">{forSale.title} {oneShare}</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
