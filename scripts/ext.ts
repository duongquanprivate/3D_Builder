/**
 * Extension tools.
 *   npm run ext -- validate <folder>      check a package folder
 *   npm run ext -- pack <folder> [out]    make <id>-<version>.b3dx from a folder
 *   npm run ext -- init <publisher.name>  start a new package folder in extensions/examples (or a path you give)
 *   npm run ext -- registry               pack every folder in extensions/examples into extensions/registry and write its index.json
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { validateManifest, type RegistryEntry } from '../shared/extensions'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ALLOWED = new Set(['.json', '.js', '.md', '.txt', '.png', '.jpg', '.jpeg', '.webp', '.zip'])
function readManifest(dir: string) {
  const file = path.join(dir, 'manifest.json')
  if (!fs.existsSync(file)) throw new Error(`No manifest.json in ${dir}`)
  const r = validateManifest(JSON.parse(fs.readFileSync(file, 'utf8')))
  if (!r.ok) throw new Error(`manifest.json has problems:\n- ${r.errors.join('\n- ')}`)
  const m = r.manifest
  for (const f of [m.main, m.icon, m.contributes.materials && `${m.contributes.materials.dir}/textures.json`, ...(m.contributes.collections ?? []).map((c) => c.file)]) {
    if (f && !fs.existsSync(path.join(dir, f))) throw new Error(`The manifest names ${f} but it is not in the folder`)
  }
  return m
}
function collect(dir: string, base = dir, out: Record<string, Uint8Array> = {}) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) collect(full, base, out)
    else if (ALLOWED.has(path.extname(e.name).toLowerCase())) out[path.relative(base, full).split(path.sep).join('/')] = fs.readFileSync(full)
    else console.warn(`  skipped ${path.relative(base, full)} (file type not allowed in a package)`)
  }
  return out
}
function pack(dir: string, outDir: string) {
  const m = readManifest(dir)
  const buf = Buffer.from(zipSync(collect(dir), { level: 9 }))
  fs.mkdirSync(outDir, { recursive: true })
  const file = path.join(outDir, `${m.id}-${m.version}.b3dx`)
  fs.writeFileSync(file, buf)
  return { m, file, buf }
}
const [cmd, a, b] = process.argv.slice(2)
if (cmd === 'init' && a) {
  if (!/^[a-z0-9][a-z0-9-]{1,30}(\.[a-z0-9][a-z0-9-]{1,30}){1,2}$/.test(a)) throw new Error('The id must look like "publisher.name" (lower case letters, digits and dashes)')
  const dir = path.resolve(b ?? path.join(root, 'extensions/examples', a))
  if (fs.existsSync(dir)) throw new Error(`${dir} already exists`)
  fs.mkdirSync(dir, { recursive: true })
  const manifest = {
    schemaVersion: 1, id: a, name: a.split('.').pop()!.replace(/-/g, ' '), version: '0.1.0', description: 'What this package adds.', author: 'Your name', license: 'MIT', api: 1,
    permissions: ['scene:read', 'ui'], main: 'main.js',
    contributes: {
      commands: [{ id: 'hello', title: 'Hello from my extension', when: 'always' }],
      cabinet: { interiors: [{ id: 'shelf-box', label: 'Hộp kệ', icon: '▣', height: 0.3, heightRange: [0.15, 0.6], params: [{ id: 'rows', label: 'Số ngăn', default: 2, min: 1, max: 6, step: 1, unit: 'count' }], parts: [
        { t: 'box', p: ['x', 'y - h / 2', 'z'], s: ['cw - 0.004', 0.018, 'depth'], c: 'main', board: 'Đáy hộp' },
        { t: 'box', p: ['x', 'y - h / 2 + (i + 1) * h / (rows + 1)', 'z'], s: ['cw - 0.004', 0.012, 'depth * 0.9'], c: 'accent', repeat: { var: 'i', count: 'rows' } },
      ] }] },
    },
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  fs.writeFileSync(path.join(dir, 'main.js'), "// Runs in a sandbox. `builder` is the only way out: see docs/EXTENSIONS.md.\nbuilder.commands.register('hello', async () => {\n  const scene = await builder.scene.read()\n  await builder.ui.notify('The scene has ' + scene.items.length + ' items.')\n})\n")
  console.log(`Created ${dir}\nCheck it:  npm run ext -- validate ${path.relative(process.cwd(), dir)}\nPack it:   npm run ext -- pack ${path.relative(process.cwd(), dir)}`)
} else if (cmd === 'validate' && a) {
  const m = readManifest(path.resolve(a))
  console.log(`OK  ${m.id} ${m.version}  (${m.name})`)
} else if (cmd === 'pack' && a) {
  const { m, file, buf } = pack(path.resolve(a), path.resolve(b ?? '.'))
  console.log(`Wrote ${file}  (${m.id} ${m.version}, ${(buf.length / 1024).toFixed(1)} KB)`)
} else if (cmd === 'registry') {
  const src = path.join(root, 'extensions/examples'), out = path.join(root, 'extensions/registry')
  fs.rmSync(out, { recursive: true, force: true })
  const entries: RegistryEntry[] = []
  for (const d of fs.readdirSync(src, { withFileTypes: true }).filter((x) => x.isDirectory()).sort((x, y) => x.name.localeCompare(y.name))) {
    const { m, file, buf } = pack(path.join(src, d.name), out)
    const c = m.contributes
    const provides = [c.materials && 'Vật liệu', c.collections?.length && 'Bộ sưu tập', c.presets?.length && 'Mẫu vật liệu', c.cabinet && 'Nội thất tủ', c.renderStyles?.length && 'Phong cách render', c.renderProviders?.length && 'Công cụ render', c.commands?.length && 'Lệnh'].filter((x): x is string => !!x)
    entries.push({
      id: m.id, name: m.name, version: m.version, description: m.description, author: m.author, tags: provides,
      download: path.basename(file), sha256: crypto.createHash('sha256').update(buf).digest('hex'), size: buf.length, permissions: m.permissions, provides,
      ...(m.icon ? {} : {}),
    })
    console.log(`  ${m.id} ${m.version}  ${(buf.length / 1024).toFixed(1)} KB`)
  }
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ schemaVersion: 1, name: 'Gói đi kèm', extensions: entries }, null, 2) + '\n')
  console.log(`Registry written: ${entries.length} packages`)
} else {
  console.log('Usage: npm run ext -- init <publisher.name> | validate <folder> | pack <folder> [outDir] | registry')
  process.exit(1)
}
