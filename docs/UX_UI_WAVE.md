# UX / UI polish wave (three providers)

Hand-inked cozy Style B stays. Do **not** restyle into purple gradients, flat dashboards, Inter/Roboto, or dark-mode neon. Keep CSS variables in `src/app/globals.css` and ink-panel / ink-btn language.

## Goals

1. Clearer hierarchy — one primary action per chrome region; fewer competing chips.
2. Mobile-first comfort — 42px+ touch targets, safer safe-area padding, sheets that don’t trap scroll.
3. Calmer feedback — toasts/notices don’t stack over critical controls; visiting / coffee / carry states stay readable.
4. Discoverability — tool labels, empty states, and disabled reasons are plain English.
5. Motion with purpose — 2–3 existing animation utilities only (`animate-pop-in`, `animate-sheet-in`); respect `prefers-reduced-motion`.

## Non-goals

- No sim/engine/renderer atlas changes.
- No new payment/auth flows.
- No new dependencies.
- Do not rewrite unrelated components outside your owned files.

## File ownership (hard)

| Provider | Owns exclusively |
| --- | --- |
| Claude | `src/components/hud/TopBar.tsx`, `src/components/hud/WelcomeBackModal.tsx`, `src/components/hud/FootprintStamp.tsx` |
| Codex | `src/components/hud/ShopModal.tsx`, `src/components/hud/NeighborsModal.tsx`, `src/components/hud/JournalModal.tsx` |
| Grok | `src/components/hud/Hotbar.tsx`, `src/components/hud/InspectorPanel.tsx`, `src/components/hud/FarmHUD.tsx`, `src/app/globals.css`, `src/components/hud/useDeviceLayout.ts` |

## Done when

- `npx tsc --noEmit` passes.
- Visual language still matches Style B parchment / ink / wheat / forest.
- Touch + desktop both usable; no horizontal overflow on ~375px width chrome.