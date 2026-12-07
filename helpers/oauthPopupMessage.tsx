import { User } from "./User";
import { OAuthProviderType } from "./OAuthProvider";

export type OAuthSuccessMessage = {
  type: "OAUTH_SUCCESS";
  provider: OAuthProviderType;
  user: User;
};

export type OAuthTokenSuccessMessage = {
  type: "OAUTH_TOKEN_SUCCESS";
  provider: OAuthProviderType;
  token: string;
};

export type OAuthErrorMessage = {
  type: "OAUTH_ERROR";
  // an error can be due to a invalid provider so we don't use the provider type
  provider: string;
  error: {
    message: string;
    code?: string;
    details?: string;
  };
};

export type OAuthPopupMessage =
  | OAuthSuccessMessage
  | OAuthTokenSuccessMessage
  | OAuthErrorMessage;

/** Where the Android app listens for the end of Google sign-in. */
export const APP_DEEP_LINK = "online.sommyartimagery.classpresenter://auth";

/**
 * The Android app starts sign-in with a state like "app.<challenge>.<random>",
 * where <challenge> is the SHA-256 of a secret that never leaves the app.
 * Returns the challenge, or null for any other (web) state.
 */
export function parseAppChallenge(state: string): string | null {
  const match = /^app\.([a-f0-9]{64})\.[a-f0-9]+$/.exec(state);
  return match ? match[1] : null;
}

/**
 * Creates the HTML page shown at the end of Google sign-in.
 * - In a popup (desktop web): posts the result to the page that opened it.
 * - In a plain tab (a phone's browser): finishes sign-in right there.
 * - For the Android app (appDeepLink set): shows a button that returns to the app.
 */
export function createOAuthPopupResponseHtml(
  message: OAuthPopupMessage,
  options: { appDeepLink?: string } = {}
): string {
  // "<" is escaped so a message can never close the script tag early.
  const messageJson = JSON.stringify(message).replace(/</g, "\\u003c");
  const isSuccess =
    message.type === "OAUTH_SUCCESS" || message.type === "OAUTH_TOKEN_SUCCESS";
  const deepLinkJson = JSON.stringify(options.appDeepLink ?? null);

  const heading = isSuccess ? "Signed in" : "Sign-in did not finish";
  const body = options.appDeepLink
    ? isSuccess
      ? "Tap the button to go back to ClassPresenter."
      : "Go back to ClassPresenter and try again."
    : isSuccess
      ? "Authentication successful! Closing window..."
      : "Authentication failed. Please try again.";

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>ClassPresenter</title>
        <style>
          body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
            font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: #f3f0ff; color: #1b1630; }
          main { background: #fff; border-radius: 20px; padding: 28px 24px; margin: 16px; max-width: 360px; width: 100%;
            text-align: center; box-shadow: 0 10px 30px rgba(80, 50, 160, 0.12); }
          h1 { font-size: 20px; margin: 0 0 8px; }
          p { margin: 0 0 20px; color: #5b5470; line-height: 1.4; }
          a.btn { display: inline-block; background: #7c5cf0; color: #fff; text-decoration: none; padding: 14px 22px;
            border-radius: 999px; font-weight: 600; }
          #err { font-size: 13px; color: #8a2a2a; }
        </style>
      </head>
      <body>
        <main>
          <h1>${heading}</h1>
          <p>${body}</p>
          <div id="actions"></div>
          <p id="err"></p>
        </main>
        <script>
          (function () {
            var message = ${messageJson};
            var appDeepLink = ${deepLinkJson};
            var isSuccess = message.type === "OAUTH_TOKEN_SUCCESS" || message.type === "OAUTH_SUCCESS";
            var actions = document.getElementById("actions");

            function addLink(href, text) {
              var a = document.createElement("a");
              a.className = "btn";
              a.href = href;
              a.textContent = text;
              actions.appendChild(a);
              return a;
            }

            if (appDeepLink) {
              var query = isSuccess
                ? "token=" + encodeURIComponent(message.token || "")
                : "error=" + encodeURIComponent((message.error && message.error.message) || "failed");
              var target = appDeepLink + "?" + query;
              addLink(target, "Return to ClassPresenter");
              setTimeout(function () { window.location.href = target; }, 400);
              return;
            }

            if (!window.opener) {
              // A phone's browser: no popup to report to, so finish here.
              if (message.type === "OAUTH_TOKEN_SUCCESS") {
                window.location.replace("/signin-complete#token=" + encodeURIComponent(message.token));
              } else {
                var errBox = document.getElementById("err");
                errBox.textContent = (message.error && message.error.message) || "";
                addLink("/login", "Back to login");
              }
              return;
            }

            try {
              window.opener.postMessage(message, location.origin);
              setTimeout(function () {
                try { window.close(); } catch (error) { console.error("Failed to close popup window:", error); }
              }, 1000);
            } catch (error) {
              console.error(error);
            }
          })();
        </script>
      </body>
    </html>
  `;
}
