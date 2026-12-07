# Farm art direction · Phase 0

Open [index.html](index.html) locally to compare all three treatments. Each panel uses the same isometric camera, terrain relief, planting plan, animal routes and light direction. The spotlight enlarges the selected treatment and carries over the shared controls.

| Direction | Palette | Surface and silhouette | Light |
| --- | --- | --- | --- |
| **A · Storybook Gouache** | Meadow sage `#A1AF68`, ochre `#D3A673`, apple `#CE564A`, pond teal `#6DAAA7`, lavender `#51476F` | Broken washes, paper tooth and layered canopy daubs. Colored contours and mottled fleece soften the forms. | Warm bloom, cool lavender shadows, and broken orchard shade. |
| **B · Hand-Inked Cozy Indie** | Golden wheat `#E6A83A`, forest `#355137`, terracotta `#B84B3D`, warm charcoal `#49332B`, jade `#6FAAA0` | Warm-charcoal outlines, scalloped fleece, bolder eyes, and short cross-hatches across earth and bark. | Denser, crisp-edged cast shadows and strong wheat-to-forest contrast. |
| **C · Sunlit Paper-Craft Diorama** | Pastel meadow `#B8C581`, cream `#FFF4D8`, peach clay `#D8A183`, coral `#E17466`, aqua `#8BC4BD` | Cream cut edges around matte silhouettes, stacked canopy shapes, and incised grain on the fence. | Warm diffuse fill, soft contact shadows, and distinct edges between the soil layers. |

## Bringing the treatments into Three.js or React Three Fiber

- **Shared world.** Use an orthographic camera looking down the scene diagonal. Convert the height function and rounded perimeter to a mesh with separate top, bevel and soil strata materials. Use terrain-conforming masks or decals for the paths and beds, and a shallow mesh for the pond with clipped ripples.
- **Shared actors.** Place camera-facing planes at ground-level foot pivots and use alpha-tested sprite textures with mipmaps. Keep depth testing for opaque silhouettes, with a soft edge pass if needed. Use a foot-to-tip wind weight on foliage and keep the farmer's tending motion as a short animation. The pen gate and animal routes share world coordinates. Storm sends the animals toward the coop. In open-pen sun or rain, the sheep walks through the gap toward the crops.
- **A.** Bake broken washes and tooth into color atlases, with larger wash masks on the terrain. Use a soft lavender-tinted shadow pass and a canopy transmission mask for dapple.
- **B.** Bake variable-weight ink and fine hatching into the albedo atlas. Carry the hatch scale across the terrain and sprite textures so it stays consistent at each zoom. Use a sharper directional shadow and keep the palette warm in the ambient fill.
- **C.** Bake the cream rim and color layers into each sprite, reserving separate planes for layers that need parallax. Use light contact shadows and a shallow terrain bevel with band materials to retain the cut-paper edge at the inspector zoom.
- **Lighting.** The prototype projects each cached sprite silhouette onto the meadow with a time-of-day-dependent shadow vector. A production shadow pass can project the sprite alpha along the directional light, using contact decals where the sprite meets the terrain. Add lantern emission and local pools at night, and balance wet highlights and moving ripples against the reduced ambient light in rain and storm.
