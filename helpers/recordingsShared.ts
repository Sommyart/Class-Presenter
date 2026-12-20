// Shared by the recordings endpoints and the browser.
export const MAX_RECORDING_BYTES = 600 * 1024 * 1024;
export const ALLOWED_RECORDING_EXTENSIONS = ["webm", "mp4", "mov", "m4a", "mp3", "wav", "ogg"] as const;
export const NOTES_SOURCE_LIMIT_BYTES = 100 * 1024 * 1024;

export type RecordingItem = {
  id: string;
  title: string;
  presentationId: string | null;
  durationSeconds: number;
  videoSizeBytes: number;
  audioSizeBytes: number;
  isAudioOnly: boolean;
  notesStatus: "none" | "working" | "done" | "failed";
  notesSummary: string | null;
  notesTranscript: string | null;
  notesError: string | null;
  createdAt: Date;
};
