import { NextResponse } from "next/server";
import { loadSharedFarm, recordVisitorHelp } from "@/lib/farmStore";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const farm = await loadSharedFarm(id);
  if (!farm) {
    return NextResponse.json({ error: "Farm not found" }, { status: 404 });
  }
  return NextResponse.json({ farm });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    const body = (await request.json()) as {
      visitorName?: string;
      message?: string;
      helpedWaterCount?: number;
    };
    const ok = await recordVisitorHelp(id, {
      visitorName: body.visitorName ?? "Neighbor",
      message: body.message ?? "Stopped by to admire your farm!",
      helpedWaterCount: body.helpedWaterCount ?? 0,
    });
    if (!ok) {
      return NextResponse.json({ ok: false, error: "Farm not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400 });
  }
}
