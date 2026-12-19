import crypto from "crypto";
import superjson from "superjson";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { upload } from "../../helpers/storage";
import { NOTES_MAX_AUDIO_BYTES } from "../../helpers/sessionNotes";
import { schema, OutputType } from "./presign_POST.schema";

const fail = (error: string, status: number) =>
  new Response(superjson.stringify({ error }), { status, headers: { "Content-Type": "application/json" } });

// Gives the browser a one-time upload address for the small audio-only copy of a
// recording. It is deleted right after transcription and never counts toward storage.
export async function handle(request: Request) {
  try {
    const { user } = await getServerUserSession(request);
    const input = schema.parse(superjson.parse(await request.text()));

    if (!input.contentType.startsWith("audio/")) return fail("Only audio can be uploaded here.", 400);
    if (input.sizeBytes > NOTES_MAX_AUDIO_BYTES) {
      return fail("That recording is too long to turn into notes (limit about 60 MB of audio).", 413);
    }

    const audioPath = `notes/${user.id}/${crypto.randomUUID()}.webm`;
    const uploaded = await upload({
      visibility: "private",
      filename: audioPath,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
    });
    if (!uploaded.ok) return fail(uploaded.error.message ?? "Could not start the upload.", 400);

    return new Response(superjson.stringify({ audioPath, presignedUrl: uploaded.presignedUrl } satisfies OutputType), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not start the upload";
    return fail(message, message.toLowerCase().includes("not authenticated") ? 401 : 400);
  }
}
