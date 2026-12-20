import { z } from "zod";
import superjson from "superjson";
import { db } from "../../helpers/db";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { remove } from "../../helpers/storage";
import { reconcileUserStorage } from "../../helpers/userStorage";
import { errorResponse, json } from "./_util";

const schema = z.object({ id: z.string().regex(/^\d+$/) });

export async function handle(request: Request) {
  try {
    const { user } = await getServerUserSession(request);
    const input = schema.parse(superjson.parse(await request.text()));
    const row = await db
      .selectFrom("recordings")
      .select(["videoPath", "audioPath"])
      .where("id", "=", input.id)
      .where("userId", "=", user.id)
      .executeTakeFirst();
    if (!row) return json({ error: "Recording not found" }, 404);

    // Files first, then the row, so nothing is left behind without a record.
    for (const path of [row.videoPath, row.audioPath]) {
      if (!path) continue;
      const res = await remove({ visibility: "private", filename: path });
      if (!res.ok) return json({ error: "Could not delete the file. Please try again." }, 500);
    }
    await db.deleteFrom("recordings").where("id", "=", input.id).where("userId", "=", user.id).execute();
    const usage = await reconcileUserStorage(user.id);
    return json({ usage });
  } catch (error) {
    return errorResponse(error, "Could not delete the recording");
  }
}
