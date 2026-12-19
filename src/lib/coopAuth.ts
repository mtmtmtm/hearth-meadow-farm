import { auth } from "../auth";
import { farmIdFromGoogleSub } from "./farmId";
import type { CoopActor } from "./coopTypes";

/**
 * Resolves the signed-in Google user into a sanitized CoopActor.
 * Never exposes email as the public display name if a name is available,
 * and falls back to a safe first-token / generic label.
 */
export async function resolveCoopActor(): Promise<CoopActor | null> {
  const session = await auth();
  const userId = session?.user?.id?.trim();
  if (!userId) return null;

  const rawName = session?.user?.name?.trim() || "";
  const safeDisplay = rawName
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 32) || "Meadow Neighbor";

  return {
    userId,
    farmId: farmIdFromGoogleSub(userId),
    displayName: safeDisplay,
  };
}
