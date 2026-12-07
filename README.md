# Hearth Meadow — Organic Isometric Farm Simulation

A cozy browser-based farm simulation built collaboratively by four providers (**Codex**, **Claude**, **Grok Build**, and **Antigravity**) in **Style B — Hand-Inked Cozy Indie** (2D illustrated billboard art living inside a sculpted 3D isometric Three.js world), ready to deploy on **Vercel**.

## Highlights

- **Dual Playable Controls**: Walk directly with **WASD / Arrow keys** (`Space` / `E` to interact), or **click / drag with the mouse** and watch your farmer pathfind organically and auto-work queued tasks.
- **Living Crops & Orchards**: Till organic feathered soil beds, grow 10 vegetables, grains, and regrowing fruit trees (Turnips, Carrots, Wheat, Cabbage, Sunflowers, Tomatoes, Strawberries, Pumpkins, Apple & Peach Trees), harvest, and sell at the dynamic market.
- **Animal Farm & Closed-Fence Enclosures**: Raise Cows, Sheep, Chickens, and Ducks. Build wooden fences and gates—if a pen isn't a complete closed loop (or a storm loosens a post / a gate is left open), animals organically spot the gap, wander out, and nibble crops until you herd them back with the bell and seal the pen.
- **Machinery, Organic Pest Control & Farm Expansion**: Buy Brass Sprinklers, Hay & Water Troughs, Scarecrows, Ladybug Habitats, Barn Owl Perches, Timber Windmills, Post Lanterns, and a rideable Vintage Tractor. Unlock 4 neighboring biomes (*Duck Creek Meadow*, *Sunny Orchard Slope*, *Golden River Valley*, *Whispering Pines Pasture*).
- **Continuous Offline Growth**: Close the browser and come back later—crops ripen, rain waters fields, sprinklers mist soil, animals produce milk/wool/eggs, and a **Welcome Back** summary greets you on return.
- **Dynamic Weather & Day/Night Cycle**: Smooth sunrise, sunlit meadow, golden hour, lantern-lit starry nights with fireflies, gentle rain with duck puddles, and thunderstorms.
- **Visit Other Players' Farms**: Stroll through 4 curated neighbor farms or publish a shareable farm URL to invite friends (supports Vercel KV / Upstash Redis via `KV_REST_API_URL` + `KV_REST_API_TOKEN`, with zero-config fallback).

## Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Verify & Deploy to Vercel

```bash
npm run typecheck
npm run test:sim
npm run build
```

Deploy directly with `vercel` or connect the repository in Vercel (Next.js App Router auto-detected). Optionally add `KV_REST_API_URL` and `KV_REST_API_TOKEN` for persistent cross-instance community farm sharing.
