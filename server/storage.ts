import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { storageConfig } from "@/lib/storage-config";

let cached: { client: S3Client; bucket: string } | null = null;

function storage() {
  if (!cached) {
    const config = storageConfig();
    if (!config) throw new Error("File storage is not configured. See docs/GO_LIVE.md.");
    const { bucket, ...client } = config;
    cached = {
      bucket,
      client: new S3Client({
        ...client,
        // Not every S3-compatible service accepts the SDK's newer default checksums.
        requestChecksumCalculation: "WHEN_REQUIRED",
        responseChecksumValidation: "WHEN_REQUIRED",
      }),
    };
  }
  return cached;
}

export async function startUpload(key: string, contentType: string) {
  const { client, bucket } = storage();
  const res = await client.send(
    new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
  );
  return res.UploadId!;
}

export async function uploadPart(key: string, uploadId: string, part: number, body: Uint8Array) {
  const { client, bucket } = storage();
  const res = await client.send(
    new UploadPartCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumber: part, Body: body }),
  );
  return res.ETag!;
}

export async function finishUpload(key: string, uploadId: string, etags: string[]) {
  const { client, bucket } = storage();
  try {
    await client.send(
      new CompleteMultipartUploadCommand({
        Bucket: bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: etags.map((ETag, i) => ({ ETag, PartNumber: i + 1 })) },
      }),
    );
  } catch (error) {
    // The browser retries when an answer is lost: a finished upload is a success.
    if (!(await headFile(key).catch(() => null))) throw error;
  }
}

export async function cancelUpload(key: string, uploadId: string) {
  const { client, bucket } = storage();
  await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }));
}

/** Size and type as storage holds them, never as the browser claims. */
export async function headFile(key: string) {
  const { client, bucket } = storage();
  const res = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  return { size: res.ContentLength ?? 0, type: res.ContentType ?? "application/octet-stream" };
}

/**
 * The bucket is private: files are only readable through a link that expires.
 * The caller must already have checked that the viewer may read this file.
 */
export async function signedFileUrl(key: string, opts: { seconds: number; downloadAs?: string }) {
  const { client, bucket } = storage();
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentDisposition: opts.downloadAs
        ? `attachment; filename*=UTF-8''${encodeURIComponent(opts.downloadAs)}`
        : undefined,
    }),
    { expiresIn: opts.seconds },
  );
}
