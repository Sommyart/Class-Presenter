import type { SessionNotes } from "./sessionNotes";

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Small Markdown to HTML for the summary (headings, bullets, bold, paragraphs).
function markdownToHtml(md: string): string {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  const inline = (t: string) => escapeHtml(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  const closeList = () => {
    if (inList) out.push("</ul>");
    inList = false;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    if (heading) {
      closeList();
      out.push(`<h2>${inline(heading[1])}</h2>`);
    } else if (bullet) {
      if (!inList) out.push("<ul>");
      inList = true;
      out.push(`<li>${inline(bullet[1])}</li>`);
    } else if (line.trim() === "") {
      closeList();
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return out.join("\n");
}

// A Word-style .doc (HTML inside) that Google Docs and Word both open.
export function buildDocHtml(title: string, notes: SessionNotes): string {
  return `<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body>
<h1>${escapeHtml(title)}: session notes</h1>
${markdownToHtml(notes.summary)}
<h2>Full transcript</h2>
${notes.transcript
    .split(/\n+/)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join("\n")}
</body></html>`;
}

export const toPlainText = (title: string, notes: SessionNotes) =>
  `${title}: session notes\n\n${notes.summary}\n\nFull transcript\n\n${notes.transcript}\n`;


export function downloadNotesDoc(title: string, notes: SessionNotes) {
  const safe = title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "presentation";
  const blob = new Blob([buildDocHtml(title, notes)], { type: "application/msword" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safe} notes.doc`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
