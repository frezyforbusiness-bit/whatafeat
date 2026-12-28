import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { captureException } from "@sentry/nextjs";
import { auth } from "@/auth";
import { getDb } from "@/db";
import { artistProfiles } from "@/db/schema";
import { cancelUpload, finishUpload, startUpload, uploadPart } from "@/server/storage";
import {
  assertOwnedPath,
  assertUpload,
  maxParts,
  parseUploadKind,
  PART_BYTES,
  uploadNeedsOnboarding,
  uploadPath,
} from "@/lib/upload-rules";
import { assertRateLimit, clientIp } from "@/lib/rate-limit";
import { GENERIC_ERROR, UserError } from "@/lib/user-error";

/**
 * Uploads in three steps: POST starts, PUT sends each part, PATCH finishes.
 * DELETE abandons one. The database row is written by the server action that
 * follows, which reads size and type back from storage.
 */
export async function POST(request: Request) {
  return respond(async () => {
    await assertRateLimit("upload", `ip:${clientIp(request)}`);
    const body = (await request.json()) as Record<string, unknown>;
    const kind = parseUploadKind(body.kind);
    const userId = await requireUploader(uploadNeedsOnboarding(kind));
    await assertRateLimit("upload", `user:${userId}`);
    const file = { name: String(body.name ?? ""), type: String(body.type ?? ""), size: Number(body.size) };
    assertUpload(kind, file);
    const pathname = uploadPath(kind, userId, file.name, randomUUID());
    const uploadId = await startUpload(pathname, file.type || "application/zip");
    return { pathname, uploadId };
  });
}

export async function PUT(request: Request) {
  return respond(async () => {
    const { kind, pathname, uploadId, query } = await ownUpload(request);
    const part = Number(query.get("part"));
    if (!Number.isInteger(part) || part < 1 || part > maxParts(kind)) throw new UserError("Invalid upload.");
    if (Number(request.headers.get("content-length")) > PART_BYTES) throw new UserError("Invalid upload.");
    const body = new Uint8Array(await request.arrayBuffer());
    if (!body.length || body.length > PART_BYTES) throw new UserError("Invalid upload.");
    return { etag: await uploadPart(pathname, uploadId, part, body) };
  });
}

export async function PATCH(request: Request) {
  return respond(async () => {
    const { kind, pathname, uploadId } = await ownUpload(request);
    const { etags } = (await request.json()) as { etags?: unknown };
    if (!Array.isArray(etags) || !etags.length || etags.length > maxParts(kind)) {
      throw new UserError("Invalid upload.");
    }
    await finishUpload(pathname, uploadId, etags.map(String));
    return { ok: true };
  });
}

export async function DELETE(request: Request) {
  return respond(async () => {
    const { pathname, uploadId } = await ownUpload(request);
    await cancelUpload(pathname, uploadId);
    return { ok: true };
  });
}

async function requireUploader(onboarded: boolean) {
  const session = await auth();
  if (!session?.user?.id) throw new UserError("Sign in to upload.");
  const [profile] = await getDb()
    .select({ done: artistProfiles.onboardingComplete })
    .from(artistProfiles)
    .where(eq(artistProfiles.userId, session.user.id))
    .limit(1);
  if (!profile) throw new UserError("Artist profile missing.");
  if (onboarded && !profile.done) throw new UserError("Complete your profile first.");
  return session.user.id;
}

async function ownUpload(request: Request) {
  const query = new URL(request.url).searchParams;
  const kind = parseUploadKind(query.get("kind"));
  const userId = await requireUploader(uploadNeedsOnboarding(kind));
  const pathname = query.get("pathname") ?? "";
  const uploadId = query.get("uploadId") ?? "";
  assertOwnedPath(pathname, { userId, kind });
  if (!uploadId) throw new UserError("Invalid upload.");
  return { kind, pathname, uploadId, query };
}

async function respond(run: () => Promise<object>) {
  try {
    return NextResponse.json(await run());
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: error.message }, { status: 400 });
    captureException(error);
    console.error("Upload failed", error);
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 500 });
  }
}
