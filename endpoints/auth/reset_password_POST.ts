import superjson from "superjson";
import { db } from "../../helpers/db";
import { generatePasswordHash } from "../../helpers/generatePasswordHash";
import { codesMatch, RESET_MAX_ATTEMPTS } from "../../helpers/resetCode";
import { schema } from "./reset_password_POST.schema";

function json(body: unknown, status = 200) {
  return new Response(superjson.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const BAD_CODE = "That code is not right, or it has expired. Ask for a new one.";

export async function handle(request: Request) {
  let input: ReturnType<typeof schema.parse>;
  try {
    input = schema.parse(superjson.parse(await request.text()));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Check the details and try again";
    return json({ message }, 400);
  }
  const email = input.email.trim().toLowerCase();

  try {
    const user = await db
      .selectFrom("users")
      .select(["id"])
      .where("email", "=", email)
      .executeTakeFirst();
    if (!user) return json({ message: BAD_CODE }, 400);

    const reset = await db
      .selectFrom("passwordResets")
      .select(["id", "codeHash", "expiresAt", "attempts"])
      .where("userId", "=", user.id)
      .orderBy("createdAt", "desc")
      .executeTakeFirst();

    if (!reset || new Date(reset.expiresAt).getTime() < Date.now() || reset.attempts >= RESET_MAX_ATTEMPTS) {
      return json({ message: BAD_CODE }, 400);
    }

    if (!codesMatch(reset.codeHash, email, input.code)) {
      await db
        .updateTable("passwordResets")
        .set({ attempts: reset.attempts + 1 })
        .where("id", "=", reset.id)
        .execute();
      return json({ message: BAD_CODE }, 400);
    }

    const passwordHash = await generatePasswordHash(input.newPassword);

    await db.transaction().execute(async (trx) => {
      const existing = await trx
        .selectFrom("userPasswords")
        .select("id")
        .where("userId", "=", user.id)
        .executeTakeFirst();
      if (existing) {
        await trx.updateTable("userPasswords").set({ passwordHash }).where("userId", "=", user.id).execute();
      } else {
        // Accounts made with Google or Floot get a password the first time they reset.
        await trx.insertInto("userPasswords").values({ userId: user.id, passwordHash }).execute();
      }
      // The code works once. Everyone signed in elsewhere is signed out.
      await trx.deleteFrom("passwordResets").where("userId", "=", user.id).execute();
      await trx.deleteFrom("sessions").where("userId", "=", user.id).execute();
      // Lift any failed-attempt lockout so the new password works straight away.
      await trx.deleteFrom("loginAttempts").where("email", "=", email).execute();
    });

    return json({ ok: true });
  } catch (error) {
    console.error("reset_password failed:", error);
    return json({ message: "Could not reset the password. Please try again." }, 500);
  }
}
