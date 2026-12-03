import { z } from "zod";
import superjson from "superjson";

export const FEEDBACK_KINDS = ["bug", "idea", "other"] as const;

export const schema = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  message: z.string().trim().min(5, "Please write a few words about it").max(4000, "That is too long, please keep it under 4000 characters"),
  // Only needed when the sender is not logged in.
  contactEmail: z.string().trim().email("Enter a valid email address").optional().or(z.literal("")),
  page: z.string().max(300).optional(),
});

export type OutputType = { ok: true };

export const postFeedback = async (
  body: z.infer<typeof schema>,
  init?: RequestInit
): Promise<OutputType> => {
  const validatedInput = schema.parse(body);
  const result = await fetch(`/_api/feedback/send`, {
    method: "POST",
    body: superjson.stringify(validatedInput),
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    credentials: "include",
  });
  if (!result.ok) {
    const errorObject = superjson.parse<{ message: string }>(await result.text());
    throw new Error(errorObject.message);
  }
  return superjson.parse<OutputType>(await result.text());
};
