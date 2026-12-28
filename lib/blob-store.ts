/**
 * A Vercel Blob store is either public or private, fixed when it is created.
 * Photos and demos are public; delivered files are private, so each has its own.
 */
const TOKENS = {
  public: "BLOB_READ_WRITE_TOKEN",
  private: "BLOB_PRIVATE_READ_WRITE_TOKEN",
} as const;

export function blobToken(
  visibility: keyof typeof TOKENS,
  env: Record<string, string | undefined> = process.env,
) {
  const token = env[TOKENS[visibility]];
  if (!token) throw new Error(`${TOKENS[visibility]} is not configured.`);
  return token;
}
