# Hearth Meadow — Organic Isometric Farm Simulation

A cozy browser-based **always-hands-off** planning farm simulation built collaboratively by four providers (**Codex**, **Claude**, **Grok Build**, and **Antigravity**) in **Style B — Hand-Inked Cozy Indie** (2D illustrated billboard art living inside a sculpted 3D isometric Three.js world), deployed live on **Vercel**.

## Highlights

- **Basket lines**. Open **Map lenses → Logistics** to see warehouse reach, place a workshop and inspect bottlenecks. Choose **Basket line** at a Preserves Kitchen, Stone Creamery or Alder Smokehouse to automate both trips. Existing workshops keep using farmhands by default.
- **Pen health**. Select the pen status in the top bar or choose **Map lenses → Pen Health**. See how many animals each pasture supports, how much room to add and which animal needs help first. The animal inspector can transfer a crowded resident to an open spot in another pen.

- **Always Hands-Off Planning & Blueprints**: Plan fields, seeds, pond fish, fences, gates, machinery, and demolitions by clicking or dragging—your farmers walk over via A* pathfinding to finish the build, then organically tend the rest of the farm on their own. Right-click (or `Esc`) to deselect; right-drag or WASD/Arrows to pan; scroll to zoom.
- **Hire a Multi-Farmer Crew**: Hire up to 6 distinct farmhands (Rowan, Clara, Milo, Juniper, Pip, Bram) with individual scarf colors who cooperate without duplicating chores.
- **Farm Warehouses & Physical Logistics**: Farmers physically haul harvested crops, netted fish, milk/wool/eggs, and milled Artisan Flour to the nearest **Farm Warehouse**, and fetch **Animal & Fish Feed** sacks from the Warehouse to refill Hay Troughs, feed hungry animals, and feed pond fish.
- **Every Machine Functional & Farmer-Operated**:
  - **Brass Sprinkler** (farmers prime pressure for boosted 7×7 watering mist)
  - **Hay & Water Trough** (farmers haul feed from the Warehouse to keep it stocked)
  - **Timber Windmill** (farmers haul Wheat from the Warehouse to grind prized Artisan Flour & boost nearby growth)
  - **Vintage Tractor** (farmers board it to till & harvest 3-tile swaths)
  - **Straw Scarecrow / Ladybug Habitat / Barn Owl Perch** (farmers tend them to widen pest protection)
  - **Post Lantern** (farmers trim and light it at dusk for extra warm glow)
- **Pond Fish Farming**: Stock **Golden Carp**, **Brook Trout**, and **Sunburst Koi** fry in ponds; fish swim, grow (including offline), benefit from warehouse feed, and are netted and carried to the Warehouse when mature.
- **Living Animal Pens & Baby Animals**: Raise Cows, Sheep, Chickens, and Ducks. Enclose them in complete fence loops (gaps, open gates, or storm-loosened posts let animals escape until herded home). Happy mature pairs inside closed pens naturally give birth to growing calves, lambs, chicks, and ducklings!
- **Continuous Offline Growth & Neighbor Visits**: Close the browser and return later to a **Welcome Back** report covering ripened crops, grown fish, newborn animals, rain, and windmill earnings. Visit 4 curated neighbor farms or share your own farm link.

## Planning a production line

1. Place a workshop on a teal square within 10 tiles of a warehouse. The first tile of the footprint determines range. Gold squares also get double basket speed from a windmill within 6 tiles.
2. Select the completed workshop and switch **Crew** to **Basket line**. The nearest warehouse sends one ingredient. Two goods come back after processing. Faster wind and shorter routes cut trip times. Baskets moving at the same warehouse share its winch.
3. For example, set a creamery to **Fresh Milk**, keep **1** per input and limit output to **4**. With three milk in stock it will make four cheeses and leave one milk. Selling cheese frees space for another whole batch. Limits count goods in storage, in production and on the way home across the farm.
4. The reserve only governs this line's withdrawals. Other workshops, sales and meals can still use those goods. Changing a rule affects future loads. Switching back to crew refunds a dispatched ingredient or leaves finished goods for pickup. A line with no warehouse in range waits for a new connection.

Basket trips and workshop processing continue during offline catch-up using stored ingredients. Farmers still need to bring fresh harvests to storage during live play. The welcome-back report counts goods delivered by basket.

## Run Locally & Verify

```bash
npm install
npm run typecheck
npm run test:sim
npm run build
npm run dev
```
