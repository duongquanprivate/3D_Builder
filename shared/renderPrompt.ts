/** A reference image sent with the 3D view; `kind` decides how the model should use it. */
export interface PromptRef { label: string; kind?: string }
/**
 * The instruction for turning the 3D viewport into a photo. Image 1 is the 3D layout, the references
 * are images 2, 3, ... Used by the API render on the server and by the "copy to ChatGPT" kit in the browser.
 */
export function buildRenderInstruction(refs: PromptRef[], details = '', style = ''): string {
  const numbered = refs.map((r, i) => ({ ...r, n: i + 2 }))
  const objectRefs = numbered.filter((r) => r.kind === 'object')
  const swatches = numbered.filter((r) => r.kind === 'material')
  const styles = numbered.filter((r) => r.kind !== 'object' && r.kind !== 'material')
  const refText = refs.length
    ? ' The first image is the 3D layout to turn into the photo.' +
      (objectRefs.length
        ? ' Product illustrations: each listed object must look exactly like the product in its image (same design, silhouette, proportions, materials, colors and details), placed only where its label says, at the size and angle of the 3D layout: ' +
          objectRefs.map((r) => `image ${r.n} = ${r.label}`).join('; ') + '.'
        : '') +
      (swatches.length
        ? ' Material swatches (flat texture samples): cover exactly the listed surfaces with that material, matching its color, grain or weave, pattern scale and finish; follow the surface shape and perspective: ' +
          swatches.map((r) => `image ${r.n} = ${r.label}`).join('; ') + '.'
        : '') +
      (styles.length
        ? ' Style references (apply their materials, colors, textures, lighting mood and decor to the area each is labeled for; do not copy their rooms\' geometry or camera): ' +
          styles.map((r) => `image ${r.n} = ${r.label || 'general style'}`).join('; ') + '.'
        : '') +
      ' Keep the layout from the first image.'
    : ''
  return (
    'Turn this low-poly 3D interior viewport render into a photorealistic architectural interior photograph. ' +
    'Keep the exact camera angle, room geometry, furniture count, positions, proportions and base colors (an object with a product photo takes the look of that photo instead). ' +
    'Do not add, remove or move any furniture. Add realistic materials, textures, soft natural lighting, ' +
    'accurate shadows and subtle depth of field.' + refText +
    (details.trim() ? ` Scene details from the 3D model: ${details.replace(/\s+/g, ' ').trim().slice(0, 4000)}` : '') +
    (style.trim() ? ` Style direction: ${style.trim().slice(0, 600)}` : '')
  )
}
