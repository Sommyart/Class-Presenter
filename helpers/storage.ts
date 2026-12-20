// S3-compatible object storage (Neon Object Storage, or any S3 API).
// Mirrors the small surface the app used from Floot's storage helper:
//   upload()  -> presigned PUT URL (size and type pinned into the signature)
//   getUrl()  -> short-lived presigned GET URL
//   remove()  -> delete an object
// All objects are private; the browser only ever sees expiring signed URLs.
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

type Visibility = "private";

// Two places files can live:
//   "legacy": the original Neon object storage (STORAGE_BUCKET + AWS_* variables)
//   "r2":     the Cloudflare R2 bucket (R2_* variables)
// STORAGE_PROVIDER=r2 makes R2 the place the app reads and writes. Anything
// else keeps the legacy storage, so the switch is a single setting and can be
// turned back just as easily.
export type StorageTarget = "legacy" | "r2";

const clients: Partial<Record<StorageTarget, S3Client>> = {};

export function activeTarget(): StorageTarget {
  return process.env.STORAGE_PROVIDER === "r2" ? "r2" : "legacy";
}

export function bucketFor(target: StorageTarget): string {
  const name = target === "r2" ? process.env.R2_BUCKET : process.env.STORAGE_BUCKET;
  if (!name) throw new Error(`${target === "r2" ? "R2_BUCKET" : "STORAGE_BUCKET"} is not configured`);
  return name;
}

export function s3For(target: StorageTarget): S3Client {
  let client = clients[target];
  if (!client) {
    const r2 = target === "r2";
    client = new S3Client({
      region: r2 ? "auto" : process.env.AWS_REGION || "auto",
      endpoint: r2 ? process.env.R2_ENDPOINT : process.env.AWS_ENDPOINT_URL_S3,
      forcePathStyle: true,
      // Avoid adding checksum headers that a browser PUT would not send.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: {
        accessKeyId: (r2 ? process.env.R2_ACCESS_KEY_ID : process.env.AWS_ACCESS_KEY_ID) || "",
        secretAccessKey: (r2 ? process.env.R2_SECRET_ACCESS_KEY : process.env.AWS_SECRET_ACCESS_KEY) || "",
      },
    });
    clients[target] = client;
  }
  return client;
}

function bucket(): string {
  return bucketFor(activeTarget());
}

function s3(): S3Client {
  return s3For(activeTarget());
}

export async function upload(args: {
  visibility: Visibility;
  filename: string;
  contentType: string;
  sizeBytes: number;
}): Promise<
  { ok: true; presignedUrl: string } | { ok: false; error: { message: string } }
> {
  try {
    const command = new PutObjectCommand({
      Bucket: bucket(),
      Key: args.filename,
      ContentType: args.contentType,
      ContentLength: args.sizeBytes,
    });
    const presignedUrl = await getSignedUrl(s3(), command, {
      expiresIn: 15 * 60,
      // Pin the exact byte length and type so a client cannot upload more
      // than the quota check approved.
      signableHeaders: new Set(["content-type", "content-length"]),
      unhoistableHeaders: new Set(["content-type", "content-length"]),
    });
    return { ok: true, presignedUrl };
  } catch (error) {
    return {
      ok: false,
      error: { message: error instanceof Error ? error.message : "Could not sign the upload" },
    };
  }
}

export async function getUrl(args: {
  visibility: Visibility;
  filename: string;
  expiresInSeconds?: number;
  /** When set, the browser saves the file under this name instead of playing it. */
  downloadName?: string;
}): Promise<{ ok: true; url: string } | { ok: false }> {
  try {
    const url = await getSignedUrl(
      s3(),
      new GetObjectCommand({
        Bucket: bucket(),
        Key: args.filename,
        ...(args.downloadName
          ? {
              ResponseContentDisposition: `attachment; filename="${args.downloadName.replace(/[^\w. -]+/g, "_")}"`,
            }
          : {}),
      }),
      { expiresIn: args.expiresInSeconds ?? 3600 },
    );
    return { ok: true, url };
  } catch {
    return { ok: false };
  }
}

export async function remove(args: {
  visibility: Visibility;
  filename: string;
}): Promise<{ ok: boolean }> {
  try {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: args.filename }));
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** Server-side upload of bytes we already hold (used by the Canva import). */
export async function putObject(args: {
  filename: string;
  body: Uint8Array;
  contentType: string;
}): Promise<void> {
  await s3().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: args.filename,
      Body: args.body,
      ContentType: args.contentType,
      ContentLength: args.body.byteLength,
    }),
  );
}
