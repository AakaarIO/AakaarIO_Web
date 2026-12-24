import { Fragment, type ReactNode } from "react";

/**
 * Nova's answers, which use a little Markdown. Built as React elements, never as
 * HTML, and links open only GitHub: an answer can repeat text someone else wrote
 * (an issue, a lead), and that must not be able to send people anywhere.
 */

const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*?\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\))/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith("**") && part.length > 4) return <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2 && !part.startsWith("**")) return <em key={i} className="italic text-foreground/90">{part.slice(1, -1)}</em>;
    if (part.startsWith("`") && part.length > 2) return <code key={i} className="rounded bg-foreground/[0.07] px-1 py-0.5 font-mono text-[0.9em]">{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) return link[2].startsWith("https://github.com/") ? <a key={i} href={link[2]} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">{link[1]}</a> : <Fragment key={i}>{link[1]}</Fragment>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function Answer({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      const code: string[] = [];
      for (i += 1; i < lines.length && !lines[i].trim().startsWith("```"); i += 1) code.push(lines[i]);
      i += 1;
      blocks.push(<pre key={blocks.length} className="overflow-x-auto rounded-lg border border-border bg-foreground/[0.04] p-3 font-mono text-xs">{code.join("\n")}</pre>);
      continue;
    }
    const numbered = /^\s*\d+[.)]\s+/;
    const bullet = /^\s*[-*•]\s+/;
    const mark = bullet.test(line) ? bullet : numbered.test(line) ? numbered : null;
    if (mark) {
      const items: ReactNode[] = [];
      for (; i < lines.length && mark.test(lines[i]); i += 1) items.push(<li key={items.length} className={/^\s{2,}/.test(lines[i]) ? "ml-4" : undefined}>{inline(lines[i].replace(mark, ""))}</li>);
      const List = mark === bullet ? "ul" : "ol";
      blocks.push(<List key={blocks.length} className={`space-y-1 pl-5 ${mark === bullet ? "list-disc" : "list-decimal"} marker:text-muted-foreground`}>{items}</List>);
      continue;
    }
    if (line.trim()) {
      const heading = /^#{1,4}\s+(.*)$/.exec(line);
      blocks.push(heading ? <p key={blocks.length} className="pt-1 font-semibold text-foreground">{inline(heading[1])}</p> : <p key={blocks.length}>{inline(line)}</p>);
    }
    i += 1;
  }
  return <div className="space-y-2.5 break-words text-sm leading-relaxed text-foreground/90">{blocks}</div>;
}
