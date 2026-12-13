# Pen overcrowding (Oxygen Not Included–style)

Animals feel **space stress** from how packed their pen is — like ONI duplicant overcrowding morale.

## Density
- Comfortable capacity is `max(4, floor(walkable pen tiles / 2.2))`, the same as birth capacity.
- **Crowded** when residents > capacity: happiness target drops hard.
- **Packed** when residents > `capacity * 1.35`: worse stress; misery can accumulate toward death.

## Emotions
Derived from happiness (HUD labels):
- **Blissful** ≥ 80
- **Content** ≥ 55
- **Unhappy** ≥ 25
- **Miserable** < 25

Crowding drains happiness so emotions sink without a separate meter.

## Breeding & death
- Crowded / packed pens do not welcome new births (existing capacity gate + low happiness).
- Adults in a **packed** pen at 12 happiness or below accumulate `crowdMiserySec`. After eight minutes of accumulated stress the animal dies. Relief removes two seconds of stress per second. Babies do not accumulate this stress.

## Finding room

Open **Pen Health** in the map lenses or select the pen status in the top bar. Green means within capacity, amber means crowded and red indicates packed pens or fence gaps. The board lists the most urgent pens first. Its suggested expansion counts walkable interior tiles, excluding water and barriers. A full pen shows how much space would allow one more resident.

The animal inspector offers a transfer when another closed pen has space and a dry, unoccupied landing tile. The player chooses the destination. The usual pickup and drop controls also work.

## Merchant cart
Removed from live play: never spawns, HUD/renderer no longer surface it. Legacy save fields may still exist as null.
