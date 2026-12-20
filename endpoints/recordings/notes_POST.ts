import { z } from "zod";
import superjson from "superjson";
import { db } from "../../helpers/db";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { getUrl, remove } from "../../helpers/storage";
import { reconcileUserStorage } from "../../helpers/userStorage";
import { NOTES_DAILY_LIMIT } from "../../helpers/sessionNotes";
import { NOTES_SOURCE_LIMIT_BYTES } from "../../helpers/recordingsShared";
import { claimNoteSlot, releaseNoteSlot, summarize, transcribe, type NoteSlot } from "../../helpers/groqNotes";
import { json, toNum } from "./_util";

const schema = z.object({ id: z.string().regex(/^\d+$/) });

// Makes (or remakes) the notes for a saved recording. The small audio copy is
// used when there is one, otherwise the recording itself.
export async function handle(request: Request) {
  let slot: NoteSlot | null = null;
  let recordingId: string | null = null;
  let userId: number | null = null;
  try {
    const { user } = await getServerUserSession(request);
    userId = user.id;
    const input = schema.parse(superjson.parse(await request.text()));
    recordingId = input.id;

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) return json({ error: "Session notes are not set up yet." }, 503);

    const row = await db
      .selectFrom("recordings")
      .select(["title", "videoPath", "videoSizeBytes", "audioPath", "audioSizeBytes", "notesStatus", "notesStartedAt"])
      .where("id", "=", input.id)
      .where("userId", "=", user.id)
      .executeTakeFirst();
    if (!row) return json({ error: "Recording not found" }, 404);

    const runningFor = row.notesStartedAt ? Date.now() - new Date(row.notesStartedAt).getTime() : Infinity;
    if (row.notesStatus === "working" && runningFor < 10 * 60_000) {
      return json({ error: "Notes are already being made for this recording." }, 409);
    }

    const sourcePath = row.audioPath ?? row.videoPath;
    const sourceSize = toNum(row.audioPath ? row.audioSizeBytes : row.videoSizeBytes);
    if (sourceSize > NOTES_SOURCE_LIMIT_BYTES) {
      return json({ error: "This file is too large to turn into notes (limit about 100 MB). Record with the microphone on so a small audio copy is kept." }, 413);
    }

    const claim = await claimNoteSlot(user.id);
    slot = claim.slot;
    if (!claim.allowed) {
      return json({ error: `You can make ${NOTES_DAILY_LIMIT} sets of session notes per day. Try again tomorrow.` }, 429);
    }

    await db
      .updateTable("recordings")
      .set({ notesStatus: "working", notesStartedAt: new Date(), notesError: null })
      .where("id", "=", input.id)
      .execute();

    const signed = await getUrl({ visibility: "private", filename: sourcePath, expiresInSeconds: 900 });
    if (!signed.ok) throw new Error("Could not read the recording.");
    const transcript = await transcribe(apiKey, signed.url);
    if (transcript.length < 20) throw new Error("No speech was found in this recording.");
    const summary = await summarize(apiKey, transcript, row.title);

    await db
      .updateTable("recordings")
      .set({ notesStatus: "done", notesSummary: summary, notesTranscript: transcript, notesError: null })
      .where("id", "=", input.id)
      .execute();

    // The audio copy has done its job, so free that space.
    if (row.audioPath) {
      const res = await remove({ visibility: "private", filename: row.audioPath });
      if (res.ok) {
        await db.updateTable("recordings").set({ audioPath: null, audioSizeBytes: 0 }).where("id", "=", input.id).execute();
        await reconcileUserStorage(user.id);
      }
    }
    slot = null;
    return json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not make notes";
    if (recordingId && userId !== null) {
      await db
        .updateTable("recordings")
        .set({ notesStatus: "failed", notesError: message })
        .where("id", "=", recordingId)
        .where("userId", "=", userId)
        .execute()
        .catch(() => {});
    }
    return json({ error: message }, message.toLowerCase().includes("not authenticated") ? 401 : 500);
  } finally {
    if (slot) await releaseNoteSlot(slot);
  }
}
