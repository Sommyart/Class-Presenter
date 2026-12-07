import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Spinner } from "../components/Spinner";
import { useAuth } from "../helpers/useAuth";
import { postEstablishSession } from "../endpoints/auth/establish_session_POST.schema";

// The last step of Google sign-in in a phone's browser (where there is no popup
// to report back to). The one-time token arrives after the "#", so it never
// reaches a server log. It is traded for a session, then the dashboard opens.
export default function SignInCompletePage() {
  const { onLogin } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token");
    // Remove the token from the address bar and history straight away.
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      setError("This sign-in link is not valid. Please try again.");
      return;
    }
    postEstablishSession({ tempToken: token })
      .then((result) => {
        if ("error" in result) {
          setError("Sign-in could not be completed. Please try again.");
          return;
        }
        onLogin(result.user);
        navigate("/dashboard", { replace: true });
      })
      .catch(() => setError("Sign-in could not be completed. Check your connection and try again."));
  }, [onLogin, navigate]);

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 16, padding: 24, textAlign: "center" }}>
      {error ? (
        <>
          <p>{error}</p>
          <Link to="/login">Back to login</Link>
        </>
      ) : (
        <>
          <Spinner size="lg" />
          <p>Signing you in...</p>
        </>
      )}
    </div>
  );
}
