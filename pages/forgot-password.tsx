import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Input } from "../components/Input";
import { Button } from "../components/Button";
import { Spinner } from "../components/Spinner";
import { postForgotPassword } from "../endpoints/auth/forgot_password_POST.schema";
import { postResetPassword } from "../endpoints/auth/reset_password_POST.schema";
import styles from "./login.module.css";
import formStyles from "../components/PasswordLoginForm.module.css";

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<"email" | "code" | "done">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setNote(null);
    setBusy(true);
    try {
      await postForgotPassword({ email });
      setStep("code");
      setNote(`If ${email} has an account, a 6-digit code is on its way. Check spam too.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const resetNow = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await postResetPassword({ email, code: code.trim(), newPassword: password });
      setStep("done");
      setTimeout(() => navigate("/login"), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <Link to="/" className={styles.brand}>
          <img src="/icons/icon-192.png" alt="" className={styles.brandIcon} />
          <span>
            <span className={styles.brandName}>Class</span>
            <span className={styles.brandAccent}>Presenter</span>
          </span>
        </Link>

        {step === "done" ? (
          <>
            <h1 className={styles.title}>Password changed</h1>
            <p className={styles.subtitle}>Taking you to the login page. Use your new password there.</p>
            <Link to="/login" className={styles.switchLink}>Go to login now</Link>
          </>
        ) : (
          <>
            <h1 className={styles.title}>Reset your password</h1>
            <p className={styles.subtitle}>
              {step === "email"
                ? "Enter your email and we will send you a 6-digit code."
                : "Enter the code from your email and choose a new password."}
            </p>

            {step === "email" ? (
              <form onSubmit={sendCode} className={formStyles.form}>
                {error && <div className={formStyles.errorMessage}>{error}</div>}
                <Input
                  type="email"
                  placeholder="your@email.com"
                  autoComplete="email"
                  required
                  disabled={busy}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <Button type="submit" disabled={busy || !email} className={formStyles.submitButton}>
                  {busy ? <span className={formStyles.loadingText}><Spinner className={formStyles.spinner} size="sm" />Sending...</span> : "Send code"}
                </Button>
              </form>
            ) : (
              <form onSubmit={resetNow} className={formStyles.form}>
                {note && <p className={styles.subtitle}>{note}</p>}
                {error && <div className={formStyles.errorMessage}>{error}</div>}
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="6-digit code"
                  required
                  disabled={busy}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                />
                <Input
                  type="password"
                  autoComplete="new-password"
                  placeholder="New password (8+ characters)"
                  required
                  minLength={8}
                  disabled={busy}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Button type="submit" disabled={busy || code.length !== 6 || password.length < 8} className={formStyles.submitButton}>
                  {busy ? <span className={formStyles.loadingText}><Spinner className={formStyles.spinner} size="sm" />Saving...</span> : "Set new password"}
                </Button>
                <button type="button" className={styles.switchLink} onClick={() => sendCode()} disabled={busy} style={{ background: "none", border: 0, cursor: "pointer", padding: 0 }}>
                  Send a new code
                </button>
              </form>
            )}

            <p className={styles.switchLine}>
              Remembered it? <Link to="/login" className={styles.switchLink}>Log in</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
