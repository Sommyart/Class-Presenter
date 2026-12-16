// Helpers for importing a Google Slides deck from a pasted link.
//
// Google lets anyone with a "Anyone with the link" deck download it as a PDF
// from /export/pdf, with no sign-in and no API key. We use that so imports
// work for every user. A private deck answers with a sign-in page instead of
// a PDF, which we detect and explain.

export type SlidesLink = { id: string } | { error: string };

export function parseSlidesLink(input: string): SlidesLink {
  const url = input.trim();
  if (!/docs\.google\.com\/presentation\//i.test(url)) {
    return { error: "That doesn't look like a Google Slides link. Open your deck, tap Share, and copy the link." };
  }
  if (/\/presentation\/d\/e\//i.test(url)) {
    return {
      error:
        "That is a \"Publish to the web\" link. Open the deck, tap Share, and copy the normal share link instead.",
    };
  }
  const match = /\/presentation\/d\/([a-zA-Z0-9_-]{20,})/.exec(url);
  if (!match) return { error: "Could not find the deck in that link. Copy the link from Google Slides' Share button." };
  return { id: match[1] };
}

export const SLIDES_PRIVATE_MESSAGE =
  "Google would not let ClassPresenter read this deck. In Google Slides tap Share, change General access to \"Anyone with the link\" (Viewer), then try again.";

/** The deck's name, read from the download's file name header. */
export function titleFromContentDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  let name: string | null = null;
  try {
    if (star) name = decodeURIComponent(star[1]);
    else if (plain) name = plain[1];
  } catch {
    name = plain ? plain[1] : null;
  }
  if (!name) return null;
  const cleaned = name.replace(/\.pdf$/i, "").trim();
  return cleaned || null;
}

export const MAX_SLIDES_PDF_BYTES = 100 * 1024 * 1024;

export function looksLikePdf(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}
