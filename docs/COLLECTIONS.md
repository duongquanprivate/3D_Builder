# Object collections

A collection is a folder of 3D objects that can be copied, zipped, shared and loaded on another machine.
Read this before you touch anything that creates, reads, moves or deletes objects.

## Layout

```
collections/
  <collection-id>/                 same as "id" in collection.json
    collection.json                manifest
    <type>/                        folder name = slug of the product type, e.g. "decor", "seating"
      <obj_id>/
        object.json                metadata: id, name, type, spaces, size, slots, dates
        source.json                editable source, reopened in Model mode
        model.glb                  mesh placed in scenes
        thumb.png | thumb.jpg      preview
    _textures/                     textures the objects use, plus textures.json
```

Load a collection: copy its folder into `collections/`, then press **Rescan** in the Library (or restart).
Share a collection: **Export** makes `<id>.collection.zip`; **Import** reads one.

## collection.json (the manifest)

```json
{
  "schemaVersion": 1,
  "id": "basic-objects",
  "name": "Basic Object Collection",
  "description": "", "author": "", "version": "1.0",
  "editable": true,
  "spaces": ["Living room", "Bedroom", "Kitchen & dining", "Bathroom", "Office"],
  "types":  ["Furniture", "Seating", "Tables", "Storage", "Lighting", "Decor", "Kitchen", "Bathroom", "Architecture", "Other"]
}
```

The manifest alone decides how a collection behaves:

- `editable: false` makes it read-only. Objects can be placed, but not saved over, moved or deleted.
- `spaces` and `types` are the only values objects in this collection may use. When omitted, the defaults in `shared/collections.ts` apply.

`POST /api/collections` also accepts `types` and `spaces` (same rules as the manifest), so a collection can start with its own lists.
### Automobile Model
The `automobile-model` collection holds the car showroom and service center objects (cars, reception, lifts, workshop equipment, parts racks, site facilities).
Types: Vehicle, Showroom, Workshop, Parts & storage, Facility. Spaces: Showroom, Service reception, Workshop, Parts warehouse, Outdoor.
The lists live in `AUTOMOBILE_TYPES` and `AUTOMOBILE_SPACES` in `shared/collections.ts`. Other collections do not allow them unless their own manifest lists them.
### Landscape
The `landscape` collection holds outdoor site objects: trees and plants, street furniture, site lighting, signs, fences and gates.
Types: Trees & plants, Street furniture, Site lighting, Signage, Fencing. Spaces: Outdoor, Parking lot, Entrance.
The lists live in `LANDSCAPE_TYPES` and `LANDSCAPE_SPACES` in `shared/collections.ts`.
## Principles

1. **A collection stands alone.** Everything an object needs is inside its folder. Textures are copied into `_textures/` when an object is saved, and are registered in the shared material library when the collection is loaded.
2. **No index file.** The list is built by scanning folders. Nothing needs editing after a copy.
3. **`object.json` is the truth.** Type and spaces are read from it. Folder names are for people and are never trusted.
4. **Object ids are unique across all loaded collections.** On a clash (a folder copied by hand) the second object is skipped with a warning. Import gives the incoming object a new id instead.
5. **Everything is versioned.** `schemaVersion` is in the manifest and in every `object.json`. Changing a format means bumping it and adding a migration.
6. **Bad data is skipped, never fatal.** A broken object or collection is left out and reported in the Library under "skipped".
7. **Exported projects are self-contained.** A scene points at the collection file while you work. Exporting a project copies the GLBs it uses into the zip (`assets/models/lib_<obj_id>.glb`), so the zip opens on a machine without the collection. Do not add other load-time dependencies on collection files.
8. **Every object has at least one space and exactly one type.** Saving requires choosing a collection, a type from its `types`, and one or more of its `spaces`. Free-text values are not allowed.
9. **Import is untrusted input.** Zip paths are checked (no `..`, no absolute paths, no hidden files), file count and unpacked size are capped, and a clash with an existing collection id is never silent: replace (old one goes to `collections/.trash`) or import as a copy.
10. **Nothing is deleted for good.** Removing or replacing a collection moves it to `collections/.trash`.
11. **One door.** Only `server/collections.ts` (`CollectionStore`) reads or writes the folders. The app talks to `/api/collections` and `/api/objects`. New features go through the store.

## Adding a space or type

Edit the lists in `shared/collections.ts` (`SPACES` and `OBJECT_TYPES` are the defaults for new collections; `AUTOMOBILE_*` and `LANDSCAPE_*` belong to their own collections) and the enums in the agent tool schemas in `server/agent.ts`. Existing collections keep their own lists in `collection.json`.

## Migration

`npm run migrate:collections` moves the old flat `library/objects` into `collections/basic-objects` (type Decor, all spaces) and renames the old folder to `library/objects.migrated`. Old scene URLs under `/library/objects/` are still served.

## Dev server note

`vite.config.ts` proxies `/collections` to the API (port 8787), next to `/api`, `/uploads`, `/files` and `/library`. Without it the dev page (port 5173) gets `index.html` instead of `thumb.png` and `model.glb`: thumbnails show as broken images and an object added to the scene is only a wireframe box. If you add another URL prefix that the server serves, add it to the proxy too.
