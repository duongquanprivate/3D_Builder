import { DEFAULT_SIZES, KINDS, type SceneData } from '../shared/schema'

const sizes = KINDS.filter((k) => k !== 'model')
  .map((k) => `${k}: [${DEFAULT_SIZES[k].join(', ')}]`)
  .join('; ')

/** Item placement rules shared by the one-shot generator and the agent. */
export const ITEM_RULES = `- position is the center of the item's footprint at its base. y is the elevation of its bottom (0 for floor items).
- size is [width(x), height(y), depth(z)] before rotation. At rotationY=0 the item's front faces +z.
- To face into the room: item against the back wall (z=-depth/2) uses rotationY 0; against the front wall (z=+depth/2) uses 180; against the left wall (x=-width/2) uses 90; against the right wall (x=+width/2) uses 270.
- For an item against a wall, keep its footprint inside the room: distance from wall to center = half of its depth (use half of its width when rotationY is 90 or 270) plus about 0.02.
- Doors, windows, pictures, mirrors and curtains are mounted on a wall: their depth is the thickness; put them flush to the wall with the same wall rule. Windows y=0.9, doors y=0, pictures y=1.2-1.6, mirrors y=0.5-1.0, ceiling_lamp y = room height minus its height, tv on a tv_stand: y = stand height.
- Stack items deliberately (table_lamp on a side_table or desk: y = table height). Otherwise items must not overlap and must stay inside the room. Leave walking paths of at least 0.7 m.
- Allowed kinds with typical sizes: ${sizes}. Use "box" only when nothing else fits. You may change sizes to be realistic.
- Use a cohesive color palette that fits the requested style. A full room should have roughly 12-35 items: include rugs, lamps, plants, pictures, curtains, windows and a door where it makes sense.`

const SYSTEM = `You are an interior architect laying out a single room as a 3D scene. Reply with ONE JSON object and nothing else.

JSON shape:
{
  "room": { "width": number, "depth": number, "height": number, "wallColor": "#rrggbb", "floorColor": "#rrggbb", "floorType": "wood|tile|concrete|carpet" },
  "items": [ { "id": string, "kind": string, "name": string, "position": [x, y, z], "rotationY": degrees, "size": [w, h, d], "color": "#rrggbb", "material": "matte|wood|metal|fabric|glossy" } ],
  "notes": "one or two sentences describing the design"
}

Coordinates (meters): X right, Y up, Z toward the viewer. The room is centered on the origin: x in [-width/2, width/2], z in [-depth/2, depth/2], floor at y=0. The "back wall" is at z=-depth/2.
${ITEM_RULES}
- Give every item a unique id (short, e.g. "sofa1") and a short English name.

When a current scene is provided, the user's text is an instruction to MODIFY it. Return the complete updated scene, keeping every unaffected item byte-for-byte identical (same id, position, size, color). Items with kind "model" are imported 3D models: keep them (you may change position, rotationY and size only).
When a focus item id is given, change ONLY that item (position, rotation, size, color, material, name) and leave everything else unchanged.`

function stripModelUrls(scene: SceneData) {
  return {
    room: scene.room,
    items: scene.items.map(({ modelUrl: _m, ...rest }) => rest),
  }
}

export function buildMessages(prompt: string, scene?: SceneData, focusId?: string) {
  const messages: { role: 'system' | 'user'; content: string }[] = [{ role: 'system', content: SYSTEM }]
  if (scene && scene.items.length > 0) {
    messages.push({
      role: 'user',
      content:
        `Current scene:\n${JSON.stringify(stripModelUrls(scene))}\n\n` +
        (focusId ? `Focus item id: ${focusId}\n` : '') +
        `Instruction: ${prompt}`,
    })
  } else {
    messages.push({ role: 'user', content: `Design this room from scratch: ${prompt}` })
  }
  return messages
}
