import type { PresentationSourceType } from "./schema";

export interface PresentationAdapter {
  source: PresentationSourceType;
  label: string;
  /** true ONLY when the adapter genuinely renders real slides end to end. */
  implemented: boolean;
  /** Accepted for direct file upload. */
  acceptsUpload: boolean;
  unavailableReason?: string;
}

// One adapter per source, all feeding the same viewer/editor.
//
// PPTX and PDF are genuinely implemented: the file goes to cloud storage,
// the browser renders every slide/page with pptx-viewer or PDF.js, and the
// resulting JPEGs are stored and shown as real thumbnails.
//
// Canva needs an authenticated API integration (OAuth) and stays unavailable
// until its credentials exist. Google Slides works for decks shared as
// "Anyone with the link": the server downloads the deck as a PDF (see
// endpoints/google_slides/import_POST.ts) and the normal PDF pipeline runs.
export const presentationAdapters: Record<PresentationSourceType, PresentationAdapter> = {
  pptx: {
    source: "pptx",
    label: "PPTX",
    implemented: true,
    acceptsUpload: true,
  },
  pdf: {
    source: "pdf",
    label: "PDF",
    implemented: true,
    acceptsUpload: true,
  },
  canva: {
    source: "canva",
    label: "Canva",
    implemented: false,
    acceptsUpload: false,
    unavailableReason:
      "Canva import isn't set up on this deployment yet (the Canva app credentials are missing), so links can't be imported.",
  },
  google_slides: {
    source: "google_slides",
    label: "Google Slides",
    implemented: true,
    acceptsUpload: false,
    unavailableReason: "",
  },
};
