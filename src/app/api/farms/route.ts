import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { farmIdFromGoogleSub } from "@/lib/farmId";
import { listNeighborFarms, saveSharedFarm } from "@/lib/farmStore";
import type { FarmState } from "@/lib/types";

export async function GET() {
  const session = await auth();
  const excludeFarmIds: string[] = [];
  const excludeOwnerUserIds: string[] = [];
  if (session?.user?.id) {
    excludeOwnerUserIds.push(session.user.id);
    excludeFarmIds.push(farmIdFromGoogleSub(session.user.id));
  }
  const farms = await listNeighborFarms({ excludeFarmIds, excludeOwnerUserIds });
  return NextResponse.json({ farms });
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { ok: false, error: "Sign in with Google to share your farm with neighbors." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as { farm?: FarmState };
    if (!body?.farm || !Array.isArray(body.farm.tiles) || !body.farm.id) {
      return NextResponse.json({ ok: false, error: "Invalid farm snapshot." }, { status: 400 });
    }

    const ownerName = session.user.name?.trim() || body.farm.ownerName || "Neighbor";
    const preferredId = farmIdFromGoogleSub(session.user.id);
    const farm: FarmState = {
      ...body.farm,
      id: preferredId,
      ownerName,
    };

    const id = await saveSharedFarm(farm, {
      ownerUserId: session.user.id,
      preferredId,
    });
    return NextResponse.json({
      ok: true,
      id,
      ownerName,
      signedInAs: session.user.email ?? session.user.name ?? null,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not save farm snapshot." }, { status: 400 });
  }
}
