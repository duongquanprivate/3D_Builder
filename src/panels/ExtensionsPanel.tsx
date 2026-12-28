import { useEffect, useRef, useState } from 'react'
import { PERMISSION_TEXT, type InstalledInfo, type MarketEntry, type Permission } from '../../shared/extensions'
import { choiceDialog, confirmDialog } from '../dialogs'
import { useExtensions } from '../extensions/store'
const PERMISSION_SHORT: Record<Permission, string> = { 'scene:read': 'Đọc cảnh', 'scene:write': 'Sửa cảnh', ui: 'Hộp thoại', render: 'Render', network: 'Mạng' }
const provides = (e: InstalledInfo) => {
  const c = e.manifest.contributes
  return [c.materials && 'Vật liệu', c.collections?.length && 'Bộ sưu tập', c.presets?.length && 'Mẫu vật liệu', c.cabinet?.interiors?.length && 'Nội thất tủ', c.cabinet?.doorPanels?.length && 'Mặt cánh', c.cabinet?.functions?.length && 'Công năng', c.renderStyles?.length && 'Phong cách render', c.renderProviders?.length && 'Công cụ render', c.commands?.length && 'Lệnh'].filter((x): x is string => !!x)
}
function Icon({ id, name, has }: { id: string; name: string; has: boolean }) {
  return has ? <img className="ext-icon" src={`/api/extensions/${id}/icon`} alt="" /> : <span className="ext-icon letter" aria-hidden>{name.trim().slice(0, 1).toUpperCase()}</span>
}
/** Asks the user to accept what a package may do, before it is installed. Returns false when they decline. */
async function confirmInstall(name: string, perms: Permission[], network: string[] | undefined, unverified: boolean, update: boolean) {
  const lines = perms.length ? perms.map((p) => `• ${PERMISSION_TEXT[p]}${p === 'network' && network?.length ? ` (${network.join(', ')})` : ''}`) : ['• Không cần quyền nào. Gói chỉ thêm dữ liệu.']
  return confirmDialog({
    title: `${update ? 'Cập nhật' : 'Cài'} "${name}"?`,
    message: `Gói này xin:\n${lines.join('\n')}${unverified ? '\n\nGói này chưa có mã kiểm tra (checksum), nên không xác minh được nội dung. Chỉ cài nếu bạn tin nguồn.' : ''}`,
    confirmLabel: update ? 'Cập nhật' : 'Cài đặt',
  })
}
function InstalledCard({ e }: { e: InstalledInfo }) {
  const { setEnabled, grant, uninstall, runCommand, busy } = useExtensions()
  const [error, setError] = useState('')
  const m = e.manifest, c = m.contributes
  const work = async (f: () => Promise<unknown>) => { setError(''); try { await f() } catch (err: any) { setError(err.message) } }
  const remove = async () => {
    const hasContent = e.content.textures.length + e.content.collections.length > 0
    const pick = hasContent
      ? await choiceDialog({ title: `Gỡ "${m.name}"?`, message: `Gói đã thêm ${e.content.textures.length} vật liệu và ${e.content.collections.length} bộ sưu tập. Bạn muốn giữ chúng không?`, choices: [{ id: 'keep', label: 'Gỡ, giữ nội dung', primary: true }, { id: 'all', label: 'Gỡ và xóa nội dung', danger: true }] })
      : (await confirmDialog({ title: `Gỡ "${m.name}"?`, message: 'Gói được chuyển vào thùng rác của thư mục extensions.', confirmLabel: 'Gỡ', danger: true })) ? 'keep' : null
    if (pick) await work(() => uninstall(m.id, pick === 'all'))
  }
  return (
    <section className={'ext-card' + (e.enabled ? '' : ' off')}>
      <div className="ext-head">
        <Icon id={m.id} name={m.name} has={e.hasIcon} />
        <div className="ext-title"><strong>{m.name}</strong><span>{m.id} · v{e.version} · {m.author}</span></div>
        <label className="ext-switch" title={e.enabled ? 'Đang bật' : 'Đang tắt'}><input type="checkbox" role="switch" className="switch" checked={e.enabled} disabled={busy === m.id} onChange={(ev) => work(() => setEnabled(m.id, ev.target.checked))} aria-label={`Bật ${m.name}`} /></label>
      </div>
      {m.description && <p className="ext-desc">{m.description}</p>}
      <div className="ext-tags">{provides(e).map((t) => <span key={t}>{t}</span>)}</div>
      {m.permissions.length > 0 && (
        <div className="ext-perms">
          {m.permissions.map((p) => <span key={p} className={e.grants.includes(p) ? 'ok' : 'wait'} title={PERMISSION_TEXT[p]}>{e.grants.includes(p) ? '✓' : '!'} {PERMISSION_SHORT[p]}</span>)}
          {e.needsGrant.length > 0 && <button className="small-btn" onClick={() => work(async () => { if (await confirmDialog({ title: `Cho phép "${m.name}"?`, message: e.needsGrant.map((p) => `• ${PERMISSION_TEXT[p]}`).join('\n'), confirmLabel: 'Cho phép' })) await grant(m.id, e.needsGrant) })}>Cho phép</button>}
        </div>
      )}
      {e.enabled && (c.commands?.length ?? 0) > 0 && (
        <div className="ext-cmds">{c.commands!.map((cmd) => <button key={cmd.id} className="small-btn" title={cmd.description} onClick={() => work(() => runCommand(m.id, cmd.id))}>▶ {cmd.title}</button>)}</div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="ext-foot"><span className="muted small">{e.source === 'bundled' ? 'Gói đi kèm' : e.source.startsWith('file:') ? `Từ file ${e.source.slice(5)}` : e.source}</span><button className="ghost danger" disabled={busy === m.id} onClick={remove}>Gỡ cài đặt</button></div>
    </section>
  )
}
function MarketCard({ en }: { en: MarketEntry }) {
  const { installFromRegistry, busy, list } = useExtensions()
  const [error, setError] = useState('')
  const [warn, setWarn] = useState<string[]>([])
  const have = list.find((x) => x.manifest.id === en.id)
  const go = async () => {
    setError(''); setWarn([])
    if (!(await confirmInstall(en.name, en.permissions ?? [], undefined, !en.verified, !!have))) return
    try { setWarn(await installFromRegistry(en.source, en.id, true)) } catch (e: any) { setError(e.message) }
  }
  return (
    <section className="ext-card">
      <div className="ext-head">
        <span className="ext-icon letter" aria-hidden>{en.name.slice(0, 1).toUpperCase()}</span>
        <div className="ext-title"><strong>{en.name}</strong><span>{en.id} · v{en.version} · {en.author}</span></div>
        {en.installedVersion && !en.updatable ? <span className="ext-badge">Đã cài</span> : <button className="primary small-btn" disabled={busy === en.id} onClick={go}>{busy === en.id ? 'Đang cài…' : en.updatable ? `Cập nhật (${en.installedVersion} → ${en.version})` : 'Cài đặt'}</button>}
      </div>
      <p className="ext-desc">{en.description}</p>
      <div className="ext-tags">{(en.tags ?? []).map((t) => <span key={t}>{t}</span>)}{en.permissions?.length ? en.permissions.map((p) => <span key={p} className="perm">{PERMISSION_SHORT[p]}</span>) : null}</div>
      <div className="ext-foot"><span className={'muted small' + (en.verified ? '' : ' warn')}>{en.verified ? 'Có mã kiểm tra (checksum)' : 'Chưa có mã kiểm tra'}{en.size ? ` · ${(en.size / 1024).toFixed(0)} KB` : ''}</span></div>
      {warn.map((w) => <p key={w} className="hint">{w}</p>)}
      {error && <p className="error">{error}</p>}
    </section>
  )
}
/** Settings → Extensions: what is installed, the marketplace, and where packages come from. */
export function ExtensionsTab() {
  const { list, loaded, error, market, loadMarket, installFile, sources, addSource, removeSource, busy } = useExtensions()
  const [view, setView] = useState<'installed' | 'market'>('installed')
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState('')
  const [fail, setFail] = useState('')
  const [url, setUrl] = useState('')
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { if (view === 'market') loadMarket().catch((e) => setFail(e.message)) }, [view, loadMarket])
  const pickFile = async (f: File | undefined) => {
    if (!f) return
    setFail(''); setMsg('')
    if (!(await confirmDialog({ title: 'Cài file này?', message: f.name + '\n\nChỉ cài file từ nguồn bạn tin. Gói không được cấp quyền nào cho đến khi bạn bấm "Cho phép" trên thẻ của nó. Gói có thể thêm vật liệu, bộ sưu tập và nội thất tủ ngay khi cài.', confirmLabel: 'Cài đặt' }))) return
    try {
      const warnings = await installFile(f, false)
      setMsg(warnings.length ? warnings.join('\n') : 'Đã cài. Nếu gói xin quyền, bấm "Cho phép" trên thẻ của nó.')
      setView('installed')
    } catch (e: any) { setFail(e.message) }
  }
  const match = (s: string) => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase())
  return (
    <div className="ext-tab">
      <div className="ext-bar">
        <div className="seg ext-seg" role="tablist">
          <button role="tab" aria-selected={view === 'installed'} className={view === 'installed' ? 'on' : ''} onClick={() => setView('installed')}>Đã cài{loaded ? ` (${list.length})` : ''}</button>
          <button role="tab" aria-selected={view === 'market'} className={view === 'market' ? 'on' : ''} onClick={() => setView('market')}>Khám phá</button>
        </div>
        <input className="ext-search" type="search" placeholder="Tìm tiện ích…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm tiện ích" />
        <button onClick={() => file.current?.click()} disabled={!!busy}>Cài từ file…</button>
        <input ref={file} type="file" accept=".b3dx,.zip" hidden onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      {(fail || error) && <p className="error">{fail || error}</p>}
      {msg && <p className="hint ext-msg">{msg}</p>}
      {view === 'installed' && (
        <div className="ext-list">
          {loaded && !list.length && <div className="ext-empty"><strong>Chưa có tiện ích nào</strong><span>Vào "Khám phá" để cài, hoặc cài từ file .b3dx.</span></div>}
          {list.filter((e) => match(`${e.manifest.name} ${e.manifest.id} ${e.manifest.description}`)).map((e) => <InstalledCard key={e.manifest.id} e={e} />)}
        </div>
      )}
      {view === 'market' && (
        <div className="ext-list">
          {!market && !fail && <p className="hint">Đang tải danh sách…</p>}
          {market?.map((src) => (
            <div key={src.id} className="ext-source">
              <h4>{src.name}</h4>
              {src.error && <p className="error">Không đọc được nguồn này: {src.error}</p>}
              {src.entries.filter((e) => match(`${e.name} ${e.id} ${e.description} ${(e.tags ?? []).join(' ')}`)).map((e) => <MarketCard key={`${src.id}:${e.id}`} en={e} />)}
              {!src.error && !src.entries.length && <p className="hint">Nguồn này chưa có gói nào.</p>}
            </div>
          ))}
        </div>
      )}
      <section className="set-group ext-sources">
        <h4>Nguồn gói (registry)</h4>
        <p className="hint">Nguồn là một địa chỉ https trả về danh sách gói. Chỉ thêm nguồn bạn tin: gói từ nguồn lạ có thể xin quyền sửa cảnh hoặc dùng mạng.</p>
        <ul className="ext-src-list">{sources.map((s) => <li key={s.id}><span><strong>{s.name}</strong><em>{s.builtin ? 'đi kèm' : s.url}</em></span>{!s.builtin && <button className="ghost danger" onClick={() => removeSource(s.id).catch((e) => setFail(e.message))}>Bỏ</button>}</li>)}</ul>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (url.trim()) addSource(url.trim(), '').then(() => setUrl('')).catch((er) => setFail(er.message)) }}>
          <input className="grow" type="url" placeholder="https://example.com/registry/index.json" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Địa chỉ nguồn" />
          <button type="submit" disabled={!url.trim()}>Thêm nguồn</button>
        </form>
      </section>
    </div>
  )
}
