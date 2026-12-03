import superjson from "superjson";
import { db } from "../../helpers/db";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { sendEmail } from "../../helpers/sendEmail";
import { schema } from "./send_POST.schema";

const MAX_PER_HOUR_PER_USER = 10;
const MAX_PER_HOUR_ANONYMOUS = 30;

const LABELS: Record<string, string> = { bug: "Something is broken", idea: "Idea", other: "Other" };

function json(body: unknown, status = 200) {
  return new Response(superjson.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function esc(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function handle(request: Request) {
  let input: ReturnType<typeof schema.parse>;
  try {
    input = schema.parse(superjson.parse(await request.text()));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return json({ message: message && message.length <= 160 ? message : "Please check what you wrote and try again" }, 400);
  }

  // Works for signed-in users and for people who cannot sign in.
  let user: { id: number; email: string; displayName: string } | null = null;
  try {
    const session = await getServerUserSession(request);
    user = session.user;
  } catch {
    user = null;
  }

  const contactEmail = user?.email ?? (input.contactEmail || null);
  if (!user && !contactEmail) {
    return json({ message: "Add your email so we can reply to you" }, 400);
  }

  try {
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    let query = db.selectFrom("feedback").select("id").where("createdAt", ">=", hourAgo);
    query = user ? query.where("userId", "=", user.id) : query.where("userId", "is", null);
    const recent = await query.execute();
    if (recent.length >= (user ? MAX_PER_HOUR_PER_USER : MAX_PER_HOUR_ANONYMOUS)) {
      return json({ message: "You have sent a lot of feedback in the last hour. Please try again later." }, 429);
    }

    const userAgent = (request.headers.get("user-agent") || "").slice(0, 300);
    await db
      .insertInto("feedback")
      .values({
        userId: user?.id ?? null,
        kind: input.kind,
        message: input.message,
        contactEmail,
        page: input.page ?? null,
        userAgent,
      })
      .execute();

    // The report is already saved. A failed or missing email must not fail the send.
    const to = process.env.FEEDBACK_TO;
    if (to) {
      try {
        const who = user ? `${user.displayName} (${user.email})` : `Not signed in (${contactEmail})`;
        const label = LABELS[input.kind] ?? input.kind;
        await sendEmail({
          to,
          subject: `ClassPresenter feedback: ${label}`,
          text: `${label}\nFrom: ${who}\nPage: ${input.page ?? "unknown"}\nDevice: ${userAgent}\n\n${input.message}`,
          html: `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;color:#14121F">
  <h3 style="margin:0 0 8px;color:#6A47DB">${esc(label)}</h3>
  <p style="margin:0 0 4px"><b>From:</b> ${esc(who)}</p>
  <p style="margin:0 0 4px"><b>Page:</b> ${esc(input.page ?? "unknown")}</p>
  <p style="margin:0 0 12px;color:#666"><b>Device:</b> ${esc(userAgent)}</p>
  <p style="white-space:pre-wrap;background:#F3EFFE;border-radius:10px;padding:12px">${esc(input.message)}</p>
</div>`,
        });
      } catch (mailError) {
        console.error("feedback email failed:", mailError);
      }
    }

    return json({ ok: true });
  } catch (error) {
    console.error("feedback failed:", error);
    return json({ message: "Could not send your feedback. Please try again." }, 500);
  }
}
