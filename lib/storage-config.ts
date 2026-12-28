/**
 * S3-compatible bucket settings. Railway names them BUCKET, ENDPOINT… and its
 * "AWS SDK" preset uses AWS_* names, so both are read.
 */
export function storageConfig(env: Record<string, string | undefined> = process.env) {
  const pick = (...names: string[]) => names.map((n) => env[n]?.trim()).find(Boolean);
  const bucket = pick("BUCKET", "AWS_S3_BUCKET_NAME", "AWS_BUCKET_NAME", "S3_BUCKET");
  const endpoint = pick("ENDPOINT", "AWS_ENDPOINT_URL", "AWS_ENDPOINT_URL_S3", "S3_ENDPOINT");
  const accessKeyId = pick("ACCESS_KEY_ID", "AWS_ACCESS_KEY_ID");
  const secretAccessKey = pick("SECRET_ACCESS_KEY", "AWS_SECRET_ACCESS_KEY");
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) return null;
  return {
    bucket,
    endpoint,
    region: pick("REGION", "AWS_REGION", "AWS_DEFAULT_REGION") ?? "auto",
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "1",
  };
}
