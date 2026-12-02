import Link from "next/link";

export default function NotFound() {
  return <div className="mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center py-12 text-center"><p className="text-sm font-bold text-[#2E7CF6]">Page unavailable</p><h1 className="mt-3 font-display text-3xl font-black">Let’s get you back to matchday.</h1><p className="mt-4 text-base leading-7 text-zinc-500">This link may have changed. Find the latest fixtures and markets below.</p><div className="mt-6 flex flex-wrap justify-center gap-3"><Link href="/fixtures" className="gradient-cta rounded-xl px-5 py-3 font-bold">Fixtures</Link><Link href="/markets" className="btn-secondary">Markets</Link><Link href="/" className="btn-secondary">Home</Link></div></div>;
}
