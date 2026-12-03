import React, { useState } from "react";
import { MessageSquareHeart, Bug, Lightbulb, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./Dialog";
import { Button } from "./Button";
import { Input } from "./Input";
import { Textarea } from "./Textarea";
import { Spinner } from "./Spinner";
import { useAuth } from "../helpers/useAuth";
import { postFeedback } from "../endpoints/feedback/send_POST.schema";
import styles from "./FeedbackDialog.module.css";

type Kind = "bug" | "idea" | "other";

const KINDS: { value: Kind; label: string; icon: typeof Bug }[] = [
  { value: "bug", label: "Something is broken", icon: Bug },
  { value: "idea", label: "Idea", icon: Lightbulb },
  { value: "other", label: "Other", icon: MessageCircle },
];

interface FeedbackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultKind?: Kind;
}

export const FeedbackDialog = ({ open, onOpenChange, defaultKind = "bug" }: FeedbackDialogProps) => {
  const { authState } = useAuth();
  const signedIn = authState.type === "authenticated";
  const [kind, setKind] = useState<Kind>(defaultKind);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await postFeedback({
        kind,
        message,
        contactEmail: signedIn ? undefined : email,
        page: window.location.pathname,
      });
      toast.success("Thank you. Your feedback was sent.");
      setMessage("");
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className={styles.content}>
        <DialogHeader>
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>Report a problem or share an idea. It goes straight to the ClassPresenter team.</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className={styles.form}>
          <div className={styles.kinds} role="radiogroup" aria-label="Type of feedback">
            {KINDS.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={kind === value}
                className={`${styles.kind} ${kind === value ? styles.kindActive : ""}`}
                onClick={() => setKind(value)}
                disabled={busy}
              >
                <Icon className={styles.kindIcon} />
                {label}
              </button>
            ))}
          </div>

          <Textarea
            rows={5}
            placeholder={kind === "bug" ? "What were you doing, and what went wrong?" : "Tell us what you have in mind"}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            disabled={busy}
            required
          />

          {!signedIn && (
            <Input
              type="email"
              placeholder="Your email, so we can reply"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
              required
            />
          )}

          {error && <div className={styles.error}>{error}</div>}

          <Button type="submit" disabled={busy || message.trim().length < 5}>
            {busy ? (
              <span className={styles.sending}>
                <Spinner size="sm" /> Sending...
              </span>
            ) : (
              "Send"
            )}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/** A ready-made button that opens the feedback dialog. */
export const FeedbackButton = ({
  className,
  variant = "ghost",
  label = "Send feedback",
}: {
  className?: string;
  variant?: "ghost" | "outline";
  label?: string;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size="sm" className={className} onClick={() => setOpen(true)}>
        <MessageSquareHeart className={styles.buttonIcon} />
        {label}
      </Button>
      <FeedbackDialog open={open} onOpenChange={setOpen} />
    </>
  );
};
