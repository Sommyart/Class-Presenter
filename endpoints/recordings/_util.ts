import superjson from "superjson";

export const json = (body: unknown, status = 200) =>
  new Response(superjson.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const errorResponse = (error: unknown, fallback: string) => {
  const message = error instanceof Error ? error.message : fallback;
  const status =
    message.toLowerCase().includes("not authenticated") ? 401 : (error as { name?: string })?.name === "InsufficientStorageError" ? 413 : 400;
  return json({ error: message }, status);
};

export const toNum = (v: unknown) => Number(v ?? 0);
