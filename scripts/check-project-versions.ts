import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Projects } from '../server/projects'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'builder-project-check-'))
try {
  const projects = new Projects(root)
  const meta = projects.create('Safety test', { room: {}, items: [] })
  const first = projects.open(meta.id)
  const next = { room: {}, items: [{ id: 'new' }] }
  const saved = projects.saveScene(meta.id, next, undefined, first.meta.sceneVersion)
  assert.equal(projects.open(meta.id).meta.sceneVersion, saved.sceneVersion)
  assert.throws(() => projects.saveScene(meta.id, { room: {}, items: [{ id: 'stale' }] }, undefined, first.meta.sceneVersion), (e: any) => e.status === 409)
  assert.deepEqual(projects.open(meta.id).scene, next)
  const fileScene = { room: {}, items: [{ id: 'model', modelUrl: `/files/${meta.id}/assets/models/a.glb` }] }
  const second = projects.saveScene(meta.id, fileScene, undefined, saved.sceneVersion)
  assert.equal(projects.open(meta.id).meta.sceneVersion, second.sceneVersion)
  assert.deepEqual(projects.open(meta.id).scene, fileScene)
  console.log('Project version conflicts and portable asset round-trip passed.')
} finally { fs.rmSync(root, { recursive: true, force: true }) }
