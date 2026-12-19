/**
 * Animal personalities & relationships: species temperaments (curious cows,
 * naughty goats, shy chickens, lazy pigs, flocking ducks…), mothers with
 * their young, friendships, owner familiarity, favourite spots, loyal dogs
 * and multi-generation family trees.
 *
 * Imported by animals.ts / companions.ts — must not import them back.
 */
import type { AnimalBehaviorState, AnimalInstance, AnimalSpecies, FarmState } from "../lib/types";
import { getTile } from "../lib/types";
import { clamp, hash01, hash32, pushFarmEvent } from "./weather";
import { livingOf } from "./livingHooks";
import {
  MAX_LINEAGE,
  mayNote,
  pushLivingLog,
  type AnimalBond,
  type LineageRecord,
  type LivingState,
  type PersonalityId,
} from "./livingTypes";

export const HERD_STEP_SECONDS = 2;

const TEMPERAMENTS: Record<AnimalSpecies, readonly [PersonalityId, PersonalityId, number]> = {
  cow: ["curious", "gentle", 0.7],
  goat: ["naughty", "curious", 0.75],
  chicken: ["shy", "bold", 0.75],
  pig: ["lazy", "curious", 0.75],
  duck: ["flocking", "bold", 0.85],
  goose: ["bold", "flocking", 0.6],
  sheep: ["flocking", "shy", 0.7],
  horse: ["gentle", "curious", 0.7],
};

export const PERSONALITY_LABEL: Record<PersonalityId, string> = {
  curious: "Curious",
  naughty: "Naughty",
  shy: "Shy",
  lazy: "Lazy",
  flocking: "Flocking",
  bold: "Bold",
  gentle: "Gentle",
};

export const PERSONALITY_BLURB: Record<PersonalityId, string> = {
  curious: "Wanders over to see what the farmers are up to.",
  naughty: "Climbs anything, jiggles gate latches and has opinions.",
  shy: "Scurries away from strangers until it knows you well.",
  lazy: "Loafs in the sun at the first excuse.",
  flocking: "Never strays far from its own kind.",
  bold: "Stands its ground — nothing rattles it.",
  gentle: "A calm soul that makes friends easily.",
};

export function personalityFor(a: Pick<AnimalInstance, "id" | "species">): PersonalityId {
  const [main, alt, p] = TEMPERAMENTS[a.species] ?? ["gentle", "curious", 0.7];
  let h = 0;
  for (let i = 0; i < a.id.length; i++) h = (h * 31 + a.id.charCodeAt(i)) >>> 0;
  return hash01(h, 0x9e7) < p ? main : alt;
}

export function ensureBond(living: LivingState, a: AnimalInstance): AnimalBond {
  let b = living.herd.animals[a.id];
  if (!b) {
    b = { personality: personalityFor(a), familiarity: a.generation && a.generation > 1 ? 30 : 10, friends: {} };
    living.herd.animals[a.id] = b;
  }
  return b;
}

export function bumpFamiliarity(living: LivingState, animalId: string, amount: number): void {
  const b = living.herd.animals[animalId];
  if (b) b.familiarity = clamp(b.familiarity + amount, 0, 100);
}

function setQuirk(b: AnimalBond, text: string, nowMs: number): void {
  b.quirk = text;
  b.quirkAt = nowMs;
}

/* ------------------------------------------------------------------ */
/* Behaviour hook (called from animals.ts chooseSpeciesBehaviour)      */
/* ------------------------------------------------------------------ */

export interface HerdBehaviourIO {
  night: boolean;
  storm: boolean;
  canOccupy: (x: number, z: number) => boolean;
  go: (x: number, z: number, state: AnimalBehaviorState, timer: number) => void;
}

function sameRange(state: FarmState, a: AnimalInstance, x: number, z: number, io: HerdBehaviourIO): boolean {
  const fx = Math.floor(x);
  const fz = Math.floor(z);
  if (!io.canOccupy(fx, fz)) return false;
  if (a.enclosed && a.enclosureId !== null) return getTile(state, fx, fz)?.enclosureId === a.enclosureId;
  return true;
}

function nearestFarmer(state: FarmState, a: AnimalInstance): { x: number; z: number; d: number; name: string } | null {
  let best: { x: number; z: number; d: number; name: string } | null = null;
  for (const f of state.farmers ?? []) {
    const d = Math.hypot(f.x - a.x, f.z - a.z);
    if (!best || d < best.d) best = { x: f.x, z: f.z, d, name: f.name };
  }
  return best;
}

/**
 * Personality-driven choice. Returns true when it picked the animal's next
 * move (the caller then skips its generic species routine). Uses hashed
 * randomness so the core behaviour RNG sequence is untouched.
 */
export function chooseLivingBehaviour(state: FarmState, a: AnimalInstance, nowMs: number, io: HerdBehaviourIO): boolean {
  const l = livingOf(state);
  if (!l || a.escaped || io.storm) return false;
  const b = l.herd.animals[a.id];
  if (!b) return false;
  const seed = Math.floor(a.variantSeed * 1e6);
  const tick = Math.floor(nowMs / 250);
  const r = hash01(seed, tick, 0x51);
  const r2 = hash01(seed, tick, 0x52);
  const r3 = hash01(seed, tick, 0x53);

  // Young follow their own mother first.
  if (a.isBaby) {
    const rec = l.herd.lineage[a.id];
    const mother = rec?.motherId ? state.animals.find((o) => o.id === rec.motherId) : undefined;
    if (mother && mother.enclosureId === a.enclosureId && r < 0.75) {
      const ang = r2 * Math.PI * 2;
      const x = mother.x + Math.cos(ang) * 0.7;
      const z = mother.z + Math.sin(ang) * 0.7;
      if (sameRange(state, a, x, z, io)) {
        io.go(x, z, "wandering", 2.5 + r3 * 2);
        setQuirk(b, `Trotting after ${mother.name}`, nowMs);
        return true;
      }
    }
    return false;
  }

  const farmer = nearestFarmer(state, a);
  switch (b.personality) {
    case "shy": {
      if (farmer && farmer.d < 2.6 && b.familiarity < 60 && r < 0.85) {
        const dx = a.x - farmer.x;
        const dz = a.z - farmer.z;
        const len = Math.max(0.2, Math.hypot(dx, dz));
        const x = a.x + (dx / len) * 2;
        const z = a.z + (dz / len) * 2;
        if (sameRange(state, a, x, z, io)) {
          io.go(x, z, "wandering", 1.5 + r3);
          setQuirk(b, `Scurried away from ${farmer.name}`, nowMs);
          return true;
        }
      }
      break;
    }
    case "curious": {
      if (farmer && farmer.d < 6 && farmer.d > 1.4 && r < 0.22 + b.familiarity / 300) {
        // Walk up to the farmer — or as close as the fence allows, to watch over it.
        const dx = a.x - farmer.x;
        const dz = a.z - farmer.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        for (let k = 1.3; k < farmer.d; k += 0.5) {
          const x = farmer.x + (dx / len) * k + (r2 - 0.5) * 0.4;
          const z = farmer.z + (dz / len) * k + (r3 - 0.5) * 0.4;
          if (!sameRange(state, a, x, z, io)) continue;
          if (Math.hypot(x - a.x, z - a.z) < 0.6) break;
          io.go(x, z, "wandering", 4 + r3 * 3);
          setQuirk(b, k > 1.8 ? `Watching ${farmer.name} over the fence` : `Ambled over to watch ${farmer.name} work`, nowMs);
          return true;
        }
      }
      break;
    }
    case "lazy": {
      const hot = (state.clock.season ?? "spring") === "summer" && state.clock.timeOfDay > 0.5 && state.clock.timeOfDay < 0.7;
      if (!io.night && r < (hot ? 0.5 : 0.3)) {
        const fav = b.favoriteSpot;
        if (fav && r2 < 0.5 && sameRange(state, a, fav.x + 0.5, fav.z + 0.5, io)) io.go(fav.x + 0.5, fav.z + 0.5, "napping", 14 + r3 * 8);
        else io.go(a.x, a.z, "napping", 14 + r3 * 8);
        setQuirk(b, hot ? "Flopped down in the afternoon heat" : "Taking a well-earned loaf", nowMs);
        return true;
      }
      break;
    }
    case "flocking": {
      if (r < 0.45) {
        const mates = state.animals.filter((o) => o !== a && o.species === a.species && o.enclosureId === a.enclosureId && !o.escaped);
        if (mates.length >= 1) {
          let cx = 0;
          let cz = 0;
          for (const m of mates) {
            cx += m.x;
            cz += m.z;
          }
          cx /= mates.length;
          cz /= mates.length;
          const x = cx + (r2 - 0.5) * 1.6;
          const z = cz + (r3 - 0.5) * 1.6;
          if (sameRange(state, a, x, z, io)) {
            io.go(x, z, a.species === "duck" || a.species === "goose" ? "wandering" : "grazing", 4 + r3 * 4);
            setQuirk(b, `Keeping close to the ${mates.length === 1 ? mates[0].name : "flock"}`, nowMs);
            return true;
          }
        }
      }
      break;
    }
    case "naughty": {
      if (r < 0.1) {
        let best: { x: number; z: number; e: number } | null = null;
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            const t = getTile(state, Math.floor(a.x) + dx, Math.floor(a.z) + dz);
            if (!t || !sameRange(state, a, t.x + 0.5, t.z + 0.5, io)) continue;
            if (!best || t.elevation > best.e) best = { x: t.x + 0.5, z: t.z + 0.5, e: t.elevation };
          }
        }
        if (best) {
          io.go(best.x, best.z, "wandering", 4 + r3 * 3);
          setQuirk(b, "Climbed the highest spot to survey the kingdom", nowMs);
          return true;
        }
      } else if (r < 0.14 && b.familiarity < 50) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const s = getTile(state, Math.floor(a.x) + dx, Math.floor(a.z) + dz)?.structure;
            if (s?.type !== "gate" || s.isOpen || (s.passingOpenUntil ?? 0) > nowMs) continue;
            // A cheeky jiggle: the gate rattles but stays latched (the pen stays sealed).
            s.passingOpenUntil = nowMs + 600;
            s.passingSwingDir = r2 < 0.5 ? 1 : -1;
            setQuirk(b, "Jiggled the gate latch, the rascal", nowMs);
            if (mayNote(l, "goat-gate", 600_000, nowMs)) {
              pushLivingLog(l, "herd", `${a.name} the goat jiggled the gate latch! It held — this time.`, "info", nowMs);
            }
            io.go(a.x, a.z, "nibbling", 2 + r3);
            return true;
          }
        }
      }
      break;
    }
    default:
      break;
  }

  // Friends graze side by side.
  if (r2 < 0.18) {
    const bestId = bestFriendId(b);
    const friend = bestId ? state.animals.find((o) => o.id === bestId) : undefined;
    if (friend && friend.enclosureId === a.enclosureId && Math.hypot(friend.x - a.x, friend.z - a.z) > 1.2) {
      const x = friend.x + (r3 - 0.5) * 1.2;
      const z = friend.z + (r - 0.5) * 1.2;
      if (sameRange(state, a, x, z, io)) {
        io.go(x, z, "grazing", 6 + r3 * 4);
        setQuirk(b, `Grazing beside best friend ${friend.name}`, nowMs);
        return true;
      }
    }
  } else if (r2 < 0.3 && b.favoriteSpot) {
    const f = b.favoriteSpot;
    if (Math.hypot(f.x + 0.5 - a.x, f.z + 0.5 - a.z) > 1 && sameRange(state, a, f.x + 0.5, f.z + 0.5, io)) {
      io.go(f.x + 0.5 + (r3 - 0.5) * 0.5, f.z + 0.5 + (r - 0.5) * 0.5, b.personality === "lazy" ? "napping" : "grazing", 7 + r3 * 5);
      setQuirk(b, "Heading to a favourite spot", nowMs);
      return true;
    }
  }
  return false;
}

export function bestFriendId(b: AnimalBond): string | null {
  let best: string | null = null;
  let v = 39;
  for (const [id, aff] of Object.entries(b.friends)) {
    if (aff > v) {
      v = aff;
      best = id;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Herd step                                                           */
/* ------------------------------------------------------------------ */

function resolveParent(state: FarmState, living: LivingState, name: string, species: AnimalSpecies, childId: string): string | undefined {
  const live = state.animals.find((o) => o.id !== childId && o.name === name && o.species === species && !o.isBaby);
  if (live) return live.id;
  let best: LineageRecord | undefined;
  for (const rec of Object.values(living.herd.lineage)) {
    if (rec.id === childId || rec.name !== name || rec.species !== species) continue;
    if (!best || rec.firstSeenAt > best.firstSeenAt) best = rec;
  }
  return best?.id;
}

export function recordLineage(state: FarmState, living: LivingState, a: AnimalInstance, nowMs: number): LineageRecord {
  let rec = living.herd.lineage[a.id];
  if (!rec) {
    rec = {
      id: a.id,
      name: a.name,
      species: a.species,
      sex: a.sex,
      generation: a.generation ?? 1,
      parents: a.parents,
      firstSeenAt: nowMs,
    };
    if (a.parents) {
      const [m, f] = a.parents;
      rec.motherId = resolveParent(state, living, m, a.species, a.id);
      rec.fatherId = resolveParent(state, living, f, a.species, a.id);
    }
    living.herd.lineage[a.id] = rec;
  } else {
    rec.name = a.name;
    rec.generation = a.generation ?? rec.generation;
    if (rec.departedAt) delete rec.departedAt;
  }
  return rec;
}

function pruneLineage(living: LivingState): void {
  const recs = Object.values(living.herd.lineage);
  if (recs.length <= MAX_LINEAGE) return;
  const departed = recs.filter((r) => r.departedAt).sort((x, y) => (x.departedAt ?? 0) - (y.departedAt ?? 0));
  for (const r of departed.slice(0, recs.length - MAX_LINEAGE)) delete living.herd.lineage[r.id];
}

export function stepHerd(state: FarmState, living: LivingState, step: number, nowMs: number): void {
  const herd = living.herd;
  const alive = new Set<string>();
  for (const a of state.animals) {
    alive.add(a.id);
    ensureBond(living, a);
    recordLineage(state, living, a, nowMs);
  }
  for (const id of Object.keys(herd.animals)) if (!alive.has(id)) delete herd.animals[id];
  for (const rec of Object.values(herd.lineage)) if (!alive.has(rec.id) && !rec.departedAt) rec.departedAt = nowMs;
  pruneLineage(living);

  const animals = state.animals;
  // Familiarity slowly fades without care (about 1 point per in-game day).
  for (const a of animals) {
    const b = herd.animals[a.id];
    b.familiarity = clamp(b.familiarity - step / 720, 0, 100);
    for (const fid of Object.keys(b.friends)) if (!alive.has(fid)) delete b.friends[fid];
  }

  // Friendships grow between animals that spend time together.
  for (let i = 0; i < animals.length; i++) {
    const a = animals[i];
    const ba = herd.animals[a.id];
    for (let j = i + 1; j < animals.length; j++) {
      const o = animals[j];
      const together = (a.enclosureId !== null && a.enclosureId === o.enclosureId) || (a.escaped && o.escaped);
      const bo = herd.animals[o.id];
      const near = together && Math.hypot(a.x - o.x, a.z - o.z) < 1.8;
      const prev = ba.friends[o.id] ?? 0;
      let next = prev;
      if (near) {
        const warmth = (ba.personality === "gentle" || bo.personality === "gentle" ? 1.3 : 1) * (a.species === o.species ? 1.2 : 1);
        next = prev + step * 0.06 * warmth;
      } else if (prev > 0) next = prev - step * 0.003;
      next = clamp(next, 0, 100);
      if (next <= 0.01) {
        delete ba.friends[o.id];
        delete bo.friends[a.id];
        continue;
      }
      if (next === prev && prev === 0) continue;
      ba.friends[o.id] = next;
      bo.friends[a.id] = next;
      if (prev < 60 && next >= 60) {
        living.stats.friendshipsFormed++;
        const text = `${a.name} and ${o.name} have become best friends.`;
        pushLivingLog(living, "herd", text, "success", nowMs);
        if (mayNote(living, "best-friends", 900_000, nowMs)) pushFarmEvent(state, text, "success", nowMs, "living-friends");
      }
    }
  }
  // Keep each animal's four closest friendships.
  for (const a of animals) {
    const b = herd.animals[a.id];
    const entries = Object.entries(b.friends);
    if (entries.length > 4) {
      entries.sort((x, y) => y[1] - x[1]);
      b.friends = Object.fromEntries(entries.slice(0, 4));
    }
  }

  // Near a friend? At a favourite spot? Learn favourite spots from contentment.
  for (const a of animals) {
    const b = herd.animals[a.id];
    b.nearFriend = Object.entries(b.friends).some(([fid, aff]) => {
      if (aff < 40) return false;
      const o = animals.find((x) => x.id === fid);
      return !!o && Math.hypot(o.x - a.x, o.z - a.z) < 2.2;
    });
    if (b.favoriteSpot) b.favoriteSpot.score *= Math.exp(-step / 1440);
    const content = a.happiness >= 65 && (a.state === "grazing" || a.state === "napping" || a.state === "splashing" || a.state === "rooting");
    if (content && !a.escaped) {
      const t = getTile(state, Math.floor(a.x), Math.floor(a.z));
      if (t) {
        let comfort = 0.5 + a.happiness / 200 + t.wildflower * 0.3;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const n = getTile(state, t.x + dx, t.z + dz);
            if (n?.structure?.type === "wild_tree" && !n.structure.treeDead) comfort += 0.08;
            if ((a.species === "duck" || a.species === "goose") && n?.ground === "water") comfort += 0.1;
          }
        }
        if (a.species === "pig" && (t.flooded || t.moisture > 0.7)) comfort += 0.3;
        if (!b.favoriteSpot || comfort > b.favoriteSpot.score) {
          const moved = !b.favoriteSpot || b.favoriteSpot.x !== t.x || b.favoriteSpot.z !== t.z;
          b.favoriteSpot = { x: t.x, z: t.z, score: comfort };
          if (moved && comfort > 1.25 && mayNote(living, `fav-${a.id}`, 1_800_000, nowMs)) {
            pushLivingLog(living, "herd", `${a.name} has a new favourite spot at (${t.x}, ${t.z}).`, "info", nowMs);
          }
        }
      }
    }
    b.atFavorite = !!b.favoriteSpot && Math.hypot(b.favoriteSpot.x + 0.5 - a.x, b.favoriteSpot.z + 0.5 - a.z) < 1.2;
  }

  // Loyal dogs bond with the farmer they trot beside.
  const comps = state.companions ?? [];
  const compIds = new Set(comps.map((c) => c.id));
  for (const id of Object.keys(herd.companions)) if (!compIds.has(id)) delete herd.companions[id];
  for (const c of comps) {
    if (c.species !== "dog") continue;
    const bond = (herd.companions[c.id] ??= { loyalty: 0 });
    bond.loyalty = clamp(bond.loyalty - step / 1440, 0, 100);
    if (c.state !== "following_farmer") continue;
    let near: { id: string; name: string; d: number } | null = null;
    for (const f of state.farmers ?? []) {
      const d = Math.hypot(f.x - c.x, f.z - c.z);
      if (d < 2.5 && (!near || d < near.d)) near = { id: f.id, name: f.name, d };
    }
    if (!near) continue;
    if (!bond.farmerId || bond.loyalty < 20) bond.farmerId = near.id;
    if (bond.farmerId === near.id) {
      const before = bond.loyalty;
      bond.loyalty = clamp(bond.loyalty + step * 0.03, 0, 100);
      if (before < 60 && bond.loyalty >= 60) pushLivingLog(living, "herd", `${c.name} is now ${near.name}'s loyal shadow.`, "success", nowMs);
    }
  }
}

/** Pet / feed bonuses for a companion. */
export function bondCompanion(state: FarmState, living: LivingState, companionId: string, amount: number): void {
  const c = (state.companions ?? []).find((x) => x.id === companionId);
  if (!c || c.species !== "dog") return;
  const bond = (living.herd.companions[c.id] ??= { loyalty: 0 });
  const lead = state.farmers?.[0];
  if (!bond.farmerId && lead) bond.farmerId = lead.id;
  bond.loyalty = clamp(bond.loyalty + amount, 0, 100);
}

/** A sold / lost animal leaves friends missing it. */
export function mournAnimal(state: FarmState, living: LivingState, animalId: string, name: string, nowMs: number): void {
  let mourners = 0;
  for (const a of state.animals) {
    const b = living.herd.animals[a.id];
    const aff = b?.friends[animalId] ?? 0;
    if (aff >= 40) {
      a.happiness = clamp(a.happiness - (aff >= 60 ? 12 : 6), 0, 100);
      mourners++;
      if (b) setQuirk(b, `Missing ${name}`, nowMs);
    }
    if (b) delete b.friends[animalId];
  }
  if (mourners > 0) pushLivingLog(living, "herd", `${mourners === 1 ? "A friend misses" : `${mourners} friends miss`} ${name}.`, "info", nowMs);
}

/* ------------------------------------------------------------------ */
/* Family tree                                                         */
/* ------------------------------------------------------------------ */

export interface FamilyNode {
  id: string;
  name: string;
  species: AnimalSpecies;
  generation: number;
  alive: boolean;
}

export interface FamilyTree {
  self: FamilyNode | null;
  mother: FamilyNode | null;
  father: FamilyNode | null;
  grandparents: FamilyNode[];
  siblings: FamilyNode[];
  children: FamilyNode[];
  grandchildren: FamilyNode[];
}

export function familyTree(state: FarmState, living: LivingState | undefined, animalId: string): FamilyTree {
  const empty: FamilyTree = { self: null, mother: null, father: null, grandparents: [], siblings: [], children: [], grandchildren: [] };
  if (!living) return empty;
  const lin = living.herd.lineage;
  const alive = new Set(state.animals.map((a) => a.id));
  const node = (id: string | undefined): FamilyNode | null => {
    const r = id ? lin[id] : undefined;
    return r ? { id: r.id, name: r.name, species: r.species, generation: r.generation, alive: alive.has(r.id) } : null;
  };
  const self = lin[animalId];
  if (!self) return empty;
  const kids = (pid: string) => Object.values(lin).filter((r) => r.motherId === pid || r.fatherId === pid);
  const mother = node(self.motherId);
  const father = node(self.fatherId);
  const grandparents = [self.motherId, self.fatherId]
    .flatMap((pid) => (pid && lin[pid] ? [lin[pid].motherId, lin[pid].fatherId] : []))
    .map(node)
    .filter((n): n is FamilyNode => !!n);
  const siblings = Object.values(lin)
    .filter((r) => r.id !== self.id && ((self.motherId && r.motherId === self.motherId) || (self.fatherId && r.fatherId === self.fatherId)))
    .map((r) => node(r.id))
    .filter((n): n is FamilyNode => !!n);
  const childRecs = kids(self.id);
  return {
    self: node(self.id),
    mother,
    father,
    grandparents,
    siblings,
    children: childRecs.map((r) => node(r.id)).filter((n): n is FamilyNode => !!n),
    grandchildren: childRecs.flatMap((c) => kids(c.id)).map((r) => node(r.id)).filter((n): n is FamilyNode => !!n),
  };
}

/** Stable small hash used by UI to colour a family. */
export function familyHue(living: LivingState | undefined, animalId: string): number {
  let id = animalId;
  for (let i = 0; i < 8 && living; i++) {
    const m = living.herd.lineage[id]?.motherId;
    if (!m) break;
    id = m;
  }
  return hash32(...[...id].map((c) => c.charCodeAt(0))) % 360;
}
