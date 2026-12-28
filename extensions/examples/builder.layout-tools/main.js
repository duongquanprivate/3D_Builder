// Commands that work on the selected items. They read the scene and change it through the same tools the AI assistant uses.
async function chosen(min) {
  const scene = await builder.scene.read()
  const ids = new Set(scene.selection)
  const items = scene.items.filter((i) => ids.has(i.id))
  if (items.length < min) {
    await builder.ui.notify(min === 1 ? 'Hãy chọn ít nhất một vật thể.' : 'Hãy chọn ít nhất ' + min + ' vật thể.')
    return null
  }
  return items
}
async function distribute(axis) {
  const items = await chosen(3)
  if (!items) return
  const k = axis === 'x' ? 0 : 2
  const sorted = items.slice().sort((a, b) => a.position[k] - b.position[k])
  const first = sorted[0].position[k], last = sorted[sorted.length - 1].position[k]
  const step = (last - first) / (sorted.length - 1)
  const updates = sorted.slice(1, -1).map((item, n) => {
    const p = item.position.slice()
    p[k] = Math.round((first + step * (n + 1)) * 1000) / 1000
    return { id: item.id, position: p }
  })
  await builder.scene.tool('update_items', { updates })
  await builder.ui.notify('Đã căn đều ' + sorted.length + ' vật thể.')
}
builder.commands.register('distribute-x', () => distribute('x'))
builder.commands.register('distribute-z', () => distribute('z'))
builder.commands.register('drop-floor', async () => {
  const items = await chosen(1)
  if (!items) return
  await builder.scene.tool('update_items', { updates: items.map((i) => ({ id: i.id, position: [i.position[0], 0, i.position[2]] })) })
  await builder.ui.notify('Đã đặt ' + items.length + ' vật thể xuống sàn.')
})
builder.commands.register('number-names', async () => {
  const items = await chosen(1)
  if (!items) return
  const base = await builder.ui.prompt({ title: 'Đánh số tên', label: 'Tên chung', defaultValue: 'Ghế' })
  if (!base) return
  const sorted = items.slice().sort((a, b) => a.position[0] - b.position[0])
  await builder.scene.tool('update_items', { updates: sorted.map((item, n) => ({ id: item.id, name: base + ' ' + (n + 1) })) })
})
