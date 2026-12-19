import { NextResponse } from "next/server";
import { resolveCoopActor } from "@/lib/coopAuth";
import { getCoopOverview } from "@/lib/coopService";

export async function GET() {
  try {
    const actor = await resolveCoopActor();
    const overview = await getCoopOverview(actor);
    return NextResponse.json(
      { ok: true, overview },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "The cooperative board is unavailable. Try again shortly." },
      { status: 500 }
    );
  }
}
