import Link from "next/link";
import { ArrowRight, ArrowUpRight, BookOpen, ChartNoAxesCombined, ShieldCheck } from "lucide-react";
import { DocsShell } from "../components/DocsShell";

const featured = [
  { href: "/stocks-maxxing", icon: ChartNoAxesCombined, title: "Stocks Maxxing", description: "What shipped, how it works, and where to verify it." },
  { href: "/stock-league/how-to-play", icon: BookOpen, title: "Play the stock league", description: "Twelve teams. Price moves become goals. Your first prediction starts here." },
  { href: "/how-to-verify", icon: ShieldCheck, title: "Verify a result", description: "Trace recorded prices, final scores and payouts on Base Sepolia." },
];

export default function Home() {
  return <DocsShell><div className="home">
    <div className="hero">
      <div className="eyebrow">The official TICKR guide</div>
      <h1>Price action.<br/><span>League action.</span></h1>
      <p>Crypto and tokenized stocks become teams. Learn the leagues, create a market, explore the Meme Arena, and verify how each result settles.</p>
      <div className="hero-actions">
        <Link className="button primary" href="/stocks-maxxing">Stocks Maxxing: start here <ArrowRight size={16}/></Link>
        <a className="button secondary" href="https://tickrbase.top/stocks" target="_blank" rel="noopener noreferrer">Open the stock league <ArrowUpRight size={16}/></a>
      </div>
      <p className="testnet-note">Live on Base Sepolia testnet. Testnet TICK has no monetary value.</p>
    </div>
    <div className="section-head"><div><span className="eyebrow">Find your footing</span><h2>Start with the product. Follow the proof.</h2></div></div>
    <div className="card-grid">{featured.map(item => <Link className="card" href={item.href} key={item.href}><div className="card-icon"><item.icon size={19}/></div><ArrowUpRight className="card-arrow" size={16}/><h3>{item.title}</h3><p>{item.description}</p></Link>)}</div>
    <div className="section-head"><div><span className="eyebrow">Go deeper</span><h2>Explore the system</h2></div></div>
    <div className="path-list">
      {[
        ["/scoring", "Scoring and worked examples"],
        ["/markets-and-arena", "Markets and Meme Arena"],
        ["/price-sources-settlement", "Prices and settlement"],
        ["/contracts", "Contracts and explorer links"],
        ["/metrics", "Dated campaign metrics"],
        ["/architecture", "Architecture and trust"],
        ["/tick-and-roadmap", "TICK and roadmap"],
        ["/first-prediction", "Your first crypto prediction"],
      ].map(([href, label]) => <Link className="path-link" href={href} key={href}>{label}<ArrowUpRight size={16}/></Link>)}
    </div>
  </div></DocsShell>;
}
