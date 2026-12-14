import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { loadCloudFarm, saveCloudFarm } from "@/lib/cloudSave";
import { saveSharedFarm } from "@/lib/farmStore";
import { markAccountTipped } from "@/lib/supporters";
import type { FarmState } from "@/lib/types";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ ok: false, error: "Sign in with Google to load your cloud farm." }, { status: 401 });
  }

  const record = await loadCloudFarm(session.user.id);
  if (!record) {
    return NextResponse.json({ ok: true, farm: null, updatedAt: null });
  }
  return NextResponse.json({
    ok: true,
    farm: record.farm,
    updatedAt: record.updatedAt,
    ownerName: record.farm.ownerName,
  });
}

export async function PUT(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ ok: false, error: "Sign in with Google to save your farm to the cloud." }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { farm?: FarmState };
    if (!body?.farm || !Array.isArray(body.farm.tiles) || body.farm.tiles.length === 0) {
      return NextResponse.json({ ok: false, error: "Invalid farm snapshot." }, { status: 400 });
    }

    const ownerName = session.user.name?.trim() || body.farm.ownerName;
    const record = await saveCloudFarm(session.user.id, body.farm, { ownerName });

    if (typeof body.farm.supporterTippedAt === "number" && body.farm.supporterTippedAt > 0) {
      try {
        await markAccountTipped(session.user.id, { tippedAt: body.farm.supporterTippedAt });
      } catch {
        // Best-effort sync of pre-login tip flag to account supporter record.
      }
    }

    // Keep the public neighbor listing in sync when possible (KV optional).
    try {
      await saveSharedFarm(record.farm, {
        ownerUserId: session.user.id,
        preferredId: record.farm.id,
      });
    } catch {
      // Neighbor index is best-effort.
    }

    return NextResponse.json({
      ok: true,
      id: record.farm.id,
      updatedAt: record.updatedAt,
      ownerName: record.farm.ownerName,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not save cloud farm.",
      },
      { status: 500 }
    );
  }
}
