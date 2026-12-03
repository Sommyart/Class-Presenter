// One-time tool: copies every stored file from the old storage into the
// Cloudflare R2 bucket. Admin only. Safe to run again and again: files that
// are already in R2 are skipped, and nothing is ever deleted from the old
// storage. Each call works for about 40 seconds and reports how many are left.
import superjson from "superjson";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { db } from "../../helpers/db";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { bucketFor, s3For } from "../../helpers/storage";
import { schema, OutputType } from "./storage_copy_POST.schema";

// Temporary tool: removed once the move to R2 is finished.
const OWNER_EMAIL = "josiahbenmoshe@gmail.com";
const TIME_BUDGET_MS = 40_000;
const CONCURRENCY = 3;

function isNotFound(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === "NotFound" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
}

async function existsInR2(key: string): Promise<boolean> {
  try {
    await s3For("r2").send(new HeadObjectCommand({ Bucket: bucketFor("r2"), Key: key }));
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

async function copyOne(key: string): Promise<void> {
  const source = await s3For("legacy").send(
    new GetObjectCommand({ Bucket: bucketFor("legacy"), Key: key }),
  );
  if (!source.Body) throw new Error("Empty file in the old storage");
  const bytes = await source.Body.transformToByteArray();
  await s3For("r2").send(
    new PutObjectCommand({
      Bucket: bucketFor("r2"),
      Key: key,
      Body: bytes,
      ContentType: source.ContentType,
      ContentLength: bytes.byteLength,
    }),
  );
}

export async function handle(request: Request) {
  try {
    const { user } = await getServerUserSession(request);
    if (user.role !== "admin" && user.email.toLowerCase() !== OWNER_EMAIL) {
      return new Response(superjson.stringify({ error: "Only the app owner can run this" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }
    const input = schema.parse(superjson.parse(await request.text()));

    const [pOriginal, pAudio, sThumb, sAudio] = await Promise.all([
      db.selectFrom("presentations").select("storagePath").where("storagePath", "is not", null).execute(),
      db.selectFrom("presentations").select("audioPath").where("audioPath", "is not", null).execute(),
      db.selectFrom("slides").select("thumbnailPath").where("thumbnailPath", "is not", null).execute(),
      db.selectFrom("slides").select("audioPath").where("audioPath", "is not", null).execute(),
    ]);
    const keys = Array.from(
      new Set<string>([
        ...pOriginal.map((r) => r.storagePath as string),
        ...pAudio.map((r) => r.audioPath as string),
        ...sThumb.map((r) => r.thumbnailPath as string),
        ...sAudio.map((r) => r.audioPath as string),
      ]),
    ).sort();

    const started = Date.now();
    let alreadyThere = 0;
    let copied = 0;
    let stillToCopy = 0;
    const failed: { path: string; reason: string }[] = [];
    let processed = 0;

    for (let i = 0; i < keys.length; i += CONCURRENCY) {
      if (Date.now() - started > TIME_BUDGET_MS) break;
      const batch = keys.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (key) => {
          try {
            if (await existsInR2(key)) {
              alreadyThere++;
            } else if (input.dryRun) {
              stillToCopy++;
            } else {
              await copyOne(key);
              copied++;
            }
          } catch (error) {
            failed.push({
              path: key,
              reason: isNotFound(error)
                ? "Not found in the old storage"
                : error instanceof Error
                  ? error.message.slice(0, 160)
                  : "Unknown error",
            });
          }
        }),
      );
      processed += batch.length;
    }

    const done = processed >= keys.length;
    const result: OutputType = {
      total: keys.length,
      alreadyThere,
      copied,
      stillToCopy: input.dryRun ? stillToCopy : keys.length - processed,
      failed: failed.slice(0, 25),
      done,
    };
    return new Response(superjson.stringify(result), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Copy failed";
    const status = message.toLowerCase().includes("not authenticated") ? 401 : 400;
    return new Response(superjson.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }
}
