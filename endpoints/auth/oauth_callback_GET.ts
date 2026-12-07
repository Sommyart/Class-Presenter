import { db } from "../../helpers/db";
import {
  createOAuthPopupResponseHtml,
  APP_DEEP_LINK,
  parseAppChallenge,
  type OAuthPopupMessage,
  type OAuthTokenSuccessMessage,
  type OAuthErrorMessage,
} from "../../helpers/oauthPopupMessage";
import {
  OAuthProviderInterface,
  type OAuthProviderType,
  oauthProviders,
} from "../../helpers/OAuthProvider";
import { getOAuthProvider } from "../../helpers/getOAuthProvider";
import { ensureUserStorage } from "../../helpers/userStorage";
import { schema } from "./oauth_callback_GET.schema";
import crypto from "crypto";
import { sql } from "kysely";
import { ZodError } from "zod";

export async function handle(request: Request) {
  const url = new URL(request.url);
  // The Android app starts sign-in with a state like "app.<challenge>.<random>".
  // Its result goes back to the app through a link, not to a popup window.
  const rawState = url.searchParams.get("state") ?? "";
  const appChallenge = parseAppChallenge(rawState);
  const respond = (message: OAuthPopupMessage, status: number) =>
    new Response(
      createOAuthPopupResponseHtml(message, {
        appDeepLink: appChallenge ? APP_DEEP_LINK : undefined,
      }),
      { status, headers: { "Content-Type": "text/html" } },
    );

  try {
    const queryParams = Object.fromEntries(url.searchParams.entries());

    // Parse and validate query parameters with specific Zod error handling
    let result;
    try {
      result = schema.parse(queryParams);
    } catch (validationError) {
      if (validationError instanceof ZodError) {
        const errorMessage: OAuthErrorMessage = {
          type: "OAUTH_ERROR",
          provider: "unknown" as any,
          error: {
            message: "Invalid request parameters",
            code: "validation_error",
            details: validationError.errors
              .map((err) => err.message)
              .join(", "),
          },
        };
        return respond(errorMessage, 400);
      }
      // Re-throw non-Zod errors to be handled by the outer catch block
      throw validationError;
    }

    const { code, state, error } = result;

    // Verify state parameter and retrieve stored information first
    const oauthStateResults = await db
      .selectFrom("oauthStates")
      .select(["id", "redirectUrl", "expiresAt", "codeVerifier", "provider"])
      .where("state", "=", state)
      .limit(1)
      .execute();

    if (oauthStateResults.length === 0) {
      console.error("Invalid OAuth state - not found in database");
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: "unknown" as any,
        error: {
          message: "Invalid OAuth state",
          code: "invalid_state",
        },
      };
      return respond(errorMessage, 400);
    }

    const oauthState = oauthStateResults[0];

    // App sign-in must finish in the same in-app browser tab that started it.
    // A link sent to someone else would not carry this cookie.
    if (appChallenge) {
      const cookieHeader = request.headers.get("cookie") ?? "";
      const hasMatchingCookie = cookieHeader
        .split(";")
        .map((part) => part.trim())
        .includes(`oauth_state=${state}`);
      if (!hasMatchingCookie) {
        console.error("App OAuth callback without the matching state cookie");
        const errorMessage: OAuthErrorMessage = {
          type: "OAUTH_ERROR",
          provider: oauthState.provider,
          error: {
            message: "Sign-in did not start in this window. Please try again from the app.",
            code: "state_mismatch",
          },
        };
        return respond(errorMessage, 400);
      }
    }

    // Validate that the provider from the database is a supported provider
    if (!oauthProviders.includes(oauthState.provider as OAuthProviderType)) {
      console.error(
        "Unsupported OAuth provider from database:",
        oauthState.provider,
      );
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: "unknown" as any,
        error: {
          message: "Unsupported OAuth provider",
          code: "unsupported_provider",
          details: `Provider '${oauthState.provider}' is not supported`,
        },
      };
      return respond(errorMessage, 400);
    }

    // Cast to OAuthProviderType after validation
    const providerName = oauthState.provider as OAuthProviderType;

    // Handle OAuth error responses
    if (error) {
      console.error("OAuth error received:", error);
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: providerName,
        error: {
          message: "OAuth authentication failed",
          code: "oauth_error",
          details: error,
        },
      };
      return respond(errorMessage, 400);
    }

    // When no error is present, code is required
    if (!code) {
      console.error("Missing required code parameter");
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: providerName,
        error: {
          message: "Missing required OAuth authorization code",
          code: "missing_code",
        },
      };
      return respond(errorMessage, 400);
    }

    // Check if state has expired
    const now = new Date();
    if (oauthState.expiresAt < now) {
      console.error("OAuth state has expired");
      // Clean up expired state
      await db
        .deleteFrom("oauthStates")
        .where("id", "=", oauthState.id)
        .execute();
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: providerName,
        error: {
          message: "OAuth state has expired",
          code: "state_expired",
        },
      };
      return respond(errorMessage, 400);
    }

    // Validate that redirect URI is stored
    if (!oauthState.redirectUrl) {
      console.error("Missing redirect URL in stored OAuth state");
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: providerName,
        error: {
          message: "Invalid OAuth state - missing redirect URL",
          code: "invalid_state_redirect",
        },
      };
      return respond(errorMessage, 400);
    }

    // Create provider instance using the helper
    let oauthProvider: OAuthProviderInterface;
    try {
      oauthProvider = getOAuthProvider(providerName, oauthState.redirectUrl);
    } catch (providerError) {
      console.error("Failed to create OAuth provider:", providerError);
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: oauthState.provider,
        error: {
          message: "OAuth provider configuration error",
          code: "provider_config_error",
          details:
            providerError instanceof Error
              ? providerError.message
              : "Unknown provider configuration error",
        },
      };
      return respond(errorMessage, 500);
    }

    // Exchange authorization code for access token using stored redirect URI
    let tokens;
    try {
      // All providers now handle PKCE internally - always pass the code_verifier
      tokens = await oauthProvider.exchangeCodeForTokens(
        code,
        oauthState.redirectUrl,
        oauthState.codeVerifier,
      );
    } catch (tokenError) {
      console.error("Failed to exchange authorization code:", tokenError);

      if (tokenError instanceof Error) {
        console.error("Token exchange error details:", {
          name: tokenError.name,
          message: tokenError.message,
          stack: tokenError.stack?.substring(0, 500) + "...",
        });
      }

      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: oauthState.provider,
        error: {
          message: "Failed to exchange authorization code for access token",
          code: "token_exchange_failed",
          details:
            tokenError instanceof Error
              ? tokenError.message
              : "Unknown error occurred during token exchange",
        },
      };
      return respond(errorMessage, 500);
    }

    if (!tokens.accessToken) {
      console.error("No access token received from provider");
      console.error("Token response was:", tokens);
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: oauthState.provider,
        error: {
          message: "No access token received from OAuth provider",
          code: "no_access_token",
        },
      };
      return respond(errorMessage, 500);
    }

    // Fetch user information from provider
    let userInfo;
    try {
      userInfo = await oauthProvider.fetchUserInfo(tokens);
    } catch (userInfoError) {
      console.error("Failed to fetch user information:", userInfoError);

      if (userInfoError instanceof Error) {
        console.error("User info fetch error details:", {
          name: userInfoError.name,
          message: userInfoError.message,
        });
      }

      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: oauthState.provider,
        error: {
          message: "Failed to fetch user information from OAuth provider",
          code: "user_info_failed",
          details:
            userInfoError instanceof Error
              ? userInfoError.message
              : "Unknown error occurred while fetching user info",
        },
      };
      return respond(errorMessage, 500);
    }

    // Map provider-specific user data to our format
    let mappedUserData;
    try {
      mappedUserData = oauthProvider.mapUserData(userInfo);
    } catch (mappingError) {
      console.error("Failed to map user data:", mappingError);
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: oauthState.provider,
        error: {
          message: "Failed to process user information",
          code: "user_data_mapping_failed",
          details:
            mappingError instanceof Error
              ? mappingError.message
              : "Unknown error occurred while processing user data",
        },
      };
      return respond(errorMessage, 500);
    }

    if (!mappedUserData.email || !mappedUserData.displayName) {
      console.error("Missing required user information from provider");
      console.error("Mapped user data:", mappedUserData);
      const errorMessage: OAuthErrorMessage = {
        type: "OAUTH_ERROR",
        provider: oauthState.provider,
        error: {
          message: "Incomplete user information received from OAuth provider",
          code: "incomplete_user_info",
        },
      };
      return respond(errorMessage, 500);
    }

    // Find or create user in database
    let user;
    const existingUsers = await db
      .selectFrom("users")
      .select(["id", "email", "displayName", "role", "avatarUrl"])
      // Case-insensitive, like password login, so John@x.com and john@x.com are one person.
      .where(sql`LOWER(email)`, "=", mappedUserData.email.toLowerCase())
      .limit(1)
      .execute();

    if (existingUsers.length > 0) {
      user = existingUsers[0];

      // Check if this user has any OAuth accounts (smart linking logic)
      const existingOAuthAccounts = await db
        .selectFrom("oauthAccounts")
        .select(["id", "provider", "providerUserId"])
        .where("userId", "=", user.id)
        .execute();

      if (existingOAuthAccounts.length === 0) {
        // No OAuth accounts - check if user has a password set
        const userPassword = await db
          .selectFrom("userPasswords")
          .select(["userId"])
          .where("userId", "=", user.id)
          .limit(1)
          .execute();

        if (userPassword.length > 0 && !mappedUserData.emailVerified) {
          // The provider did not vouch for this email, so we can't safely attach
          // this sign-in to the password account. Ask for the password instead.
          console.log("Password user trying to OAuth login with unverified email - blocking");

          // Clean up OAuth state since we're discarding this attempt
          await db
            .deleteFrom("oauthStates")
            .where("id", "=", oauthState.id)
            .execute();

          const errorMessage: OAuthErrorMessage = {
            type: "OAUTH_ERROR",
            provider: oauthState.provider as OAuthProviderType,
            error: {
              message: `You already have an account with ${mappedUserData.email}. Please login with your password instead.`,
              code: "account_linking_required",
              details: mappedUserData.email,
            },
          };
          return respond(errorMessage, 400);
        }
      }

      // Reaching here with a password account means the provider verified the
      // email, so the Google sign-in is linked to the same account below. The
      // password keeps working, and both methods open the same presentations.

      // This is an OAuth user - check if this specific provider is already linked
      const existingProviderAccount = existingOAuthAccounts.find(
        (account) => account.provider === providerName,
      );

      if (existingProviderAccount) {
        // Update existing OAuth account
        console.log(
          "Updating existing OAuth account for provider:",
          providerName,
        );
        await db
          .updateTable("oauthAccounts")
          .set({
            providerUserId: mappedUserData.providerUserId,
            providerEmail: mappedUserData.email,
            updatedAt: now,
          })
          .where("id", "=", existingProviderAccount.id)
          .execute();
      } else {
        // Link new OAuth provider to existing OAuth user
        console.log(
          "Linking new OAuth provider to existing user:",
          providerName,
        );
        await db
          .insertInto("oauthAccounts")
          .values({
            userId: user.id,
            provider: providerName,
            providerUserId: mappedUserData.providerUserId,
            providerEmail: mappedUserData.email,
            createdAt: now,
            updatedAt: now,
          })
          .execute();
      }

      // Update user information if needed
      await db
        .updateTable("users")
        .set({
          // Keep the name the person already has. Only fill in the photo if missing.
          avatarUrl: user.avatarUrl || mappedUserData.avatarUrl || null,
          updatedAt: now,
        })
        .where("id", "=", user.id)
        .execute();
    } else {
      console.log("Creating new user");

      // Create new user
      const newUsers = await db
        .insertInto("users")
        .values({
          email: mappedUserData.email,
          displayName: mappedUserData.displayName,
          avatarUrl: mappedUserData.avatarUrl || null,
          role: "user",
          createdAt: now,
          updatedAt: now,
        })
        .returning(["id", "email", "displayName", "role", "avatarUrl"])
        .execute();

      user = newUsers[0];

      // Google/OAuth signups bypass the password registration endpoint, so
      // seed their 1GB storage quota row here too. Without this a Google
      // signup would have no quota record and uploads would fail.
      await ensureUserStorage(user.id);

      // Create OAuth account record for new user
      await db
        .insertInto("oauthAccounts")
        .values({
          userId: user.id,
          provider: providerName,
          providerUserId: mappedUserData.providerUserId,
          providerEmail: mappedUserData.email,
          createdAt: now,
          updatedAt: now,
        })
        .execute();
    }

    // Create temporary token that can be exchanged for a session
    // For the app, the token is tied to a secret only the app holds: the app
    // must show it again when it trades the token for a session.
    const tempToken = appChallenge
      ? `${crypto.randomUUID()}.${appChallenge}`
      : crypto.randomUUID();
    const tempTokenExpiresAt = new Date(now.getTime() + 5 * 60 * 1000); // 5 minutes

    await db
      .insertInto("sessions")
      .values({
        id: tempToken,
        userId: user.id,
        expiresAt: tempTokenExpiresAt,
        createdAt: now,
        lastAccessed: now,
      })
      .execute();

    await db
      .deleteFrom("oauthStates")
      .where("id", "=", oauthState.id)
      .execute();

    // Determine redirect URL
    const redirectUrl = oauthState.redirectUrl;

    // Create response with temporary token instead of user data
    const successMessage: OAuthTokenSuccessMessage = {
      type: "OAUTH_TOKEN_SUCCESS",
      provider: oauthState.provider as any,
      token: tempToken,
    };

    return respond(successMessage, 200);
  } catch (error) {
    console.error("Error in generic OAuth callback:", error);

    if (error instanceof Error) {
      console.error("Error details:", {
        name: error.name,
        message: error.message,
        stack: error.stack?.substring(0, 1000) + "...",
      });
    }

    const errorMessage: OAuthErrorMessage = {
      type: "OAUTH_ERROR",
      provider: "unknown" as any,
      error: {
        message: "Internal server error during OAuth authentication",
        code: "internal_error",
        details:
          error instanceof Error
            ? error.message
            : "Unknown internal error occurred",
      },
    };

    return respond(errorMessage, 500);
  }
}
