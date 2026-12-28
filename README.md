# 3D Builder

Prompt an interior room with AI, edit each object, import 3D models (GLB or Tripo), and render.

## Run
1. `npm install`
2. `npm run dev`, then open http://localhost:5173
3. Click the gear icon (or Ctrl/Cmd+,):
   - OpenAI: enter your API key. Defaults: scene model `gpt-6.2-sol`, image model `gpt-image-2.5-sunburst`. Use "Test connection".
   - Tripo Studio: click "Connect Tripo Studio" and sign in. This uses Tripo Studio MCP (OAuth) and your Studio credits; no API key.
   The OpenAI key is written to `.env`, the Tripo sign-in to `.tripo-studio.json` (both mode 600, git-ignored). The API server only listens on 127.0.0.1.

## Features
- **Agent** (prompt bar at the bottom center): an assistant on `gpt-6.2-sol` that operates the whole app with tools: build and edit the scene, read a floor plan image into walls, doors, windows and rooms, import attached `.glb` files, start Tripo Studio generations, move the camera, path trace and AI render. Attach PNG/JPG/WEBP or `.glb` with the + button, drag and drop, or paste. One Ctrl/Cmd+Z undoes a whole agent turn.
- **Floor plans**: walls are segments with door/window openings; rooms are named zones with their own floor. Use "Plan view" in the toolbar to compare with the drawing.
- **AI Generate**: describe a room, or apply a text edit to the current scene. Select an object and use "Edit this object with AI" to change only that object.
- **Edit mode**: click an object, then move/rotate/scale (W/E/R), color, material, exact numbers, duplicate, delete, undo/redo (Cmd/Ctrl+Z).
- **Import**: .glb upload, direct .glb URL, Tripo Studio image-to-3D and text-to-3D (exported as GLB, downloaded to `uploads/` and added to the scene).
- **Render**: path tracing in the browser (Render > Start path tracing), and AI photoreal render (GPT-Image-2.5 Sunburst edit of the current view, up to 2K and quality up to `max`).
- **Lighting** (Lighting tab): downlights, spotlights, track lights, picture lights, wall sconces, LED strips (cove / under-cabinet), linear lights, pendants and step lights, plus lamps. Each light has lumens, Kelvin, beam, tilt, dimmer and a circuit (general, accent, ambient, task, decorative). Lighting scenes set levels per circuit; daylight can be day, dusk or night. Quick layouts: downlight grid per room, cove LED, picture lights for all pictures, accent spots on the selection.
- **Media library** (Media button): every AI render is saved automatically; viewport and path-traced shots with "Save view to Media". Files are in the project's `media/` folder.
- **Projects** (project name in the top bar): each project is a folder in `projects/<id>/` with `project.json` (scene), `chat.json`, `assets/models`, `assets/references`, `assets/attachments`, `media/` and `backups/` (a snapshot every 5 minutes, last 30). Changes save automatically (Cmd/Ctrl+S saves now). Export a project as one `.zip` and import it elsewhere. Deleted projects go to `projects/.trash/`. Set `PROJECTS_DIR` in `.env` to keep projects somewhere else.

- **Ceilings and roofs** (Ceiling tab): gypsum ceilings per room with 1 to 4 drop levels (flat, perimeter drop, center drop, two steps) and an optional LED cove; roofs on the walls (gable, hip, shed, flat with parapet) with pitch, overhang, material and color. While the Ceiling tab is open, ceilings show from above as a ceiling plan (lower levels tinted, heights written on them); otherwise they hide when the camera is above the slab. Roofs have an Auto, Show or Hide switch (Auto shows them only while you edit a roof and in photoreal renders) and a Roof button in the view bar. Downlights follow the ceiling level. The agent has `set_ceilings` and `set_roofs`.
- **Upholstery details in Model mode** (Look tab): after a shell, give the inside and the outside different materials (velvet inside, leather outside; model_select by side, model_assign_material). Upload a photo of a fabric weave as a texture (it keeps its proportions and gets relief from its brightness); tune size, angle, stretch, slide, mirrored repeats, sheen softness and sheen color. Press a stitched seam along the border of some faces (model_seam) and lay piping along an edge or a rim (model_piping). The agent guide topic is "upholstery"; npm run check:detail checks the geometry.
- **Collections** (Library > Collection): objects you model are saved into a collection, with a product type and one or more spaces (rooms). A collection is a folder in `collections/<id>/` with a `collection.json` manifest. Copy a folder in and press Rescan to load it; Export and Import use a `.zip`. See `docs/COLLECTIONS.md` for the rules. `npm run migrate:collections` moves the old `library/objects` into `collections/basic-objects`.
Notes: only binary `.glb` is supported for imports. The path tracer uses `three-gpu-pathtracer@0.0.23` (the WebGL version).

## Cabinet Mode
Select a Cabinet, Wardrobe, or Kitchen cabinet in the scene and click **Cabinet Mode** in the inspector. The 3D view (starts from the front) is the main place to work; the two side panels are optional (toggle them from the dock).
- **Floating tools**: select anything in the 3D view and a small toolbar appears next to it. A door gets its opening style, face, slat pitch and gap, handle and a test-open button; a shelf or drawer gets height nudges, size, "outside the door", duplicate and delete; a bay gets Function, Add and LED menus and its width; a divider gets the widths of the two bays it separates. Right-click gives a menu with the same actions and shortcuts (Cmd/Ctrl+D duplicates, Delete removes).
- **Drag and drop**: the dock at the bottom opens trays (Items, Door faces, Opening style and handle, Bay functions, LED routes). Drag a tile onto a bay or a door; the target bay lights up, and items land at the height where you drop them. Click a tile to apply it to the selection instead. Drag shelves, rods and drawers up and down (or sideways into another bay), and drag a divider sideways to resize the bays next to it.
- **Bays** can have different widths. Click inside a bay (or its chip at the top left) to select it. **Doors**, per bay: none (an open niche), left or right hinge, two leaves or sliding. Faces: solid, clear or fluted glass, mirror, wood slats, CNC-grooved board, shaker frame, aluminium frame with glass.
- **Interiors** (about 30 kinds, from the dock's Items tray): shelves and glass shelves, dividers, shoe shelves, a desk or ledge with its own depth, a back mirror; wardrobe fittings such as hanging rods, pull-out trouser racks, tie and belt racks, valet rods, hook rails, laundry hampers and a safe; drawers with their own height and inserts (velvet jewelry tray, watch cushions, sock grid, cutlery tray, plate pegs; external drawers keep their front in the door plane); wire baskets; kitchen fittings such as pull-out bottle racks, a two-tier corner carousel, pull-out bins and built-in oven, microwave and dishwasher niches. **Functions** lay out a whole bay in one click (double hanging, dresser, jewelry and watches, accessories; cutlery plus deep drawers, pots, plates, sink base, hob base, corner, oven tower, dishwasher, pull-out pantry).
- **Kitchen cabinets**: set the cabinet type (wardrobe, base, wall, tall, island). Kitchen types add a plinth, a worktop with overhangs and an optional upstand, sinks (one or two bowls, with tap) cut into the worktop, and induction or gas hobs. A kitchen cabinet from the catalog opens with a layout that fits its variant (sink base, drawer base, corner, pantry, oven tower, wall, island).
- **LED** strips can follow six routes inside each bay.
- **Materials tab** works like Object edit mode: a sphere per part, click it for the full material editor (finishes, texture library, color, fine-tuning), plus quick picks for wood species and laminates, glass types (clear, frosted, smoked, bronze, fluted), stone, metal, mirror and LED color. Changes are kept when you press Apply.
- Undo and redo (Cmd/Ctrl+Z). The Materials tab keeps the sheet estimate and cut list (CSV).
- **Convert to cabinet**: a group of boxes made by the AI (or by hand), or one imported model, can become a real cabinet. Select the group or the boxes and use *Convert to cabinet* (right-click menu or the inspector); the AI has the `convert_to_cabinet` tool. It reads tall thin boards inside as dividers, flat boards as shelves, thin pieces at the front as doors or slats, replaces those pieces with one cabinet and opens Cabinet Mode on it.
Applying converts the original catalog shape to a rectangular panel cabinet; the design is saved with the project and can be undone. Existing imported GLB models are converted the same way (they become a standard cabinet of the same size).

The cut list includes sides, top, bottom, inset back, dividers, shelves, and overlay doors. Choose sheet dimensions and waste to see area-based estimates by thickness and export the list as CSV. Estimated sheet counts are not a cutting plan: grain, kerf, edge banding, hardware, and nesting are not included, and oversized pieces are flagged.

## MCP: drive the app from an outside AI

`npm run dev` also serves an MCP endpoint at `http://127.0.0.1:8787/mcp` (Streamable HTTP, no OAuth).
An outside AI (Claude Code, Kiro, Cursor, Claude Desktop, ...) calls the same tools as the built-in
assistant, so its own tokens do the thinking and the app's OpenAI key is not used.

1. Start the app and keep a 3D Builder tab open (the scene lives in the browser).
2. Add the server to your client:
   - Claude Code: `claude mcp add --transport http 3d-builder http://127.0.0.1:8787/mcp`
   - Kiro, Cursor and others (`mcp.json`): `{ "mcpServers": { "3d-builder": { "url": "http://127.0.0.1:8787/mcp" } } }`
   - Clients that only speak stdio: `{ "command": "npx", "args": ["-y", "mcp-remote", "http://127.0.0.1:8787/mcp"] }`
3. Ask the AI to call `app_status`, then build.

Every call shows in the app's chat panel as "MCP · ..." and is one undo step. Screenshots from `capture_view` come
back to the AI as images. The tools `ai_render`, `tripo_image_to_3d` and `tripo_text_to_3d` still spend the app's own
API credits. Set `MCP_ENABLED=0` to turn the endpoint off.

Security: the server listens on 127.0.0.1 only and rejects requests whose Host or Origin is not localhost, which blocks
other websites from reaching it. There is no login, so any program on your machine can drive the app while it runs.

## Right-click menus

Right-click works in the whole app and acts on what is under the cursor (it is selected first). In the 3D view: an object, a group or empty space; in Build: a wall or room outline. In the lists: objects, groups, rooms, library cards, projects and renders. In Model mode: a part (in the 3D view or the list), selected faces, a material, empty space. Right-drag still pans the 3D view. Arrow keys, Enter, Esc and typing a letter work inside a menu; Shift + right-click opens the browser's own menu, and text fields keep theirs. The menu component is `src/contextMenu.tsx` (`ctx(() => [...])` on any element); what each place shows is in `src/menus.ts` and `src/menusModel.ts`.

## Extensions
The app is a base that packages (`.b3dx`) can extend: materials and textures, object collections, cabinet interiors, door faces and bay functions, render styles, render tools, and commands. Open **Settings → Tiện ích** to see what is installed, browse the marketplace, add a registry, or install a file. Most of a package is data; commands and render tools run in a sandbox with no network and only the permissions you accept. Four example packages come with the app (`extensions/examples`). To write one: `npm run ext -- init publisher.name`. Full guide: `docs/EXTENSIONS.md`.
