import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocsShell } from "../../components/DocsShell";
import { docs, getDoc } from "../../lib/content";

import { docsImage, docsUrl, jsonLd } from "../../lib/seo";

export function generateStaticParams() { return docs.map(d => ({ slug: d.slug.split("/") })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string[] }> }): Promise<Metadata> {
  const doc = getDoc((await params).slug.join("/"));
  if (!doc) return {};
  const title = `${doc.title} | Tickr Docs`;
  const url = `${docsUrl}/${doc.slug}`;
  const description = doc.description;
  return {
    title: doc.title,
    description,
    keywords: ["Tickr", "Tickr docs", doc.title, doc.group, ...doc.sections.map(section => section.title)],
    alternates: { canonical: url },
    openGraph: { type: "article", url, siteName: "Tickr Docs", locale: "en_US", title, description, images: [docsImage] },
    twitter: { card: "summary_large_image", site: "@tickrbase", title, description, images: [docsImage] },
  };
}

export default async function DocPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const doc = getDoc((await params).slug.join("/"));
  if (!doc) notFound();
  const index = docs.findIndex(d => d.slug === doc.slug);
  const url = `${docsUrl}/${doc.slug}`;
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        "@id": `${url}#article`,
        headline: doc.title,
        description: doc.description,
        url,
        mainEntityOfPage: url,
        inLanguage: "en",
        image: docsImage.url,
        articleSection: doc.group,
        ...(doc.updatedAt ? { dateModified: `${doc.updatedAt}T00:00:00Z` } : {}),
        isPartOf: { "@id": `${docsUrl}/#website` },
        author: { "@type": "Organization", name: "Tickr", url: "https://tickrbase.top" },
        publisher: { "@id": "https://tickrbase.top/#organization" },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Docs", item: docsUrl },
          { "@type": "ListItem", position: 2, name: doc.title, item: url },
        ],
      },
    ],
  };
  return <DocsShell><div className="doc-layout"><article className="article">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData) }} />
    <div className="breadcrumbs"><Link href="/">Docs</Link><span>›</span><span>{doc.group}</span><span>›</span><span style={{ color: "#bdcce0" }}>{doc.title}</span></div>
    <h1>{doc.title}</h1><p className="article-lead">{doc.description}</p><div className="article-meta">{doc.readTime} read · Tickr documentation</div>
    {doc.updatedAt && <p className="review-date">Reviewed <time dateTime={doc.updatedAt}>{new Date(`${doc.updatedAt}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}</time></p>}
    {doc.sections.map(section => <section id={section.id} key={section.id}><h2>{section.title}</h2>
      {section.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
      {section.bullets && <ul>{section.bullets.map(b => <li key={b}>{b}</li>)}</ul>}
      {section.steps && <ol>{section.steps.map(step => <li key={step}>{step}</li>)}</ol>}
      {section.table && <div className="table-scroll" role="region" aria-label={section.table.caption} tabIndex={0}><table><caption>{section.table.caption}</caption><thead><tr>{section.table.headers.map(header => <th scope="col" key={header}>{header}</th>)}</tr></thead><tbody>{section.table.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => column === 0 ? <th scope="row" key={column}>{cell}</th> : <td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>}
      {section.resources && <ul className="resource-list">{section.resources.map(resource => <li key={resource.href}><a href={resource.href} {...(resource.href.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{resource.label}<span aria-hidden="true"> {resource.href.startsWith("https://") ? "↗" : "→"}</span></a>{resource.description && <span>{resource.description}</span>}</li>)}</ul>}
      {section.links && <div className="contract-list">{section.links.map(link => <a className="contract-link" href={`https://sepolia.basescan.org/address/${link.address}`} target="_blank" rel="noopener noreferrer" key={link.address}><strong>{link.label} ↗</strong><span>{link.description}</span><code>{link.address}</code></a>)}</div>}
      {section.code && <pre className="code">{section.code}</pre>}
      {section.note && <div className="callout"><strong>Good to know</strong>{section.note}</div>}
    </section>)}
    <div className="doc-footer"><div>{index > 0 && <Link href={`/${docs[index - 1].slug}`}>← {docs[index - 1].title}</Link>}</div><div>{index < docs.length - 1 && <Link href={`/${docs[index + 1].slug}`}>{docs[index + 1].title} →</Link>}</div></div>
  </article><aside className="toc"><h3>On this page</h3>{doc.sections.map(s => <a href={`#${s.id}`} key={s.id}>{s.title}</a>)}</aside></div></DocsShell>;
}
