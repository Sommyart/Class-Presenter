import { db } from "../../helpers/db";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import type { RecordingItem } from "../../helpers/recordingsShared";
import { errorResponse, json, toNum } from "./_util";

export async function handle(request: Request) {
  try {
    const { user } = await getServerUserSession(request);
    const rows = await db
      .selectFrom("recordings")
      .selectAll()
      .where("userId", "=", user.id)
      .orderBy("createdAt", "desc")
      .execute();
    const now = Date.now();
    const recordings: RecordingItem[] = rows.map((r) => {
      // A notes job that never reported back (server stopped) is treated as failed after 10 minutes.
      const stale = r.notesStatus === "working" && r.notesStartedAt && now - new Date(r.notesStartedAt).getTime() > 10 * 60_000;
      return {
        id: String(r.id),
        title: r.title,
        presentationId: r.presentationId === null ? null : String(r.presentationId),
        durationSeconds: r.durationSeconds,
        videoSizeBytes: toNum(r.videoSizeBytes),
        audioSizeBytes: toNum(r.audioSizeBytes),
        isAudioOnly: /\.(m4a|mp3|wav|ogg)$/i.test(r.videoPath),
        notesStatus: (stale ? "failed" : r.notesStatus) as RecordingItem["notesStatus"],
        notesSummary: r.notesSummary,
        notesTranscript: r.notesTranscript,
        notesError: stale ? "Making notes took too long. Please try again." : r.notesError,
        createdAt: r.createdAt,
      };
    });
    return json({ recordings });
  } catch (error) {
    return errorResponse(error, "Could not load recordings");
  }
}
