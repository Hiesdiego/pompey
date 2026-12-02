import type { ReactNode } from "react";

/** One quiet, keyboard-accessible home for supporting rules and evidence. */
export function InfoDisclosure({ title, children, open = false, className = "" }: { title: string; children: ReactNode; open?: boolean; className?: string }) {
  return <details open={open || undefined} className={`info-disclosure ${className}`}>
    <summary>{title}<span aria-hidden="true" className="disclosure-chevron">⌄</span></summary>
    <div className="disclosure-content">{children}</div>
  </details>;
}
