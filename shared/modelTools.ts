/**
 * The Model mode tools in one list: used by the tool finder in the app (Ctrl/Cmd+K) and by the agent tool
 * model_find_tool, so a person and an AI find tools the same way and read the same one-line descriptions.
 */
export type ToolGroup = 'Build' | 'Place' | 'Shape' | 'Look' | 'Review' | 'Files'
export interface ToolEntry {
  /** Section id in the app (also used to open and highlight it). */
  id: string
  label: string
  /** One plain sentence: what it does for the user. */
  desc: string
  group: ToolGroup
  /** Which panel and tab shows it. */
  side: 'left' | 'right'
  tab: string
  /** What it needs: nothing, one selected part, or several. */
  needs?: 'part' | 'parts'
  /** Extra words people search for. */
  keywords: string
  /** The agent (MCP) tools that do the same job. */
  tools: string[]
  /** A first call to copy. */
  example?: string
}
export const MODEL_TOOLS: ToolEntry[] = [
  { id: 'softshapes', label: 'Soft shapes', desc: 'Add a tapered leg or a soft shell (seat, cushion) from a few numbers.', group: 'Build', side: 'left', tab: 'build', keywords: 'leg cushion seat shell taper foot splay', tools: ['model_add_part', 'model_sweep', 'model_loft'], example: 'model_sweep {profile:{rx:0.016}, path:[[0.2,0.43,0.2],[0.26,0,0.26]], scale_along:[1,0.55]}' },
  { id: 'loftsweep', label: 'Loft & sweep', desc: 'Join outlines into a surface (loft) or run a profile along a path (sweep).', group: 'Build', side: 'left', tab: 'build', keywords: 'loft sweep outline path rail frame arm handle ring tube curve backrest back band arc wrap', tools: ['model_loft', 'model_sweep'], example: 'model_loft {sections:[{outline:{rx:0.12}, position:[0,0.38,0]}, {outline:{rx:0.3,rz:0.27,n:3}, position:[0,0.5,0]}]}' },
  { id: 'size', label: 'Size & floor', desc: 'See the real size in cm, bake a scale into the shape, set the model on the floor.', group: 'Place', side: 'right', tab: 'place', needs: 'part', keywords: 'size floor ground bake scale drop measure dimensions', tools: ['model_measure', 'model_bake', 'model_drop_to_floor'], example: 'model_drop_to_floor {}' },
  { id: 'align', label: 'Align', desc: 'Line parts up by their lowest, middle or highest side.', group: 'Place', side: 'right', tab: 'place', needs: 'part', keywords: 'align line up center flush level distribute', tools: ['model_align'], example: 'model_align {ids:[..], axis:"y", mode:"min"}' },
  { id: 'snap', label: 'Snap', desc: 'Put a point of one part exactly on a point of another (a leg top on the shell underside).', group: 'Place', side: 'right', tab: 'place', needs: 'part', keywords: 'snap attach magnet anchor stick glue connect fit', tools: ['model_snap', 'model_anchors'], example: 'model_snap {part_id, from:"top", to_part, to:"bottom", axes:["y"]}' },
  { id: 'fitinside', label: 'Fit inside', desc: 'Seat a cushion in a shell from anywhere: it finds the seat, rests on it, centers and keeps a gap to the walls.', group: 'Place', side: 'right', tab: 'place', needs: 'parts', keywords: 'fit inside seat cushion shell container nest rest gap center', tools: ['model_fit_inside'], example: 'model_fit_inside {part_id, container_id, gap:0.01}' },
  { id: 'copies', label: 'Copies', desc: 'Mirror a part, repeat it in a row or around a circle (one leg becomes four).', group: 'Place', side: 'right', tab: 'place', needs: 'part', keywords: 'mirror symmetry array repeat duplicate copy row circle radial 4 four legs', tools: ['model_mirror', 'model_array', 'model_copy_parts'], example: 'model_copy_parts {ids:[..], mirror:["x","z"], copies:{z:{rotate:[6,0,0]}, xz:{rotate:[6,0,0]}}}' },
  { id: 'legfit', label: 'Leg fitting', desc: 'Set legs on the curved shell underside, then add a round foot cap and a small top plate.', group: 'Place', side: 'right', tab: 'place', needs: 'part', keywords: 'leg legs seat attach shell underside contact cap foot tip plate bracket mount metal floating poke through', tools: ['model_seat_legs', 'model_leg_fittings'], example: 'model_seat_legs {leg_ids:[..], shell_id}' },
  { id: 'review', label: 'Review', desc: 'Check the model like a senior modeler: size against the drawing, floating parts, sharp boxes, coarse curves, materials. Lists what to fix and with which tool.', group: 'Review', side: 'left', tab: 'review', keywords: 'review check quality audit problems fix coarse sharp floating density materials', tools: ['model_review'], example: 'model_review {target_cm:[60,79,60]}' },
  { id: 'fit', label: 'Target size', desc: 'Type the size you need (cm) and compare; scale the model to it.', group: 'Place', side: 'right', tab: 'place', keywords: 'target size compare drawing dimensions fit scale width height depth', tools: ['model_measure', 'model_fit_to_size'], example: 'model_fit_to_size {all:true, size_cm:[120,74,null]}' },
  { id: 'state', label: 'Lock, hide, group', desc: 'Lock a part so it cannot change, hide it, or name a group.', group: 'Place', side: 'right', tab: 'part', needs: 'part', keywords: 'lock unlock hide show group visibility protect', tools: ['model_set_state', 'model_group'], example: 'model_set_state {group:"Legs", locked:true}' },
  { id: 'select', label: 'Select', desc: 'Pick points, edges or faces by a box, sphere or plane, without knowing their numbers.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'select pick points vertices edges faces box sphere plane region both sides rim boundary border mouth open edge loop', tools: ['model_select', 'model_list_selection', 'model_grow_selection', 'model_shrink_selection'], example: 'model_select {part_id, by:"box", region:{y:[0.6,null], ax:[0.2,null]}}' },
  { id: 'move', label: 'Move selection', desc: 'Pull the selection and the area around it follows softly, like clay.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'move pull soft falloff proportional sculpt clay raise lower wing', tools: ['model_move_selection'], example: 'model_move_selection {delta:[0,0.08,0], falloff:"smooth", radius:0.15}' },
  { id: 'loopcut', label: 'Add points', desc: 'Add a loop of edges, or split faces, to get points exactly where you need them.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'loop cut split faces add points edge ring subdivide more detail', tools: ['model_loop_cut', 'model_split_faces'], example: 'model_loop_cut {part_id, near:[0.25,0.4,0]}' },
  { id: 'subdivide', label: 'Subdivide', desc: 'Turn a rough mesh into a smooth surface; keep chosen folds crisp.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'subdivide smooth round soft catmull crease fold upholstery', tools: ['model_subdivide'], example: 'model_subdivide {part_id, level:2, keep_creases:true}' },
  { id: 'bevel', label: 'Bevel', desc: 'Round or chamfer sharp edges so they catch the light.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'bevel round edge chamfer fillet soft corner cushion', tools: ['model_bevel'], example: 'model_bevel {part_id, width:0.01, segments:3}' },
  { id: 'cushion', label: 'Cushion', desc: 'Add a seat cushion: an uneven oval, a rounded edge and a soft dome on top.', group: 'Build', side: 'left', tab: 'build', keywords: 'cushion seat pad pillow oval round edge dome upholstery', tools: ['model_cushion'], example: 'model_cushion {outline:{rx:0.3, rz:0.26, n:2.4, flat_sides:0.3, taper:0.1}, thickness:0.1, dome:0.02, at:[0,0.4,0.05]}' },
  { id: 'inflate', label: 'Dome', desc: 'Push the middle of a top up softly while the rim stays put.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'inflate dome puff bulge round top cushion pillow crown soft', tools: ['model_inflate'], example: 'model_inflate {part_id, amount:0.02}' },
  { id: 'shell', label: 'Shell', desc: 'Give a surface an even wall thickness, with an optional opening.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'shell thickness solidify hollow wall thin skin rolled rim edge thick round roll lip', tools: ['model_shell'], example: 'model_shell {part_id, thickness:0.03, direction:"in", open:["+y"]}' },
  { id: 'deform', label: 'Deform', desc: 'Taper, bend, twist or stretch a whole part.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'deform taper bend twist stretch curve lean narrow splay', tools: ['model_deform'], example: 'model_deform {part_id, type:"taper", axis:"y", amount:0.4, end:"min"}' },
  { id: 'cut', label: 'Cut', desc: 'Cut with a flat plane or a drawn outline; keep one side or both.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'cut slice plane curve notch scoop flat trim split', tools: ['model_cut_plane', 'model_cut_curve', 'model_boolean'], example: 'model_cut_plane {id, axis:"y", at:0.45, keep:"below"}' },
  { id: 'lattice', label: 'Soft grid', desc: 'A grid of control points around a part: move a few and the whole surface bends smoothly, like clay in a cage. For the big shape of a shell.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'soft grid lattice cage deform bend shape smooth round back wings body clay control points ffd reshape', tools: ['model_lattice'], example: 'model_lattice {part_id, grid:[5,4,5], mirror:"x", moves:[{at:[0,0.7,-0.4], delta:[0,0.04,-0.05], radius:0.25}]}' },
  { id: 'rim', label: 'Rim curve', desc: 'Shape the rim of a shell by a 3D curve: high at the wings, a U-shaped dip at the front.', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'rim curve edge mouth lip saddle dip wing u shape height opening seat shell border', tools: ['model_rim_curve', 'model_select'], example: 'model_rim_curve {part_id, profile:{wing:0.74, back:0.64, front:0.42, front_width:0.6}}' },
  { id: 'loftedit', label: 'Loft sections', desc: 'Lean, move, narrow or open each section of a lofted part (a back that curves inward).', group: 'Shape', side: 'right', tab: 'shape', needs: 'part', keywords: 'loft section tilt lean curl inward backrest back narrow widen open band', tools: ['model_edit_loft_section', 'model_loft_sections'], example: 'model_edit_loft_section {part_id, section:[1,2,3], add:{tilt:-8}, ramp:true}' },
  { id: 'zones', label: 'Material by side', desc: 'Give the inside and the outside of a shell (or any faces) their own material: velvet inside, leather outside.', group: 'Look', side: 'right', tab: 'look', needs: 'part', keywords: 'inside outside inner outer side material zone faces velvet leather upholstery two tone', tools: ['model_assign_material', 'model_select'], example: 'model_assign_material {part_id, side:"inner", slot:"Velvet", color:"#1f5d4a", material:"fabric", sheen:0.8}' },
  { id: 'seam', label: 'Seam', desc: 'Press a small stitched groove along a line: the curved join between a wing and the body.', group: 'Look', side: 'right', tab: 'look', needs: 'part', keywords: 'seam stitch groove sew panel join thread line wing', tools: ['model_seam'], example: 'model_seam {part_id, selection, side:"outer", width:0.008, depth:0.003, slot:"Thread"}' },
  { id: 'piping', label: 'Piping', desc: 'Lay a thin cord along the border of a cushion or the rim of a shell.', group: 'Look', side: 'right', tab: 'look', needs: 'part', keywords: 'piping welt cord trim beading border rim cushion', tools: ['model_piping'], example: 'model_piping {part_id, rim:"outer", radius:0.004}' },
  { id: 'texture', label: 'Texture direction', desc: 'Turn the direction of fabric threads or wood grain; choose how it wraps.', group: 'Look', side: 'right', tab: 'look', needs: 'part', keywords: 'texture uv grain fabric weave wood direction rotate wrap map', tools: ['model_set_uv', 'model_material'], example: 'model_set_uv {ids:[..], grain:"x", mode:"box"}' },
  { id: 'reference', label: 'Reference pictures', desc: 'Put a front, side or top picture behind the model and compare.', group: 'Review', side: 'left', tab: 'review', keywords: 'reference picture image photo drawing front side top overlay compare trace score match difference percent file path paste', tools: ['model_reference', 'model_compare'], example: 'model_reference {view:"front", image:"/Users/me/chair-front.png", width_m:0.8}' },
  { id: 'groups', label: 'Groups & visibility', desc: 'Hide, lock or select a whole group; show only one part.', group: 'Review', side: 'left', tab: 'review', keywords: 'groups isolate hide show visibility layers outliner', tools: ['model_isolate', 'model_group', 'model_set_state'], example: 'model_isolate {ids:[..]}' },
  { id: 'history', label: 'History', desc: 'Undo, redo, and save checkpoints to come back to.', group: 'Review', side: 'left', tab: 'review', keywords: 'undo redo history checkpoint restore version back', tools: ['model_undo', 'model_redo', 'model_checkpoint', 'model_restore'], example: 'model_checkpoint {name:"before wings"}' },
  { id: 'files', label: 'Import & export', desc: 'Bring in a GLB or OBJ guide, download GLB or USDZ, save a picture sheet.', group: 'Files', side: 'left', tab: 'review', keywords: 'import export glb obj usdz download file ar quick look picture sheet screenshot grid', tools: ['model_import', 'model_export', 'model_capture'], example: 'model_capture {views:["front","side","top"], grid:true, sheet:true}' },
]
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
/** Best matches first. A tool is listed when any word of the query appears in its label, description, keywords or tool names; more matching words rank higher. */
export function searchTools(query: string, list: ToolEntry[] = MODEL_TOOLS): ToolEntry[] {
  const words = norm(query).split(/[^a-z0-9_]+/).filter(Boolean)
  if (!words.length) return list
  const scored: [number, ToolEntry][] = []
  for (const t of list) {
    const label = norm(t.label), rest = norm(`${t.desc} ${t.keywords} ${t.tools.join(' ')} ${t.group}`)
    let score = 0
    let hits = 0
    for (const w of words) {
      if (label.startsWith(w)) score += 6
      else if (label.includes(w)) score += 4
      else if (norm(t.keywords).split(' ').some((k) => k.startsWith(w))) score += 3
      else if (rest.includes(w)) score += 1
      else continue
      hits++
    }
    if (hits) scored.push([score + hits * 5, t])
  }
  return scored.sort((a, b) => b[0] - a[0]).map(([, t]) => t)
}
