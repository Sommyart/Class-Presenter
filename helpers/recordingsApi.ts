import superjson from "superjson";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RecordingItem } from "./recordingsShared";
import { STORAGE_QUERY_KEY } from "./usePresentationQueries";

export const RECORDINGS_QUERY_KEY = ["recordings"] as const;

async function call<T>(path: string, method: "GET" | "POST", body?: unknown): Promise<T> {
  const res = await fetch(`/_api/recordings/${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : superjson.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    let message = "Something went wrong.";
    try {
      message = superjson.parse<{ error: string }>(text).error;
    } catch {
      // keep the default message
    }
    throw new Error(message);
  }
  return superjson.parse<T>(text);
}

export const listRecordings = () => call<{ recordings: RecordingItem[] }>("list", "GET");
export const getRecordingUrl = (id: string, download = false) =>
  call<{ url: string }>("url", "POST", { id, download });
export const makeRecordingNotes = (id: string) => call<{ ok: true }>("notes", "POST", { id });

export function useRecordings() {
  return useQuery({
    queryKey: RECORDINGS_QUERY_KEY,
    queryFn: listRecordings,
    // Keep checking while notes are being made.
    refetchInterval: (query) =>
      query.state.data?.recordings.some((r) => r.notesStatus === "working") ? 5000 : false,
  });
}

export function useDeleteRecording() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => call<unknown>("delete", "POST", { id }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: RECORDINGS_QUERY_KEY });
      qc.invalidateQueries({ queryKey: STORAGE_QUERY_KEY });
    },
  });
}

const extFor = (type: string, fallback: string): "webm" | "mp4" | "mov" | "m4a" | "mp3" | "wav" | "ogg" => {
  const t = type.toLowerCase();
  if (t.includes("quicktime")) return "mov";
  if (t.startsWith("video/mp4")) return "mp4";
  if (t.startsWith("audio/mp4") || t.includes("m4a") || t.includes("aac")) return "m4a";
  if (t.includes("mpeg") && t.startsWith("audio")) return "mp3";
  if (t.includes("wav")) return "wav";
  if (t.includes("ogg")) return "ogg";
  if (t.includes("webm")) return "webm";
  const e = fallback.toLowerCase();
  return (["webm", "mp4", "mov", "m4a", "mp3", "wav", "ogg"].includes(e) ? e : "webm") as "webm";
};

type PresignResponse = {
  video: { path: string; url: string };
  audio: { path: string; url: string } | null;
};

async function putFile(url: string, blob: Blob, contentType: string) {
  const res = await fetch(url, { method: "PUT", body: blob, headers: { "Content-Type": contentType } });
  if (!res.ok) throw new Error("The upload did not finish. Please try again.");
}

/** Uploads a recording (and optional small audio copy), saves it, and returns its id. */
export async function saveRecording(args: {
  title: string;
  presentationId?: string | null;
  video: Blob;
  videoName?: string;
  audio?: Blob | null;
  durationSeconds: number;
}): Promise<string> {
  const videoType = (args.video.type || "video/webm").split(";")[0];
  const videoExt = extFor(videoType, (args.videoName ?? "").split(".").pop() ?? "webm");
  const audio = args.audio && args.audio.size > 0 ? args.audio : null;
  const audioType = audio ? (audio.type || "audio/webm").split(";")[0] : "";
  const audioExt = audio ? extFor(audioType, "webm") : "webm";

  const signed = await call<PresignResponse>("presign", "POST", {
    video: { sizeBytes: args.video.size, contentType: videoType, extension: videoExt },
    audio: audio ? { sizeBytes: audio.size, contentType: audioType, extension: audioExt } : undefined,
  });
  await putFile(signed.video.url, args.video, videoType);
  if (audio && signed.audio) await putFile(signed.audio.url, audio, audioType);

  const done = await call<{ id: string }>("complete", "POST", {
    title: args.title,
    presentationId: args.presentationId ?? null,
    videoPath: signed.video.path,
    videoSizeBytes: args.video.size,
    audioPath: audio && signed.audio ? signed.audio.path : null,
    audioSizeBytes: audio?.size ?? 0,
    durationSeconds: Math.max(0, Math.round(args.durationSeconds)),
  });
  return done.id;
}
