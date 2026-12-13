# Living world wave (three providers)

Orchestrator froze contracts in `src/lib/types.ts` + `src/lib/catalog.ts` (+ merchant period in `progression.ts`). Do **not** rewrite those freezes without aligning siblings.

## Goals (user)

1. Dog **jumps** fence visually — do not phase through rails.
2. Animals have **male/female**; male cows/goats cannot milk; births need a female.
3. Thrilling **pest / fox / crow events** from time to time (catalog entries exist).
4. Hired **employees paid periodically** (`FARMER_PAY_PERIOD_MS`, `farmerWageCoins`).
5. Merchant/shopper **walks in from map edge** and out; visits more often (`MERCHANT_PERIOD_MS` already shortened).
6. **Trees**: winter leafless; wild trees age (`treeAge`) and can die (`treeDead`).
7. **Grass** lush spring/summer, thinner autumn, bare/snow winter — livelier ground.
8. **Ditches** diggable on planted soil fields; still feed brass sprinklers.

## File ownership (hard)

| Provider | Owns |
| --- | --- |
| **Claude** | `src/sim/animals.ts`, `src/sim/companions.ts`, `src/sim/events.ts`, `src/sim/crops.ts`, `src/sim/engine.ts`, `src/sim/progression.ts` (merchant spawn phases only beyond frozen period), `src/sim/__tests__/verify.ts` |
| **Codex** | `src/renderer/FarmScene.ts`, `src/renderer/styleBAtlas.ts`, `src/renderer/styleBPreviews.ts` |
| **Grok** | `src/components/hud/InspectorPanel.tsx`, `src/components/hud/ShopModal.tsx`, `src/components/hud/JournalModal.tsx`, `src/components/hud/TopBar.tsx`, `src/components/hud/Hotbar.tsx`, `src/components/FarmGame.tsx` (only if wiring needed) |

## Contract notes

- `AnimalInstance.sex: AnimalSex` required; upgrade path must default old saves (`variantSeed` odd → male else female, or 50/50).
- Milk products: only `female` + `MILK_SPECIES` (cow, goat). Eggs/wool/truffles: either sex unless you have a clear reason.
- New events: `pest_raid`, `fox_scare`, `crow_flock` — wire spawn + effects in sim; TopBar peeks in Grok.
- Merchant: set `enterX/enterZ`, `exitX/exitZ`, `phase` on spawn/depart; renderer lerps; no pop-in/out.
- Dog: companions may still cross fence tiles, but expose a hop cue (`hopUntil` / `companionHopHeight`) Codex can animate.
- `dig_ditch`: allow soil **with crop**; keep crop; do not require harvest first.
- Style B palette only. `npx tsc --noEmit` + relevant `npm run test:sim` checks before finish.