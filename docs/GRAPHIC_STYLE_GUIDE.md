# Style B — Hand-Inked Cozy Indie

This art bible governs Hearth Meadow’s farm graphics. Match the outlines, surfaces, scale, and lighting of the Farmhouse, Warehouse, Animal House, and Fishing Booth in `src/renderer/styleBAtlas.ts`. Use `style-prototype/STYLE_NOTES.md` for the original direction and this guide for production assets.

## Camera and sprite grounding

- Use the orthographic isometric camera looking toward the farm from `(+1, +1.05, +1)`. Keep vertical posts upright and show the roof, sunlit front-left facade, and shaded right gable or return. Follow the two projected ground axes when drawing siding, doors, decks, and foundations. Keep parallel edges aligned as they recede.
- Draw in logical pixels with `x = 0` at the horizontal center and `y = 0` at the ground anchor. In the atlas, `sprite` translates that origin to `(width / 2, height - bottom)`. It stores `pivotY = bottom / height` for scene placement. Set the anchor between load-bearing feet, pilings, or foundation corners and reserve transparent padding for overhangs and foreground details. Keep the same anchor across animation and light layers.
- Render new base art on a transparent canvas at the atlas default of 3× density. Dimensions in the specs and the atlas are logical. The existing farmer work cache samples at 2× to limit memory use. Use the atlas’s sRGB textures and mipmaps to preserve ink edges and grain as the camera zooms.

## Palette

Use the exact `STYLE_B` tokens below. Choose material highlights and shade variants from the same hue families with restrained saturation. Make the front facade lighter and slightly warmer than the right return. Keep strong wheat-to-forest contrasts for silhouettes and small focal accents.

| Material | Tokens |
| --- | --- |
| Ink and paper | `ink` `#49332B` warm charcoal · `cast` `#51362B` warm cast brown · `paper` `#FFE6B4` parchment · `cream` `#FFEBBC` parchment cream |
| Cedar and accents | `wood` `#AB7348` weathered cedar · `woodLight` `#D39B61` sunlit cedar · `woodDark` `#704A35` shaded cedar · `red` `#B84B3D` terracotta · `brightRed` `#E9704D` sunlit terracotta · `wheat` `#E6A83A` golden wheat |
| Stone and earth | `stone` `#D3A66F` warm stone · `base` `#68483D` foundation brown · `earth` `#A26448` · `clay` `#BC7E52` · `bed` `#945A40` · `furrow` `#5E4031` · `path` `#CF9460` · `pathLight` `#EDBA78` |
| Grass and foliage | `meadow` `#A0A54F` · `meadowDark` `#657A43` · `meadowLight` `#C3BC5C` · `grassEdge` `#50603A` · `leaf` `#648740` · `shade` `#355137` forest · `shoot` `#AAB74E` · `blossom` `#EF9D85` |
| Water | `pond` `#6FAAA0` pond jade · `deep` `#3B6E69` · `foam` `#D4D5A1` |

Pure black `#000000`, cold white `#FFFFFF`, and neon or oversaturated hues are banned in visible art. Use warm charcoal for the darkest contours and cream for bright reflection. Transparent compositing masks use alpha.

## Ink, hatching, and surface texture

- Use variable-width warm-charcoal contours of **0.75–1.5 logical px** for most edges. Favor the stronger end at the silhouette, corners, and overlaps. Use thinner, broken strokes for end grain, seams, stitching, and small highlights. The `shape` helper strokes before it fills, so roughly half its stroke remains visible.
- Draw organic, materially specific contours. Give boards bowed seams, posts notches, stone irregular edges, roof shingles staggered lips, canvas a little sag, and foliage uneven lobes. Avoid sterile geometric primitives. Use ellipses and planes as construction guides and work their visible edges into the material.
- Apply sparse, short cross-hatches to earth, stone, bark, and the undersides of eaves. Clip grain and marks to their material planes and follow the local slope. Leave open paper between marks so the focal silhouette stays legible at farm zoom.
- Leave `textureGrain` enabled for base art. Its seeded, source-atop paper-tooth speckling stays inside the alpha silhouette. Keep local wear clustered in believable places and use `seededInk` for any variation. Turn grain off for transparent emission and similar effects.

## Scale, footprints, and architectural hierarchy

Read the Farmhouse (`barn`) first, the Warehouse & Windmill second, then the artisan workshops, Animal House, Fishing Booth, and Farm Stand. Major buildings occupy real multi-tile footprints (`STRUCTURE_FOOTPRINTS` in `src/lib/catalog.ts`), centered at `(anchorX + w/2, anchorZ + h/2)` atop terrain-hugging foundation pads:

- **2×2 buildings (`w=2, h=2`):** Farmhouse (`barn`), Farm Warehouse (`warehouse`), Timber Windmill (`windmill`), Preserves Kitchen (`preserves_kitchen`), Stone Creamery (`creamery`) — grounded on continuous warm stone/cobble aprons with visible front lips on sloped terrain.
- **2×1 buildings (`w=2, h=1`):** Animal House (`coop`), Alder Smokehouse (`smokehouse`), Fishing Booth (`fishing_booth`), Roadside Farm Stand (`farm_stand`) — grounded on matched timber decks/pilings or stone aprons.
- **1×1 structures (`w=1, h=1`):** Equipment, pest guardians, fences, gates, lanterns, benches, wild trees, and rocks.

Give each artisan workshop a distinct roofline and unmistakable daytime batch tells:
- **Stone Creamery (2×2):** low gambrel roof, whitewashed stone, round vent cupola, side cooling porch with churn & milk cans.
- **Preserves Kitchen (2×2):** steep cottage gable, brick chimney, projecting bay window with jar shelf, front herb planter.
- **Alder Smokehouse (2×1):** tall narrow cedar tower, hipped roof, louvered ridge smoke vent, stacked woodpile.
- Idle workshops stay calm; simmering batches emit visible smoke/steam from their own flues; ready batches display bobbing porch goods (~0.65 scale) readable in bright daylight.

Keep placement ghosts and queued building plans outlining every cell in the `w×h` footprint—light fill for valid open cells, rust diagonal hatching with an `×` for blocked cells—with the upright building ghost centered over the full diamond.

## Terrain, soil, water, and HUD cohesion

- Keep meadow ground saturation slightly restrained (~10–14% calmer) so foreground crops, farmers, livestock, companions, and swinging gates read cleanly across all four seasons, including winter snow.
- Carry dirt path washes and tilled soil furrows continuously across adjacent tiles, clustering grass tufts and pebbles along path shoulders, fence bases, and building pad lips.
- Differentiate **Rich soil** (dark crumbly loam with warm specks) from **Tired soil** (dusty cracked warm-greyish earth, clearly distinct from dirt paths) and show ripe **Fine** (cream glints) and **Heirloom** (warm wheat-gold halo) crop quality cues directly in the beds.
- Shade connected pond tiles by distance from shore (pale jade shallows, deeper jade-teal interior, broken foam & reeds only on exposed banks).
- Align 2D HUD surfaces (`src/app/globals.css`) and thumbnails (`src/renderer/styleBPreviews.ts`) to the same bible paper (`#FFE6B4` / `#FFEBBC`), subtle paper-tooth grain, warm cast shadow ellipses on a shared ground baseline, footprint-scaled preview framing, and shared isometric `FootprintStamp` badges.

## Lighting, shadows, and night glow

- Bake gentle front-to-side material shading into the base art. Leave cast shadows to `FarmScene`. The cast pass samples the sprite’s alpha and projects only its silhouette onto the terrain along the changing sun arc. Preserve gaps between rails and piers. Keep the penumbra firm near the base, softer and fainter toward the tip, and broader under cloud cover.
- Position contact shadows beneath actual load-bearing points. Use the appropriate footprint in `updateShadow`. A moving object’s shadow follows its rendered pose each frame. The gate keeps its posts fixed and swings its leaf around the hinge through 1.36 radians. Its leaf and shadow share the same mesh transform.
- Put windows, lantern glass, and lit interiors on separate amber emission layers. Match the base sprite’s canvas and pivot, align the layer with `alignBuildingLight`, and use additive blending. Mask the light behind trim or inside an opening. Add a warm terrain pool with `lightPool` near the source and fade it with `nightAmount`. Keep operation effects small, localized, and dependent on the live `activeUntil` timestamp.
- Let `animateLight` tint base artwork and shadows for dawn, dusk, rain, and storm. Keep shared ambient weather color out of the base sprite. Review details at noon and at dusk, in rainy weather, and at both farm and close zoom.

## New asset checklist

1. **Building.** Add the structure ID and catalog entry where needed. In `styleBAtlas.ts`, draw a dedicated painter, set the logical width, height, and bottom padding, and register it in `StyleBAtlas.structure` with a stable cache key. In `FarmScene.ts`, set its `BUILDING_SCALE` and register its footprint and any detail layers in `drawTile`. Use `makeFigure` with casting enabled. Verify that `building` and `machinery` hover ghosts and queued placement use the same atlas entry and scale. Register and dispose per-tile effect materials with the tile.
2. **Crop.** Add a catalog entry and cover stages 0–3 in `paintCrop` or its species painter. Keep variation seeded, stems at the same ground anchor, and the ripe silhouette recognizable. Make sure `StyleBAtlas.crop` has room for the full mature silhouette. In `FarmScene.ts`, check the growth thresholds, scale, wind sway, and casting threshold in `drawTile`, plus the planting ghost in `updateOverlays`.
3. **Animal.** Provide idle, both walk poses, and nap art, with variants and baby proportions where applicable. Route the species in `StyleBAtlas.animal`, keep the foot pivot stable, and check scale and alpha casting in `makeAnimal` and `animateAnimals`. Check facing, carry, and placement poses and keep any waterline behavior aligned with the body.
4. **Farmer animation.** For a new chore, register the work kind and its bounds in `FARMER_WORK_BOUNDS`. Draw its hand, implement, and clothing poses in `paintFarmerWork` and shape its timing in `farmerWorkStroke`. Use `StyleBAtlas.farmer` to cache bounded phase samples. In `FarmScene.ts`, wire the kind and `FARMER_WORK_MOTION` into `animateFarmers`. Check both facings, the foot pivot, hand or cargo attachment, and the matching cast shadow at the beginning, peak, and end of the action.
5. **Review.** Check alpha bounds and anchoring against neighboring art, use zoomed-out scale to check the silhouette, exercise any live transitions, and run `npx tsc --noEmit`.
