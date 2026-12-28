/**
 * The Model mode guide returned by the model_guide tool: exact parameter names for every shape, what each
 * mesh operation takes, and the order to work in. Shape parameters are read from SHAPES, so the guide cannot
 * drift from the code.
 */
import { SHAPES } from './modelStudio'

export const PARAM_ALIASES: Record<string, string[]> = {
  r: ['radius'], h: ['height'], w: ['width'], d: ['depth', 'length'], R: ['ring_radius', 'major_radius'], tube: ['thickness_ring', 'minor_radius'],
  rTop: ['radius_top', 'top_radius', 'rtop'], rBottom: ['radius_bottom', 'bottom_radius', 'rbottom'], segments: ['smoothness', 'sides'], bevel: ['radius_edges', 'rounding', 'corner_radius'],
}
/** Suggests the real parameter name for a misspelled or alias name ("radius" -> "r"). */
export function suggestParam(shape: string, key: string): string | null {
  const valid = shape in SHAPES ? SHAPES[shape as keyof typeof SHAPES].params.map((p) => p.key) : []
  const lower = key.toLowerCase()
  const exact = valid.find((k) => k.toLowerCase() === lower)
  if (exact) return exact
  for (const k of valid) if ((PARAM_ALIASES[k] ?? []).includes(lower)) return k
  if (shape === 'cylinder' && lower === 'radius') return 'rTop and rBottom'
  return null
}
/** Checks shape params; returns an error message naming the valid keys, or null. */
export function checkParams(shape: string, params: unknown): string | null {
  if (params === undefined || params === null) return null
  if (typeof params !== 'object' || Array.isArray(params)) return 'params must be an object like {"w": 0.5, "h": 0.1}'
  const spec = shape in SHAPES ? SHAPES[shape as keyof typeof SHAPES] : undefined
  if (!spec) return `${shape} has no params (it is sized with scale, or with model_edit_mesh). Use model_guide for details.`
  const valid = [...spec.params.map((p) => p.key), ...(shape === 'extrude' ? ['plane'] : [])]
  const bad = Object.keys(params as object).filter((k) => !valid.includes(k))
  if (!bad.length) {
    const nonNum = Object.entries(params as Record<string, unknown>).filter(([, v]) => typeof v !== 'number' || !Number.isFinite(v)).map(([k]) => k)
    return nonNum.length ? `params ${nonNum.join(', ')} must be numbers (meters)` : null
  }
  const hint = bad.map((k) => { const s = suggestParam(shape, k); return s ? `"${k}" -> use "${s}"` : `"${k}" is not a parameter` }).join('; ')
  return `Unknown param(s) for ${shape}: ${hint}. Valid params for ${shape}: ${spec.params.map((p) => `${p.key} (${p.label}, default ${p.def}${p.unit ? ' ' + p.unit : ''})`).join(', ')}.`
}

const SHAPES_TEXT = () => Object.entries(SHAPES).map(([name, s]) =>
  `${name}: ${s.hint}. params: ${s.params.map((p) => `${p.key} = ${p.label.toLowerCase()} (default ${p.def}, ${p.min}..${p.max}${p.unit ? ' ' + p.unit : ''})`).join('; ')}`
  + (name === 'extrude' ? '. Also points [[x,z],...] on the floor (plane "floor") or [[x,y],...] on the front plane (plane "front"). min 3 points.' : '')
  + (name === 'lathe' ? '. Also points [[radius,y],...]: half of the profile, spun around the vertical axis. min 2 points.' : '')).join('\n')

const TOPICS: Record<string, () => string> = {
  basics: () => `Units are meters, rotation is degrees (XYZ order). The floor is y = 0. X is width, Y is height, Z is depth; the front faces +z.
A part's "position" is its center. When you leave position out, a new primitive stands on the floor at x = 0, z = 0.
Part order of operations: scale, then rotation, then position. Booleans and cuts use the part as it appears (they include position, rotation and scale).
After scaling a part, call model_bake if you want its size to be real (a scale of 1) before editing or cutting it.
Param names are exact: use "r" and "h", not "radius" and "height". Wrong names are reported as errors, with the valid names.
Building something that must look like a picture or a real product? Read model_guide topic "quality" first: it lists the measurements, the order of work and the checks. Then call model_review as you go: it lists what is wrong with the model and which tool fixes it.`,
  shapes: SHAPES_TEXT,
  loft: () => `Two ways to loft. (A) model_loft {sections:[{outline:{rx,rz,n,arc?}|points, position:[x,y,z], tilt?, scale?}], open?, closed?, segments?}: sections placed anywhere, arcs for a back that wraps around the sitter; best for shells. (B) model_add_part shape "loft" as below: sections stacked along one axis from numbers.
(B) model_add_part shape "loft": a smooth shell through cross-sections.
sections: [{y, rx, rz, cx, cz, n}] in order along the axis. y = position along the axis (m); rx, rz = half size in the section plane; cx, cz = center offset in that plane; n = squareness (2 ellipse, 3-4 rounded square, <2 pinched).
Instead of rx, rz, n a section can have a free outline: points [[a,b],...] (closed polygon, 3+ points; sections may have different point counts, they are matched around the outline).
axis: "y" (default) sections lie in x-z and stack upward (seat shell, pillow, vase). "z" sections lie in x-y and stack front to back (a backrest or armrest that wraps around; rx = half width, rz = half height). "x" sections lie in y-z and stack side to side.
segments (default 32) = points around each section; caps: both | top | bottom | none (none = open shell, then solidify).
Vertices are in model space; the part sits at [0,0,0].`,
  sweep: () => `model_add_part shape "sweep": a tube along a path (legs, rails, handles).
path: [[x,y,z],...] at least 2 points. radii: one number, [start,end], one per point, or [rx,rz] for an oval. A thin splayed leg: path [[0.2,0.43,0.2],[0.26,0,0.26]], radii [0.016,0.009].
curve_samples: e.g. 24 turns the path into a smooth curve through its points (3+ points), so a leg can bend. Radii follow the curve.
segments = sides around the tube (default 16); caps "none" leaves the ends open.`,
  mesh_ops: () => `model_edit_mesh {id, op, ...}. Coordinates are in the part's own space (a loft or sweep part is at [0,0,0], so they are model space).
convert | subdivide {levels 1-3} | shading {smooth} | solidify {thickness, offset -1 in / 0 centered / 1 out} | delete_faces {faces or where}
extrude {faces, distance} | inset {faces, amount} | move_vertices {vertices, delta} (needs indices from select or model_get)
bevel {width}: cut every edge back by width (tight support loops). round_edges {width, levels}: bevel then subdivide = soft rounded edges for cushions and boards.
Regions: where = {x:[min,max], y:[min,max], z:[min,max], near:{center,radius}}, null = open end. soft = meters of fade outside the region.
grab {center:[x,y,z], radius, soft, delta|scale|rotate, smooth}: pull the area around a point like a soft brush; no vertex numbers needed. radius = fully moved zone (default 0), soft = falloff distance (default 0.1). The pulled area is smoothed afterwards (preserve_shape, default true, 4 passes; smooth = 0-12 passes, crease_angle keeps seams). refine 1-2 splits only the faces under the brush first, for a fine pull on a light mesh.
transform {where, soft, delta|scale|rotate, pivot, smooth}: same for a box region.
bend {axis,toward,angle} | taper {axis,from_scale,to_scale} | twist {axis,angle} | displace {axis,by,amount,power} | relax {iterations,strength,where,pin_border,crease_angle} (more iterations flatten longer waves) | smooth_region {where,iterations,crease_angle}: smooth one patch, its rim stays put | refine {where,levels}: split only the faces inside where (more points, same shape) | subdivide {levels,keep_creases,crease_angle,crease_selection}: soft overall, chosen seams stay sharp | clamp {axis,min,max} | select {where}: lists vertex numbers. model_vertices {part_id, where, nearest, limit, offset} lists point numbers with positions; nearest [x,y,z] sorts by distance to a spot.
faces can be numbers or directions "+y" (top), "-y", "+x", "-x", "+z" (front), "-z" (back).`,
  solids: () => `model_boolean {a, b, op}: union | subtract (cut b out of a) | intersect. Uses each part's position, rotation and scale. The result is one mesh part.
model_cut_plane {id, axis+at, or point+normal, keep}: cut a part flat. {axis:"y", at:0.45, keep:"below"} makes a flat top at 0.45 m. Tilted: point [0,0.4,0.2], normal [0,1,-1]. keep "below" keeps the side opposite the normal, "above" the side it points to. The cut is capped.
model_bake {ids}: apply scale (and rotation with include_rotation) into the shape; scale becomes 1.
model_cut_curve {id, plane, points, mode, smooth}: cut a drawn outline straight through the part. plane "yz" = side view, points [y, z]: a scoop in front of a seat is [[0.40,0.1],[0.40,0.3],[0.50,0.3],[0.50,0.1]] with smooth true. "xy" = front view [x, y]; "xz" = plan view [x, z]. mode "keep" keeps only the inside.
Cuts and booleans keep the part's position and return its world position and size. drop_to_floor:true (or model_drop_to_floor {ids?, each?}) sets the result on the floor.
Order: size and place parts, bake, then cut or subtract.`,
  copies: () => `model_copy_parts {ids, mirror: "x" | "z" | ["x","z"], about, offset, count}. mirror ["x","z"] turns 1 leg into 4. Meshes, lofts and sweeps are mirrored for real (their vertices), not just moved. about = mirror plane position (default 0 = model center). copies = {"x"|"z"|"xz": {mirror:false (carry, do not flip), rotate:[x,y,z] degrees about pivot ("top" default | "center" | "bottom" | [x,y,z]), offset}} changes single copies: front legs and back legs that lean differently, e.g. copies {"z":{rotate:[6,0,0]},"xz":{rotate:[6,0,0]}} (rotation is in world axes, so try the sign and check with model_capture). Then fit the legs: model_seat_legs {leg_ids, shell_id, sink} puts every leg top on the curved shell underside (ray up from the leg top, moves in height only); model_leg_fittings {leg_ids, shell_id, cap, plate} adds a round foot cap and a small top plate tilted to the surface (cap:false / plate:false to skip). Order: copy legs, seat, fittings, model_drop_to_floor if the feet no longer touch. With count and offset you get a row: count copies, each shifted one more offset.`,
  reference: () => `model_reference {view: front|side|top, attachment_id | url | ref_id, width_m, offset, opacity, flip} puts a picture behind the model in that view. width_m = real width of the whole picture in meters (set it from the drawing's known size so it lines up). offset: front/side = [sideways, height of the picture's bottom edge]; top = [x, z] of its center. The picture is shown while the camera is in that view; model_capture with reference true draws it in the screenshot. model_reference {view, clear:true} removes it.`,
  measure: () => `model_measure {ids?}: world-space min, max, size and center of every part and of the whole model, in meters. Use it to check heights (seat, back), widths and gaps instead of reading them off a picture. model_get gives the part's own mesh bounds.`,
  selection: () => `model_select {part_id, by, kind, region, mode, selection}: by "box" region {x:[min,max], y, z, ax, ay, az} (ax/ay/az test the absolute value, so ax:[0.2,null] = both sides); by "sphere" region {center, radius}; by "plane" region {point, normal, side, thickness}; by "sharp_edges" {angle}; by "all". kind: vertex (default) | edge | face (edges and faces are picked by their middle). mode: replace | add | subtract. Returns an id like "sel_3" and the count.
model_list_selection {selection?}: numbers and positions. model_grow_selection / model_shrink_selection {selection?, steps}: whole rings of neighbors.
model_move_selection {selection?, delta, falloff: smooth|linear|sharp|none, radius, smooth}: the selection moves fully and the points within radius meters follow by the falloff. Wings of a shell: model_select by box {y:[0.6,null], ax:[0.2,null]}, then model_move_selection delta [0,0.08,0] falloff smooth radius 0.15 smooth 2.
A selection is for one mesh; after subdivide, extrude, cut or other topology changes it is out of date and must be made again. Moves keep it valid.
model_subdivide {part_id, level 1-3, keep_creases, crease_angle, crease_selection}: keep_creases keeps folds sharper than the angle (default 40) crisp while the rest rounds.`,
  loft2: () => `model_loft {sections:[{outline, position, rotation, scale}], closed, smooth, caps, segments}: outline = [[a,b],...] or {rx, rz, n}. A section lies flat in its own plane (a = x, b = z) and faces up; rotation turns it, position places it. Three heights make a shell: [{outline:{rx:0.12}, position:[0,0.38,0]}, {outline:{rx:0.28, rz:0.25, n:3}, position:[0,0.5,0]}, {outline:{rx:0.32, rz:0.29, n:3}, position:[0,0.62,0]}]. Equal-length point lists keep corners and order. closed:true joins last to first: a ring or a frame (set rotation so each section is across the loop). smooth:false keeps straight lines between sections.
model_sweep {profile, path, scale_along:[start,end], twist, closed, curve_samples}: a tapered, bent leg: profile {rx:0.016}, path [[0.2,0.43,0.2],[0.23,0.2,0.23],[0.26,0,0.26]], scale_along [1,0.55], curve_samples 24. A frame: closed:true path with 6+ points.`,
  history: () => `model_undo {steps}, model_redo {steps}: each tool call is one step. model_checkpoint {name} saves the parts and materials; model_restore {name} brings them back (an undo step). Without a name both list the checkpoints. Try a risky pull after a checkpoint, and restore if it looks wrong.`,
  fit: () => `model_measure {ids?, target_cm:[w,h,d]}: sizes (size_cm = [width, height, depth]) and the difference to the target: "width 120, height 88, depth 89 cm. Off target: height +14 cm, depth +8 cm." model_fit_to_size {part_id | ids | all, size_cm:[w,h,d] (null skips an axis), mode stretch|fit} scales to that size about the footprint center at floor level.`,
  finish: () => `model_bevel {part_id, width, segments, selection}: width in meters (0.01 = 1 cm); segments 1 = flat, 3-4 = round. With selection (edges, or faces / points) only those edges; select whole loops, e.g. model_select kind edge by box {y:[0.44,null]} for the rim.
model_shell {part_id, thickness, direction in|out|both, open:["+y"]}: even wall; open removes those faces first. A 3 cm seat shell: model_shell thickness 0.03 direction in open ["+y"].
model_deform {part_id, type taper|bend|twist|stretch, axis, amount, range, toward, end}: taper amount 0.4 = far end 60%; end "min" narrows the low end (a leg foot). bend/twist amount = degrees; stretch 0.2 = 20% longer. range [from,to] along the axis in part space. Subdivide first for bend and twist.
model_cut_plane {id, plane:{origin,normal} | axis+at, keep above|below|both}: both makes two parts.
model_mirror {part_id, axis, merge, about}: merge true = one seamless mesh of half + mirror image (faces flat on the plane are dropped). model_array {ids, count, offset | around_axis:{axis,center,angle}}: row or circle; count includes the original.`,
  compare: () => `model_reference {view, image, width_m, opacity} puts the picture behind the model; image can be a file path on this computer (absolute, ~/, file://), a picture pasted in the chat (data URL or base64), "latest" (newest attached picture), att_1, a saved reference id or a URL. model_compare {view} returns a difference picture, an overlay and a side-by-side image, and a score: match_pct, only_model_pct / only_reference_pct, sizes and delta_cm in cm, shift_cm and plain advice. The picture needs a plain background and a closed outline. Set width_m so the picture's real size matches the model first (a 120 cm wide drawing: width_m 1.2), check bottom edge with offset, then compare.`,
  place: () => `model_align {ids|all, axis, mode min|center|max, to group|part id|number}: lines up world boxes (locked parts stay). model_drop_to_floor {ids?}: lowest point to y = 0.
model_snap {part_id, from, to_part, to, axes, offset}: from/to anchors: center, top, bottom, left (-x), right (+x), front (+z), back (-z), corner {corner:{y:"max"}}, vertex | edge_mid | face_center with near [x,y,z], point {point}. A leg top onto the shell underside, sliding only in height: from "top", to "bottom", axes ["y"]. model_anchors {part_id, near} lists what is available. In the app, dragging a part snaps to the boxes of other parts (Snap to parts).
model_loop_cut {part_id, near | edge | selection, count, position, at}: a loop of edges through a strip of quads; the new points are selected. model_split_faces {part_id, selection | where, levels}.`,
  organize: () => `model_group {ids, name}; model_set_state {ids | group, hidden, locked, reference}; model_isolate {ids | group} / {clear:true}. Locked parts refuse moves, edits and deletes (the tool says which part is locked). Hidden parts are not exported or saved, and isolate must be cleared before model_save.`,
  texture: () => `model_set_uv {ids|all, mode box|planar|wrap, axis, grain x|y|z, rotation, scale [u,v], offset [u,v]}: grain is the axis the threads or wood grain run along. A woven seat: grain "x", mode box; a turned leg: mode wrap, axis "y", grain "y" (grain along the leg). Rotation 90 turns it a quarter. Texture size: model_material scale_cm.`,
  io: () => `model_import {attachment_id | url, as reference|parts, longest_side_m | size_m, at [x,z]}: GLB or OBJ, up to 60,000 triangles, set on the floor. A reference is locked and ignored by export, measure and save; model_set_state {reference:false} makes it a real part. model_export {format glb|usdz, textured}: saves into the app's exports folder and returns the path. model_capture {views, grid, sheet, timeout_s}: several views at once, a measuring grid in cm, one combined sheet; a view that times out is listed in failed.`,
  seatshell: () => `A seat shell like a molded armchair, step by step.
1) Body: model_loft sections at 3-4 heights (small base, wide oval body, flared top), caps false so the top is open (or open a face with model_shell open ["+y"]).
2) Rim: model_select by "boundary" (loop "highest") picks the open edge. model_rim_curve {curve: points [x,y,z]} shapes it: high wings, a U-shaped dip at the front. The shell below follows over reach meters.
3) Wall: model_shell thickness 0.015 direction "in" rim_thickness 0.04 blend 0.07 rim "round": thin body, thick soft rolled edge.
4) Back that curves inward: model_loft open:true with arcs, e.g. sections [{outline:{rx:0.3,rz:0.25,arc:[-150,-30]}, position:[0,0.4,0]}, ... top one smaller (rx 0.22, arc [-140,-40]) and tilt 25], then model_shell. Change one later: model_edit_loft_section {section:[2], add:{tilt:-6}} or a ramp over several.
5) model_subdivide for softness, then model_compare against the side and front pictures; fix the biggest difference.`,
  saving: () => `model_collections shows the collections (id, name, editable), their allowed types and spaces, and what the open model still needs. model_save needs a collection, one product type (category) and at least one space; set them in model_save or model_open: collection (id or name), category, spaces [..]. Ask the user when unsure.`,
  upholstery: () => `Upholstered shell (armchair, sofa, cushion) in 6 steps.
1) Shape: loft or sweep the surface, then model_shell {part_id, thickness 0.03, direction "in", open ["+y"]}. A shell has two skins: "inner" (facing the hollow) and "outer", plus a "rim" wall around the opening. model_get lists them as sides.
2) Material by side: model_assign_material {part_id, side:"inner", slot:"Velvet", color:"#1f5d4a", material:"fabric", sheen:0.8, sheen_roughness:0.35} then {part_id, side:"outer", slot:"Leather", ...}. model_select {by:"side", side:"inner"} picks the faces; by:"slot" picks a material's faces again. Any faces: model_select kind "face" by box/plane/sphere, then model_assign_material {selection, slot}. Zones survive subdivide, cuts, bevels and mirrors.
3) Fabric: a photo of the weave the user attached becomes a texture: import_texture {image:"latest", size_cm: width of the area in the photo, category:"fabric"}. Then model_material {slot, texture:id, scale_cm, bump 0.4-0.8 (relief from the photo's brightness), rotation, stretch, shift:[u,v], mirror:true (hides tile seams), sheen, sheen_roughness (low = velvet rim, high = linen), sheen_color}. model_set_uv sets the grain direction per part.
4) Seam: the curved join between the wing and the body. Best: model_seam {part_id, by:"box", region:{ax:[0.25,null], y:[0.35,null]}, side:"outer", width:0.008, depth:0.003, slot:"Thread", color:"#1c1612"}: the seam follows the exact border of that region (sphere and plane regions work too) and the surface is split finer along it. A straight seam: cut_plane {point, normal}. Or a path [[x,y,z],...] in the part's space, or selection (edges, or faces: follows their border, steppier). width 6-10 mm, depth 2-4 mm.
5) Piping: model_piping {part_id, rim:"outer", radius:0.004, slot:"Piping", color:"#d8c9a8"} lays a cord along the outer edge of the rim wall (rim "inner" or "middle" for the others); or selection of faces / by+region / cut_plane: the cord follows the border or the cut (the top of a cushion). offset 0 centers it on the edge, radius*0.5 sits it on top. It is a new part with its own material slot.
6) Check: model_capture iso and side, compare with the picture, adjust width, depth, radius.`,
  quality: () => `How to model to production quality. Measured from a Tripo export of a real upholstered dining chair (ASB1: one mesh, 2.47 million points, 4.87 million triangles, height normalized to 1, floor at 0). Read this BEFORE you start any model that must look like a picture or a product.

WHAT THE TRIPO FILE IS
- One closed mesh and ONE material. The weave of the fabric and the brushed metal are a baked 4096 px photo atlas (roughness 0.9, metal 0). So the mesh carries only FORM and the texture carries all surface detail. Do the same: model the form with real volume, put the fabric in a texture, never fake the weave with geometry.
- It is very dense (average edge 0.8 mm per meter of height). You do not need that. 20,000 to 60,000 triangles is plenty for a chair if the points sit where the surface curves.
- Nothing is thin or sharp. Every edge is rounded, every end is a round cap, the upholstery is thick and padded.

MEASURED LANDMARKS (fractions of the total height H; for a 79 cm chair multiply by 0.79 m)
- Floor 0. Top of the leg plate 0.42. Seat underside (top of the hub) 0.50. Seat top 0.60. Shell rim at the front = seat top 0.60. Rim over the arm, halfway back: 0.70. Top of the back: 1.00.
- Plan (seen from above): a rounded square, not an oval (about superellipse exponent 3). Width 0.70 H, depth 0.72 H. The seat front is the front-most point, the back top is the rear-most point.
- Side profile of the back: a convex egg, not a flat board. Rear surface at height 0.45 H sits 0.24 H behind the center, at 0.65 H it is 0.31 H, at 0.95 H it is 0.36 H. So it leans about 13 degrees on average, steeper low and flatter at the top.
- The rim runs as ONE straight diagonal from the top of the back down to the seat at the front. There is no arm that rises above that line.
- Wall of the shell: a padded crescent, 0.12 H thick at the back at seat height, 0.14 H at 0.70 H, 0.08 H near the top, and the two arm ends are fully rounded caps (half-round), never cut flat.
- Seat: a thick cushion slab 0.10 H (0.50 to 0.60), dished a little (the middle is lower than the edge), with a fat rounded front lip that sticks out past the shell.
- Base: a pedestal (hub) 0.18 H wide and 0.08 H high under the seat, on a flat cross plate. Four legs leave the ends of the plate on the DIAGONALS (from above they draw an X). Leg tops sit at about +-0.21 H (sideways) and +-0.20 H (front-back); the feet at +-0.28 H and +-0.27 H. So the legs lean out only about 10 degrees. Leg cross-section is an oval about 0.05 H x 0.09 H, slimmer at the foot, with the foot cut flat on the floor.

PRINCIPLES
1) Measure first. Before any tool call write down the landmarks above for YOUR reference (floor, base plate, seat underside, seat top, rim at front, rim at middle, top, widths, depths) as fractions of H. A model that is 2 cm off in these is wrong however nice it looks.
2) Silhouettes first, in this order: side, front, then 3 plan sections (at seat top, at 0.70 H, at 0.85 H). Get each outline right before adding any detail. Compare each with model_capture + model_compare at the same scale.
3) Give things real volume. Upholstery is padded: use model_shell thickness 0.05 to 0.07 m for a 79 cm chair, thicker at the back (rim_thickness) and always round the rim (rim "round"). A paper-thin shell looks cheap immediately.
4) Round everything. After the form is right: model_bevel width 0.004 to 0.01 on hard parts (legs, plates), soft all edges or model_subdivide on upholstery (0.015 to 0.025). No knife edges, no flat-cut ends.
5) Points follow curvature. Keep flat and straight areas light (a box, a short sweep). Add points only on curved visible surfaces: about one point per 1 to 1.5 cm there. Order: rough form with few points, fix the shape, THEN model_subdivide or model_loop_cut, THEN relax. Never subdivide first; it freezes mistakes.
6) One part for one function and one material: upholstery (shell + seat as one fabric material), base (hub, plate, legs as one metal material). Parts must touch or overlap a little; nothing floats. Legs come out of the plate, not out of the air under the seat.
7) Materials: fabric = material "fabric", roughness high, sheen 0.2 to 0.5, a real weave texture at real size (import_texture, scale_cm 2 to 4 per repeat, bump 0.3 to 0.5, mirror true). Metal legs = bronze or grey, roughness 0.35 to 0.5, finish "brushed". Never leave default colors.
8) Check numbers, not feelings. model_measure {target_cm:[w,h,d]}: width, depth, height within 1 cm of the drawing. Then compare the rim diagonal, the wall thickness and the leg feet positions by model_capture in side, front and top. Fix the LARGEST difference first; stop when the biggest left is under 1 cm.

RECIPE FOR A SHELL CHAIR LIKE THIS ONE (tried in the app; H = 0.79 m; meters; y up, front +z, back -z)
0) model_open {new:true, name}. Use segments 64 or more on every loft you can see; the default 32 leaves a seat with about 300 faces and visible corners.
1) Seat: model_loft closed tube, 4 sections: {outline:{rx:0.25, rz:0.215, n:3}, position:[0,0.395,0.055]}, {rx 0.285, rz 0.245, y 0.425}, {rx 0.29, rz 0.25, y 0.455}, {rx 0.272, rz 0.236, y 0.475}, caps true, segments 64. The fat middle makes the rounded lip.
2) Shell outer surface: model_loft open:true, segments 96, sections all {outline:{rx, rz, n:2.3, arc:[-200,20]}, position:[0,y,z]} (arc 0 = +x, 90 = front, -90 = back, so -200 to 20 runs from the left arm, round the back, to the right arm). The plan is the same ellipse at every height, leaning back as it rises: (y 0.38, rx 0.255, rz 0.225, z 0.03), (0.47, 0.272, 0.24, 0.005), (0.60, 0.277, 0.25, -0.014), (0.75, 0.27, 0.26, -0.025), (0.90, 0.262, 0.265, -0.02). The top section is above the final rim on purpose.
3) Rim diagonal: model_rim_curve {part_id, curve, loop:"highest", reach:0.25}. The curve follows the top section's outline in plan (x = rx cos a, z = z0 + rz sin a, a from 160 to 380 degrees) and its y comes from the rim table: z -0.286 -> y 0.79, -0.205 -> 0.75, -0.134 -> 0.67, -0.071 -> 0.59, -0.037 -> 0.553, 0 -> 0.51, 0.08 -> 0.48. 23 points are enough.
4) Thickness: model_shell {part_id, thickness 0.05, direction "in", rim_thickness 0.08, blend 0.1, rim:"round", rim_segments 8}. Check the arm ends are round, not cut.
5) Base: hub = cylinder r 0.07 h 0.065 at y 0.3625. Plate = two crossed bars on the diagonals, each a model_sweep profile {rx:0.03, rz:0.011} along [[-0.166,0.33,-0.15],[0.166,0.33,0.17]] and its mirror. Legs = model_sweep profile {rx:0.035, rz:0.02, n:2.4}, path from the bar end (+-0.166, 0.33, +-0.158) down to the foot (+-0.22, 0.0, +-0.21), scale_along [1, 0.65], curve_samples 16. Copy with model_copy_parts mirror ["x","z"].
6) model_subdivide {level 1} on the shell and seat, model_bevel on plate and hub, then materials: fabric slot for shell and seat, metal slot for hub, plate and legs (model_assign_material).
7) model_review {target_cm:[60,79,60]} and fix every item it lists. Then model_capture side, front, top (the 3D Builder tab must be in front) and compare with the drawing; fix the largest difference first.
USE model_review OFTEN: after the first form, after each big step, and before model_save. It names the problem, the part, the number and the tool that fixes it.`,
  chair: () => `Chair recipe: 1) model_guide basics. 2) Seat: loft (axis y) with 3-4 sections, n 3-4, then round_edges or subdivide. 3) Back: loft axis "z" or a loft with outline sections, curved with bend. 4) Legs: one sweep with radii [0.016,0.009] (curve_samples if bent), then model_copy_parts mirror ["x","z"]. 5) Dip in the seat: model_edit_mesh grab {center, radius 0.05, soft 0.15, delta [0,-0.03,0], smooth 2}. 6) Flat spots: model_cut_plane. 7) model_capture front, side, top, iso and model_measure; fix proportions before details. Typical sizes: dining chair seat height 0.45 m, overall 0.85 m; armchair seat 0.42 m.`,
}
export function modelGuide(topic?: string) {
  const t = String(topic ?? '').toLowerCase()
  if (t && TOPICS[t]) return { topic: t, guide: TOPICS[t]() }
  if (t && t !== 'all') {
    const near = Object.keys(TOPICS).filter((k) => k.includes(t) || t.includes(k) || k.startsWith(t.slice(0, 3)))
    return { error: `Unknown topic "${topic}".${near.length ? ` Did you mean: ${near.join(', ')}?` : ''} Topics: ${Object.keys(TOPICS).join(', ')}, all` }
  }
  return { topics: Object.keys(TOPICS), guide: Object.fromEntries(Object.entries(TOPICS).map(([k, f]) => [k, f()])) }
}
