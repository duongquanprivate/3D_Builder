# Extensions
An extension is a package (`.b3dx`, a zip file) that adds to the app without changing its source: materials, object collections, cabinet interiors and door faces, render styles and render tools, and commands. People install packages from **Settings → Tiện ích**, from a marketplace (a registry) or from a file.
Read this before you touch `server/extensions.ts`, `shared/extensions.ts` or `src/extensions/`.

## What a package can add
| Contribution | What it is | Needs code? |
|---|---|---|
| `materials` | textures for the material library | no |
| `collections` | `.collection.zip` object collections | no |
| `presets` | quick picks for wood, glass, stone, metal, mirror, LED, and finishes in the material editor | no |
| `cabinet.interiors` | new things to put in a cabinet bay | no (a small description) |
| `cabinet.doorPanels` | new faces for cabinet doors | no |
| `cabinet.functions` | ready layouts for a whole bay | no |
| `renderStyles` | style texts for AI renders | no |
| `renderProviders` | another way to make a render | yes (`main`) |
| `commands` | actions in the right-click menu and in the extension's card | yes (`main`) |

Most of it is data. Only commands and render providers run code, and that code runs in a sandbox.

## Package layout
```
manifest.json            required, at the top (or in one top folder)
main.js                  optional script for commands and render providers
icon.png                 optional (png, jpg, webp)
textures/                optional: textures.json + images
x.collection.zip         optional object collections
```
Allowed file types: `.json .js .md .txt .png .jpg .jpeg .webp .zip`. Limits: 60 MB zip, 150 MB unpacked, 1500 files, 400 KB per script, 2 MB per JSON file.

## manifest.json
```json
{
  "schemaVersion": 1,
  "id": "publisher.name",
  "name": "Display name",
  "version": "1.0.0",
  "description": "Up to 400 characters.",
  "author": "Your name",
  "license": "MIT",
  "api": 1,
  "permissions": ["scene:read", "scene:write", "ui", "render", "network"],
  "network": ["api.example.com"],
  "main": "main.js",
  "icon": "icon.png",
  "contributes": { }
}
```
`id` is `publisher.name` in lower case. `api` is the extension API version the package was written for (this app offers 1). Everything in `contributes` is optional. `npm run ext -- validate <folder>` reports every problem at once.

## Cabinet kits (data, no code)
Parts are boxes (`box`), cylinders (`cyl`: `s` = [radius, height, radius]) and spheres (`sph`), each with a role that decides its material (`main dark light accent wood metal glass green screen mirror glow stone`). Values are numbers or small expressions: `+ - * / %`, comparisons, `a ? b : c`, `min max abs floor ceil round sqrt sin cos pow clamp`, `pi`. Expressions never run JavaScript.

**Interior** (`cabinet.interiors[]`): `id`, `label`, `icon`, `group`, `hint`, `height` (m), `heightRange` ([min, max] m), `pull` (slides out when the door is open), `half` (half the vertical room it takes, for collision), `params`, `parts`. Names available: `cw` (clear width of the bay), `x y z` (center of the item), `zf` (front plane), `zb` (back wall), `h` (its height), `depth`, `d`, `innerD`, `innerH`, `t` (board thickness), `b` (back thickness), `dz` (pull-out offset), and each param id. A part may `repeat: { var, count }` (a new variable runs from 0), and `board: "Name {i}"` adds a box to the cut list.

**Door face** (`cabinet.doorPanels[]`): `id`, `label`, `sheet` (`wood`, `glass` or `mirror`, for the cut list), `swatch` (picker picture), `params`, `parts`. Parts are placed from the center of the leaf: `W H` (leaf width and height), `t`, `pitch gap frame` and the params.

**Function** (`cabinet.functions[]`): `id`, `label`, `group` (`wardrobe` or `kitchen`), `shelves[]` (heights in m from the bottom of the bay), `interiors[]` of `{ type, at, height?, params? }`. `type` is a built-in id or a kit; `@wine-rack` means a kit of the same package. Name available: `innerH`.

A param is `{ id, label, default, min, max, step?, unit? }` (`unit: "mm"` shows millimeters while values stay meters).

A scene stores a kit as `x:<extension id>:<kit id>`. If the extension is turned off or removed, the scene still opens: an interior shows as a grey block and a door face as a plain board, and nothing is lost.

## The script (commands and render providers)
`main` runs in a Web Worker. Commands and providers are registered and then called by the app:
```js
builder.commands.register('hello', async () => {
  const scene = await builder.scene.read()          // scene:read
  await builder.ui.notify('Items: ' + scene.items.length)   // ui
})
builder.render.registerProvider('sketch', async (req) => ({ image: dataUrl }))  // render
```
| Call | Permission | Notes |
|---|---|---|
| `builder.scene.read()` | `scene:read` | items (id, kind, name, position, rotationY, size, color, material, groupId), selection, groups, room |
| `builder.scene.tool(name, args)` | `scene:write` | the tools the AI assistant uses: `add_items update_items delete_items group_items ungroup move_group set_material select_item convert_to_cabinet` |
| `builder.ui.notify / prompt / confirm` | `ui` | dialogs |
| `builder.net.fetch(url, init)` | `network` | only hosts in `network`; goes through the server; answer `{ status, contentType, base64 }` |
| `builder.render.registerProvider(id, fn)` | `render` | `fn` gets `{ image (data URL), prompt, size, width, height, quality }` and returns `{ image }` (data URL, png/jpeg/webp) |

A provider's picture is saved to the media library like any render. `OffscreenCanvas`, `createImageBitmap`, `Blob` and typed arrays are available in the worker.

## Security model
A package is untrusted code and data. What protects the user:
1. **Install checks.** Paths (no `..`, no absolute, no hidden files), file types, sizes and counts; `manifest.json` and every kit expression are validated; a clash is never silent (a replaced or removed package moves to `extensions/.trash`).
2. **No code in data.** Kits are numbers and expressions, parsed by `shared/expr.ts`. Textures and collections go through the material library and `CollectionStore`, which validate them again.
3. **Permissions are explicit.** A package asks for permissions in its manifest; the user accepts them in a dialog; nothing is granted before that. An update that asks for more waits for approval. Every call from the worker is checked against the granted list.
4. **A sandbox that cannot reach out.** The worker script is served by `/api/extensions/:id/worker.js` with `Content-Security-Policy: default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'`. The browser blocks `fetch`, XHR, WebSocket, `importScripts` and `import()` from it, even if the script finds another way to the function. The page has no DOM and no storage in a worker. A script's only network is `builder.net.fetch`, which the server limits to the declared hosts over https, with no private addresses and a size and time limit.
5. **Checksums.** A registry lists a `sha256` for each package; the install is refused when it does not match. Packages without one are marked "chưa có mã kiểm tra" and the user is warned.
6. **Marketplace sources are the user's choice.** The bundled source is `extensions/registry/`. Others are https URLs the user adds.

What it does not do: a granted `scene:write` can change the scene (the user can undo it), and the server cannot see through a host that changes its DNS answer between the check and the request. Treat packages like browser extensions: install what you trust.

## Marketplace (registry)
A registry is a JSON file reachable over https:
```json
{ "schemaVersion": 1, "name": "My registry", "extensions": [
  { "id": "publisher.name", "name": "…", "version": "1.0.0", "description": "…", "author": "…",
    "download": "publisher.name-1.0.0.b3dx", "sha256": "…", "size": 12345, "permissions": [], "tags": [] } ] }
```
`download` is a URL or a path next to the index. `npm run ext -- registry` packs `extensions/examples/*` into `extensions/registry/` and writes that index with checksums. To run your own marketplace, host the folder on any static server and add its `index.json` in Settings → Tiện ích → Nguồn gói.

## Tools
```
npm run ext -- init publisher.name      start a package (manifest, a command, a cabinet interior)
npm run ext -- validate <folder>        check it
npm run ext -- pack <folder> [outDir]   make <id>-<version>.b3dx
npm run ext -- registry                 rebuild the bundled marketplace from extensions/examples
```
Installed packages live in `extensions/installed/<id>/`, state (what is on, permissions, sources) in `extensions/state.json`. Both are ignored by git. Packages in `extensions/examples/` and `extensions/registry/` are part of the source.

## API
`GET /api/extensions` (installed and sources) · `GET /api/extensions/market` · `POST /api/extensions/install` `{source,id,accept}` · `POST /api/extensions/install-file` (multipart `file`, `accept`) · `POST /api/extensions/:id/enable` · `POST /api/extensions/:id/grant` · `DELETE /api/extensions/:id?content=1` · `POST|DELETE /api/extensions/registries` · `GET /api/extensions/:id/icon|worker.js` · `POST /api/extensions/:id/net`.

## Adding a new kind of contribution
1. Add its type and a validation to `shared/extensions.ts`, and allow the key in `validateManifest`.
2. Collect it in `contributions()` in `src/extensions/store.ts`.
3. Use it where it belongs. Keep the code that reads a scene independent of the extension: a missing extension must never break a scene (see "Cabinet kits").
4. Update this file and the example packages.
