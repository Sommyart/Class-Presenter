// Limits for AI session notes (shared by the browser and the server).
export const NOTES_DAILY_LIMIT = 5;
export const NOTES_MAX_AUDIO_BYTES = 60 * 1024 * 1024;
export const NOTES_MAX_SECONDS = 3 * 60 * 60;

export type SessionNotes = { transcript: string; summary: string };
