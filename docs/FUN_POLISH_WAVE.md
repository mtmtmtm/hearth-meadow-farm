# Fun / challenge / looks polish wave (three providers)

Style B hand-inked cozy stays (`docs/GRAPHIC_STYLE_GUIDE.md`). No purple neon, no Inter dashboard restyle, no new npm deps.

## Goals

1. **More engaging** — clearer “what’s next” moments; juicier feedback when thrills, paydays, births, and trades land.
2. **More challenging** — thriving farms face sharper pests/fox/crows, tighter wage/cash pressure, and seasonal stress that rewards planning (still fair, never soft-lock).
3. **More interesting** — small emergent beats (crew chatter, event ripple copy, pond/field goals) so a session feels alive.
4. **Better looking** — denser seasonal ground tells, clearer selection/hover, night/building warmth, water sparkle; still Style B ink + parchment.

## Non-goals

- No Stripe/auth/cloud rewrite.
- Do not edit siblings’ owned files.
- Do not invent new major systems that need shared `types.ts` freezes without asking the orchestrator first (prefer tuning existing events/economy/renderer/HUD).
- Keep `npx tsc --noEmit` green; Claude must keep `npm run test:sim` green (update tests if behavior changes intentionally).

## File ownership (hard)

| Provider | Owns |
| --- | --- |
| **Claude** | `src/sim/events.ts`, `src/sim/progression.ts`, `src/sim/animals.ts`, `src/sim/crops.ts`, `src/sim/engine.ts` (only if a sim hook needs a tiny call-site), `src/sim/__tests__/verify.ts`, `src/controls/playerController.ts` (only if crew priorities must shift for the new challenge beats) |
| **Codex** | `src/renderer/FarmScene.ts`, `src/renderer/styleBAtlas.ts`, `src/renderer/styleBPreviews.ts` |
| **Grok** | `src/components/hud/TopBar.tsx`, `src/components/hud/Hotbar.tsx`, `src/components/hud/InspectorPanel.tsx`, `src/components/hud/FarmHUD.tsx`, `src/components/hud/JournalModal.tsx`, `src/components/hud/ShopModal.tsx`, `src/app/globals.css` |

Orchestrator owns `src/lib/types.ts` / `src/lib/catalog.ts` if a shared contract is truly required — prefer not.

## Suggested levers (pick the highest-impact few; ship, don’t boil the ocean)

### Claude — challenge & aliveness
- Thrill events (`pest_raid` / `fox_scare` / `crow_flock`): slightly more likely when the farm is rich (many beds / big herd), with clear farm events + tests.
- Cash tension: hired hands feel more costly when mood is low or during busy seasons (tune wages / missed-pay messaging, don’t break Rowan).
- Neglect: animals/crops/ponds that sit ignored get sharper short-term downs that recover with care.
- Crew: one smarter priority nudge so farmers address thrills / weeds / assigned ponds before idle strolls.

### Codex — looks
- Seasonal grass/flower density & winter snow flecks already exist — push legibility at farm zoom (shadows, selection marker, hover).
- Night lantern / workshop window warmth; pond ripples or sparkles without neon.
- Merchant cart + villager edge fade already exist — polish bob/facing so motion reads handmade, not floaty.
- Optional tiny atlas polish for one high-traffic tell (ripe crop sparkle, weed-cleared puff) if cheap.

### Grok — engagement chrome
- Surface “next beat” hints (payday due, merchant arriving/leaving, ripe net, thrill active) without dashboard clutter.
- Inspector / journal / shop empty states that invite a specific fun action.
- Toast/pill copy that celebrates thrills and recoveries; respect reduced motion + mobile touch targets from the UX wave.

## Done when

- Each provider: `npx tsc --noEmit` clean on their changes.
- Claude: `npm run test:sim` passes (all checks).
- Nothing committed unless the orchestrator commits later.
- Short handback: what shipped + any sibling notes.
