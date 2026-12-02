"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTickr } from "../hooks/useTickr";
import { wrapIsVisible } from "../lib/yearWrap";

export function YearWrapBanner() {
  const { authenticated } = useTickr();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const refresh = () => setVisible(wrapIsVisible());
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!visible || !authenticated) return null;
  return <Link href="/your-season" className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-400/30 bg-blue-500/10 px-5 py-4 text-sm font-semibold">
    <span>Your 2026 on TICKR is here. The calls. The moments. The booth’s verdict.</span>
    <span className="text-blue-600 dark:text-blue-300">Open your season</span>
  </Link>;
}
