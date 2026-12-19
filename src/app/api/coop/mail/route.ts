import { NextResponse } from "next/server";
import { coopPost } from "@/lib/coopPost";
import { resolveCoopActor } from "@/lib/coopAuth";
import { getCoopOverview, handleMailAction } from "@/lib/coopService";

export async function GET() {
  const actor = await resolveCoopActor();
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sign in with Google to view your postcards & neighbor help inbox." },
      { status: 401 }
    );
  }
  try {
    const overview = await getCoopOverview(actor);
    return NextResponse.json(
      {
        ok: true,
        inboxGifts: overview.inboxGifts,
        sentGifts: overview.sentGifts,
        harvestHelpVouchers: overview.harvestHelpVouchers,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Could not load neighbor mail." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return coopPost(request, handleMailAction);
}
