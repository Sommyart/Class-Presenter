import React, { useState } from "react";
import { toast } from "sonner";
import { Copy, Download, FileText, Sparkles } from "lucide-react";
import { Button } from "./Button";
import { Spinner } from "./Spinner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./Dialog";
import { postNotesPresign } from "../endpoints/notes/presign_POST.schema";
import { postNotesGenerate } from "../endpoints/notes/generate_POST.schema";
import { NOTES_DAILY_LIMIT, NOTES_MAX_AUDIO_BYTES, type SessionNotes } from "../helpers/sessionNotes";
import { buildDocHtml, toPlainText } from "../helpers/notesExport";
import styles from "./SessionNotesDialog.module.css";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  audio: Blob | null;
  title: string;
};

export const SessionNotesDialog = ({ open, onOpenChange, audio, title }: Props) => {
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<SessionNotes | null>(null);
  const [error, setError] = useState<string | null>(null);

  const make = async () => {
    if (!audio) return;
    setBusy(true);
    setError(null);
    try {
      if (audio.size > NOTES_MAX_AUDIO_BYTES) {
        throw new Error("This recording is too long to turn into notes.");
      }
      const contentType = (audio.type || "audio/webm").split(";")[0];
      const { audioPath, presignedUrl } = await postNotesPresign({ sizeBytes: audio.size, contentType });
      const put = await fetch(presignedUrl, { method: "PUT", body: audio, headers: { "Content-Type": contentType } });
      if (!put.ok) throw new Error("Could not upload the audio. Please try again.");
      const result = await postNotesGenerate({ audioPath, title });
      setNotes({ transcript: result.transcript, summary: result.summary });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not make notes.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied. Paste it into Google Docs.`);
    } catch {
      toast.error("Could not copy. Select the text and copy it by hand.");
    }
  };

  const download = () => {
    if (!notes) return;
    const safe = title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "presentation";
    const blob = new Blob([buildDocHtml(title, notes)], { type: "application/msword" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safe} notes.doc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={styles.content}>
        <DialogHeader>
          <DialogTitle>Session notes</DialogTitle>
          <DialogDescription>
            ClassPresenter turns what you said into a summary and a full transcript. You can make up to{" "}
            {NOTES_DAILY_LIMIT} per day.
          </DialogDescription>
        </DialogHeader>

        {!audio && (
          <p className={styles.hint}>
            No voice was captured in this recording. Next time, tick Microphone before you start recording.
          </p>
        )}

        {audio && !notes && (
          <div className={styles.actions}>
            <Button onClick={make} disabled={busy}>
              {busy ? <Spinner size="sm" /> : <Sparkles size={16} />}
              {busy ? "Making notes, this can take a minute" : "Make notes"}
            </Button>
          </div>
        )}
        {error && <p className={styles.error}>{error}</p>}

        {notes && (
          <>
            <div className={styles.actions}>
              <Button size="sm" onClick={() => copy(toPlainText(title, notes), "Notes")}>
                <Copy size={14} /> Copy notes
              </Button>
              <Button size="sm" variant="outline" onClick={download}>
                <Download size={14} /> Download for Google Docs
              </Button>
              <Button size="sm" variant="ghost" onClick={() => copy(notes.transcript, "Transcript")}>
                <FileText size={14} /> Copy transcript only
              </Button>
            </div>
            <div className={styles.body}>
              <pre className={styles.summary}>{notes.summary}</pre>
              <h4>Full transcript</h4>
              <p className={styles.transcript}>{notes.transcript}</p>
            </div>
            <p className={styles.hint}>
              To open in Google Docs: download the file, then in Google Drive choose New, File upload, and open it
              with Google Docs.
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
