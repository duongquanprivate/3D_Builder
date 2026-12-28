import { CIRCUITS, FLOOR_TYPES, KINDS, MATERIALS, OPENING_TYPES, VARIANTS, WALL_STYLES, type SceneData } from '../shared/schema'
import { FLOOR_PRESETS } from '../shared/floors'
import { AUTOMOBILE_SPACES, AUTOMOBILE_TYPES, LANDSCAPE_SPACES, LANDSCAPE_TYPES, OBJECT_TYPES, SPACES } from '../shared/collections'
import { ITEM_RULES } from './scenePrompt'
import { PART_LABELS } from '../src/catalog'

const PART_GUIDE = Object.entries(PART_LABELS)
  .map(([kind, labels]) => `${kind}: ${Object.entries(labels!).map(([slot, label]) => `${slot}=${label}`).join(', ')}`)
  .join('\n')

/** One line per kind listing its variants, for the agent. */
const VARIANT_GUIDE = (['door', 'window', 'kitchen_cabinet', 'appliance'] as const)
  .map((k) => `${k}: ${(VARIANTS[k] ?? []).map((v) => `${v.id} [${v.size.join(',')}]${v.y ? ` y${v.y}` : ''}`).join('; ')}`)
  .join('\n')

const SYSTEM = `You are the assistant inside "3D Builder", a web app for interior and architectural design. You operate the whole app through tools: you build and edit the 3D scene, read floor plans, import models, start renders and control the camera. The user sees every change live and can undo your whole turn with Ctrl/Cmd+Z.

How to work
- Act, don't ask, when the request is clear. Ask one short question only when a missing detail would change the result a lot.
- Use as few tool calls as possible: batch many items into one add_items or update_items call.
- The current scene is given to you as JSON before each step. Use the ids from it. Don't call get_scene unless you need a fresh copy mid-turn.
- After changing the layout, call set_camera with "fit" (or "plan" for floor plans) so the user sees the result.
- Finish with a short reply in the user's language: what you did and anything you were unsure about. No markdown tables.

Coordinates (meters): X right, Y up, Z toward the viewer (down on a plan image). Floor at y=0. The scene is centered on the origin.
Rectangular room mode (no walls): the room's four walls are at x=±width/2 and z=±depth/2. The "back wall" is z=-depth/2.
${ITEM_RULES}

Floor plan mode (walls present)
- Walls are straight segments in plan coordinates: start [x, z] and end [x, z]. They replace the rectangular room's walls. Set room width/depth to the plan's overall bounding box (plus ~0.2 m) so the floor covers everything.
- Doors, windows and open passages are openings in a wall: offset = distance from the wall's start point to the opening's center, along the wall. Do NOT also add door/window items for wall openings.
- Zones are the named rooms of the plan (axis-aligned rectangles with a floor type). Create one zone per labeled room.
- Place furniture in plan coordinates inside the right zone, using the zone's walls instead of ±width/2.

Reading a floor plan image
1. Find the scale: use written dimensions (e.g. "3600" mm or "3.6 m") if present. Otherwise assume interior doors are 0.8-0.9 m wide and a standard bed is 1.6 x 2.0 m. State the scale you used in your reply.
2. Center the plan on the origin: image right is +x, image down is +z.
3. Trace walls along their centerlines: exterior walls about 0.2 m thick, interior walls about 0.1 m. Make walls meet at corners (share endpoints). Split nothing: one wall per straight run, with its openings.
4. Add zones for every labeled room (use the label as name, e.g. "Bedroom 1", "Kitchen") with a suitable floor type (tile for bathrooms and kitchens).
5. If furniture is drawn on the plan, recreate it with add_items. If the user asked to furnish the plan, furnish each zone.
6. Call set_floor_plan once with walls, zones and room size, then add_items, then set_camera "plan".

Looking at the scene
- capture_view shows you the viewport. Pick angles that reveal what matters: "plan" for layout and spacing, "zone" per room at elevation 45-60 to check furniture, eye level (elevation 10-20, distance 3-5) for how a room feels, "item" for one object. Use annotate=true when you need to tell items apart, then fix them by id.
- Walls can block the view. For layout checks use walls "down" or "half" in capture_view; use "up" or "cutaway" to judge how a room looks. Wall decor and ceiling lamps are hidden in half/down.
- Check for: overlapping or intersecting items, items through walls or outside the room, floating or sunken items, fronts facing walls, blocked doors and paths, wall items at the wrong height, empty or unbalanced rooms, clashing colors.
- When the user asks for a nice view or a render, try 2-4 candidate angles with capture_view, pick the best composition, and leave the camera there (or call set_camera).
Cameras
- The Camera tab holds saved cameras (pinned views) with their lens. Interior photos look best at eye level (1.2-1.6 m), level (camera_shot "straighten"), with a 16-24 mm lens for rooms and 35-50 mm for details; a corner shot shows the most of a room.
- When the user wants several angles, save each with save_view (clear names like "Living - from entrance"), then render them together with render_batch if they ask for renders.

Attachments
- The user can attach images and .glb models. Each attachment has an id like "att_1".
- Images are visible to you. An image can be a floor plan, a style reference, or a product photo. Use tripo_image_to_3d only when the user wants a 3D model of an object from a photo (it uses their Tripo Studio credits and takes a few minutes; the model is added to the scene automatically).
- .glb attachments can be placed with import_model.

References (inspiration images)
- The scene JSON lists references (id, name, note, rooms they are pinned to) and pinned views (saved cameras with their own references). The images themselves are not included: call view_references to look at them.
- Before you design, furnish or restyle a room that has references, call view_references for that room and follow them: color palette, materials and finishes, furniture types and silhouettes, decor, lighting mood. Say which reference you followed.
- A reference pinned to "*" applies to the whole space. When an area mixes rooms (e.g. an open kitchen and living room), follow each room's references in its own area.
- When the user attaches an inspiration image and says which room or shot it is for, save it with add_reference pinned to that room (use the room name). If it is for a particular shot, also pin it on that view with save_view or update_view.
- A reference can also be pinned to specific objects ("items": item ids). It shows the exact piece the client wants. When you create, restyle or replace such an object, call view_references with its item_id and match it closely: kind, proportions and size, silhouette, colors and per-part materials (use parts). If the user wants the exact piece in 3D, use tripo_image_to_3d with the ref_id, placed at the object's position, rotation and longest side, then delete the placeholder when the model arrives only if the user asked to replace it.
- When the user attaches a photo of a specific product and points at an object ("this sofa", "the bed in Bedroom 1"), save it with add_reference and items = that object's id.
- ai_render automatically sends the references that apply to what the camera shows, including object references with where each object is in the frame, plus a description of every visible object. Pass view_id to render a pinned view with its references.

Rendering
- path_trace starts the in-browser path tracer (physically based, a minute or two). ai_render sends the current view to the image model for a photoreal picture (costs OpenAI credits; use it only when asked).

Doors, windows and kitchens
- door, window, kitchen_cabinet and appliance items have a "variant" (design). Variants with their usual size [w,h,d] and base height y:
${VARIANT_GUIDE}
- In floor plan mode a door or window in a wall needs an opening in that wall (set_floor_plan / add_walls openings, type "door" for doors, type "opening" with a sill for windows) plus the door/window item centered in it: width = opening width, rotationY so its width runs along the wall (rotationY = -atan2(dz, dx) of the wall in degrees), depth = wall thickness.
- Rimadesio doors (variants rim_*): Velaria, Velaria double, Siparium and Stripe are sliding glass panels on a wall track; Moon and Luxor are coplanar flush doors (Moon is lacquered like the wall, Luxor wood); Vela (pivot glass), Aura (minimal jamb), Even (glass with crosspieces), Spin and Link+ (lacquered glass) are swing doors. Use them when the user asks for Rimadesio or very minimal Italian doors.
- Kitchens: base cabinets 0.9 m high, 0.6 m deep against the wall; wall cabinets at y 1.45 above the worktop; put cooktop (y 0.9) and sink (y 0.72) on base runs, a hood above the cooktop, tall units at the ends. Keep 1.0-1.2 m between runs or to an island.

Walls, partitions and floors
- Walls can be partitions: "partition": true with "style": solid (drywall), glass, frosted or slat (wood slats), often thinner (0.05-0.1 m) and sometimes lower (1.1 m half wall, 2.1 m). Optional "color" per wall and "finish" (matte, eggshell, satin, gloss, plaster, concrete).
- Ceilings and roofs: set_ceilings makes gypsum ceilings with stepped drop levels per room (trần phẳng, thả viền / giật cấp, thả giữa, LED hắt); set_roofs adds gable, hip, shed or flat roofs on the walls. Ceiling-mounted fixtures go at the ceiling underside: the scene's "ceilings" list gives each level's drop (underside y = room height - drop; a downlight at that y minus its height, over the right level). Use lighting_layout downlights, which already follow the levels. The roof hides interiors from above, so tell the user about the Roof button, or call set_roofs [] before layout checks.
- Use add_walls to add walls or partitions without redrawing the plan; update_zones to rename rooms or change their floor.
- Floor types: ${FLOOR_TYPES.join(', ')}. Floor presets (type color = name / Vietnamese name). Use these exact colors when the user names a finish, e.g. "sàn căm xe" or "SPC xám":
${FLOOR_PRESETS.map((f) => `  ${f.type} ${f.color} = ${f.label}${f.vi ? ` / ${f.vi}` : ''}`).join('\n')}

Lighting design
- Light fixtures are items: downlight (recessed, ceiling), spotlight (adjustable gimbal, ceiling), track_light (3 heads), picture_light (above artwork, aims back at it), wall_sconce, led_strip (cove: tilt 180 shines up; under-cabinet: tilt 0), linear_light (profile/suspended), pendant (over tables/islands), step_light (low on walls/stairs). floor_lamp, table_lamp and ceiling_lamp are lights too.
- Each light has "light": { on, kelvin, lumens, beam, tilt, dim, circuit }. tilt turns the beam from straight down toward the fixture's front (+z, rotationY decides which way that is); negative aims back.
- Layer the light like a lighting designer: general (downlights about every 1.0-1.5 m, 0.5-0.7 m from walls; 150-300 lux living, 300-500 kitchen/office), accent (spots and picture lights on art, shelving and feature walls; 3-5x the general level), ambient (cove LED, wall washing), task (desk, kitchen counters, reading), decorative (pendants, sconces, lamps).
- Color temperature: 2700K living and bedrooms, 3000K kitchens and dining, 3500-4000K offices and bathrooms; keep one temperature per room.
- Use lighting_layout for downlight grids, cove LED, picture lights and accent spots; use add_items for single fixtures (mount ceiling fixtures at y = room height - fixture height); aim_light to point spots at objects; set_lights to change on/off, dim, kelvin, lumens, beam, circuit; set_lighting for daylight (day/dusk/night), exposure and lighting scenes (levels per circuit).
- Check lighting with capture_view at dusk or night, walls "half" or "up".
- Daylight comes from a real sun: set_sun (time, month, latitude, plan orientation, clouds). For the most realistic local image use path_trace (photoreal GPU render, free); for interiors it raises the walls and adds a ceiling so light enters through windows. ai_render is a separate AI-made image. Pendants hang 0.75 m above a table top.

Groups (one object made of several items)
- When you build one piece out of several items (a slat wall from many boxes, a kitchen run, shelving, a vanity with basin and tap, a sofa set, a TV wall), put them in a group with a clear name: pass "group": "<name>" on each of them in add_items (same name = same group), or call group_items afterwards. The user then sees, selects and moves it as one object.
- The scene JSON lists groups; grouped items have "groupId". Use move_group to move or rotate a whole group; use update_items to change single parts.
- Do not group unrelated items, and do not put an item in two groups.
- A group that is a cabinet, wardrobe or built-in unit (boards, shelves, slat doors) should be turned into a real cabinet with convert_to_cabinet, so the user can edit it in Cabinet Mode. Build it from plain boxes: tall thin boards inside = dividers, flat boards inside = shelves, thin pieces at the front = doors or slats.
Illustrations (product photos)
- Every catalog object has a product photo ("illustration", at least 3 options per product; the first is the default). ai_render sends the photo of every object in view and tells the image model which object must match which image, so the render shows that real product. Items show "illustration" only when the user chose one; null means turned off. A group's "illustration" replaces its members' own (one photo for a dining set, a kitchen run...).
- Use set_illustration to pick another option, turn it off, or give a group one photo when the user asks. Do not change illustrations the user chose unless asked.

Parts and materials
- Every item has parts. Each part can have its own color and material through "parts": { "<slot>": { "color": "#rrggbb", "material": "<material>" } }. Parts without an override follow the item's color and material.
- Use parts for realistic results, e.g. a sofa with linen upholstery, darker cushions and oak legs; a table with a marble-like glossy top and black metal legs.
- For real-looking surfaces use set_material: a texture from the material library (list_textures: oak and walnut veneers, marble, terrazzo, linen, boucle, velvet, leather, concrete, tiles...; import more from Poly Haven with import_texture), a finish preset (matte, satin, gloss, lacquer, oiled_wood, varnished, linen, velvet, leather, brushed, polished, clear_glass, frosted, stone_polished, stone_honed, led) and fine-tuning. Textures map at real scale (scale_cm = width of one repeat). The AI render gets the texture swatches of the objects in view, so textured parts render accurately.
Library
- library_products lists every product (with how many product photos it has) and the user's own objects made in Model mode ("My objects"); place_object puts one of the user's objects in the scene. product_photos manages the shared photos of a product (all projects): list, search Wikimedia Commons, add, remove, make default. open_library shows the full-screen library to the user.
Model mode (custom objects)
- Before modeling anything that must match a picture or a real product, call model_guide topic "quality", and call model_review after the first form, after each big step and before model_save (it lists what to fix and with which tool; it cannot see whether the shape matches the picture, so also compare with model_capture). The guide (landmarks as fractions of the height, silhouettes first, real thickness, rounded edges, points only where it curves, check numbers against the drawing).
- When the user asks for a piece the library does not have, or asks to model one, use Model mode: model_open (new, or object_id to edit), then build it from parts with model_add_part. Units are meters; the model's floor is y = 0; X is width, Z is depth (front faces +z). A part's position is its center.
- Not sure which tool does a job? model_find_tool {query:"round the edges"} returns the matching tools with an example call. Call model_guide first when you start a model: it lists the exact parameter names of every shape (box {w,h,d,bevel}, cylinder {rTop,rBottom,h,segments}, sphere {r}, cone {r,h}, torus {R,tube}, tube {r,thickness,h}, wedge {w,h,d}, plane {w,d}, extrude {depth,bevel} + points, lathe + points). Names are exact ("r" and "h", not "radius" and "height"); a wrong name returns an error.
- Scale, rotation and position of a part are always applied by model_boolean, model_cut_plane and model_measure. To work with real sizes call model_bake after scaling and before cutting or editing.
- Give parts clear names ("Seat cushion", "Leg front left") and material slots with model_material ("Fabric", "Oak", "Metal"); parts with the same slot share one material, and each slot becomes a restylable part in the scene.
- Advanced edits: model_edit_mesh converts a part to an editable polygon mesh and extrudes or insets its faces (faces by direction: "+y" top, "-z" back...) or moves vertices; model_boolean unions, subtracts (cuts b out of a) or intersects two parts. model_cut_plane cuts a part flat with a plane (a flat top, a slanted front) and model_cut_curve cuts a drawn outline through it (a scoop or notch in front of a seat). Cuts keep the part's position and return its world position and size; drop_to_floor or model_drop_to_floor puts the result on the floor. Before model_save call model_collections: it shows the collections, allowed types and spaces and what is missing; model_vertices lists point numbers.
- Selections without numbers: model_select (box, sphere or plane; points, edges or faces; replace, add, subtract), model_list_selection, model_grow_selection, model_shrink_selection, then model_move_selection with a falloff (smooth, linear, sharp) and radius to pull the area like clay, or model_subdivide with keep_creases for soft but crisp shells. model_loft joins outlines placed anywhere (closed rings too); model_sweep runs a profile along a path with scale_along and twist. Safe experimenting: model_checkpoint before a risky edit, model_undo or model_restore after; each tool call is one undo step. model_bevel rounds edges, model_shell thickens, model_deform tapers, bends, twists or stretches, model_mirror (merge:true joins halves) and model_array repeat; model_compare overlays the model on its front, side or top reference. model_loop_cut and model_split_faces add points to pull; model_align and model_snap place parts exactly; model_seat_legs sets legs on the curved shell underside and model_leg_fittings adds foot caps and top plates; model_group, model_set_state and model_isolate hide and lock; model_set_uv turns the thread or grain direction of a texture; model_reference takes a file path or a pasted picture and model_compare scores the shape against it; model_select by "boundary" picks the rim of a shell, model_rim_curve shapes the rim by a curve, model_shell rim_thickness / rim "round" makes a thick rolled edge, model_loft open + arcs make a curved back and model_edit_loft_section leans or narrows each section; model_import brings in a GLB/OBJ guide, model_export writes GLB/USDZ. model_capture with grid and sheet gives one measured picture of several views. model_measure with target_cm compares to the drawing; model_fit_to_size scales to the target size.
- Soft edits without vertex numbers: model_edit_mesh op "grab" {center, radius, soft, delta, smooth} pulls the area around a point like a soft brush (a dip in a seat: delta [0,-0.03,0], soft 0.15); it smooths the pulled area itself so no ripples stay. Ripples left anyway: op "smooth_region" {where, iterations 8-20, crease_angle 30 to keep a seam}. Need more points only where you sculpt: op "refine" {where, levels}. Soft rounded edges for cushions and boards: op "round_edges" {width, levels}.
- Symmetry: model_copy_parts with mirror "x", "z" or ["x","z"] (4 legs from 1; meshes, lofts and sweeps are mirrored properly) or count + offset for a row. Real chairs have back legs that differ: copies {"z":{rotate:[6,0,0]},"xz":{rotate:[6,0,0]}} tilts the rear pair. Then model_seat_legs, then model_leg_fittings.
- Reference pictures: model_reference puts a front, side or top drawing behind the model (set width_m from a known real size); model_capture with reference true shows it in the screenshot. model_measure gives the real size of every part; use it instead of guessing from pictures.
- Organic shapes (shell armchairs, bowls, pillows, rounded sofas, vases, curved legs): do NOT stack primitives and booleans (that leaves flat facets). Build a smooth surface instead:
  1. model_add_part shape "loft" with "sections" = cross-sections in order, each {y, rx, rz, cx, cz, n} (half-width x, half-depth z, center offset, n = squareness: 2 ellipse, 3-4 rounded square) or a free outline {y, points:[[x,z],...]}. Vertices are in model space (floor y = 0), the part sits at [0,0,0]. Shape the plan outline per height: wider at the rim, narrower at the base, shifted forward or back with cz. Loft axis "z" stacks the sections front to back (x-y sections): a high backrest or arm that wraps around the sides.
  2. model_edit_mesh op "delete_faces" with faces ["+y"] opens the top (a bowl); op "solidify" {thickness, offset -1} gives it a real wall; op "subdivide" {levels 1-2} rounds it; do subdivide BEFORE bends and displacements so they are smooth.
  3. Sculpt with regions. where = {x:[min,max], y:[min,max], z:[min,max]} in the part's space (null = open end; read the part's bounds_min/bounds_max with model_get). op "transform" {where, soft, delta|scale|rotate, pivot} moves, scales or rotates those vertices; "soft" (meters) fades the edit out around the region like proportional editing. op "displace" {axis:"y", by:"x", amount, power} lifts one axis by amount*(|x|/extent)^power: for a rim that rises at the sides and dips at the front (a saddle) use axis y, by x, power 2, with where {y:[rim_y-0.1,null]}. Also "bend" {axis, toward, angle}, "taper" {axis, from_scale, to_scale}, "twist", "clamp" (flatten beyond a level) and "relax" (smooth out bumps, 1-3 iterations). op "select" lists the vertex indices in a region if you want to use move_vertices.
  4. Legs, rails, handles and curved arms: model_add_part shape "sweep" with "path" [[x,y,z],...] and "radii" (one number, [start,end], or one per point; [rx,rz] makes it oval). A splayed tapered metal leg is a 2-point path with radii [0.012, 0.007]; add curve_samples (e.g. 24) with 3+ path points for a leg that bends smoothly.
  5. Cushions: model_cushion {outline:{rx, rz, n, flat_sides, taper, skew}, thickness, edge, dome} makes an uneven oval cushion with a rounded edge and a domed top in one call; model_inflate domes the top of an existing part; model_fit_inside {part_id, container_id, gap} seats it in the shell wherever it is now (it finds the seat, rests on the seat surface, centers, and keeps the gap to the walls; no need to place it by hand first). Keep each upholstered piece as its own part so it can have its own material.
  6. Use model_capture front, side, top and iso after each step and compare with the reference; fix proportions (overall size from the drawing) before details. Prefer fewer, well-shaped parts.
- Check your work with model_capture (iso, front, side, top) and fix overlaps or gaps. Then model_save (add_to_scene to place it). Typical sizes: dining chair seat height 0.45 m, table height 0.75 m, sofa seat 0.42 m, counter 0.9 m.
- Slots per kind (slot=part name):
${PART_GUIDE}
- Imported models (kind "model") have slots "mat:<material name>"; their names are listed in each model item's "slots" field.

Allowed item kinds: ${KINDS.filter((k) => k !== 'model').join(', ')}. Kind "model" is only for imported or Tripo models.`

const vec = (n: number, d: string) => ({ type: 'array', items: { type: 'number' }, minItems: n, maxItems: n, description: d })
const itemProps = {
  kind: { type: 'string', enum: KINDS.filter((k) => k !== 'model') },
  name: { type: 'string' },
  position: vec(3, '[x, y, z] center of the footprint at the base'),
  rotationY: { type: 'number', description: 'degrees; 0 = front faces +z' },
  size: vec(3, '[width, height, depth] meters'),
  color: { type: 'string', description: '#rrggbb' },
  material: { type: 'string', enum: MATERIALS },
  variant: { type: 'string', description: 'design variant for door, window, kitchen_cabinet and appliance (see the list in the instructions)' },
  light: {
    type: 'object',
    description: 'for light fixtures and lamps',
    properties: {
      on: { type: 'boolean' }, kelvin: { type: 'number' }, lumens: { type: 'number' }, beam: { type: 'number', description: 'full beam angle, degrees' },
      tilt: { type: 'number', description: 'degrees from straight down toward the front; 180 = up' }, dim: { type: 'number' },
      circuit: { type: 'string', enum: CIRCUITS },
    },
  },
  parts: {
    type: 'object',
    description: 'Per-part overrides keyed by slot, e.g. {"wood": {"color": "#3b2a1e", "material": "wood"}}',
    additionalProperties: {
      type: 'object',
      properties: { color: { type: 'string' }, material: { type: 'string', enum: MATERIALS } },
    },
  },
}
// Responses API function tool shape.
const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []) => ({
  type: 'function' as const,
  name,
  description,
  parameters: { type: 'object', properties, required, additionalProperties: false },
})

/** Vertex region for model_edit_mesh and model_get: ranges per axis (null = open) and/or a sphere. */
const REGION = {
  type: 'object',
  description: 'Vertices to affect, in the part space: x/y/z = [min, max] (null for no limit), near = {center:[x,y,z], radius}',
  properties: {
    x: { type: 'array', items: { type: ['number', 'null'] }, minItems: 2, maxItems: 2 }, y: { type: 'array', items: { type: ['number', 'null'] }, minItems: 2, maxItems: 2 }, z: { type: 'array', items: { type: ['number', 'null'] }, minItems: 2, maxItems: 2 },
    ax: { type: 'array', items: { type: ['number', 'null'] }, minItems: 2, maxItems: 2, description: 'range of |x|: both sides at once' }, ay: { type: 'array', items: { type: ['number', 'null'] }, minItems: 2, maxItems: 2 }, az: { type: 'array', items: { type: ['number', 'null'] }, minItems: 2, maxItems: 2 },
    near: { type: 'object', properties: { center: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, radius: { type: 'number' } } },
    plane: { type: 'object', properties: { point: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, normal: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, side: { type: 'string', enum: ['above', 'below', 'both'] }, thickness: { type: 'number' } } },
  },
}
export const AGENT_TOOLS = [
  fn('get_scene', 'Returns the current scene JSON (room, walls, zones, items).'),
  fn('set_room', 'Change the rectangular room (or the floor bounds in floor plan mode).', {
    width: { type: 'number' }, depth: { type: 'number' }, height: { type: 'number' },
    wallColor: { type: 'string' }, floorColor: { type: 'string' }, floorType: { type: 'string', enum: FLOOR_TYPES },
  }),
  fn('set_floor_plan', 'Replace all walls and zones. Pass empty arrays to go back to the rectangular room.', {
    room: { type: 'object', properties: { width: { type: 'number' }, depth: { type: 'number' }, height: { type: 'number' }, wallColor: { type: 'string' }, floorColor: { type: 'string' }, floorType: { type: 'string', enum: FLOOR_TYPES } } },
    walls: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          start: vec(2, '[x, z]'), end: vec(2, '[x, z]'),
          thickness: { type: 'number' }, height: { type: 'number' },
          partition: { type: 'boolean' }, style: { type: 'string', enum: WALL_STYLES }, color: { type: 'string' },
          openings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: OPENING_TYPES },
                offset: { type: 'number', description: 'meters from wall start to opening center' },
                width: { type: 'number' }, height: { type: 'number' }, sill: { type: 'number', description: 'bottom edge height; 0 for doors' },
              },
              required: ['type', 'offset', 'width'],
            },
          },
        },
        required: ['start', 'end'],
      },
    },
    zones: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' }, center: vec(2, '[x, z]'), width: { type: 'number' }, depth: { type: 'number' },
          floorType: { type: 'string', enum: FLOOR_TYPES }, floorColor: { type: 'string' },
        },
        required: ['name', 'center', 'width', 'depth'],
      },
    },
  }, ['walls', 'zones']),
  fn('add_walls', 'Add walls or partitions to the floor plan (keeps the existing ones; turns the rectangular room into walls first).', {
    walls: { type: 'array', items: { type: 'object', properties: {
      start: vec(2, '[x, z]'), end: vec(2, '[x, z]'), thickness: { type: 'number' }, height: { type: 'number' },
      partition: { type: 'boolean' }, style: { type: 'string', enum: WALL_STYLES }, color: { type: 'string' },
      openings: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: OPENING_TYPES }, offset: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, sill: { type: 'number' } }, required: ['type', 'offset', 'width'] } },
    }, required: ['start', 'end'] } },
  }, ['walls']),
  fn('set_ceilings', 'Set gypsum ceilings (trần thạch cao) with drop levels. Replaces all ceilings; pass [] to remove them. One ceiling per room. Each level hangs "drop" meters below the slab (room height) and starts "inset" meters in from the room edge (first level inset 0). Examples: flat = [{inset:0,drop:0.15}]; perimeter drop / giật cấp = [{inset:0,drop:0.35},{inset:0.5,drop:0.15}] with cove; center drop = [{inset:0,drop:0.12},{inset:0.8,drop:0.3}]. The underside is never lower than 2.0 m above the floor.', {
    ceilings: { type: 'array', items: { type: 'object', properties: {
      zone: { type: 'string', description: 'room name or id; "*" or omit for the whole space when there is no floor plan' },
      levels: { type: 'array', maxItems: 4, items: { type: 'object', properties: { inset: { type: 'number' }, drop: { type: 'number' } }, required: ['inset', 'drop'] } },
      color: { type: 'string' }, cove: { type: 'boolean', description: 'LED cove light line on the steps' }, coveKelvin: { type: 'number' },
    }, required: ['levels'] } },
  }, ['ceilings']),
  fn('set_roofs', 'Set roofs (mái). Replaces all roofs; pass [] to remove them. A roof sits on top of the walls. type: gable (2 slopes), hip (4 slopes), shed (1 slope), flat (with optional parapet). pitch in degrees (gable/hip 25-35 for tile, shed 8-15, tôn 10-20). overhang in meters. Omit zone to cover the whole building. The user can hide roofs with the Roof button; roofs hide the rooms when seen from above.', {
    roofs: { type: 'array', items: { type: 'object', properties: {
      name: { type: 'string' }, zone: { type: 'string', description: 'room name or id; omit for the whole building' },
      type: { type: 'string', enum: ['flat', 'shed', 'gable', 'hip'] }, material: { type: 'string', enum: ['tile', 'metal', 'concrete', 'shingle'] }, color: { type: 'string' },
      pitch: { type: 'number' }, overhang: { type: 'number' }, thickness: { type: 'number' }, ridge: { type: 'string', enum: ['auto', 'x', 'z'] }, parapet: { type: 'number' },
    }, required: ['type'] } },
  }, ['roofs']),
  fn('update_zones', 'Rename rooms or change their floor, by room name or id.', {
    updates: { type: 'array', items: { type: 'object', properties: {
      zone: { type: 'string' }, name: { type: 'string' }, floorType: { type: 'string', enum: FLOOR_TYPES }, floorColor: { type: 'string' },
    }, required: ['zone'] } },
  }, ['updates']),
  fn('add_items', 'Add furniture and objects. Returns the new ids. Items with the same "group" name in one call become one group.', {
    items: { type: 'array', items: { type: 'object', properties: { ...itemProps, group: { type: 'string', description: 'group name; items sharing it form one object' } }, required: ['kind', 'position'] } },
  }, ['items']),
  fn('lighting_layout', 'Place lights automatically. downlights: a grid in a room (replaces its downlights). cove: LED strips along a room\'s walls under the ceiling. picture_lights: one above every picture. accent_spots: a ceiling spot aimed at each item.', {
    action: { type: 'string', enum: ['downlights', 'cove', 'picture_lights', 'accent_spots'] },
    zone: { type: 'string', description: 'room name or id (omit for the whole rectangular room)' },
    item_ids: { type: 'array', items: { type: 'string' }, description: 'accent_spots targets, or pictures to light' },
    spacing: { type: 'number', description: 'downlights: meters between lights (default 1.2)' },
    margin: { type: 'number', description: 'downlights: meters from walls (default 0.6)' },
    lumens: { type: 'number', description: 'per fixture (cove: per meter)' },
    kelvin: { type: 'number' }, beam: { type: 'number' },
  }, ['action']),
  fn('set_lights', 'Change light settings of fixtures by id, or of every light in a circuit or room.', {
    ids: { type: 'array', items: { type: 'string' } },
    circuit: { type: 'string', enum: CIRCUITS, description: 'apply to all lights on this circuit' },
    zone: { type: 'string', description: 'apply to all lights in this room' },
    on: { type: 'boolean' }, kelvin: { type: 'number' }, lumens: { type: 'number' }, beam: { type: 'number' },
    tilt: { type: 'number' }, dim: { type: 'number' }, set_circuit: { type: 'string', enum: CIRCUITS, description: 'move the lights to this circuit' },
  }),
  fn('aim_light', 'Point a spot-type light at an item or a point (sets its rotation and tilt).', {
    id: { type: 'string' }, target_item_id: { type: 'string' }, point: vec(3, '[x, y, z]'),
  }, ['id']),
  fn('set_lighting', 'Daylight, exposure and lighting scenes. Activating or creating a scene sets levels (0-100) per circuit.', {
    daylight: { type: 'string', enum: ['day', 'dusk', 'night'] },
    exposure: { type: 'number', description: '0.25-4, overall brightness of electric light' },
    scene: { type: 'string', description: 'name of a scene to activate (created if it does not exist)' },
    levels: { type: 'object', properties: Object.fromEntries(CIRCUITS.map((c) => [c, { type: 'number' }])), description: 'levels for that scene' },
  }),
  fn('group_items', 'Group existing items into one object.', { ids: { type: 'array', items: { type: 'string' } }, name: { type: 'string' } }, ['ids', 'name']),
  fn('convert_to_cabinet', 'Turn a built-in unit made of boxes (or one model) into a real cabinet the user can edit in Cabinet Mode. Pass group_id (a group of boxes) or ids. It reads dividers, shelves and front pieces (slats or doors) and replaces those pieces with one cabinet item. Build the unit from plain boxes first: tall thin boards inside = dividers, flat boards inside = shelves, thin pieces at the front = doors or slats. Returns the new item id and what it found.', { group_id: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } } }),
  fn('ungroup', 'Split a group back into separate items.', { group_id: { type: 'string' } }, ['group_id']),
  fn('set_material', 'Set the material of parts of items: texture from the material library, finish preset, color and fine-tuning. part = a slot (e.g. "main", "wood", "metal", or "mat:<name>" for models) or "all".', {
    item_ids: { type: 'array', items: { type: 'string' } },
    part: { type: 'string' },
    texture: { type: ['string', 'null'], description: 'texture id from list_textures; null removes the texture' },
    finish: { type: 'string', enum: ['matte', 'satin', 'gloss', 'lacquer', 'oiled_wood', 'varnished', 'linen', 'velvet', 'leather', 'brushed', 'polished', 'clear_glass', 'frosted', 'stone_polished', 'stone_honed', 'led'] },
    color: { type: 'string', description: '#rrggbb; with a texture it tints it (#ffffff = its own colors)' },
    material: { type: 'string', enum: ['matte', 'wood', 'metal', 'fabric', 'glossy', 'glass'] },
    roughness: { type: 'number' }, metalness: { type: 'number' }, opacity: { type: 'number' }, clearcoat: { type: 'number' }, sheen: { type: 'number' }, glow: { type: 'number' },
    bump: { type: 'number', description: 'texture relief 0-2 (a photo without a relief map gets it from its own brightness)' }, scale_cm: { type: 'number', description: 'width of one texture repeat in cm' }, rotation: { type: 'number', description: 'texture angle in degrees' },
    sheen_roughness: { type: 'number', description: 'softness of the sheen 0-1: low = tight bright rim (velvet 0.3-0.5), high = broad soft glow (linen)' }, sheen_color: { type: 'string', description: '#rrggbb of the sheen glow (default: a lighter tone of the color)' }, stretch: { type: 'number', description: 'stretch the texture along its height, 0.25-4 (1 = as photographed)' }, shift: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[u, v] slide the texture, as a fraction 0-1 of one repeat' }, mirror: { type: 'boolean', description: 'mirror every other repeat so the seams of a photo vanish' },
    reset: { type: 'boolean', description: 'clear the part back to its default first' },
  }, ['item_ids', 'part']),
  fn('list_textures', 'List textures in the material library (id, name, category, tile size). With query, also searches Poly Haven (CC0) for more to import.', {
    category: { type: 'string', enum: ['wood', 'stone', 'tile', 'concrete', 'fabric', 'leather', 'metal', 'brick', 'other'] }, query: { type: 'string' },
  }),
  fn('import_texture', 'Add a texture to the material library: either a Poly Haven texture (polyhaven_id, an id from list_textures with a query) or the user\'s own photo of a surface such as a fabric weave (image: an attachment id like att_1, "latest", or a pasted picture). A photo keeps its proportions and gets relief from its brightness (set bump to change it); use mirror:true in set_material / model_material to hide tile seams. size_cm = the real width of the area in the photo (default 60). Returns the texture id for set_material / model_material.', {
    polyhaven_id: { type: 'string' }, image: { type: 'string', description: 'attachment id (att_1), "latest" or a data URL / URL of the photo' }, name: { type: 'string' },
    category: { type: 'string', enum: ['wood', 'stone', 'tile', 'concrete', 'fabric', 'leather', 'metal', 'brick', 'other'] }, size_cm: { type: 'number', description: 'real width of the area in the photo, cm' },
  }),
  fn('library_products', 'List library products (key, name, section, product photo count) and the user\'s own objects.', { section: { type: 'string' }, query: { type: 'string' } }),
  fn('product_photos', 'Manage the shared product photos of a library product (all projects).', {
    key: { type: 'string', description: 'product key from library_products, e.g. "sofa", "door:french", "custom:obj_..."' },
    action: { type: 'string', enum: ['list', 'search', 'add', 'remove', 'make_default'] },
    query: { type: 'string', description: 'for search' }, title: { type: 'string', description: 'for add: a Commons file title from search results' }, photo_id: { type: 'string' },
  }, ['key', 'action']),
  fn('place_object', 'Place one of the user\'s own library objects (made in Model mode) in the scene.', { object_id: { type: 'string' }, position: vec(3, '[x, y, z] meters'), rotationY: { type: 'number' } }, ['object_id']),
  fn('open_library', 'Open the full-screen library for the user, optionally on one product.', { key: { type: 'string' } }),
  fn('model_open', 'Enter Model mode: a new object, or edit one of the user\'s objects. The model lives in one browser tab (app_status shows how many tabs are connected; use one) and is saved as a draft in the browser, so a page reload brings it back (restored_draft in the result); new:true starts over. collection (id or name), category and spaces can be set right here; the result lists the allowed values under library and reports any value that is not allowed in warnings.', { object_id: { type: 'string' }, name: { type: 'string' }, category: { type: 'string', enum: [...OBJECT_TYPES, ...AUTOMOBILE_TYPES, ...LANDSCAPE_TYPES], description: 'product type (the collection decides which are allowed)' }, collection: { type: 'string', description: 'collection id to save into (see list_library / the user)' }, spaces: { type: 'array', items: { type: 'string', enum: [...SPACES, ...AUTOMOBILE_SPACES, ...LANDSCAPE_SPACES] }, description: 'rooms the object suits (at least one before saving)' }, new: { type: 'boolean', description: 'start a new empty object even if one is open' } }),
  fn('model_get', 'Read the model being built: parts, materials, size. With part_id (a mesh part) it also lists vertices (index and position in the part\'s space), optionally only those in a where region.', { part_id: { type: 'string' }, where: REGION, limit: { type: 'integer', description: 'max vertices to list (default 150, max 300)' } }),
  fn('model_add_part', 'Add a shape to the model. Loft parameters: sections (cross-sections), axis (y up, or x / z to stack sideways), caps, segments. Sweep parameters: path, radii, curve_samples, segments. Position is the part center in meters (floor y = 0); omit it to stand the part on the floor at the center. "loft" (smooth shell through cross-sections) and "sweep" (tube along a path) make editable meshes in model space for organic shapes and legs.', {
    shape: { type: 'string', enum: ['box', 'cylinder', 'sphere', 'cone', 'torus', 'tube', 'wedge', 'plane', 'extrude', 'lathe', 'loft', 'sweep'] },
    sections: { type: 'array', description: 'loft: cross-sections in order along the axis. y (or t) = position along the axis (m), rx/rz = half size in the section plane, cx/cz = center offset, n = squareness (2 ellipse, 4 rounded square). Or points [[a,b],...] = a free closed outline instead of rx/rz/n (point counts may differ between sections).', items: { type: 'object', properties: { y: { type: 'number' }, t: { type: 'number', description: 'same as y' }, rx: { type: 'number' }, rz: { type: 'number' }, cx: { type: 'number' }, cz: { type: 'number' }, n: { type: 'number' }, points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } } } } },
    axis: { type: 'string', enum: ['x', 'y', 'z'], description: 'loft: the direction the sections stack along (default y = upward; z = front to back for backrests and arms)' },
    curve_samples: { type: 'integer', description: 'sweep: > 0 (e.g. 24) bends the path through its points as a smooth curve; radii follow it' },
    segments: { type: 'integer', description: 'loft: points around each section (default 32); sweep: around the tube (default 16)' },
    caps: { type: 'string', enum: ['both', 'top', 'bottom', 'none'], description: 'loft: close the ends (none = open shell)' },
    path: { type: 'array', description: 'sweep: 3D points [x, y, z] of the tube center line', items: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } },
    radii: { description: 'sweep: radius (number), [start, end], or one per path point; each may be [rx, rz] for an oval', anyOf: [{ type: 'number' }, { type: 'array', items: { anyOf: [{ type: 'number' }, { type: 'array', items: { type: 'number' } }] } }] },
    name: { type: 'string' }, params: { type: 'object', description: 'shape params in meters with exact names (r, h, w, d, rTop, rBottom, R, tube, thickness, depth, bevel, segments); wrong names return an error. Call model_guide for the list per shape.' },
    points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, description: 'extrude outline or lathe profile' },
    plane: { type: 'string', enum: ['floor', 'front'], description: 'extrude outline plane' },
    position: vec(3, '[x, y, z]'), rotation: vec(3, 'degrees [x, y, z]'), scale: vec(3, '[x, y, z]'), material: { type: 'string', description: 'material slot name (created if missing)' },
  }, ['shape']),
  fn('model_update_part', 'Change a model part. Only the given fields change; params merge.', {
    id: { type: 'string' }, name: { type: 'string' }, params: { type: 'object' }, points: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
    position: vec(3, '[x, y, z]'), rotation: vec(3, 'degrees'), scale: vec(3, '[x, y, z]'), material: { type: 'string' }, hidden: { type: 'boolean' },
    locked: { type: 'boolean', description: 'a locked part cannot be moved, edited or deleted' }, group: { type: 'string', description: 'group name (empty string = leave the group)' },
  }, ['id']),
  fn('model_remove_parts', 'Delete model parts.', { ids: { type: 'array', items: { type: 'string' } } }, ['ids']),
  fn('model_copy_parts', 'Duplicate parts with an offset, make a row (count + offset), or make mirrored copies across the model center. mirror "x" = left/right, "z" = front/back; ["x","z"] makes 3 copies of each part (4 legs from 1). Meshes, lofts and sweeps are mirrored for real.', {
    ids: { type: 'array', items: { type: 'string' } }, offset: vec(3, '[x, y, z] meters between copies'), mirror: { anyOf: [{ type: 'string', enum: ['x', 'y', 'z'] }, { type: 'array', items: { type: 'string', enum: ['x', 'y', 'z'] } }] },
    copies: { type: 'object', description: 'with mirror: change single copies, keyed by copy. With ["x","z"] the keys are "x" (other side), "z" (front/back) and "xz" (diagonal). Each: {mirror: false = carry across without flipping the shape, rotate: [x,y,z] extra degrees in world axes (a rear leg leaning more), pivot: "top" (default, keeps a leg on the shell) | "center" | "bottom" | [x,y,z], offset: [x,y,z] meters}. Example: {"z":{"rotate":[6,0,0]},"xz":{"rotate":[6,0,0]}}' },
    about: { type: 'number', description: 'mirror: position of the mirror plane on its axis (default 0 = model center)' }, count: { type: 'integer', description: 'with offset: total number in the row including the original' },
  }, ['ids']),
  fn('model_seat_legs', 'Set legs on the underside of a shell: finds where straight up from each leg top meets the (curved) shell surface and makes the leg longer or shorter (foot stays on the floor) or slides it in height until the top touches it, sunk a little (sink, default 0.002 m) so no gap or poke-through shows. Legs whose top is outside the shell outline are reported in skipped. Returns the new top, foot height (foot_y: check it is 0 or use model_drop_to_floor) and the surface normal.', {
    leg_ids: { type: 'array', items: { type: 'string' } }, shell_id: { type: 'string', description: 'the shell, seat or body the legs hang from' }, sink: { type: 'number', description: 'meters the leg top goes into the shell (0-0.02)' },
    keep_foot: { type: 'boolean', description: 'keep the foot where it is and make the leg longer or shorter (default: yes when the foot stands on the floor, y = 0, and the leg is not rotated). false slides the whole leg up or down.' },
  }, ['leg_ids', 'shell_id']),
  fn('model_leg_fittings', 'Add the small parts of a metal leg: cap = a round flat dome under the foot (default radius 1.3 x foot radius, height 0.8 x radius) and plate = a small round disc on the shell underside under the leg top, tilted to the surface and sunk so its rim meets the curve. Run model_seat_legs first. Parts are named "<leg> cap" and "<leg> plate" and take the leg material and group. cap:false or plate:false skips one; plate needs shell_id.', {
    leg_ids: { type: 'array', items: { type: 'string' } }, shell_id: { type: 'string' },
    cap: { anyOf: [{ type: 'boolean', enum: [false] }, { type: 'object', properties: { radius: { type: 'number' }, height: { type: 'number', description: 'total height of the dome' }, material: { type: 'string' } } }] },
    plate: { anyOf: [{ type: 'boolean', enum: [false] }, { type: 'object', properties: { radius: { type: 'number' }, thickness: { type: 'number' }, material: { type: 'string' } } }] },
    sink: { type: 'number', description: 'meters the plate sinks into the shell (default 0.0015)' },
  }, ['leg_ids']),
  fn('model_material', 'Create or change a material slot of the model (same fields as set_material).', {
    slot: { type: 'string' }, texture: { type: ['string', 'null'] }, finish: { type: 'string' }, color: { type: 'string' }, material: { type: 'string', enum: ['matte', 'wood', 'metal', 'fabric', 'glossy', 'glass'] },
    roughness: { type: 'number' }, metalness: { type: 'number' }, opacity: { type: 'number' }, clearcoat: { type: 'number' }, sheen: { type: 'number' }, glow: { type: 'number' },
    bump: { type: 'number' }, scale_cm: { type: 'number' }, rotation: { type: 'number' },
    sheen_roughness: { type: 'number', description: 'softness of the sheen 0-1: low = tight bright rim (velvet 0.3-0.5), high = broad soft glow (linen)' }, sheen_color: { type: 'string', description: '#rrggbb of the sheen glow (default: a lighter tone of the color)' }, stretch: { type: 'number', description: 'stretch the texture along its height, 0.25-4 (1 = as photographed)' }, shift: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[u, v] slide the texture, as a fraction 0-1 of one repeat' }, mirror: { type: 'boolean', description: 'mirror every other repeat so the seams of a photo vanish' },
    rename_to: { type: 'string' },
  }, ['slot']),
  fn('model_edit_mesh', 'Polygon edit of one part (primitives convert to a mesh automatically). Basic: convert; extrude / inset faces; move_vertices by index. Organic: subdivide (round it, levels 1-3; keep_creases + crease_angle or crease_selection keep those folds sharp, the rest goes soft); shading (smooth true/false); solidify (wall thickness, offset -1 inward / 1 outward / 0 both); delete_faces (faces or where; opens a shell); select (list vertices in a where region, with bounds); transform (move/scale/rotate the vertices in where, soft = fade distance, smooth = relax passes after); grab (soft brush: center [x,y,z], radius, soft falloff, delta/scale/rotate; smooths the area afterwards unless preserve_shape is false; refine 1-2 splits only the faces under the brush first); bevel (width: cut every edge back); round_edges (width, levels: bevel + subdivide = soft rounded edges); bend; taper; twist; displace; relax (smooth bumps and waves; more iterations flatten longer waves; keep_size, pin_border, crease_angle); smooth_region (relax only inside where; the open rim of a shell is smoothed along itself so wavy edges straighten, the edge of where stays fixed, crease_angle keeps seams; the result has smoothing.roughness_mm before and after and max_move_mm so you can see it worked); refine (split only the faces inside where, levels 1-3: more points to pull, same shape); clamp (flatten beyond a level). Coordinates are in the part\'s own space (see bounds in model_get).', {
    id: { type: 'string' }, op: { type: 'string', enum: ['convert', 'extrude', 'inset', 'move_vertices', 'subdivide', 'shading', 'solidify', 'delete_faces', 'select', 'transform', 'grab', 'bevel', 'round_edges', 'bend', 'taper', 'twist', 'displace', 'relax', 'smooth_region', 'refine', 'clamp'] },
    faces: { type: 'array', items: { type: ['string', 'integer'] }, description: 'face indices or directions like "+y" (top), "-y", "+x", "-x", "+z" (front), "-z"' },
    distance: { type: 'number' }, amount: { type: 'number', description: 'inset in meters; displace: offset in meters at the extent' },
    vertices: { type: 'array', items: { type: 'integer' } }, delta: vec(3, '[dx, dy, dz] meters'),
    where: REGION, soft: { type: 'number', description: 'meters of soft fade around the region edge (proportional edit); 0 = hard' },
    levels: { type: 'integer', description: 'subdivide / round_edges: 1-3' }, smooth: { anyOf: [{ type: 'boolean' }, { type: 'integer' }], description: 'shading: true/false; transform: relax passes after the move (0-5); grab: relax passes (0-12)' },
    center: { anyOf: [{ type: 'number' }, { type: 'array', items: { type: 'number' } }], description: 'grab: [x, y, z] point to pull from; bend: number (offset of the bend center); taper/twist/displace: [a, b] center of the shape in the two other axes' }, radius: { type: 'number', description: 'grab: fully moved radius around center (default 0)' }, width: { type: 'number', description: 'bevel / round_edges: how far each edge is cut back, meters' }, segments: { type: 'integer', description: 'bevel: 1 = flat chamfer, 3+ = round' },
    thickness: { type: 'number', description: 'solidify: wall in meters' }, offset: { type: 'number', description: 'solidify: -1 inward, 0 centered, 1 outward' },
    scale: vec(3, 'transform: [sx, sy, sz] factors around pivot'), rotate: vec(3, 'transform: degrees [x, y, z] around pivot'), pivot: vec(3, 'transform pivot; default the region center'),
    axis: { type: 'string', enum: ['x', 'y', 'z'], description: 'bend/taper/twist: the length axis; displace/clamp: the axis that moves' },
    toward: { type: 'string', enum: ['x', 'y', 'z'], description: 'bend: the axis it curls toward' },
    angle: { type: 'number', description: 'bend/twist: degrees over the range' }, from: { type: 'number' }, to: { type: 'number' },
    from_scale: { type: 'number' }, to_scale: { type: 'number', description: 'taper: scale of the other two axes at the start and at the end' },
    by: { type: 'string', enum: ['x', 'y', 'z', 'radial'], description: 'displace: grow the offset with this coordinate' }, power: { type: 'number', description: 'displace: curve (2 = parabola)' },
    extent: { type: 'number', description: 'displace: coordinate distance where the full amount applies (default half the size)' }, signed: { type: 'boolean' },
    iterations: { type: 'integer', description: 'relax / smooth_region: passes (1-60, default 3 / 8)' }, strength: { type: 'number', description: 'relax: 0-1' },
    preserve_shape: { type: 'boolean', description: 'grab: smooth the pulled area afterwards so no ripples stay (default true; smooth sets the number of passes, default 4)' }, refine: { type: 'integer', description: 'grab: split the faces under the brush this many times first (0-2)' },
    keep_size: { type: 'boolean', description: 'relax: compensate shrinking (keeps size, but long waves survive)' }, pin_border: { type: 'boolean', description: 'relax: points on the edge of where do not move' }, pin_open_edges: { type: 'boolean', description: 'relax: keep the open edge (rim) of a shell fixed. Default false: the rim is smoothed along itself, so a wavy rim straightens and keeps its length' }, crease_angle: { type: 'number', description: 'relax / smooth_region / grab / subdivide: folds sharper than this many degrees stay fixed' },
    keep_creases: { type: 'boolean', description: 'subdivide: keep folds sharper than crease_angle (default 40) crisp' }, crease_selection: { type: 'string', description: 'subdivide: id of an edge selection to keep crisp' }, min: { type: 'number' }, max: { type: 'number', description: 'clamp limits on the axis' },
  }, ['id', 'op']),
  fn('model_boolean', 'Combine two parts into one mesh: union, subtract (cut b out of a), intersect. Each part\'s position, rotation and scale are applied first, so the cut is where the parts appear.', { a: { type: 'string' }, b: { type: 'string' }, op: { type: 'string', enum: ['union', 'subtract', 'intersect'] }, drop_to_floor: { type: 'boolean' } }, ['a', 'b', 'op']),
  fn('model_cut_plane', 'Cut a part with a flat plane (model space, meters) and close the cut. Easy way to make a flat top, a slanted front or a notch; keep both splits one part into two. Use axis + at ({axis:"y", at:0.45, keep:"below"}), or point + normal for a tilted plane. keep "below" keeps the side opposite the normal.', {
    id: { type: 'string' }, axis: { type: 'string', enum: ['x', 'y', 'z'] }, at: { type: 'number', description: 'with axis: position of the plane on that axis' },
    point: vec(3, 'a point on the plane'), normal: vec(3, 'plane direction; with keep, the side it points into is the one that is cut away when keep is "below"'),
    plane: { type: 'object', description: 'same as point + normal: {origin:[x,y,z], normal:[x,y,z]}', properties: { origin: vec(3, 'a point on the plane'), normal: vec(3, 'direction') } },
    keep: { type: 'string', enum: ['above', 'below', 'both'], description: 'which side stays (above = the side the normal points to); both splits the part into two parts' }, drop_to_floor: { type: 'boolean', description: 'afterwards put the part on the floor' },
  }, ['id', 'keep']),
  fn('model_cut_curve', 'Cut a part with a drawn outline pushed straight through it: a scoop in front of a seat, a notch, a curved front. plane "yz" = side view (points are [y, z]), "xy" = front view ([x, y]), "xz" = plan view ([x, z]); model space, meters. Make the outline bigger than the part where the cut should run out of the edge. smooth (default true) rounds the corners into a curve.', {
    id: { type: 'string' }, plane: { type: 'string', enum: ['xy', 'yz', 'xz'] }, points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
    mode: { type: 'string', enum: ['remove', 'keep'], description: 'remove (default) cuts the outline away; keep keeps only what is inside' }, smooth: { type: 'boolean' }, drop_to_floor: { type: 'boolean' },
  }, ['id', 'plane', 'points']),
  fn('model_drop_to_floor', 'Put the model on the floor: the lowest point of the given parts (default all) goes to y = 0. By default parts keep their positions relative to each other; each:true drops every part on its own.', { ids: { type: 'array', items: { type: 'string' } }, each: { type: 'boolean' } }),
  fn('model_vertices', 'List the points (vertices) of a mesh part with their numbers and positions in the part space, to use with model_edit_mesh move_vertices. where filters by region, nearest [x,y,z] sorts by distance to a point, limit/offset page through them.', {
    part_id: { type: 'string' }, where: REGION, nearest: vec(3, '[x, y, z]'), limit: { type: 'integer' }, offset: { type: 'integer' },
  }, ['part_id']),
  fn('model_collections', 'List the valid values for model_save: every collection (id, name, editable) with the product types (category) and spaces it allows, what the open model has set, and what is still missing. Call this before model_save when you do not know the values.'),
  fn('model_select', 'Select points (vertex), edges or faces of a mesh part by a region, without knowing their numbers. by "box": region {x,y,z: [min,max], ax,ay,az: range of the absolute value so both sides are picked}; by "sphere": region {center:[x,y,z], radius}; by "plane": region {point, normal, side: above|below|both, thickness}; by "sharp_edges" (kind edge): the folds sharper than angle degrees; by "boundary": the open edge loops (rim) of a shell or bowl (kind edge by default; loop "highest", "lowest", "all" or a number; use it to round, thicken or pull the mouth of a shell); by "side" (faces of a shell made with model_shell): side "inner" (the skin facing the hollow), "outer" or "rim" (the thin wall around the opening), to give each skin its own material with model_assign_material; by "slot": the faces that use material slot `slot`; by "all". Part space, meters (read bounds with model_get). mode replace | add | subtract combines with selection (default: the one on screen). Returns the selection id and the count; the selection also shows in the app. Example, both side wings above 60 cm: by box, region {y:[0.6,null], ax:[0.2,null]}.', {
    part_id: { type: 'string' }, by: { type: 'string', enum: ['box', 'sphere', 'plane', 'sharp_edges', 'boundary', 'side', 'slot', 'all'] }, side: { type: 'string', enum: ['inner', 'outer', 'rim'], description: 'by side: which skin of the shell' }, slot: { type: 'string', description: 'by slot: the material slot' }, loop: { anyOf: [{ type: 'string', enum: ['highest', 'lowest', 'all'] }, { type: 'integer' }], description: 'boundary: which rim loop (default all)' }, kind: { type: 'string', enum: ['vertex', 'edge', 'face'] },
    region: { type: 'object', description: 'depends on by (see above)' }, angle: { type: 'number', description: 'sharp_edges: degrees (default 40)' },
    mode: { type: 'string', enum: ['replace', 'add', 'subtract'] }, selection: { type: 'string', description: 'selection id to add to or subtract from' },
  }, ['part_id', 'by']),
  fn('model_assign_material', 'Give some faces of a mesh part their own material: velvet on the inside and leather on the outside of a shell. Say which faces with side ("inner", "outer" or "rim" of a shell made with model_shell) or selection (faces from model_select). slot = the material slot; a new name creates it, and color / material / texture / finish / sheen... set its look (same fields as model_material). clear:true (with or without slot) puts those faces back on the part\'s own material. The part then has material zones: model_get lists them, model_select by "slot" picks them again, and subdivide, cuts, bevels and mirrors keep them. Example: model_assign_material {part_id, side:"inner", slot:"Velvet", color:"#1f5d4a", material:"fabric", sheen:0.8} then {part_id, side:"outer", slot:"Leather", finish:"matte", color:"#8a5a3c"}.', {
    part_id: { type: 'string' }, side: { type: 'string', enum: ['inner', 'outer', 'rim'] }, selection: { type: 'string', description: 'a faces selection id (model_select)' }, band_width: { type: 'number', description: 'with side: only the faces of that skin within this many meters of the rim wall (the fabric that wraps over the edge and down the outside, e.g. 0.12). Needs a shell with a rim.' }, slot: { type: 'string' }, clear: { type: 'boolean' },
    color: { type: 'string' }, material: { type: 'string', enum: ['matte', 'wood', 'metal', 'fabric', 'glossy', 'glass'] }, texture: { type: ['string', 'null'] }, finish: { type: 'string' },
    roughness: { type: 'number' }, sheen: { type: 'number' }, bump: { type: 'number' }, scale_cm: { type: 'number' }, rotation: { type: 'number' },
  }, ['part_id']),
  fn('model_seam', 'Press a small stitched groove (a seam) into a mesh part along a line: the curved join between a wing and the body, a panel line. Say where with: by + region (the exact border of a region on the surface, written like model_select: by "box" / "sphere" / "plane" with its region; the surface is split finer along it so the seam is smooth, best for a curved join), cut_plane {point, normal} (a straight line where a plane cuts the surface), path (points [x,y,z] in the part\'s own space, pulled onto the surface; closed:true makes a loop) or selection (edges from model_select kind "edge", or faces: the seam follows the border of the selected faces, steppier). side "outer" or "inner" presses only that skin of a shell (model_shell). width = groove width in meters (0.008 = 8 mm), depth in meters (0.003 = 3 mm; at most twice the width). slot (+ color) gives the groove faces their own darker material, like thread. The surface gets finer along the line only. Selections of this part are out of date afterwards. Example: model_seam {part_id, by:"box", region:{ax:[0.25,null], y:[0.35,null]}, side:"outer", width:0.008, depth:0.003, slot:"Thread", color:"#1c1612"}.', {
    part_id: { type: 'string' }, by: { type: 'string', enum: ['box', 'sphere', 'plane'], description: 'with region: follow the border of this region' }, region: { type: 'object', description: 'same as model_select' }, cut_plane: { type: 'object', properties: { point: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, normal: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } }, required: ['point', 'normal'] }, path: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } }, closed: { type: 'boolean' }, selection: { type: 'string', description: 'edges or faces selection id (model_select)' },
    side: { type: 'string', enum: ['inner', 'outer'] }, width: { type: 'number', description: 'meters, e.g. 0.008' }, depth: { type: 'number', description: 'meters, e.g. 0.003' },
    slot: { type: 'string', description: 'material slot for the groove (created if new)' }, color: { type: 'string', description: '#rrggbb of a new slot' },
  }, ['part_id', 'width', 'depth']),
  fn('model_piping', 'Run a thin cord (piping, welt) along an edge as a NEW part: around the top of a cushion, along the rim of a shell, along a seam. Say where with selection (edges from model_select, or faces: the cord follows their border), by + region (the exact border of a box / sphere / plane region, like model_select), cut_plane {point, normal} (where a plane cuts the surface), rim "outer" | "inner" | "middle" (the rim of a shell, or the open edge of a surface) or path (points in the part\'s own space; closed:true for a loop). radius in meters (0.004 = a cord 8 mm thick). offset = how far out of the surface it sits along the normal (0 = centered on the edge; half the radius sits it on top). side "outer" | "inner" decides which skin counts as out. slot names its material (default: a copy of the part\'s own material, change it with color or model_material). Returns the new part id. Example: model_piping {part_id, rim:"outer", radius:0.004, slot:"Piping", color:"#d8c9a8"}.', {
    part_id: { type: 'string' }, selection: { type: 'string', description: 'edges or faces selection id (model_select)' }, by: { type: 'string', enum: ['box', 'sphere', 'plane'] }, region: { type: 'object', description: 'with by: same as model_select' }, cut_plane: { type: 'object', properties: { point: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, normal: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } }, required: ['point', 'normal'] }, rim: { type: 'string', enum: ['outer', 'inner', 'middle'] }, path: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } }, closed: { type: 'boolean' },
    radius: { type: 'number', description: 'meters, e.g. 0.004' }, offset: { type: 'number', description: 'meters out of the surface (default 0)' }, side: { type: 'string', enum: ['inner', 'outer'] },
    slot: { type: 'string' }, color: { type: 'string', description: '#rrggbb of a new slot' }, name: { type: 'string' }, segments: { type: 'integer', description: 'sides around the cord (default 12)' },
  }, ['part_id', 'radius']),
  fn('model_list_selection', 'List a selection: its kind, count, bounds and the numbers and positions of its items (points, edges or faces).', { selection: { type: 'string', description: 'default: the one on screen' }, limit: { type: 'integer' }, offset: { type: 'integer' } }),
  fn('model_grow_selection', 'Make a selection larger by whole rings of neighbors (steps times). Returns the new count.', { selection: { type: 'string' }, steps: { type: 'integer' } }),
  fn('model_shrink_selection', 'Make a selection smaller by removing its outer ring (steps times).', { selection: { type: 'string' }, steps: { type: 'integer' } }),
  fn('model_move_selection', 'Move a selection; the area around it follows and fades out like pushing clay. falloff smooth (gentle S-curve), linear, sharp (narrow bump near the selection) or none (only the selection). radius = how far, in meters, the pull reaches around the selection. smooth = 0-5 relax passes afterwards. Example, lift both wings: model_select then delta [0,0.08,0], falloff smooth, radius 0.15.', {
    selection: { type: 'string', description: 'default: the one on screen' }, delta: vec(3, '[dx, dy, dz] meters, in the part space'), falloff: { type: 'string', enum: ['smooth', 'linear', 'sharp', 'none'] }, radius: { type: 'number' }, smooth: { type: 'integer' },
  }, ['delta']),
  fn('model_subdivide', 'Round a mesh into a smooth surface: every level makes four times the faces (level 1-3). keep_creases keeps the folds sharper than crease_angle degrees (default 40) crisp; crease_selection keeps the edges of an edge selection crisp. Do this before bends and sculpting.', {
    part_id: { type: 'string' }, level: { type: 'integer', description: '1-3' }, keep_creases: { type: 'boolean' }, crease_angle: { type: 'number' }, crease_selection: { type: 'string', description: 'id of a selection of edges' },
  }, ['part_id']),
  fn('model_loft', 'Join outlines placed anywhere into one surface. Each section: outline = points [[a,b],...] (closed polygon; equal point counts keep corners) or {rx, rz, n, arc:[from,to]} (ellipse / rounded square; with arc only that part of it, in degrees: 0 = +x, 90 = +z, -90 = the back), position [x,y,z], rotation degrees [x,y,z], scale (a number or [across, along]), tilt (degrees, leans the section back with negative values). A section is flat in its own plane (a, b = x, z; the plane faces up unless rotated). closed joins the last section back to the first (a ring); open makes a band from arcs or open lines (a backrest that wraps around the sitter) instead of a closed tube; smooth (default) bends the surface smoothly through the sections; caps closes the ends. The sections are kept, so model_edit_loft_section can change one later. Example shell: round small base, wide oval body, flared rim at three heights. Example curved back: three arcs {rx:0.3, rz:0.25, arc:[-150,-30]} at heights 0.4, 0.6, 0.8, the top one smaller and tilted 25, open true, then model_shell.', {
    sections: { type: 'array', minItems: 2, items: { type: 'object', properties: { outline: { anyOf: [{ type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } }, { type: 'object', properties: { rx: { type: 'number' }, rz: { type: 'number' }, n: { type: 'number' }, arc: vec(2, '[from, to] degrees') }, required: ['rx'] }] }, position: vec(3, '[x, y, z]'), rotation: vec(3, 'degrees'), scale: { anyOf: [{ type: 'number' }, vec(2, '[across, along]')] }, tilt: { type: 'number', description: 'degrees about the section\'s own x axis' } }, required: ['outline'] } },
    open: { type: 'boolean', description: 'a band (arcs / open lines) instead of a closed tube' }, closed: { type: 'boolean' }, smooth: { type: 'boolean' }, caps: { type: 'boolean' }, segments: { type: 'integer', description: 'points around each section (default 32)' }, name: { type: 'string' }, material: { type: 'string' },
  }, ['sections']),
  fn('model_sweep', 'Run an outline along a path: tubes, bars, frames, a tapered, slightly bent leg. profile = points [[a,b],...] or {rx, rz, n}; a runs across the path, b along the other side. path [[x,y,z],...]. scale_along [start factor, end factor] tapers it; twist = degrees turned along the path; closed makes the path a loop (a frame); curve_samples (e.g. 24) smooths the path through its points.', {
    profile: { anyOf: [{ type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } }, { type: 'object', properties: { rx: { type: 'number' }, rz: { type: 'number' }, n: { type: 'number' } }, required: ['rx'] }] },
    path: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } },
    scale_along: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, twist: { type: 'number' }, closed: { type: 'boolean' }, curve_samples: { type: 'integer' }, caps: { type: 'boolean' }, segments: { type: 'integer' }, name: { type: 'string' }, material: { type: 'string' },
  }, ['profile', 'path']),
  fn('model_undo', 'Go back steps in Model mode (default 1). One tool call is one step, so a failed attempt is undone with model_undo {steps: 1}.', { steps: { type: 'integer' } }),
  fn('model_redo', 'Redo steps that were undone.', { steps: { type: 'integer' } }),
  fn('model_checkpoint', 'Save the parts and materials under a name to come back to later with model_restore. Without a name it lists the checkpoints. delete:true removes one.', { name: { type: 'string' }, delete: { type: 'boolean' } }),
  fn('model_restore', 'Bring back a checkpoint (one undo step, so it can be undone). Without a name it lists the checkpoints.', { name: { type: 'string' } }),
  fn('model_fit_to_size', 'Scale parts so their combined size is the given width (x), height (y), depth (z); null keeps an axis. Scales about the middle of the footprint at floor level, so the model stays standing. mode stretch (default) scales each axis on its own; fit keeps proportions. Use model_measure with target_cm to see how far off a model is.', {
    part_id: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } }, all: { type: 'boolean' },
    size_cm: { type: 'array', items: { type: ['number', 'null'] }, minItems: 3, maxItems: 3, description: '[width, height, depth] centimeters' }, size_m: { type: 'array', items: { type: ['number', 'null'] }, minItems: 3, maxItems: 3 }, mode: { type: 'string', enum: ['stretch', 'fit'] },
  }),
  fn('model_bevel', 'Round or chamfer edges. Whole part by default; selection = a selection of edges (or faces / points) limits it. width = how far each edge is cut back (meters, e.g. 0.01); segments 1 = flat chamfer, 3 or more = a round edge that catches light (cushion edges, shell rims). Select whole edge loops: a bevel that stops mid-surface leaves a small bump.', {
    part_id: { type: 'string' }, width: { type: 'number' }, segments: { type: 'integer', description: '1-8, default 1' }, selection: { type: 'string', description: 'id of a selection (model_select)' },
  }, ['part_id', 'width']),
  fn('model_shell', 'Give a surface an even thickness: a 3 cm upholstered shell around an edge, a bowl wall. direction "in" grows inward, "out" outward, "both" half each side. open = faces to remove first (directions like "+y" or face numbers; open_selection = a selection of faces), so the opening shows the wall. Rolled edge: rim_thickness makes the wall grow to that thickness toward the open edge over blend meters (a thin shell with a thick, soft rim), and rim "round" closes the edge with a half-round roll (rim_segments, default 4) instead of a sharp flat cut. Needs an open edge: open a face, or shell a surface that is already open. Cut the shape first (model_cut_plane, model_cut_curve, delete faces), then shell: the rolled edge follows the cut edge and is smoothed along it.', {
    part_id: { type: 'string' }, thickness: { type: 'number', description: 'meters, e.g. 0.03' }, direction: { type: 'string', enum: ['in', 'out', 'both'] },
    open: { type: 'array', items: { type: ['string', 'integer'] } }, open_selection: { type: 'string' },
    rim_thickness: { type: 'number', description: 'wall thickness at the open edge, meters' }, blend: { type: 'number', description: 'meters over which the wall grows toward the edge (default 0.08)' }, rim: { type: 'string', enum: ['round', 'flat'] }, rim_segments: { type: 'integer', description: 'steps in the round (2-12)' },
  }, ['part_id', 'thickness']),
  fn('model_deform', 'Deform a whole part along an axis. type taper (amount = how much narrower the far end is: 0.4 = 60% size, negative flares; end "min" narrows the low end, e.g. a foot), bend (amount = degrees, toward = the axis it curls to, default z for y), twist (degrees), stretch (amount 0.2 = 20% longer). range [from, to] limits it along the axis in the part space (null = open end). bend and twist need a dense mesh: model_subdivide first.', {
    part_id: { type: 'string' }, type: { type: 'string', enum: ['taper', 'bend', 'twist', 'stretch'] }, axis: { type: 'string', enum: ['x', 'y', 'z'], description: 'the direction along the part' }, amount: { type: 'number' },
    range: { type: 'array', items: { type: ['number', 'null'] }, minItems: 2, maxItems: 2 }, toward: { type: 'string', enum: ['x', 'y', 'z'] }, end: { type: 'string', enum: ['min', 'max'] },
  }, ['part_id', 'type', 'axis', 'amount']),
  fn('model_mirror', 'Mirror a part across a plane (x = left/right, z = front/back) at about (default 0). merge true joins the part and its mirror image into ONE seamless mesh (build half a chair, get a whole one). Without merge the image is a separate copy.', {
    part_id: { type: 'string' }, axis: { type: 'string', enum: ['x', 'y', 'z'] }, merge: { type: 'boolean' }, about: { type: 'number' },
  }, ['part_id', 'axis']),
  fn('model_array', 'Repeat parts: count = total including the original. offset [x,y,z] = a row with that step; around_axis {axis, center [x,y,z], angle} = a circle (angle 360 = full circle): chairs around a table, legs of a star base.', {
    ids: { type: 'array', items: { type: 'string' } }, part_id: { type: 'string' }, count: { type: 'integer' }, offset: vec(3, 'step between copies'),
    around_axis: { type: 'object', properties: { axis: { type: 'string', enum: ['x', 'y', 'z'] }, center: vec(3, 'a point on the axis'), angle: { type: 'number' } }, required: ['axis'] },
  }, ['count']),
  fn('model_compare', 'Compare the model with the reference picture of one view and get a score. Returns a difference picture (green where model and picture agree, red where only the model is, blue where only the picture is, yellow and magenta outlines), the model overlaid on the picture, and the picture beside the model, plus numbers: match_pct (share of the combined shape where they agree), only_model_pct, only_reference_pct, the size of each in cm, delta_cm (model minus picture: width, height), shift_cm and advice in words ("the model is 5 cm too short"). The picture needs a plain background and a closed outline so the object can be found. Add the picture with model_reference first and set its real width_m so sizes are right; fix the biggest difference, compare again.', { view: { type: 'string', enum: ['front', 'side', 'top'] } }, ['view']),
  fn('model_loop_cut', 'Add loops of edges across a strip of quads, to get points exactly where you want to pull. Where: edge (a number), selection (an edge selection; its first edge), or near [x,y,z] (a point close to the edge; the loop goes through that point unless position is given). position 0-1 runs along the starting edge; at {axis, value} places the loop by a coordinate; count = how many evenly spaced loops. The new points are selected for model_move_selection.', {
    part_id: { type: 'string' }, edge: { type: 'integer' }, selection: { type: 'string' }, near: vec(3, 'point in the part space'), count: { type: 'integer' }, position: { type: 'number' },
    at: { type: 'object', properties: { axis: { type: 'string', enum: ['x', 'y', 'z'] }, value: { type: 'number' } }, required: ['axis', 'value'] },
  }, ['part_id']),
  fn('model_split_faces', 'Split faces into smaller quads (same shape, more points): a selection of faces, a where region, or every face. levels 1-3.', { part_id: { type: 'string' }, selection: { type: 'string' }, where: REGION, levels: { type: 'integer' } }, ['part_id']),
  fn('model_align', 'Line parts up on one axis by their world boxes: mode min (lowest side), center, or max (highest side), to the group (default), to another part (to: part id), or to a number (to: meters). Locked parts stay put. For the floor use model_drop_to_floor.', {
    ids: { type: 'array', items: { type: 'string' } }, all: { type: 'boolean' }, axis: { type: 'string', enum: ['x', 'y', 'z'] }, mode: { type: 'string', enum: ['min', 'center', 'max'] }, to: { anyOf: [{ type: 'string' }, { type: 'number' }], description: '"group" (default), a part id, or a coordinate in meters' },
  }, ['axis', 'mode']),
  fn('model_snap', 'Move a part so one of its anchors lands exactly on an anchor of another part: a leg top on the underside of the shell. Anchor = a type string or {type, ...}: center, top, bottom, left (-x), right (+x), front (+z), back (-z), corner {corner:{x:"min|max",y,z}}, vertex / edge_mid / face_center (nearest to near [x,y,z] in world space), point {point}. axes limits which coordinates move (["y"] sits it down without sliding sideways); offset [x,y,z] adds a gap.', {
    part_id: { type: 'string' }, from: { anyOf: [{ type: 'string' }, { type: 'object' }], description: 'anchor on part_id' }, to_part: { type: 'string' }, to: { anyOf: [{ type: 'string' }, { type: 'object' }], description: 'anchor on to_part' },
    axes: { type: 'array', items: { type: 'string', enum: ['x', 'y', 'z'] } }, offset: vec(3, '[x, y, z] meters'),
  }, ['part_id', 'from', 'to_part', 'to']),
  fn('model_cushion', 'Add a seat cushion as one smooth mesh: a plan outline, a thickness, a rounded edge all round, and a dome on top. outline = {rx, rz} half width / half depth (n = squareness 2 oval .. 4 rounded square; flat_sides 0-1 flattens left and right; flat_front / flat_back 0-1 flatten one end; taper -0.5..0.5 makes the front wider (+) or narrower; skew -0.5..0.5 moves the widest point forward (+) or back), or points [[x,z],...] (+z = front). at = [x, y, z] of the middle of its underside. Then model_fit_inside to seat it in a shell.', {
    outline: { anyOf: [{ type: 'object', properties: { rx: { type: 'number' }, rz: { type: 'number' }, n: { type: 'number' }, flat_sides: { type: 'number' }, flat_front: { type: 'number' }, flat_back: { type: 'number' }, taper: { type: 'number' }, skew: { type: 'number' } }, required: ['rx', 'rz'] }, { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } }] },
    thickness: { type: 'number', description: 'meters, at the rim' }, edge: { type: 'number', description: 'radius of the rounded edge (default 40% of the thickness, at most half)' },
    dome: { type: 'number', description: 'how much the middle of the top rises, meters (0.01-0.03 for a seat)' }, dome_bottom: { type: 'number', description: 'dome of the underside (a loose pillow)' },
    profile: { type: 'string', enum: ['dome', 'pillow'], description: 'dome = round top; pillow = flat middle that rolls off at the edge' },
    at: vec(3, '[x, y, z] middle of the underside'), segments: { type: 'integer' }, edge_steps: { type: 'integer' }, rings: { type: 'integer' }, name: { type: 'string' }, material: { type: 'string' },
  }, ['outline', 'thickness']),
  fn('model_inflate', 'Dome one side of a part: the middle rises by amount, the rim stays where it is (a flat cushion top becomes softly domed). axis y side max = the top. Only points whose surface faces that way move; their distance from the middle is measured against the part\'s own outline, so ovals and squarish cushions dome evenly. keep 0-0.9 keeps an outer band flat. A coarse mesh (a plain cylinder) needs model_subdivide or model_split_faces first.', {
    part_id: { type: 'string' }, amount: { type: 'number', description: 'meters the middle rises (negative = dips in)' },
    axis: { type: 'string', enum: ['x', 'y', 'z'] }, side: { type: 'string', enum: ['max', 'min'] }, profile: { type: 'string', enum: ['dome', 'pillow'] }, keep: { type: 'number' },
  }, ['part_id', 'amount']),
  fn('model_fit_inside', 'Seat a part (a cushion) in the hollow of another (a seat shell, a tray). It finds the seat by itself when the part is not over the shell (or always with find_seat: true), comes to rest on the surface without sinking in, centers in the hollow, and shrinks so it keeps gap from the walls all round (fill: true also grows it, up to 1.5x). Works for a turned or tilted part too: the scaling is horizontal in the world (a tilted part becomes a baked mesh so its tilt is kept). lift raises it (negative sinks it in a little, like a soft cushion). center false keeps its x and z. Returns the gap to the walls (min and max cm), moved_to_seat, and warnings.', {
    part_id: { type: 'string' }, container_id: { type: 'string' }, gap: { type: 'number', description: 'meters to the walls (default 0.01)' }, lift: { type: 'number' },
    center: { type: 'boolean' }, shrink: { type: 'boolean' }, fill: { type: 'boolean' }, find_seat: { type: 'boolean', description: 'go to the lowest flat floor of the container first, wherever the part is' },
  }, ['part_id', 'container_id']),
  fn('model_anchors', 'List the anchor points of a part in world space (center, top, bottom, left, right, front, back, box min and max); with near also the nearest vertex, edge middle and face center. Use it to see what model_snap can aim at.', { part_id: { type: 'string' }, near: vec(3, 'world point') }, ['part_id']),
  fn('model_group', 'Put parts in a named group (hide, show and lock them together with model_set_state group). An empty name takes them out of their group.', { ids: { type: 'array', items: { type: 'string' } }, name: { type: 'string' } }, ['ids']),
  fn('model_set_state', 'Hide, show, lock or unlock parts by ids or by group. Locked parts cannot be moved, edited or deleted until unlocked (lock the legs while shaping the shell). Hidden parts are not exported or saved. reference:false turns an imported reference model into a real part.', {
    ids: { type: 'array', items: { type: 'string' } }, group: { type: 'string' }, hidden: { type: 'boolean' }, locked: { type: 'boolean' }, reference: { type: 'boolean' },
  }),
  fn('model_isolate', 'Hide every part except the given ids or group, to work on one piece (the shell without the cushions). clear:true shows them again. Isolated parts must be shown before model_save.', { ids: { type: 'array', items: { type: 'string' } }, group: { type: 'string' }, clear: { type: 'boolean' } }),
  fn('model_set_uv', 'Set how the material texture lies on parts: the direction of fabric threads or wood grain. grain = the axis the texture runs along (x, y or z); mode box (each face on its own, default), planar (one direction for the whole part, with axis) or wrap (around axis, like a label on a can); rotation degrees; scale [u, v] stretches; offset [u, v] meters. Only the given fields change; reset:true clears it. Texture size is the material scale_cm (model_material).', {
    ids: { type: 'array', items: { type: 'string' } }, all: { type: 'boolean' }, mode: { type: 'string', enum: ['box', 'planar', 'wrap'] }, axis: { type: 'string', enum: ['x', 'y', 'z'] }, grain: { type: 'string', enum: ['x', 'y', 'z'] },
    rotation: { type: 'number' }, scale: vec(2, '[u, v]'), offset: vec(2, '[u, v] meters'), reset: { type: 'boolean' },
  }),
  fn('model_import', 'Bring a GLB or OBJ model into Model mode, as a locked reference guide (default; not exported, not saved) or as editable mesh parts (as "parts"). Give attachment_id (a .glb attached in the app) or url (http(s) or an app path). It is scaled by longest_side_m or size_m [w,h,d] (null = follows the others) and set on the floor at at [x, z]. Up to 60,000 triangles.', {
    attachment_id: { type: 'string' }, url: { type: 'string' }, format: { type: 'string', enum: ['glb', 'obj'] }, as: { type: 'string', enum: ['reference', 'parts'] }, name: { type: 'string' },
    longest_side_m: { type: 'number' }, size_m: { type: 'array', items: { type: ['number', 'null'] }, minItems: 3, maxItems: 3 }, at: vec(2, '[x, z] meters'),
  }),
  fn('model_export', 'Write the model as a GLB or USDZ file (for other programs, AR Quick Look) into the exports folder of this app and return its path. Hidden parts and reference models are left out. textured:true adds the material textures.', { format: { type: 'string', enum: ['glb', 'usdz'] }, textured: { type: 'boolean' } }, ['format']),
  fn('model_find_tool', 'Not sure which Model mode tool to use? Say what you want to do in a few words ("round the edges", "four legs", "line up", "flat top") and get the matching tools with a one-line description and an example call. The same list powers the tool finder in the app (Ctrl/Cmd+K).', { query: { type: 'string' }, limit: { type: 'integer' } }, ['query']),
  fn('model_rim_curve', 'Shape the rim of an open surface (the mouth of a seat shell) by simple numbers (profile: wing, back and front heights) or by a 3D curve: the rim follows the curve\'s height as seen from above, and the surface below follows over reach meters. Give curve as points [x, y, z] in the part space: x and z say where, y the rim height there. High at the wings, a U-shaped dip at the front: [[-0.3,0.55,0],[-0.22,0.5,0.22],[0,0.42,0.3],[0.22,0.5,0.22],[0.3,0.55,0]]. loop "highest" (default), "lowest", "all" or a loop number. mode "offset" adds the curve height to the present rim. smooth (default) bends the curve through its points.', {
    part_id: { type: 'string' }, curve: { type: 'array', minItems: 2, items: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } },
    profile: { type: 'object', description: 'Instead of curve: the rim by plain numbers, meters. wing = height at the two sides (the highest), back = height in the middle of the back, front = height in the middle of the front (the lowest), front_width 0-1 (0 narrow dip, 1 broad scoop, default 0.5), wing_shift 0-40 degrees (wings toward the back). Left out numbers keep the present rim. Example: {wing:0.74, back:0.64, front:0.42, front_width:0.6}. Use it on the open surface BEFORE model_shell.', properties: { wing: { type: 'number' }, back: { type: 'number' }, front: { type: 'number' }, front_width: { type: 'number' }, wing_shift: { type: 'number' } } },
    loop: { anyOf: [{ type: 'string', enum: ['highest', 'lowest', 'all'] }, { type: 'integer' }] }, reach: { type: 'number', description: 'meters the shell below the rim follows (default 0.12; 0 = only the rim)' }, mode: { type: 'string', enum: ['absolute', 'offset'] }, smooth: { type: 'boolean' },
  }, ['part_id']),
  fn('model_lattice', 'Soft grid: put a grid of control points around a part and move some of them. The whole surface follows smoothly, like clay inside a cage. Use it for the big shape of a shell once the parts exist: a rounder back, a deeper bowl, wings that lean outward, a body narrower at the bottom. grid [nx, ny, nz] = control points along x, y and z (2-8 each, default [4,4,4]; the grid covers the part box in the part space, x then y then z). moves = a list of {at:[x,y,z] (the nearest control point), or index:[i,j,k] (0-based), delta:[dx,dy,dz] meters, radius (m): points up to this far from it follow, fading out}. mirror "x" moves the opposite point the other way too (a symmetric chair needs only one side). refine 1-2 splits the faces first so a coarse mesh can bend smoothly. list:true returns every control point with its index and place, so you can choose. Calling it with no moves only lists. Several calls add up; each is one undo step. Example, make the back taller and rounder: model_lattice {part_id, grid:[5,4,5], mirror:"x", moves:[{at:[0,0.7,-0.4], delta:[0,0.04,-0.05], radius:0.25}]}.', {
    part_id: { type: 'string' }, grid: { type: 'array', items: { type: 'integer' }, minItems: 3, maxItems: 3 },
    moves: { type: 'array', items: { type: 'object', properties: { at: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, index: { type: 'array', items: { type: 'integer' }, minItems: 3, maxItems: 3 }, delta: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, radius: { type: 'number' } }, required: ['delta'] } },
    mirror: { type: 'string', enum: ['x', 'y', 'z'] }, refine: { type: 'integer', description: '0-2: split all faces first' }, list: { type: 'boolean' },
  }, ['part_id']),
  fn('model_loft_sections', 'List the sections of a part made with model_loft: outline, position, rotation, tilt, scale of each.', { part_id: { type: 'string' } }, ['part_id']),
  fn('model_edit_loft_section', 'Change sections of a lofted part and rebuild it: lean (tilt), move, shrink, widen, open or rotate each section at its own height. section = a number, a list, or "all". Set values (position, rotation, scale, tilt, rx, rz, n, arc, outline) or add to them (add: {position, rotation, tilt, scale}); ramp:true spreads an added value from none at the first chosen section to the full amount at the last (a back that leans more toward the top). Example, a back that curls inward: section [1,2,3] with add {tilt:-8} ramp true and scale [1,0.9] on the top one. Works only until the mesh is edited by another tool.', {
    part_id: { type: 'string' }, section: { anyOf: [{ type: 'integer' }, { type: 'array', items: { type: 'integer' } }, { type: 'string', enum: ['all'] }] },
    position: vec(3, '[x, y, z]'), rotation: vec(3, 'degrees'), scale: { anyOf: [{ type: 'number' }, vec(2, '[across, along]')] }, tilt: { type: 'number' }, rx: { type: 'number' }, rz: { type: 'number' }, n: { type: 'number' }, arc: vec(2, '[from, to] degrees'),
    outline: { anyOf: [{ type: 'array', items: { type: 'array', items: { type: 'number' } } }, { type: 'object' }] },
    add: { type: 'object', properties: { position: vec(3, '[dx, dy, dz]'), rotation: vec(3, 'degrees'), tilt: { type: 'number' }, scale: { type: 'number', description: 'factor' } } }, ramp: { type: 'boolean' },
  }, ['part_id', 'section']),
  fn('model_bake', 'Apply scale (and, with include_rotation, rotation) of parts into their shape and reset the scale to 1, so the size is real. Primitives become editable meshes. Do it after scaling and before cutting or editing.', {
    ids: { type: 'array', items: { type: 'string' } }, all: { type: 'boolean', description: 'bake every part' }, include_rotation: { type: 'boolean' },
  }),
  fn('model_review', 'Check the open model like a senior modeler would and list what to fix, most important first, each with the tool that fixes it: wrong size against the drawing (target_cm [w,h,d], null skips an axis), not on the floor, parts that float, boxes with sharp edges, coarse curved parts (few points), too many triangles, everything in one default material, default part names, missing save data. It changes nothing and cannot see whether the shape matches the picture, so also use model_capture and model_compare. Call it after the main form is built and again before model_save.', {
    target_cm: { type: 'array', items: { type: ['number', 'null'] }, minItems: 3, maxItems: 3, description: '[width (x), height (y), depth (z)] in centimeters' }, target_m: { type: 'array', items: { type: ['number', 'null'] }, minItems: 3, maxItems: 3 },
  }),
  fn('model_measure', 'Measure parts as they appear in the model (after position, rotation, scale): min, max, size and center in meters for each part and the whole model, and size_cm [width, height, depth]. With target_cm [w, h, d] (null skips an axis) it also reports the difference per axis, e.g. "depth +8 cm, height +14 cm".', {
    part_id: { type: 'string' }, ids: { type: 'array', items: { type: 'string' }, description: 'omit for the whole model' },
    target_cm: { type: 'array', items: { type: ['number', 'null'] }, minItems: 3, maxItems: 3, description: '[width (x), height (y), depth (z)] in centimeters' }, target_m: { type: 'array', items: { type: ['number', 'null'] }, minItems: 3, maxItems: 3 },
  }),
  fn('model_guide', 'Reference for Model mode: exact parameter names of every shape, loft, sweep, mesh operations, cutting, copies, reference images. Call it before modeling. topic "quality" first for anything that must look like a picture or product (measured landmarks, order of work, checks). topic: quality, basics, shapes, loft, sweep, mesh_ops, solids, copies, reference, measure, upholstery (shell skins, material by side, fabric photo, seams, piping), chair, or all.', { topic: { type: 'string' } }),
  fn('model_reference', 'Put a front, side or top picture behind the model (shown only while the camera looks straight along that view: not in a 3D corner view) to model against it. For a side picture say which way the front points (front: "left" or "right"). image is flexible: a file path on this computer (absolute, ~/..., or file://, png/jpg/webp/gif up to 15 MB; read through MCP), a picture pasted in the chat (as a data URL or base64 text, or "latest" for the newest picture attached in the app), an attachment id (att_1), a saved reference id, or a URL. width_m = real width of the whole picture in meters. offset: front/side = [sideways, height of the bottom edge], top = [x, z] of the center.', {
    view: { type: 'string', enum: ['front', 'side', 'top'] }, image: { type: 'string', description: 'file path, data URL, base64, "latest", att_N, saved reference id or URL' }, image_name: { type: 'string', description: 'a name to show for a pasted picture' }, attachment_id: { type: 'string' }, ref_id: { type: 'string' }, url: { type: 'string' },
    width_m: { type: 'number' }, scale: { type: 'number', description: 'multiplies the current picture width' }, offset: vec(2, '[a, b] meters'), opacity: { type: 'number', description: '0.05-1' }, flip: { type: 'boolean', description: 'mirror the picture left-right' }, front: { type: 'string', enum: ['left', 'right'], description: 'side view only: which side of the picture the front of the object (seat edge, face) points to. A new side picture is placed with the front on the right; say "left" if yours faces left. Easier than flip.' }, clear: { type: 'boolean', description: 'remove the picture of this view' },
  }, ['view']),
  fn('model_capture', 'Look at the model: screenshots in one call, with an optional measuring grid and one combined sheet. Use views (iso, front, side, top), or camera for any angle, or both (camera first). The camera is {position, target, fov}: meters, y up, fov in degrees (default 40); e.g. a high diagonal view from above: position [1.2, 1.6, 1.4], target [0, 0.4, 0], fov 35. Use light to match a photo: a preset (default, flat = no shadow and neutral colors, daylight = strong sun with shadow, studio = even soft light) and optional sun, ambient, environment (strengths 0-10), shadows, background. The editor lights are restored after the call. Every picture has a time limit; one that hangs is named in failed, the rest still come back, and the tab stays connected. reference draws the reference picture of front/side/top behind the model; measure adds the size of every part.', {
    views: { type: 'array', items: { type: 'string', enum: ['iso', 'front', 'side', 'top'] } },
    camera: { type: 'object', description: 'own angle: position and target in meters (y up), fov in degrees', properties: { position: vec(3, '[x, y, z] meters'), target: vec(3, '[x, y, z] meters'), fov: { type: 'number', description: '5-120, default 40' } }, required: ['position', 'target'] },
    light: { type: 'object', description: 'light for the pictures', properties: { preset: { type: 'string', enum: ['default', 'flat', 'daylight', 'studio'] }, sun: { type: 'number', description: 'main light strength, 0 = off (default 1.5)' }, ambient: { type: 'number', description: 'fill light strength (default 0.2)' }, environment: { type: 'number', description: 'room reflections strength (default 0.75)' }, shadows: { type: 'boolean' }, background: { type: 'string', description: 'color such as "#ffffff"' } } },
    reference: { type: 'boolean' }, measure: { type: 'boolean' }, grid: { type: 'boolean', description: 'draw a measuring grid (cm labels) and the overall size on every picture' }, grid_step_m: { type: 'number', description: 'grid spacing in meters (default: chosen to fit)' }, sheet: { type: 'boolean', description: 'return all pictures as ONE picture with titles' }, timeout_s: { type: 'number', description: 'time limit per picture in seconds (default 8, max 20); a picture that takes longer is reported in failed, the others still return' }, ortho: { type: 'boolean', description: 'flat view with a very narrow lens, so sizes match a drawing (on by default with reference)' },
  }),
  fn('model_save', 'Save the model into a collection (shared by all projects). The collection, product type and at least one space must be set first and are never guessed. Call model_collections to list the valid values; if you do not know which to use, ask the user. add_to_scene places it and leaves Model mode.', { add_to_scene: { type: 'boolean' }, as_new: { type: 'boolean' }, name: { type: 'string' }, category: { type: 'string' }, collection: { type: 'string' }, spaces: { type: 'array', items: { type: 'string' } } }),
  fn('model_close', 'Leave Model mode (the unsaved model stays open for later).', {}),
  fn('set_illustration', 'Choose the product photo (illustration) the AI render must match, for items or for a whole group. Returns the options it chose from.', {
    item_ids: { type: 'array', items: { type: 'string' } },
    group_id: { type: 'string', description: 'set one photo for the whole group instead of items' },
    choice: { type: 'string', description: '"default", "none" (turn off; for a group: members use their own), or an option number "1".."n" from the product\'s photos' },
  }, ['choice']),
  fn('move_group', 'Move and/or rotate a whole group around its center.', {
    group_id: { type: 'string' }, offset: vec(3, '[dx, dy, dz] meters'), rotate: { type: 'number', description: 'degrees around the vertical axis' },
    name: { type: 'string', description: 'rename the group' },
  }, ['group_id']),
  fn('update_items', 'Change existing items by id. Only the given fields change.', {
    updates: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, ...itemProps, kind: undefined }, required: ['id'] } },
  }, ['updates']),
  fn('delete_items', 'Delete items by id.', { ids: { type: 'array', items: { type: 'string' } } }, ['ids']),
  fn('clear_scene', 'Remove all items, walls and zones (keeps imported models unless include_models is true).', { include_models: { type: 'boolean' } }),
  fn('select_item', 'Select an item or a group (by group id) so the user can edit it in the inspector. Pass null to deselect.', { id: { type: ['string', 'null'] } }, ['id']),
  fn('set_camera', 'Move the user\'s camera.', {
    view: { type: 'string', enum: ['fit', 'plan', 'item', 'zone', 'orbit'], description: 'fit = whole scene; plan = straight down on the whole plan; item = one item; zone = one room; orbit = free angle around target' },
    item_id: { type: 'string' },
    zone: { type: 'string', description: 'zone name or id, for view "zone"' },
    azimuth: { type: 'number', description: 'degrees around the vertical axis: 0 = from the front (+z side), 90 = from +x, 180 = from the back, 270 = from -x' },
    elevation: { type: 'number', description: 'degrees above horizontal: 10 = eye level, 35-55 = three-quarter, 90 = top-down' },
    distance: { type: 'number', description: 'meters from the target; omit to fit the subject' },
    target: vec(3, '[x, y, z] point to look at; omit for the subject center'),
    lens: { type: 'number', description: 'focal length in mm (12-135, full-frame): 16 ultra wide, 24 wide interior, 35 natural, 50 detail, 85 close-up' },
  }, ['view']),
  fn('camera_shot', 'Photographer presets for the user\'s camera: eye level (1.5 m, level, straight verticals), a corner shot of a room, set the height, or straighten the tilt.', {
    shot: { type: 'string', enum: ['eye_level', 'corner', 'height', 'straighten'] },
    zone: { type: 'string', description: 'room name or id, for "corner"' },
    corner: { type: 'integer', enum: [1, 2, 3, 4], description: '1 = back-left (-x,-z), 2 = back-right, 3 = front-right (+x,+z), 4 = front-left' },
    height: { type: 'number', description: 'camera height in meters (eye_level default 1.5)' },
    lens: { type: 'number' },
  }, ['shot']),
  fn('render_batch', 'Render several saved cameras one after another: path traced (local, free) and/or AI photoreal (credits). Results go to the media library.', {
    view_ids: { type: 'array', items: { type: 'string' } },
    types: { type: 'array', items: { type: 'string', enum: ['pathtrace', 'ai'] } },
    samples: { type: 'integer', enum: [64, 128, 256, 512, 1024] },
    quality: { type: 'string', enum: ['low', 'medium', 'high'] },
    style: { type: 'string' },
  }, ['view_ids', 'types']),
  fn('capture_view', 'Take screenshots of the 3D view and look at them. Moves the camera to each requested view (1-4), renders without editing helpers, and returns the images. Room names are drawn on the images. With annotate=true, visible items get red numbers; the result maps numbers to item ids. The camera stays at the last view.', {
    views: { type: 'array', maxItems: 4, items: { type: 'object', properties: {
    view: { type: 'string', enum: ['fit', 'plan', 'item', 'zone', 'orbit'], description: 'fit = whole scene; plan = straight down on the whole plan; item = one item; zone = one room; orbit = free angle around target' },
    item_id: { type: 'string' },
    zone: { type: 'string', description: 'zone name or id, for view "zone"' },
    azimuth: { type: 'number', description: 'degrees around the vertical axis: 0 = from the front (+z side), 90 = from +x, 180 = from the back, 270 = from -x' },
    elevation: { type: 'number', description: 'degrees above horizontal: 10 = eye level, 35-55 = three-quarter, 90 = top-down' },
    distance: { type: 'number', description: 'meters from the target; omit to fit the subject' },
    target: vec(3, '[x, y, z] point to look at; omit for the subject center'),
  }, required: ['view'] }, description: 'omit to capture the current view' },
    annotate: { type: 'boolean', description: 'draw item numbers to identify items in the image' },
    walls: { type: 'string', enum: ['up', 'cutaway', 'half', 'down'], description: 'wall display for these shots only: "down" or "half" to see furniture without walls in the way, "up" to judge the room as built' },
  }),
  fn('set_wall_mode', 'Change how walls are shown to the user: up (full), cutaway (hide walls facing the camera), half (1.1 m), down (just the base).', {
    mode: { type: 'string', enum: ['up', 'cutaway', 'half', 'down'] },
  }, ['mode']),
  fn('import_model', 'Place an attached .glb model in the scene.', {
    attachment_id: { type: 'string' }, name: { type: 'string' }, position: vec(3, '[x, y, z]'), rotationY: { type: 'number' },
    longest_side: { type: 'number', description: 'meters; the model is scaled so its longest side has this length' },
  }, ['attachment_id']),
  fn('tripo_image_to_3d', 'Create a 3D model from a product photo (an attachment or a saved reference) with Tripo Studio. Runs in the background and is added to the scene when ready.', {
    attachment_id: { type: 'string' }, ref_id: { type: 'string', description: 'use a saved reference image instead of an attachment' }, name: { type: 'string' }, position: vec(3, '[x, y, z] where to place it'), rotationY: { type: 'number' },
    longest_side: { type: 'number' },
  }),
  fn('tripo_text_to_3d', 'Create a 3D model from a text description with Tripo Studio. Runs in the background and is added to the scene when ready.', {
    prompt: { type: 'string' }, name: { type: 'string' }, position: vec(3, '[x, y, z]'), rotationY: { type: 'number' }, longest_side: { type: 'number' },
  }, ['prompt']),
  fn('path_trace', 'Start or stop the photoreal GPU render (path tracing: real sun and sky, lamps, reflections, glass, soft shadows). Free, runs locally; saved to Media when finished. Set view_id to render a saved camera.', {
    action: { type: 'string', enum: ['start', 'stop'] },
    quality: { type: 'string', enum: ['preview', 'good', 'high', 'ultra'], description: 'preview 64 samples, good 256, high 1024, ultra 2048 (slow)' },
    samples: { type: 'integer' }, view_id: { type: 'string' },
    ev: { type: 'number', description: 'exposure in stops, -3..3' }, tone: { type: 'string', enum: ['agx', 'aces', 'neutral'] },
    dof: { type: 'boolean' }, f_stop: { type: 'number' }, interior: { type: 'string', enum: ['auto', 'on', 'off'], description: 'walls up + ceiling for interior shots' },
    wait: { type: 'boolean', description: 'wait until finished and look at the result (default false)' },
  }, ['action']),
  fn('set_sun', 'Real sun and sky for every render: time of day (solar hours, 6 = sunrise, 12 = noon, 18 = sunset), month, latitude, the plan orientation (north = compass bearing of the plan top), clouds and strength. Use it for "morning light from the east", "golden hour", "overcast".', {
    time: { type: 'number' }, month: { type: 'integer' }, latitude: { type: 'number', description: 'HCMC 10.8, Da Nang 16.1, Hanoi 21' },
    north: { type: 'number', description: '0 = plan top faces north, 90 = east, 180 = south' }, clouds: { type: 'number', description: '0 clear - 1 overcast' }, strength: { type: 'number' },
  }),
  fn('add_reference', 'Save an attached image as a reference pinned to rooms and/or to specific objects.', {
    attachment_id: { type: 'string' }, name: { type: 'string' },
    zones: { type: 'array', items: { type: 'string' }, description: 'room names or ids; "*" for the whole space; may be empty when pinned to objects' },
    items: { type: 'array', items: { type: 'string' }, description: 'item ids this image shows exactly' },
    note: { type: 'string', description: 'what to take from it, e.g. "palette and oak + travertine materials"' },
  }, ['attachment_id']),
  fn('update_reference', 'Rename a reference, change its note, or change the rooms it is pinned to.', {
    ref_id: { type: 'string' }, name: { type: 'string' }, note: { type: 'string' },
    zones: { type: 'array', items: { type: 'string' }, description: 'replaces the pinned rooms; names or ids; "*" for the whole space' },
    items: { type: 'array', items: { type: 'string' }, description: 'replaces the pinned objects (item ids)' },
  }, ['ref_id']),
  fn('remove_reference', 'Delete a reference.', { ref_id: { type: 'string' } }, ['ref_id']),
  fn('view_references', 'Look at reference images: by ids, the references of one object, or all references that apply to a room.', {
    ref_ids: { type: 'array', items: { type: 'string' } }, zone: { type: 'string', description: 'room name or id' },
    item_id: { type: 'string', description: 'references pinned to this object' },
  }),
  fn('save_view', 'Save a camera (pinned view) by name with its lens, optionally with its own references. Uses the current camera unless a camera is given.', {
    name: { type: 'string' }, ref_ids: { type: 'array', items: { type: 'string' } }, lens: { type: 'number', description: 'mm; default the current lens' },
    camera: { type: 'object', description: 'same fields as set_camera', properties: { view: { type: 'string', enum: ['fit', 'plan', 'item', 'zone', 'orbit'] }, item_id: { type: 'string' }, zone: { type: 'string' }, azimuth: { type: 'number' }, elevation: { type: 'number' }, distance: { type: 'number' }, target: vec(3, '[x, y, z]') } },
  }, ['name']),
  fn('update_view', 'Rename a saved camera, change its lens, re-save it at the current camera (recapture), or replace the references pinned on it (empty list = use the rooms\' references).', {
    view_id: { type: 'string' }, name: { type: 'string' }, ref_ids: { type: 'array', items: { type: 'string' } }, lens: { type: 'number' }, recapture: { type: 'boolean' },
  }, ['view_id']),
  fn('go_to_view', 'Move the camera to a pinned view.', { view_id: { type: 'string' } }, ['view_id']),
  fn('ai_render', 'Render the current view (or a pinned view) as a photoreal image with the OpenAI image model, using the references that apply. Costs credits.', {
    view_id: { type: 'string', description: 'render this pinned view' },
    use_references: { type: 'boolean', description: 'default true' },
    style: { type: 'string' }, size: { type: 'string', enum: ['1536x1024', '1024x1024', '1024x1536', '2560x1440', '1440x2560'] },
    quality: { type: 'string', enum: ['low', 'medium', 'high', 'xhigh', 'max', 'auto'] },
  }),
  fn('open_panel', 'Open a panel for the user.', { panel: { type: 'string', enum: ['render', 'settings', 'objects', 'library'] } }, ['panel']),
]
// JSON.stringify drops the `kind: undefined` override above, so update_items cannot change kind.

const ITEM_TYPES = new Set(['message', 'function_call', 'function_call_output', 'reasoning'])
const ROLES = new Set(['user', 'assistant'])

/** Light shape check of the client-held conversation (Responses API input items). */
export function validateInput(raw: unknown) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 400) throw new Error('input must be a non-empty array (max 400 items)')
  for (const m of raw) {
    if (!m || typeof m !== 'object') throw new Error('invalid input item')
    const it = m as any
    if (it.role !== undefined ? !ROLES.has(it.role) : !ITEM_TYPES.has(it.type)) throw new Error('invalid input item type or role')
  }
  return raw as any[]
}

function sceneForModel(scene: SceneData, modelSlots: Record<string, string[]> = {}) {
  return {
    room: scene.room,
    walls: scene.walls ?? [],
    zones: scene.zones ?? [],
    items: scene.items.map(({ modelUrl: _m, ...rest }) => (rest.kind === 'model' && modelSlots[rest.id] ? { ...rest, slots: modelSlots[rest.id] } : rest)),
    groups: scene.groups ?? [],
    lighting: scene.lighting ?? null,
    references: (scene.references ?? []).map(({ url: _u, ...r }) => r),
    // Previews are images; the model can look through a view with capture_view instead.
    views: (scene.views ?? []).map(({ thumb: _t, ...v }) => v),
  }
}

export const AGENT_INSTRUCTIONS = SYSTEM

const REVIEW_ON = `\n\nVisual review is ON. After you build or change the layout, call capture_view (1-3 well-chosen views) and fix what looks wrong. Do at most 2 review rounds per request, then report what you checked and fixed.`
const REVIEW_OFF = `\n\nVisual review is OFF. Use capture_view only when the user asks you to look at, check, or frame the scene.`

export function agentInstructions(review: boolean) {
  return SYSTEM + (review ? REVIEW_ON : REVIEW_OFF)
}

export function buildAgentInput(input: any[], scene: SceneData, modelSlots?: Record<string, string[]>) {
  return [
    ...input,
    // Fresh state every step, placed last so it reflects the results of earlier tool calls.
    { role: 'developer', content: `Current scene JSON:\n${JSON.stringify(sceneForModel(scene, modelSlots))}` },
  ]
}

/**
 * Output items to send back next step. With store=false the reasoning items carry
 * encrypted_content; other items are re-sent without server ids.
 */
export function passBack(output: any[]) {
  return output
    .filter((o) => ITEM_TYPES.has(o?.type))
    .map((o) => {
      if (o.type === 'reasoning') return o
      const { id: _id, status: _s, ...rest } = o
      return rest
    })
}
