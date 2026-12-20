import React, { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Download, FileText, Play, Sparkles, Trash2, Upload } from "lucide-react";
import { Button } from "../components/Button";
import { Spinner } from "../components/Spinner";
import { Skeleton } from "../components/Skeleton";
import { StorageIndicator } from "../components/StorageIndicator";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../components/Dialog";
import {
  RECORDINGS_QUERY_KEY,
  getRecordingUrl,
  makeRecordingNotes,
  saveRecording,
  useDeleteRecording,
  useRecordings,
} from "../helpers/recordingsApi";
import { STORAGE_QUERY_KEY } from "../helpers/usePresentationQueries";
import { formatBytes } from "../helpers/storageConfig";
import { downloadNotesDoc, toPlainText } from "../helpers/notesExport";
import { MAX_RECORDING_BYTES, type RecordingItem } from "../helpers/recordingsShared";
import styles from "./recordings.module.css";

const formatDate = (d: Date | string) =>
  new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

const formatDuration = (secs: number) => {
  if (!secs) return "";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s}s` : `${s}s`;
};

// Best effort: read the length of a picked file in the browser.
const readDuration = (file: File) =>
  new Promise<number>((resolve) => {
    const el = document.createElement(file.type.startsWith("audio") ? "audio" : "video");
    const url = URL.createObjectURL(file);
    const done = (n: number) => {
      URL.revokeObjectURL(url);
      resolve(n);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? Math.round(el.duration) : 0);
    el.onerror = () => done(0);
    el.src = url;
  });

export default function RecordingsPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useRecordings();
  const del = useDeleteRecording();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notesFor, setNotesFor] = useState<RecordingItem | null>(null);
  const [playing, setPlaying] = useState<{ title: string; url: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: RECORDINGS_QUERY_KEY });
    qc.invalidateQueries({ queryKey: STORAGE_QUERY_KEY });
  };

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_RECORDING_BYTES) {
      toast.error("That file is too large (limit 600 MB).");
      return;
    }
    setUploading(true);
    try {
      const durationSeconds = await readDuration(file);
      const title = file.name.replace(/\.[^.]+$/, "") || "Recording";
      await saveRecording({ title, video: file, videoName: file.name, durationSeconds });
      toast.success("Recording uploaded.");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not upload the recording.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const startNotes = async (r: RecordingItem) => {
    setBusyId(r.id);
    toast.info("Making notes. This can take a minute or two.");
    // Show "working" straight away, then wait for the server to finish.
    makeRecordingNotes(r.id)
      .then(() => toast.success(`Notes ready for "${r.title}".`))
      .catch((e) => toast.error(e instanceof Error ? e.message : "Could not make notes."))
      .finally(() => {
        setBusyId(null);
        refresh();
      });
    setTimeout(refresh, 1500);
  };

  const open = async (r: RecordingItem, download: boolean) => {
    try {
      const { url } = await getRecordingUrl(r.id, download);
      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        setPlaying({ title: r.title, url });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not open the recording.");
    }
  };

  const remove = (r: RecordingItem) => {
    if (!window.confirm(`Delete "${r.title}"? This cannot be undone.`)) return;
    del.mutate(r.id, {
      onSuccess: () => toast.success("Recording deleted."),
      onError: (e) => toast.error(e instanceof Error ? e.message : "Could not delete."),
    });
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied. Paste it into Google Docs.`);
    } catch {
      toast.error("Could not copy. Select the text and copy it by hand.");
    }
  };

  const items = data?.recordings ?? [];

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Recordings</h1>
          <p className={styles.sub}>Your recorded classes and their notes. They count toward your storage.</p>
        </div>
        <div>
          <input
            ref={fileRef}
            type="file"
            accept="video/*,audio/*,.webm,.mp4,.mov,.m4a,.mp3,.wav,.ogg"
            hidden
            onChange={(e) => void onPick(e.target.files?.[0])}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Spinner size="sm" /> : <Upload size={16} />}
            {uploading ? "Uploading" : "Upload a recording"}
          </Button>
        </div>
      </div>

      <StorageIndicator />

      {isLoading && <Skeleton style={{ height: "5rem", width: "100%" }} />}
      {isError && <p className={styles.error}>Could not load your recordings. Please refresh.</p>}
      {!isLoading && !isError && items.length === 0 && (
        <div className={styles.empty}>
          <p>No recordings yet.</p>
          <p className={styles.sub}>
            Press the record button while presenting on a computer, and it will be saved here. Already have a
            recording on your computer? Use Upload a recording.
          </p>
        </div>
      )}

      <ul className={styles.list}>
        {items.map((r) => (
          <li key={r.id} className={styles.row}>
            <div className={styles.info}>
              <span className={styles.rowTitle}>{r.title}</span>
              <span className={styles.meta}>
                {formatDate(r.createdAt)}
                {r.durationSeconds ? ` · ${formatDuration(r.durationSeconds)}` : ""} ·{" "}
                {formatBytes(r.videoSizeBytes + r.audioSizeBytes)}
              </span>
              <span
                className={`${styles.badge} ${
                  r.notesStatus === "done" ? styles.badgeDone : r.notesStatus === "failed" ? styles.badgeFail : ""
                }`}
              >
                {r.notesStatus === "done"
                  ? "Notes ready"
                  : r.notesStatus === "working"
                    ? "Making notes..."
                    : r.notesStatus === "failed"
                      ? "Notes failed"
                      : "No notes yet"}
              </span>
              {r.notesStatus === "failed" && r.notesError && <span className={styles.errorSmall}>{r.notesError}</span>}
            </div>
            <div className={styles.actions}>
              {r.notesStatus === "done" ? (
                <Button size="sm" onClick={() => setNotesFor(r)}>
                  <FileText size={14} /> Notes
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => void startNotes(r)}
                  disabled={r.notesStatus === "working" || busyId === r.id}
                >
                  {r.notesStatus === "working" || busyId === r.id ? <Spinner size="sm" /> : <Sparkles size={14} />}
                  {r.notesStatus === "failed" ? "Try again" : "Make notes"}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => void open(r, false)}>
                <Play size={14} /> Play
              </Button>
              <Button size="sm" variant="outline" onClick={() => void open(r, true)}>
                <Download size={14} /> Download
              </Button>
              <Button size="icon-sm" variant="ghost" onClick={() => remove(r)} aria-label={`Delete ${r.title}`}>
                <Trash2 size={14} />
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <Dialog open={!!notesFor} onOpenChange={(o) => !o && setNotesFor(null)}>
        <DialogContent className={styles.dialog}>
          <DialogHeader>
            <DialogTitle>{notesFor?.title}</DialogTitle>
            <DialogDescription>{notesFor ? formatDate(notesFor.createdAt) : ""}</DialogDescription>
          </DialogHeader>
          {notesFor && (
            <>
              <div className={styles.dialogActions}>
                <Button
                  size="sm"
                  onClick={() =>
                    void copy(
                      toPlainText(notesFor.title, {
                        summary: notesFor.notesSummary ?? "",
                        transcript: notesFor.notesTranscript ?? "",
                      }),
                      "Notes",
                    )
                  }
                >
                  <Copy size={14} /> Copy notes
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadNotesDoc(notesFor.title, {
                      summary: notesFor.notesSummary ?? "",
                      transcript: notesFor.notesTranscript ?? "",
                    })
                  }
                >
                  <Download size={14} /> Download for Google Docs
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void copy(notesFor.notesTranscript ?? "", "Transcript")}>
                  <FileText size={14} /> Copy transcript only
                </Button>
              </div>
              <div className={styles.dialogBody}>
                <pre className={styles.summary}>{notesFor.notesSummary}</pre>
                <h4>Full transcript</h4>
                <p className={styles.transcript}>{notesFor.notesTranscript}</p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!playing} onOpenChange={(o) => !o && setPlaying(null)}>
        <DialogContent className={styles.dialog}>
          <DialogHeader>
            <DialogTitle>{playing?.title}</DialogTitle>
            <DialogDescription>Recording</DialogDescription>
          </DialogHeader>
          {playing && <video className={styles.player} src={playing.url} controls autoPlay />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
