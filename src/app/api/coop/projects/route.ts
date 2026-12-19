import { NextResponse } from "next/server";
import { coopPost } from "@/lib/coopPost";
import { resolveCoopActor } from "@/lib/coopAuth";
import { getCoopOverview, handleProjectsAction } from "@/lib/coopService";

export async function GET() {
  try {
    const actor = await resolveCoopActor();
    const overview = await getCoopOverview(actor);
    return NextResponse.json(
      {
        ok: true,
        signedIn: overview.signedIn,
        projects: overview.projects,
        exhibition: overview.exhibition,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Could not load projects & exhibition." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return coopPost(request, handleProjectsAction);
}
