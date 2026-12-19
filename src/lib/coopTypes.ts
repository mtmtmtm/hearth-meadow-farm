import type {
  AnimalInstance,
  AnimalSpecies,
  AnimalTraitId,
  CropId,
  HarvestItemId,
  MachineryId,
} from "./types";

export const RENTABLE_MACHINES: MachineryId[] = [
  "tractor", "windmill", "sprinkler", "water_pump", "preserves_kitchen", "creamery", "smokehouse", "beehive",
];

/* ------------------------------------------------------------------ */
/* Authenticated Actor (Server-side only — never leaked publicly)      */
/* ------------------------------------------------------------------ */

export interface CoopActor {
  /** Verified NextAuth Google subject id (private, never exposed in public DTOs) */
  userId: string;
  /** Deterministic public farm id (`g-...`) derived from userId */
  farmId: string;
  /** Safe public display name (never email) */
  displayName: string;
  herd?: Pick<AnimalInstance, "species" | "isBaby" | "generation" | "traits" | "name" | "escaped">[];
}

/* ------------------------------------------------------------------ */
/* Local Farm Sync Receipt returned by server on atomic state changes  */
/* ------------------------------------------------------------------ */

export interface CoopFarmReceipt {
  board?: string;
  opId: string;
  label: string;
  coinsDelta?: number;
  harvestBeds?: number;
  reputationDelta?: number;
  harvestDelta?: Array<{ itemId: HarvestItemId; qty: number }>;
  seedDelta?: Array<{ cropId: CropId; qty: number }>;
  grantAnimal?: { species: AnimalSpecies; name?: string; traits?: AnimalTraitId[]; generation?: number };
  grantRental?: { id: string; machineryId: MachineryId; ownerName: string; durationMs: number; expiresAt?: number };
}

/* ------------------------------------------------------------------ */
/* Public Sanitized DTOs (safe to return from /api/coop/*)             */
/* ------------------------------------------------------------------ */

export interface PublicMarketListing {
  id: string;
  sellerFarmId: string;
  sellerName: string;
  itemId: HarvestItemId;
  qty: number;
  totalPrice: number;
  unitPrice: number;
  note: string;
  status: "open" | "sold" | "cancelled";
  createdAt: number;
  soldAt?: number;
  buyerFarmId?: string;
  buyerName?: string;
  isMine: boolean;
  canClaimPayout: boolean;
  canClaimPurchase: boolean;
}

export interface PublicPostcardGift {
  id: string;
  fromFarmId: string;
  fromName: string;
  toFarmId: string;
  toName: string;
  message: string;
  giftHarvest?: { itemId: HarvestItemId; qty: number };
  giftSeed?: { cropId: CropId; qty: number };
  createdAt: number;
  claimedAt?: number;
  canClaim: boolean;
}

export interface PublicHarvestHelpVoucher {
  id: string;
  helperFarmId: string;
  helperName: string;
  targetFarmId: string;
  bedsHelped: number;
  bonusCoins: number;
  note: string;
  createdAt: number;
  claimedAt?: number;
  canClaim: boolean;
}

export type CoopTradeAsset =
  | { kind: "seed"; cropId: CropId; qty: number }
  | { kind: "breeding_animal"; species: AnimalSpecies; animalName: string; traits: AnimalTraitId[]; generation: number };

export interface PublicCoopTrade {
  id: string;
  proposerFarmId: string;
  proposerName: string;
  targetFarmId?: string;
  offer: CoopTradeAsset;
  want: CoopTradeAsset;
  status: "open" | "accepted" | "cancelled";
  acceptedByFarmId?: string;
  acceptedByName?: string;
  createdAt: number;
  isMine: boolean;
  canAccept: boolean;
  canClaim: boolean;
}

export interface PublicMachineRental {
  id: string;
  ownerFarmId: string;
  ownerName: string;
  machineryId: MachineryId;
  feeCoins: number;
  durationHours: number;
  status: "open" | "rented" | "cancelled";
  renterFarmId?: string;
  renterName?: string;
  rentedAt?: number;
  expiresAt?: number;
  isMine: boolean;
  canRent: boolean;
  canClaimPayout: boolean;
}

export interface PublicSupplyAgreement {
  id: string;
  supplierFarmId: string;
  supplierName: string;
  buyerFarmId: string;
  buyerName: string;
  itemId: HarvestItemId;
  qtyPerCycle: number;
  pricePerCycle: number;
  cyclesTotal: number;
  cyclesDelivered: number;
  pendingBuyerClaims: number;
  pendingSupplierCoins: number;
  status: "proposed" | "active" | "completed" | "cancelled";
  createdAt: number;
  role: "supplier" | "buyer" | "viewer";
}

export interface PublicCoopProject {
  id: string;
  title: string;
  description: string;
  targetCoins: number;
  currentCoins: number;
  targetMaterials: number;
  currentMaterials: number;
  acceptedItems: HarvestItemId[];
  contributorCount: number;
  myContribution: number;
  completed: boolean;
  rewardCoins: number;
  rewardReputation: number;
  canClaimReward: boolean;
  rewardClaimed: boolean;
}

export interface PublicExhibitionEntry {
  id: string;
  farmId: string;
  farmerName: string;
  entryKind: "harvest" | "animal";
  itemId?: HarvestItemId;
  animalSpecies?: AnimalSpecies;
  entryLabel: string;
  score: number;
  submittedAt: number;
  isMine: boolean;
}

export interface PublicWeeklyExhibition {
  weekKey: string;
  themeTitle: string;
  themeDescription: string;
  featuredItems: HarvestItemId[];
  featuredSpecies: AnimalSpecies[];
  entries: PublicExhibitionEntry[];
  myEntry: PublicExhibitionEntry | null;
  myRank: number | null;
  canClaimReward: boolean;
  rewardClaimed: boolean;
  estimatedRewardCoins: number;
}

export interface CoopOverviewPayload {
  /** Only receipts belonging to the authenticated player. */
  pendingReceipts?: CoopFarmReceipt[];
  signedIn: boolean;
  myFarmId: string | null;
  myDisplayName: string | null;
  marketListings: PublicMarketListing[];
  inboxGifts: PublicPostcardGift[];
  sentGifts: PublicPostcardGift[];
  harvestHelpVouchers: PublicHarvestHelpVoucher[];
  trades: PublicCoopTrade[];
  rentals: PublicMachineRental[];
  agreements: PublicSupplyAgreement[];
  projects: PublicCoopProject[];
  exhibition: PublicWeeklyExhibition;
  pendingPayoutCount: number;
}
