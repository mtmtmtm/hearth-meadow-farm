import { NextResponse } from "next/server";
import { listNeighborFarms, saveSharedFarm } from "@/lib/farmStore";
import type { FarmState } from "@/lib/types";

export async function GET() {
  const farms = await listNeighborFarms();
  return NextResponse.json({ farms });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { farm?: FarmState };
    if (!body?.farm || !Array.isArray(body.farm.tiles) || !body.farm.id) {
      return NextResponse.json({ ok: false, error: "Invalid farm snapshot." }, { status: 400 });
    }
    const id = await saveSharedFarm(body.farm);
    return NextResponse.json({ ok: true, id });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not save farm snapshot." }, { status: 400 });
  }
}
