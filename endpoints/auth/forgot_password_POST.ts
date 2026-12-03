import superjson from "superjson";
import { db } from "../../helpers/db";
import { sendEmail } from "../../helpers/sendEmail";
import { hashResetCode, newResetCode, RESET_CODE_MINUTES } from "../../helpers/resetCode";
import { schema } from "./forgot_password_POST.schema";

const MAX_CODES_PER_HOUR = 3;

function json(body: unknown, status = 200) {
  return new Response(superjson.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function handle(request: Request) {
  let email: string;
  try {
    ({ email } = schema.parse(superjson.parse(await request.text())));
  } catch {
    return json({ message: "Enter a valid email address" }, 400);
  }
  email = email.trim().toLowerCase();

  // The reply is always the same, whether or not the email has an account,
  // so this form cannot be used to find out who is registered.
  const sameReply = () => json({ ok: true });

  try {
    const user = await db
      .selectFrom("users")
      .select(["id", "email", "displayName"])
      .where("email", "=", email)
      .executeTakeFirst();
    if (!user) return sameReply();

    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await db
      .selectFrom("passwordResets")
      .select("id")
      .where("userId", "=", user.id)
      .where("createdAt", ">=", hourAgo)
      .execute();
    if (recent.length >= MAX_CODES_PER_HOUR) return sameReply();

    const code = newResetCode();
    // Older rows stay for an hour so the hourly limit can count them. The reset
    // step only ever accepts the newest one. Tidy up anything older than that.
    await db
      .deleteFrom("passwordResets")
      .where("userId", "=", user.id)
      .where("createdAt", "<", hourAgo)
      .execute();
    await db
      .insertInto("passwordResets")
      .values({
        userId: user.id,
        codeHash: hashResetCode(email, code),
        expiresAt: new Date(Date.now() + RESET_CODE_MINUTES * 60 * 1000),
      })
      .execute();

    const name = user.displayName?.split(" ")[0] || "there";
    await sendEmail({
      to: user.email,
      subject: `${code} is your ClassPresenter reset code`,
      text: `Hi ${name},\n\nYour ClassPresenter password reset code is ${code}.\nIt works for ${RESET_CODE_MINUTES} minutes.\n\nIf you did not ask for this, you can ignore this email. Your password has not changed.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;max-width:440px;margin:0 auto;padding:24px;color:#14121F">
  <h2 style="margin:0 0 12px;color:#6A47DB">ClassPresenter</h2>
  <p>Hi ${name},</p>
  <p>Use this code to reset your password:</p>
  <p style="font-size:32px;letter-spacing:8px;font-weight:700;background:#F3EFFE;border-radius:12px;padding:16px;text-align:center;margin:16px 0">${code}</p>
  <p style="color:#555">It works for ${RESET_CODE_MINUTES} minutes. If you did not ask for this, ignore this email. Your password has not changed.</p>
</div>`,
    });
    return sameReply();
  } catch (error) {
    console.error("forgot_password failed:", error);
    // A mail setup problem is the app owner's to fix, so say so plainly.
    return json({ message: "We could not send the email right now. Please try again in a few minutes." }, 500);
  }
}
