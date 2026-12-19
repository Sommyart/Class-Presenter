import { useCallback, useEffect, useRef, useState } from "react";

// Records the screen with the browser's own capture feature
// (getDisplayMedia + MediaRecorder). Desktop browsers only: phones and the
// Android app's web view do not offer screen capture, so `supported` is false there.

export type RecorderOptions = { microphone: boolean; camera: boolean };

export type RecorderState = "idle" | "starting" | "recording";

const pickMimeType = (): string | undefined => {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
};

export const isScreenRecordingSupported = (): boolean =>
  typeof navigator !== "undefined" &&
  !!navigator.mediaDevices &&
  typeof navigator.mediaDevices.getDisplayMedia === "function" &&
  typeof MediaRecorder !== "undefined" &&
  !!pickMimeType();

const pickAudioMimeType = (): string | undefined => {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
};

// `audio` is a small speech-only copy (low bitrate) used for session notes. It is
// null when nothing was said into a microphone or shared as tab audio.
export function useScreenRecorder(
  onFinished: (blob: Blob, extension: string, seconds: number, audio: Blob | null) => void,
) {
  const [state, setState] = useState<RecorderState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamsRef = useRef<MediaStream[]>([]);
  const chunksRef = useRef<Blob[]>([]);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const audioDoneRef = useRef<Promise<void>>(Promise.resolve());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const startedAtRef = useRef(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const finishedRef = useRef(onFinished);
  finishedRef.current = onFinished;

  const cleanup = useCallback(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = null;
    streamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    streamsRef.current = [];
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    recorderRef.current = null;
    audioRecorderRef.current = null;
    setCameraStream(null);
    setSeconds(0);
    setState("idle");
  }, []);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      // Stop the audio copy first so its last chunk is in before the video finishes.
      const audioRecorder = audioRecorderRef.current;
      if (audioRecorder && audioRecorder.state !== "inactive") audioRecorder.stop();
      recorder.stop();
    } else cleanup();
  }, [cleanup]);

  const start = useCallback(
    async (options: RecorderOptions) => {
      if (state !== "idle") return;
      setState("starting");
      try {
        const mimeType = pickMimeType();
        if (!mimeType) throw new Error("This browser cannot record video.");

        // Chrome-only hint to preselect the current tab. Other browsers ignore it.
        const displayOptions = { video: true, audio: true, preferCurrentTab: true } as DisplayMediaStreamOptions;
        const display = await navigator.mediaDevices.getDisplayMedia(displayOptions);
        streamsRef.current.push(display);

        let mic: MediaStream | null = null;
        if (options.microphone) {
          try {
            mic = await navigator.mediaDevices.getUserMedia({ audio: true });
            streamsRef.current.push(mic);
          } catch {
            // Continue without a microphone, the recording is still useful.
            mic = null;
          }
        }
        if (options.camera) {
          try {
            const cam = await navigator.mediaDevices.getUserMedia({ video: { width: 480, height: 480 } });
            streamsRef.current.push(cam);
            setCameraStream(cam);
          } catch {
            // No camera bubble.
          }
        }

        // Mix the shared audio (if any) with the microphone into one track.
        const tracks: MediaStreamTrack[] = [...display.getVideoTracks()];
        const sources = [display, mic].filter((s): s is MediaStream => !!s && s.getAudioTracks().length > 0);
        if (sources.length === 1) {
          tracks.push(...sources[0].getAudioTracks());
        } else if (sources.length > 1) {
          const ctx = new AudioContext();
          audioCtxRef.current = ctx;
          const destination = ctx.createMediaStreamDestination();
          sources.forEach((s) => ctx.createMediaStreamSource(s).connect(destination));
          tracks.push(...destination.stream.getAudioTracks());
        }

        const recorder = new MediaRecorder(new MediaStream(tracks), { mimeType });
        chunksRef.current = [];
        audioChunksRef.current = [];
        audioDoneRef.current = Promise.resolve();

        // A second, speech-only recording at a low bitrate for the notes feature.
        const audioMime = pickAudioMimeType();
        const audioTracks = tracks.filter((t) => t.kind === "audio");
        if (audioMime && audioTracks.length > 0) {
          try {
            const audioRecorder = new MediaRecorder(new MediaStream(audioTracks), {
              mimeType: audioMime,
              audioBitsPerSecond: 32_000,
            });
            audioRecorder.ondataavailable = (e) => {
              if (e.data.size > 0) audioChunksRef.current.push(e.data);
            };
            audioDoneRef.current = new Promise<void>((resolve) => {
              audioRecorder.onstop = () => resolve();
            });
            audioRecorder.start(2000);
            audioRecorderRef.current = audioRecorder;
          } catch {
            audioRecorderRef.current = null;
          }
        }
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };
        recorder.onstop = async () => {
          // Wait for the audio copy to hand over its last piece.
          await Promise.race([audioDoneRef.current, new Promise<void>((r) => setTimeout(r, 3000))]);
          const elapsed = Math.round((Date.now() - startedAtRef.current) / 1000);
          const blob = new Blob(chunksRef.current, { type: mimeType.split(";")[0] });
          const extension = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
          chunksRef.current = [];
          const audioBlob =
            audioChunksRef.current.length > 0
              ? new Blob(audioChunksRef.current, { type: (audioRecorderRef.current?.mimeType || "audio/webm").split(";")[0] })
              : null;
          audioChunksRef.current = [];
          cleanup();
          if (blob.size > 0) finishedRef.current(blob, extension, elapsed, audioBlob);
        };
        // The browser's own "Stop sharing" button ends the video track.
        display.getVideoTracks()[0]?.addEventListener("ended", () => stop());

        recorder.start(1000);
        recorderRef.current = recorder;
        startedAtRef.current = Date.now();
        tickRef.current = setInterval(
          () => setSeconds(Math.round((Date.now() - startedAtRef.current) / 1000)),
          500,
        );
        setState("recording");
      } catch (error) {
        cleanup();
        // Cancelling the picker is not an error worth shouting about.
        const name = error instanceof DOMException ? error.name : "";
        if (name === "NotAllowedError" || name === "AbortError") return;
        throw error;
      }
    },
    [state, cleanup, stop],
  );

  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder) recorder.onstop = null;
    const audioRecorder = audioRecorderRef.current;
    if (audioRecorder && audioRecorder.state !== "inactive") audioRecorder.stop();
    cleanup();
  }, [cleanup]);

  return { state, seconds, cameraStream, start, stop };
}
