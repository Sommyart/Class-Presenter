import { z } from "zod";
import superjson from "superjson";
import { db } from "../../helpers/db";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { getUrl } from "../../helpers/storage";
import { errorResponse, json } from "./_util";

const schema = z.object({ id: z.string().regex(/^\d+$/), download: z.boolean().optional() });

export async function handle(request: Request) {
  try {
    const { user } = await getServerUserSession(request);
    const input = schema.parse(superjson.parse(await request.text()));
    const row = await db
      .selectFrom("recordings")
      .select(["videoPath", "title"])
      .where("id", "=", input.id)
      .where("userId", "=", user.id)
      .executeTakeFirst();
    if (!row) return json({ error: "Recording not found" }, 404);
    const ext = row.videoPath.split(".").pop() ?? "webm";
    const signed = await getUrl({
      visibility: "private",
      filename: row.videoPath,
      expiresInSeconds: 3600,
      downloadName: input.download ? `${row.title} recording.${ext}` : undefined,
    });
    if (!signed.ok) return json({ error: "Could not open the recording." }, 500);
    return json({ url: signed.url });
  } catch (error) {
    return errorResponse(error, "Could not open the recording");
  }
}
