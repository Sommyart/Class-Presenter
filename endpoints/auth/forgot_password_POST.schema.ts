import { z } from "zod";
import superjson from "superjson";

export const schema = z.object({
  email: z.string().email("Enter a valid email address"),
});

export type OutputType = { ok: true };

export const postForgotPassword = async (
  body: z.infer<typeof schema>,
  init?: RequestInit
): Promise<OutputType> => {
  const validatedInput = schema.parse(body);
  const result = await fetch(`/_api/auth/forgot_password`, {
    method: "POST",
    body: superjson.stringify(validatedInput),
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!result.ok) {
    const errorObject = superjson.parse<{ message: string }>(await result.text());
    throw new Error(errorObject.message);
  }
  return superjson.parse<OutputType>(await result.text());
};
