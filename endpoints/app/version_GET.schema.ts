import { z } from "zod";
import superjson from "superjson";

export const schema = z.object({});

export type InputType = z.infer<typeof schema>;

export type OutputType = {
  /** The newest Android build number, or null when it cannot be read. */
  versionCode: number | null;
  versionName: string | null;
  /** Where to download the newest ClassPresenter.apk. */
  apkUrl: string | null;
};

export const getAppVersion = async (init?: RequestInit): Promise<OutputType> => {
  const result = await fetch(`/_api/app/version`, {
    method: "GET",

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
