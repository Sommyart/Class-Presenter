import { z } from "zod";
import superjson from "superjson";
import type { SessionNotes } from "../../helpers/sessionNotes";

export const schema = z.object({
  audioPath: z.string().min(1).max(500),
  title: z.string().max(300).optional(),
});

export type InputType = z.infer<typeof schema>;
export type OutputType = SessionNotes & { remainingToday: number };

export const postNotesGenerate = async (body: InputType, init?: RequestInit): Promise<OutputType> => {
  const validatedInput = schema.parse(body);
  const result = await fetch(`/_api/notes/generate`, {
    method: "POST",
    body: superjson.stringify(validatedInput),
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!result.ok) {
    const errorObject = superjson.parse<{ error: string }>(await result.text());
    throw new Error(errorObject.error);
  }
  return superjson.parse<OutputType>(await result.text());
};
