import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { getDb } from "@/db";
import {
  assets,
  collaborationParticipants,
  contributions,
  deliveries,
  deliveryFiles,
  artistProfiles,
} from "@/db/schema";
import { signedFileUrl } from "@/server/storage";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const db = getDb();
  const [asset] = await db.select().from(assets).where(eq(assets.id, id)).limit(1);
  if (!asset) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (asset.visibility === "public") {
    // Cached for less time than the link lives, so a cached redirect always works.
    return redirectTo(await signedFileUrl(asset.pathname, { seconds: 2 * 3600 }), "public, max-age=3600");
  }

  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authorised = await canRead(asset.ownerUserId, session.user.id, id);
  if (!authorised) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // Long enough to play and seek through a verse, short enough not to be worth sharing.
  const url = await signedFileUrl(asset.pathname, {
    seconds: 15 * 60,
    downloadAs: await deliveredName(id, asset.pathname),
  });
  return redirectTo(url, "private, no-store");
}

function redirectTo(url: string, cacheControl: string) {
  return new NextResponse(null, { status: 302, headers: { Location: url, "Cache-Control": cacheControl } });
}

/** The name the artist gave the file, not the one storage uses. */
async function deliveredName(assetId: string, pathname: string) {
  const [file] = await getDb()
    .select({ name: deliveryFiles.name })
    .from(deliveryFiles)
    .where(eq(deliveryFiles.assetId, assetId))
    .limit(1);
  return file?.name ?? pathname.split("/").pop() ?? "download";
}

async function canRead(ownerUserId: string, viewerUserId: string, assetId: string) {
  if (ownerUserId === viewerUserId) return true;

  const db = getDb();
  const [profile] = await db
    .select()
    .from(artistProfiles)
    .where(eq(artistProfiles.userId, viewerUserId))
    .limit(1);
  if (!profile) return false;

  // Readable if the viewer participates in the collaboration this file belongs to
  const rows = await db
    .select({ artistId: collaborationParticipants.artistId })
    .from(deliveryFiles)
    .innerJoin(deliveries, eq(deliveryFiles.deliveryId, deliveries.id))
    .innerJoin(contributions, eq(deliveries.contributionId, contributions.id))
    .innerJoin(
      collaborationParticipants,
      eq(contributions.collaborationId, collaborationParticipants.collaborationId),
    )
    .where(eq(deliveryFiles.assetId, assetId));

  return rows.some((r) => r.artistId === profile.id);
}
