import { NextResponse } from "next/server";
import { loadCloudFarm } from "./cloudSave";
import { loadSharedFarm } from "./farmStore";
import { RENTABLE_MACHINES } from "./coopTypes";
import { resolveCoopActor } from "./coopAuth";
import { getDefaultCoopStore } from "./coopStore";
import { SettlementError, withSettlement } from "./coopSettlement";
import type { handleMarketAction } from "./coopService";

export async function coopPost(request: Request, handle: typeof handleMarketAction) {
  const reject = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status });
  const actor = await resolveCoopActor();
  if (!actor) return reject(401, "Sign in to trade with your neighbors.");
  if (!request.headers.get("content-type")?.includes("application/json")) return reject(415, "Expected JSON.");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      typeof body.opId !== "string" || !/^[a-zA-Z0-9_.:-]{4,80}$/.test(body.opId)) {
    return reject(400, "Missing or invalid trade request ID.");
  }
  try {
    const saved = await loadCloudFarm(actor.userId);
    if (!saved) return reject(409, "Save your farm to the cloud before trading.");
    const farm = saved.farm;
    if (body.action === "list_rental") {
      const id = RENTABLE_MACHINES.find(m => m === body.machineryId);
      if (!id) return reject(400, "Choose a rentable machine.");
      const placed = farm.tiles.filter(t => t.structure?.type === id && !t.structure.isPart).length;
      const borrowed = farm.village?.activeRentals?.filter(r => r.machineryId === id).length ?? 0;
      if (placed + (farm.inventory.machinery[id] ?? 0) <= borrowed) {
        return reject(409, "You need to own the machine before offering its services.");
      }
    }
    if (body.action === "help_harvest" || body.action === "send_postcard" || body.action === "propose_agreement") {
      const id = body.action === "help_harvest" ? body.targetFarmId :
        body.action === "send_postcard" ? body.toFarmId : body.buyerFarmId;
      if (typeof id !== "string" || !/^g-[\w-]{1,40}$/.test(id) || !(await loadSharedFarm(id))) {
        return reject(400, "Choose a neighbor with a shared player farm.");
      }
    }
    if (body.action === "submit_exhibition" && !["harvest", "animal"].includes(body.entryKind)) {
      return reject(400, "Choose a harvest or animal entry.");
    }
    if (body.action === "submit_exhibition" && body.entryKind === "animal") {
      const herd = farm.animals.filter(a => a.species === body.animalSpecies);
      if (!herd.length) return reject(409, "Choose an animal living on this farm.");
      body.happiness = Math.max(...herd.map(a => a.happiness));
    }
    if (body.action === "submit_exhibition" && body.entryKind === "harvest") {
      const id = body.itemId as keyof typeof farm.inventory.harvest;
      if (!(farm.inventory.harvest[id] > 0)) return reject(409, "Choose produce in your warehouse.");
      const q = farm.inventory.quality?.[id];
      body.qualityTier = q?.heirloom ? "heirloom" : q?.fine ? "fine" : "common";
    }
    const result = await handle({ ...actor, herd: farm.animals }, body, withSettlement(getDefaultCoopStore(), actor, farm));
    return NextResponse.json(result, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof SettlementError) return reject(409, error.message);
    return reject(503, "The board changed or could not be saved. Refresh to check your trades.");
  }
}
