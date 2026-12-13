# Sensory polish wave — graphics + music (three providers)

Style B hand-inked cozy stays (`docs/GRAPHIC_STYLE_GUIDE.md`). No purple neon, no Inter dashboard restyle, no new npm deps. Prefer procedural Web Audio (already in `FarmSoundscape`) over new binary assets unless a tiny free Mixkit-style clip is already the pattern under `public/sfx/`.

## Goals

1. **Richer meadow music bed** — day/night/weather ambients feel more alive (birds, breeze, rain, soft night crickets) without getting loud or gamey.
2. **Juicier action SFX** — till / plant / water / harvest / coin / spray / fence / gate / thrills read clearly and pleasantly.
3. **Emotion & crowding tells** — packed/unhappy animals show a gentle visual + optional soft audio cue (ONI space-stress follow-through, still cozy).
4. **Clearer looks** — selection/hover, night warmth, water sparkle, ripe/pest density remain Style B ink + parchment.

## Non-goals

- No Stripe/auth/cloud rewrite; merchant stays retired.
- Do not edit siblings’ owned files.
- Do not invent new major systems or shared type freezes — prefer tuning existing soundscape / atlas / HUD.
- Keep `npx tsc --noEmit` green; Claude keeps `npm run test:sim` green if sim hooks change (prefer no sim behavior change unless needed for a sound trigger).

## File ownership (hard)

| Provider | Owns |
| --- | --- |
| **Claude** | `src/audio/soundscape.ts`, `src/components/FarmGame.tsx` (**audio call-sites only** — unlock/mute/ambient/herd/effect wiring; do not restyle HUD or rewrite game loop), optional tiny `src/sim/engine.ts` / `src/lib/types.ts` only if a new `ActionResult.sound` name is required (prefer reusing existing sound names). Tests only if a sim hook truly changes. |
| **Codex** | `src/renderer/FarmScene.ts`, `src/renderer/styleBAtlas.ts`, `src/renderer/styleBPreviews.ts` |
| **Grok** | `src/components/hud/TopBar.tsx`, `src/components/hud/Hotbar.tsx`, `src/components/hud/InspectorPanel.tsx`, `src/components/hud/FarmHUD.tsx`, `src/components/hud/JournalModal.tsx`, `src/components/hud/ShopModal.tsx`, `src/app/globals.css` |

## Suggested levers (ship the highest-impact few)

### Claude — music & SFX
- Enrich ambient bed: clearer day birds vs night crickets; rain/storm layers; soft wind swell; keep master gain cozy.
- Polish action SFX (harvest arpeggio, water drips, coin chime, spray hiss) so they don’t clip or feel synthetic-harsh.
- Soft herd mood: when many animals are unhappy/miserable or pens are packed, slightly sadder/quieter pasture chatter (or a rare soft “unease” motif) — never alarm-siren.
- Optional: short celebrate motif when a birth / payday-recover / thrill-cleared toast fires (hook from existing `playEffect("event"|"coin")` paths).
- Respect mute + reduced motion; no autoplay before unlock.

### Codex — graphics
- Animal emotion tells: tiny ink faces / posture / breath (blissful bounce vs slumped miserable) without emoji stickers.
- Crowded pen: subtle dust/restless shuffle or tighter bob when density is high; keep readable at farm zoom.
- Night lantern / workshop window warmth; pond sparkle; selection + hover rings that stay hand-inked.
- Optional atlas puff for harvest / water / spray if cheap.

### Grok — HUD sensory chrome
- Toast kickers already exist — add calm motion (fade/slide) and optional soft CSS pulse for Care / Crowded / Thrill (respect `prefers-reduced-motion`).
- Emotion pills already on inspector/hotbar — make Blissful→Miserable hierarchy clearer with Style B tones (not neon).
- Mute control: clearer “music bed on/off” affordance if cheap.
- No new dashboard clutter; merchant stays gone.

## Done when

- Each provider: `npx tsc --noEmit` clean on their changes.
- Claude: `npm run test:sim` still passes if any sim path touched; otherwise note “audio-only, tests untouched”.
- Nothing committed unless the orchestrator commits later.
- Short handback: what shipped + sibling notes.
