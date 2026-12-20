import crypto from "crypto";
import { z } from "zod";
import superjson from "superjson";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { upload } from "../../helpers/storage";
import { assertStorageAvailable } from "../../helpers/userStorage";
import { ALLOWED_RECORDING_EXTENSIONS, MAX_RECORDING_BYTES } from "../../helpers/recordingsShared";
import { errorResponse, json } from "./_util";

const file = z.object({
  sizeBytes: z.number().int().positive(),
  contentType: z.string().min(1).max(100),
  extension: z.enum(ALLOWED_RECORDING_EXTENSIONS),
});
const schema = z.object({ video: file, audio: file.optional() });

// Checks the 1 GB allowance first, then hands out upload addresses.
export async function handle(request: Request) {
  try {
    const { user } = await getServerUserSession(request);
    const input = schema.parse(superjson.parse(await request.text()));
    const total = input.video.sizeBytes + (input.audio?.sizeBytes ?? 0);
    if (input.video.sizeBytes > MAX_RECORDING_BYTES) {
      return json({ error: "That recording is too large (limit 600 MB)." }, 413);
    }
    await assertStorageAvailable(user.id, total);

    const id = crypto.randomUUID();
    const sign = async (kind: "video" | "audio", f: z.infer<typeof file>) => {
      const path = `recordings/${user.id}/${id}-${kind}.${f.extension}`;
      const res = await upload({ visibility: "private", filename: path, contentType: f.contentType, sizeBytes: f.sizeBytes });
      if (!res.ok) throw new Error(res.error.message ?? "Could not start the upload.");
      return { path, url: res.presignedUrl };
    };
    const video = await sign("video", input.video);
    const audio = input.audio ? await sign("audio", input.audio) : null;
    return json({ video, audio });
  } catch (error) {
    return errorResponse(error, "Could not prepare the upload");
  }
}
