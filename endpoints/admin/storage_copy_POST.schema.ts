import { z } from "zod";
import superjson from "superjson";

export const schema = z.object({
  // true: only count what still needs copying, change nothing.
  dryRun: z.boolean().default(false),
});

export type InputType = z.infer<typeof schema>;

export type OutputType = {
  total: number;
  alreadyThere: number;
  copied: number;
  stillToCopy: number;
  failed: { path: string; reason: string }[];
  done: boolean;
};

export const postStorageCopy = async (
  body: InputType,
  init?: RequestInit,
): Promise<OutputType> => {
  const validatedInput = schema.parse(body);
  const result = await fetch(`/_api/admin/storage_copy`, {
    method: "POST",
    body: superjson.stringify(validatedInput),
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!result.ok) {
    const errorObject = superjson.parse<{ error: string }>(await result.text());
    throw new Error(errorObject.error);
  }
  return superjson.parse<OutputType>(await result.text());
};
