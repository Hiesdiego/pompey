"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUpRight, Menu, Search, X } from "lucide-react";
import { docs, groups, searchDocs } from "../lib/content";

export function DocsShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mobilePath, setMobilePath] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const mobileOpen = mobilePath === pathname;
  const closeNavigation = () => setMobilePath(null);
  const openSearch = () => { setQuery(""); dialog.current?.showModal(); };
  const closeSearch = () => dialog.current?.close();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setQuery("");
        dialog.current?.showModal();
      }
      if (event.key === "Escape") setMobilePath(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = searchDocs(query);
  return <div className="shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="topbar">
      <div className="brand-row">
        <button className="mobile-nav" aria-label={mobileOpen ? "Close navigation" : "Open navigation"} aria-expanded={mobileOpen} aria-controls="docs-navigation" onClick={() => setMobilePath(mobileOpen ? null : pathname)}>{mobileOpen ? <X size={20}/> : <Menu size={20}/>}</button>
        <Link href="/" className="brand" onClick={closeNavigation}><Image className="brand-mark" src="/tickr-icon.svg" width={31} height={31} alt=""/><span>TICKR</span><span className="brand-separator"/><span className="brand-docs">Docs</span></Link>
      </div>
      <div className="top-actions">
        <button className="search-trigger" onClick={openSearch} aria-label="Search documentation"><Search size={15}/><span>Search documentation...</span><kbd>Ctrl K</kbd></button>
        <Link className="top-link" href="/tick-and-roadmap">Roadmap</Link>
        <a className="top-cta" href="https://tickrbase.top">Open app <ArrowUpRight size={14}/></a>
      </div>
    </header>
    {mobileOpen && <button className="mobile-overlay show" aria-label="Close navigation" onClick={closeNavigation}/>}
    <div className="layout">
      <aside id="docs-navigation" className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <p className="sidebar-label">Documentation</p>
        <nav aria-label="Documentation">{groups.map(group => <div className="nav-group" key={group}>
          <div className="nav-heading">{group}</div>
          {docs.filter(doc => doc.group === group).map(doc => <Link className={`nav-item ${pathname === `/${doc.slug}` ? "active" : ""}`} aria-current={pathname === `/${doc.slug}` ? "page" : undefined} key={doc.slug} href={`/${doc.slug}`} onClick={closeNavigation}>{doc.title}</Link>)}
        </div>)}</nav>
        <div className="sidebar-bottom">Built for curious players and independent verifiers.<br/>Tickr is currently on Base Sepolia.</div>
      </aside>
      <main id="main-content" className="main" tabIndex={-1}>{children}</main>
    </div>
    <dialog ref={dialog} className="search-modal" aria-label="Search documentation" onClick={event => {
      if (event.target === event.currentTarget) {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeSearch();
      }
    }}>
      <div className="search-controls"><input className="search-input" aria-label="Search rules, prices, contracts" placeholder="Search rules, prices, contracts..." value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
        if (event.key === "Enter" && results[0]) { closeNavigation(); closeSearch(); router.push(`/${results[0].slug}`); }
      }}/><button className="search-close" aria-label="Close search" onClick={closeSearch}><X size={18}/></button></div>
      <div className="search-results">{results.length ? results.map(doc => <Link className="search-result" href={`/${doc.slug}`} key={doc.slug} onClick={() => { closeNavigation(); closeSearch(); }}><strong>{doc.title}</strong><small>{doc.description}</small></Link>) : <div className="search-empty" role="status">No results. Try price, payout, or contract.</div>}</div>
    </dialog>
  </div>;
}
