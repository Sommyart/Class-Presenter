import { z } from "zod";
import superjson from "superjson";

export const schema = z.object({
  sizeBytes: z.number().int().positive(),
  contentType: z.string().min(1).max(100),
});

export type InputType = z.infer<typeof schema>;
export type OutputType = { audioPath: string; presignedUrl: string };

export const postNotesPresign = async (body: InputType, init?: RequestInit): Promise<OutputType> => {
  const validatedInput = schema.parse(body);
  const result = await fetch(`/_api/notes/presign`, {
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
