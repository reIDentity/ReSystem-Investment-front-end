import { cacheLife } from "next/cache";
import { Logo } from "@/components/blocks/Logo";

const LINKS = [
  ["reSystem", "https://resystem.org/"],
  ["Ecosystem", "https://resystem.org/ecosystem"],
  ["Privacy", "https://resystem.org/privacy-policy"],
  ["Terms", "https://resystem.org/terms-condition"],
  ["Cookies", "https://resystem.org/cookie-policy"],
] as const;

async function CopyrightYear() {
  "use cache";
  cacheLife("hours");
  return new Date().getFullYear();
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap">
        <Logo />
        <p>Desert Tech Cloud Services LLC, Dubai, UAE. Investing in product shares carries risk, including loss of the amount invested. Past or current revenue does not guarantee future earnings. Indicative yield is entered by the project operator and is not a guaranteed return.</p>
        <p>This platform currently uses the BNB Smart Chain, Ethereum Sepolia and TRON Nile test networks. Support for the INFRA network is coming soon.</p>
        <nav aria-label="Footer">{LINKS.map(([text, href]) => <a key={text} href={href}>{text}</a>)}</nav>
        <small>© <CopyrightYear /> Resystem.org</small>
      </div>
    </footer>
  );
}
