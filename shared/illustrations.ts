/**
 * Illustrations: product photos that show what an object should look like in the AI render.
 * Every catalog product has a key ("sofa", or "door:rim_velaria" for variants) and a few
 * stock options in the shared library; the user can pick one per object or group, or add more.
 */
import type { Group, Illustration, Item, Kind } from './schema'
export type { Illustration }

export interface LibraryIllustration {
  id: string
  /** Product key: kind, or kind:variant. */
  key: string
  url: string
  title: string
  creator?: string
  license?: string
  licenseUrl?: string
  sourceUrl?: string
  provider: 'commons' | 'upload' | 'brand'
  /** Brand photos: the brand ("Molteni&C"), the product name and the image's address on the brand site. */
  brand?: string
  product?: string
  originUrl?: string
  /** Wikimedia Commons file title ("File:..."), for stock photos. */
  commonsTitle?: string
  createdAt: string
}

/** Kinds that get no stock illustration (imported models keep their own look; boxes are placeholders). */
const NO_ILLUSTRATION: Kind[] = ['model', 'box']
export const productKey = (it: Pick<Item, 'kind' | 'variant'> & { customId?: string }) => (it.customId ? `custom:${it.customId}` : it.variant ? `${it.kind}:${it.variant}` : it.kind)
export const hasIllustrations = (kind: Kind) => !NO_ILLUSTRATION.includes(kind)

/** Default search text per product, for finding more stock photos (Wikimedia Commons, openly licensed). */
export const ILLUSTRATION_QUERIES: Record<string, string> = {
  sofa: 'modern sofa living room', armchair: 'armchair interior', chair: 'dining chair', stool: 'bar stool',
  dining_table: 'dining table interior', coffee_table: 'coffee table living room', side_table: 'side table furniture',
  desk: 'writing desk home office', bed: 'bedroom bed interior', wardrobe: 'wardrobe bedroom', cabinet: 'sideboard cabinet',
  bookshelf: 'bookshelf interior', tv_stand: 'tv stand living room', tv: 'flat screen tv living room',
  floor_lamp: 'floor lamp interior', table_lamp: 'table lamp', ceiling_lamp: 'ceiling lamp interior', plant: 'indoor plant pot',
  rug: 'living room rug', kitchen_counter: 'kitchen countertop', picture: 'framed art wall interior', mirror: 'wall mirror interior',
  curtain: 'curtains window interior', downlight: 'recessed ceiling downlight', spotlight: 'ceiling spotlight interior',
  track_light: 'track lighting', picture_light: 'picture light painting', wall_sconce: 'wall sconce lamp', led_strip: 'led strip lighting interior',
  linear_light: 'linear pendant light office', pendant: 'pendant lamp kitchen', step_light: 'stair lights wall',
  door: 'interior door', window: 'window interior', kitchen_cabinet: 'kitchen cabinets', appliance: 'kitchen appliance',
  'door:flush': 'flush interior door', 'door:panel': 'panel door interior', 'door:half_glass': 'half glass door',
  'door:full_glass': 'glass door interior', 'door:french': 'french doors interior', 'door:double': 'double doors interior',
  'door:barn': 'sliding barn door', 'door:bifold': 'bifold door', 'door:pivot': 'pivot door', 'door:arched': 'arched door',
  'door:rim_velaria': 'glass sliding door aluminium frame', 'door:rim_velaria_2': 'double glass sliding doors interior',
  'door:rim_siparium': 'glass partition sliding panels', 'door:rim_stripe': 'sliding glass door horizontal bars',
  'door:rim_moon': 'flush wall door hidden', 'door:rim_luxor': 'wood flush door minimalist', 'door:rim_vela': 'pivot glass door',
  'door:rim_aura': 'minimalist white door', 'door:rim_even': 'glass door black frame', 'door:rim_spin': 'glass interior door modern',
  'door:rim_link': 'lacquered glass door',
  'window:casement': 'casement window', 'window:fixed': 'picture window interior', 'window:sliding': 'sliding window',
  'window:double_hung': 'sash window', 'window:awning': 'awning window', 'window:grid': 'colonial window grid',
  'window:arched': 'arched window', 'window:round': 'round window', 'window:louvered': 'louvre window', 'window:panoramic': 'floor to ceiling windows',
  'kitchen_cabinet:base_doors': 'kitchen base cabinets', 'kitchen_cabinet:base_drawers': 'kitchen drawers',
  'kitchen_cabinet:sink_base': 'kitchen sink cabinet', 'kitchen_cabinet:corner_base': 'corner kitchen cabinet',
  'kitchen_cabinet:wall_cabinet': 'kitchen wall cabinets', 'kitchen_cabinet:wall_glass': 'glass kitchen cabinets',
  'kitchen_cabinet:open_shelves': 'kitchen open shelves', 'kitchen_cabinet:tall_pantry': 'pantry cabinet',
  'kitchen_cabinet:oven_tower': 'built-in oven kitchen', 'kitchen_cabinet:island': 'kitchen island',
  'appliance:fridge': 'refrigerator kitchen', 'appliance:french_fridge': 'french door refrigerator', 'appliance:range': 'range cooker',
  'appliance:cooktop': 'induction hob', 'appliance:hood': 'kitchen extractor hood', 'appliance:wall_oven': 'built-in oven',
  'appliance:microwave': 'microwave oven', 'appliance:dishwasher': 'dishwasher', 'appliance:sink': 'kitchen sink faucet',
  'appliance:coffee_machine': 'espresso machine',
}
export const queryFor = (key: string) => ILLUSTRATION_QUERIES[key] ?? ILLUSTRATION_QUERIES[key.split(':')[0]] ?? key.replace(/[:_]/g, ' ')

/**
 * The illustration an item uses: its group's (nested products share one), else its own choice,
 * else the default stock image for its product. null = turned off.
 */
export function effectiveIllustration(
  it: Item, groups: Group[] | undefined, defaults: (key: string) => Illustration | undefined,
): { ill: Illustration; source: 'group' | 'item' | 'default'; group?: Group } | null {
  const g = it.groupId ? groups?.find((x) => x.id === it.groupId) : undefined
  if (g?.illustration) return { ill: g.illustration, source: 'group', group: g }
  if (it.illustration === null) return null
  if (it.illustration) return { ill: it.illustration, source: 'item' }
  if (!hasIllustrations(it.kind) && !it.customId) return null
  const d = defaults(productKey(it))
  return d ? { ill: d, source: 'default' } : null
}
