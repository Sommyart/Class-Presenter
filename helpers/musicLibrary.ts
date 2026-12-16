// Built-in background music. Files live in public/library-music/<file>.
// A deck using a library track stores audioPath = "library:<id>", which is
// never signed, never counted against the user's storage, and never deleted.
//
// To add a track: drop the MP3 in public/library-music/ and add a row below.
// The "Choose from library" button stays hidden while this list is empty.
export type LibraryTrack = { id: string; title: string; mood: string; file: string };

export const LIBRARY_PREFIX = "library:";

export const MUSIC_LIBRARY: LibraryTrack[] = [
  { id: "focus-forward", title: "Focus Forward", mood: "Focused", file: "focus-forward.mp3" },
  { id: "ascending-horizons", title: "Ascending Horizons", mood: "Uplifting", file: "ascending-horizons.mp3" },
  { id: "calm-presentation-bed", title: "Calm Presentation Bed", mood: "Calm", file: "calm-presentation-bed.mp3" },
  { id: "clear-horizon", title: "Clear Horizon", mood: "Clear and light", file: "clear-horizon.mp3" },
  { id: "pulse-of-progress", title: "Pulse of Progress", mood: "Short, energetic loop", file: "pulse-of-progress.mp3" },
];

export const isLibraryPath = (path: string | null | undefined): path is string =>
  !!path && path.startsWith(LIBRARY_PREFIX);

export const findLibraryTrack = (path: string | null | undefined): LibraryTrack | null => {
  if (!isLibraryPath(path)) return null;
  const id = path.slice(LIBRARY_PREFIX.length);
  return MUSIC_LIBRARY.find((t) => t.id === id) ?? null;
};

export const libraryTrackUrl = (track: LibraryTrack) => `/library-music/${track.file}`;
