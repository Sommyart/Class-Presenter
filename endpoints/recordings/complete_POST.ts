import { z } from "zod";
import superjson from "superjson";
import { db } from "../../helpers/db";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { reconcileUserStorage } from "../../helpers/userStorage";
import { errorResponse, json } from "./_util";

const schema = z.object({
  title: z.string().min(1).max(300),
  presentationId: z.string().regex(/^\d+$/).nullable().optional(),
  videoPath: z.string().min(1).max(500),
  videoSizeBytes: z.number().int().positive(),
  audioPath: z.string().min(1).max(500).nullable().optional(),
  audioSizeBytes: z.number().int().nonnegative().optional(),
  durationSeconds: z.number().int().nonnegative().max(24 * 3600),
});

export async function handle(request: Request) {
  try {
    const { user } = await getServerUserSession(request);
    const input = schema.parse(superjson.parse(await request.text()));
    const prefix = `recordings/${user.id}/`;
    for (const p of [input.videoPath, input.audioPath]) {
      if (p && (!p.startsWith(prefix) || p.includes(".."))) return json({ error: "Invalid file path." }, 400);
    }

    // The presentation link is optional and only kept when it is the user's own.
    let presentationId: string | null = null;
    if (input.presentationId) {
      const owned = await db
        .selectFrom("presentations")
        .select("id")
        .where("id", "=", input.presentationId)
        .where("userId", "=", user.id)
        .executeTakeFirst();
      presentationId = owned ? String(owned.id) : null;
    }

    const row = await db
      .insertInto("recordings")
      .values({
        userId: user.id,
        presentationId,
        title: input.title,
        videoPath: input.videoPath,
        videoSizeBytes: input.videoSizeBytes,
        audioPath: input.audioPath ?? null,
        audioSizeBytes: input.audioPath ? (input.audioSizeBytes ?? 0) : 0,
        durationSeconds: input.durationSeconds,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await reconcileUserStorage(user.id);
    return json({ id: String(row.id) });
  } catch (error) {
    return errorResponse(error, "Could not save the recording");
  }
}
