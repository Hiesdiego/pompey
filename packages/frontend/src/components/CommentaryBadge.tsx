import { Tv } from "lucide-react";

export function CommentaryBadge({ selected, voided }: { selected?: boolean; voided?: boolean }) {
  if (!selected || voided) return null;
  return <span className="inline-flex shrink-0 items-center rounded-md bg-blue-500/10 p-1 text-blue-600 dark:text-blue-300" role="img" aria-label="Commentary with Dee, Rekt and Ora" title="Commentary with Dee, Rekt and Ora"><Tv className="h-3.5 w-3.5" aria-hidden="true" /></span>;
}
