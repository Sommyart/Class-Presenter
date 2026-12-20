import superjson from "superjson";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { getUrl, remove } from "../../helpers/storage";
import { NOTES_DAILY_LIMIT } from "../../helpers/sessionNotes";
import { claimNoteSlot, releaseNoteSlot, summarize, transcribe, type NoteSlot } from "../../helpers/groqNotes";
import { schema, OutputType } from "./generate_POST.schema";

const fail = (error: string, status: number) =>
  new Response(superjson.stringify({ error }), { status, headers: { "Content-Type": "application/json" } });

// Notes for audio that was uploaded but not saved as a recording (fallback path).
export async function handle(request: Request) {
  let audioPath: string | null = null;
  let slot: NoteSlot | null = null;
  try {
    const { user } = await getServerUserSession(request);
    const input = schema.parse(superjson.parse(await request.text()));

    if (!input.audioPath.startsWith(`notes/${user.id}/`) || input.audioPath.includes("..")) {
      return fail("Invalid recording.", 400);
    }
    audioPath = input.audioPath;
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) return fail("Session notes are not set up yet.", 503);

    const claim = await claimNoteSlot(user.id);
    slot = claim.slot;
    if (!claim.allowed) {
      return fail(`You can make ${NOTES_DAILY_LIMIT} sets of session notes per day. Try again tomorrow.`, 429);
    }

    const signed = await getUrl({ visibility: "private", filename: input.audioPath, expiresInSeconds: 900 });
    if (!signed.ok) return fail("Could not read the recording.", 500);

    const transcript = await transcribe(apiKey, signed.url);
    if (transcript.length < 20) {
      return fail("No speech was found in the recording. Turn the microphone on and try again.", 422);
    }
    const summary = await summarize(apiKey, transcript, input.title ?? "Presentation");
    const used = slot.count;
    slot = null;
    return new Response(
      superjson.stringify({
        transcript,
        summary,
        remainingToday: Math.max(0, NOTES_DAILY_LIMIT - used),
      } satisfies OutputType),
      { headers: { "Content-Type": "application/json" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not make notes";
    return fail(message, message.toLowerCase().includes("not authenticated") ? 401 : 500);
  } finally {
    if (slot) await releaseNoteSlot(slot);
    if (audioPath) await remove({ visibility: "private", filename: audioPath }).catch(() => {});
  }
}
