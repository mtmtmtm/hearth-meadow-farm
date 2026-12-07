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

## Scale and architectural hierarchy

Read the Farmhouse first, the Warehouse second, then the Animal House, Fishing Booth, and Windmill. Use facade mass and footprint to establish that hierarchy. Windmill sails can extend beyond the tower. Farmer and livestock stay below building eaves, and ordinary crops and props occupy the low foreground. Mature orchard trees are canopy-scale landmarks.

| Asset | Logical canvas | World units per logical px | World plane width × height |
| --- | --- | --- | --- |
| Farmhouse (`barn`) | 230 × 195 | 0.023 | 5.29 × 4.49 |
| Warehouse (`warehouse`) | 176 × 150 | 0.021 | 3.70 × 3.15 |
| Animal House (`coop`) | 168 × 148 | 0.020 | 3.36 × 2.96 |
| Fishing Booth (`fishing_booth`) | 160 × 142 | 0.020 | 3.20 × 2.84 |
| Windmill (`windmill`) | 65 × 113 tower, separate 122 × 122 sails | 0.025 tower | 1.63 × 2.83 tower, 2.91 × 2.91 sails |
| Farmer | 106 × 100 base poses | 0.0225 | 2.39 × 2.25 |
| Livestock | Cow 105 × 59, sheep 78 × 54, birds 55 × 43 | 0.023, 0.022, 0.021 respectively | 2.42 × 1.36, 1.72 × 1.19, 1.16 × 0.90 |
| Field crops | 42 × 42 early, 66 × 76 mature | 0.021, wheat 0.0192 | About 0.88 × 0.88 early, 1.39 × 1.60 mature |

These dimensions describe the padded plane. Judge actual height from the ink silhouette. A tile spans one world unit. Check upright building previews at the same scale as placed buildings.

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
