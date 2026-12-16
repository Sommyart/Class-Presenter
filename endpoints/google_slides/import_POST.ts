import crypto from "crypto";
import superjson from "superjson";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { assertStorageAvailable, InsufficientStorageError } from "../../helpers/userStorage";
import { getUrl, putObject } from "../../helpers/storage";
import {
  looksLikePdf,
  MAX_SLIDES_PDF_BYTES,
  parseSlidesLink,
  SLIDES_PRIVATE_MESSAGE,
  titleFromContentDisposition,
} from "../../helpers/googleSlides";
import { schema, OutputType } from "./import_POST.schema";

const json = (body: unknown, status = 200) =>
  new Response(superjson.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

// Downloads a link-shared Google Slides deck as a PDF and stages it in
// storage. The browser then downloads it and runs the normal PDF pipeline
// (thumbnails, quota, record), exactly like the Canva import.
export async function handle(request: Request) {
  try {
    const { user } = await getServerUserSession(request);
    const input = schema.parse(superjson.parse(await request.text()));

    const link = parseSlidesLink(input.url);
    if ("error" in link) return json({ error: link.error }, 400);

    const response = await fetch(`https://docs.google.com/presentation/d/${link.id}/export/pdf`, {
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ClassPresenter)" },
    });
    if (response.status === 404) {
      return json({ error: "Google could not find that deck. Check the link." }, 404);
    }
    if (!response.ok) return json({ error: SLIDES_PRIVATE_MESSAGE }, 403);

    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > MAX_SLIDES_PDF_BYTES) {
      return json({ error: "That deck is larger than 100MB, which is too big to import." }, 413);
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    // A private deck answers with a sign-in page (HTML), not a PDF.
    if (!looksLikePdf(bytes)) return json({ error: SLIDES_PRIVATE_MESSAGE }, 403);
    if (bytes.byteLength > MAX_SLIDES_PDF_BYTES) {
      return json({ error: "That deck is larger than 100MB, which is too big to import." }, 413);
    }

    const title = titleFromContentDisposition(response.headers.get("content-disposition")) ?? "Google Slides deck";

    // Same quota gate as a normal upload, before anything is stored.
    await assertStorageAvailable(user.id, bytes.byteLength);

    const tempPath = `imports/${user.id}/${crypto.randomUUID()}.pdf`;
    await putObject({ filename: tempPath, body: bytes, contentType: "application/pdf" });
    const signed = await getUrl({ visibility: "private", filename: tempPath, expiresInSeconds: 900 });
    if (!signed.ok) return json({ error: "Could not prepare the downloaded deck." }, 500);

    return json({ tempPath, title, sizeBytes: bytes.byteLength, downloadUrl: signed.url } satisfies OutputType);
  } catch (error) {
    if (error instanceof InsufficientStorageError) return json({ error: error.message }, 413);
    const message = error instanceof Error ? error.message : "Google Slides import failed";
    const status = message.toLowerCase().includes("not authenticated") ? 401 : 400;
    return json({ error: message }, status);
  }
}
