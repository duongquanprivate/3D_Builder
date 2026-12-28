import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type JSX, type KeyboardEvent } from 'react'
import { useStore } from '../store'
import { ACCEPT, prepareAttachment, resetConversation, sendToAgent, stopAgent, type Attachment, type Mention } from '../agent'
import { useThumbnails } from '../thumbnails'
import { useObjects } from '../objects'
import { useStudio } from '../modelStudio'
import { KIND_LABELS } from '../catalog'

const shortName = (n: string) => n.replace(/^.*?•\s*/, '')

/** What is selected right now, as mentions for the prompt (scene objects, a group, or model parts). */
function useSelectionMentions(): Mention[] {
  const modelMode = useStore((s) => s.modelMode)
  const selectedIds = useStore((s) => s.selectedIds)
  const groupId = useStore((s) => s.selectedGroupId)
  const items = useStore((s) => s.scene.items)
  const groups = useStore((s) => s.scene.groups)
  const studioSel = useStudio((s) => s.selected)
  const parts = useStudio((s) => s.doc.parts)
  return useMemo(() => {
    if (modelMode) {
      return parts.filter((p) => studioSel.includes(p.id)).map((p) => ({ type: 'part' as const, id: p.id, name: p.name, kind: p.shape }))
    }
    if (groupId) {
      const g = groups?.find((x) => x.id === groupId)
      const members = items.filter((i) => i.groupId === groupId).map((i) => i.id)
      return g ? [{ type: 'group' as const, id: g.id, name: g.name, kind: 'group', memberIds: members }] : []
    }
    const byId = new Map(items.map((i) => [i.id, i]))
    return selectedIds.flatMap((id) => {
      const it = byId.get(id)
      return it ? [{ type: 'item' as const, id, name: shortName(it.name), kind: it.kind }] : []
    })
  }, [modelMode, selectedIds, groupId, items, groups, studioSel, parts])
}

/** Small preview for a mention chip. */
function MentionThumb({ m }: { m: Mention }) {
  const thumbs = useThumbnails()
  const items = useStore((s) => s.scene.items)
  const customs = useObjects((s) => s.list)
  if (m.type !== 'item') return <span className="mention-icon" aria-hidden>{m.type === 'group' ? '▦' : '◆'}</span>
  const it = items.find((i) => i.id === m.id)
  const src = it?.customId ? customs.find((c) => c.id === it.customId)?.thumb : it ? thumbs[it.variant ? `${it.kind}:${it.variant}` : it.kind] ?? thumbs[it.kind] : undefined
  return src ? <img src={src} alt="" /> : <span className="mention-icon" aria-hidden>3D</span>
}

const EXAMPLES = [
  'Design a 5x4 m Japandi living room with a gray sofa, TV wall, big window and plants',
  'Turn the attached floor plan into a 3D layout and furnish every room',
  'Make the whole room warmer: oak floor, beige walls, linen fabrics',
  'Render this view as a photoreal evening shot',
]

/** Renders **bold** and "- " bullets without injecting HTML. */
function RichText({ text }: { text: string }) {
  const inline = (line: string) =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part))
  const blocks: JSX.Element[] = []
  let bullets: string[] = []
  const flush = () => {
    if (bullets.length) blocks.push(<ul key={blocks.length}>{bullets.map((b, i) => <li key={i}>{inline(b)}</li>)}</ul>)
    bullets = []
  }
  for (const line of text.split('\n')) {
    const m = /^\s*[-*•]\s+(.*)$/.exec(line)
    if (m) { bullets.push(m[1]); continue }
    flush()
    if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line)}</p>)
  }
  flush()
  return <>{blocks}</>
}

/** Browsers block opening data: URLs in a new tab, so open a blob URL instead. */
async function openImage(dataUrl: string) {
  const blob = await (await fetch(dataUrl)).blob()
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

let pasteCount = 0

/** Files from a paste or drop. Reads items first (some apps only fill those), then files. */
function clipboardFiles(dt: DataTransfer | null): File[] {
  if (!dt) return []
  const out: File[] = []
  for (const it of Array.from(dt.items ?? [])) {
    if (it.kind !== 'file') continue
    const f = it.getAsFile()
    if (f) out.push(f)
  }
  if (!out.length) out.push(...Array.from(dt.files ?? []))
  // Screenshots and copied images arrive as "image.png"; give them distinct names.
  return out.map((f) => {
    if (f.type.startsWith('image/') && (!f.name || /^image\.(png|jpe?g|webp|gif)$/i.test(f.name))) {
      const ext = f.type.split('/')[1].replace('jpeg', 'jpg')
      return new File([f], `pasted-image-${++pasteCount}.${ext}`, { type: f.type })
    }
    return f
  })
}

const isTextField = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)

type Pending = { key: string; name: string; status: 'loading' | 'ready' | 'error'; att?: Attachment; error?: string }

export function AgentDock() {
  const chat = useStore((s) => s.chat)
  const busy = useStore((s) => s.agentBusy)
  const openai = useStore((s) => s.config?.openai ?? true)
  const openSettings = useStore((s) => s.setSettingsOpen)
  const review = useStore((s) => s.agentReview)
  const setReview = useStore((s) => s.setAgentReview)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<Pending[]>([])
  // Selected objects appear as mentions; × hides one from this prompt (the selection stays).
  const selection = useSelectionMentions()
  const selKey = selection.map((m) => m.id).join(',')
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  useEffect(() => setHidden(new Set()), [selKey])
  const mentions = selection.filter((m) => !hidden.has(m.id))
  const [open, setOpen] = useState(() => !window.matchMedia('(max-width: 1400px)').matches)
  const [drag, setDrag] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [chat.length, open])

  // Grow the textarea with its content, up to a limit.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }, [text])

  const addFiles = (list: FileList | File[]) => {
    for (const f of Array.from(list).slice(0, 8)) {
      const key = `${f.name}-${f.size}-${Math.random()}`
      setFiles((p) => [...p, { key, name: f.name || 'pasted image', status: 'loading' }])
      prepareAttachment(f)
        .then((att) => setFiles((p) => p.map((x) => (x.key === key ? { ...x, status: 'ready', att } : x))))
        .catch((e) => setFiles((p) => p.map((x) => (x.key === key ? { ...x, status: 'error', error: e.message } : x))))
    }
  }

  const ready = files.filter((f) => f.status === 'ready').map((f) => f.att!)
  const loading = files.some((f) => f.status === 'loading')
  const canSend = !busy && !loading && openai && (text.trim().length > 0 || ready.length > 0)

  const send = () => {
    if (!canSend) return
    sendToAgent(text, ready, mentions)
    setText('')
    setFiles([])
    setOpen(true)
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  const [flash, setFlash] = useState(false)
  const attachPasted = (files: File[]) => {
    addFiles(files)
    setOpen(true)
    setFlash(true)
    window.setTimeout(() => setFlash(false), 700)
  }

  const onPaste = (e: ClipboardEvent) => {
    const files = clipboardFiles(e.clipboardData)
    if (!files.length) return
    // Keep any plain text from the same clipboard (e.g. a caption copied with the image).
    if (!e.clipboardData.getData('text/plain')) e.preventDefault()
    attachPasted(files)
  }

  // Paste anywhere in the app (viewport, panels) attaches to the chat,
  // except while typing in another field, which keeps its normal paste.
  const attachRef = useRef(attachPasted)
  attachRef.current = attachPasted
  useEffect(() => {
    const onWindowPaste = (e: globalThis.ClipboardEvent) => {
      if (e.defaultPrevented || e.target === inputRef.current || isTextField(e.target) || isTextField(document.activeElement)) return
      const files = clipboardFiles(e.clipboardData)
      if (!files.length) return
      e.preventDefault()
      attachRef.current(files)
      inputRef.current?.focus()
    }
    // Files handed over by other panels (e.g. "Attach to chat" in the media library).
    const onAttach = (e: Event) => {
      const files = (e as CustomEvent<File[]>).detail
      if (Array.isArray(files) && files.length) { attachRef.current(files); inputRef.current?.focus() }
    }
    const onFocus = () => inputRef.current?.focus()
    window.addEventListener('paste', onWindowPaste)
    window.addEventListener('builder:attach', onAttach)
    window.addEventListener('builder:focus-agent', onFocus)
    return () => {
      window.removeEventListener('paste', onWindowPaste)
      window.removeEventListener('builder:attach', onAttach)
      window.removeEventListener('builder:focus-agent', onFocus)
    }
  }, [])

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDrag(false)
    const files = clipboardFiles(e.dataTransfer)
    if (files.length) addFiles(files)
  }

  const showChat = open && chat.length > 0

  return (
    <div
      className={`agent-dock ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false) }}
      onDrop={onDrop}
    >
      {showChat && (
        <div className="agent-chat" ref={listRef} aria-live="polite">
          {chat.map((m) => (
            <div key={m.id} className={`msg ${m.role}`}>
              {m.mentions?.length ? (
                <div className="msg-mentions">
                  {m.mentions.slice(0, 8).map((x) => <span key={x.id} className="mention-tag">@{x.name}</span>)}
                  {m.mentions.length > 8 && <span className="mention-tag">+{m.mentions.length - 8}</span>}
                </div>
              ) : null}
              {m.attachments?.length ? (
                <div className="msg-atts">
                  {m.attachments.map((a) => (a.thumb ? <img key={a.id} src={a.thumb} alt={a.name} title={`${a.id}: ${a.name}`} /> : <span key={a.id} className="att-chip">{a.name}</span>))}
                </div>
              ) : null}
              {m.text && (m.role === 'assistant' ? <div className="msg-text rich"><RichText text={m.text} /></div> : <span className="msg-text">{m.text}</span>)}
              {m.image && <img className="msg-image" src={m.image} alt="Render result" />}
              {m.images?.length ? (
                <div className="msg-shots">
                  {m.images.map((src, i) => <img key={i} src={src} alt={`Agent view ${i + 1}`} onClick={() => openImage(src)} title="What the agent looked at" />)}
                </div>
              ) : null}
            </div>
          ))}
          {busy && <div className="msg activity thinking">Working<span className="dots" /></div>}
        </div>
      )}

      <div className={`composer-card ${flash ? 'flash' : ''}`}>
        {chat.length === 0 && !text && !files.length && !mentions.length && (
          <div className="example-row">
            {EXAMPLES.map((e) => <button key={e} className="chip" onClick={() => setText(e)}>{e}</button>)}
          </div>
        )}
        {!openai && (
          <p className="warn">OpenAI is not connected. <button className="linkbtn" onClick={() => openSettings(true)}>Open Settings</button></p>
        )}
        {selection.length > 0 && (
          <div className="att-row mention-row" aria-label="Selected objects in this prompt">
            {mentions.slice(0, 6).map((m) => (
              <span key={m.id} className="mention-chip" title={`${m.name} · ${m.type === 'group' ? `group of ${m.memberIds?.length ?? 0}` : m.type === 'part' ? m.kind : KIND_LABELS[m.kind as keyof typeof KIND_LABELS] ?? m.kind}`}>
                <MentionThumb m={m} />
                <span className="ellipsis">@{m.name}</span>
                <button className="x" aria-label={`Leave ${m.name} out of this prompt`} onClick={() => setHidden((h) => new Set([...h, m.id]))}>×</button>
              </span>
            ))}
            {mentions.length > 6 && <span className="mention-chip more" title={mentions.slice(6).map((m) => m.name).join(', ')}>+{mentions.length - 6} more</span>}
            {hidden.size > 0 && <button className="linkbtn small" onClick={() => setHidden(new Set())}>Add back {hidden.size}</button>}
          </div>
        )}
        {files.length > 0 && (
          <div className="att-row">
            {files.map((f) => (
              <span key={f.key} className={`att-chip ${f.status}`} title={f.error || f.att?.id || 'Preparing...'}>
                {f.att?.kind === 'image' && <img src={f.att.dataUrl} alt="" />}
                <span className="ellipsis">{f.status === 'loading' ? `Preparing ${f.name}...` : f.status === 'error' ? f.error : f.name}</span>
                <button className="x" aria-label={`Remove ${f.name}`} onClick={() => setFiles((p) => p.filter((x) => x.key !== f.key))}>×</button>
              </span>
            ))}
          </div>
        )}
        <div className="composer-main">
          <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} />
          <button className="icon attach" onClick={() => fileRef.current?.click()} title="Attach images (floor plans, references, product photos) or .glb models. You can also paste with Cmd/Ctrl+V or drag and drop." aria-label="Attach files">+</button>
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            onPaste={onPaste}
            placeholder={drag ? 'Drop files to attach' : mentions.length ? `What should change on ${mentions.length === 1 ? mentions[0].name : `these ${mentions.length} ${mentions[0].type === 'part' ? 'parts' : 'objects'}`}?` : 'Ask the agent anything. Paste (⌘V) or drop images to attach'}
          />
          <button
            className={`ghost small-btn review-toggle ${review ? 'on' : ''}`}
            onClick={() => setReview(!review)}
            aria-pressed={review}
            title={review ? 'Visual review on: the agent takes screenshots to check and fix its work (uses more credits)' : 'Visual review off: the agent only looks when you ask'}
          >
            <span className="dot" /> Review
          </button>
          {chat.length > 0 && (
            <button className="ghost small-btn" onClick={() => setOpen((v) => !v)} title={open ? 'Hide conversation' : 'Show conversation'}>
              {open ? 'Hide' : `Chat (${chat.filter((m) => m.role === 'user').length})`}
            </button>
          )}
          {chat.length > 0 && !busy && (
            <button className="ghost small-btn" onClick={resetConversation} title="Start a new conversation">New</button>
          )}
          {busy ? (
            <button className="danger send" onClick={stopAgent}>Stop</button>
          ) : (
            <button className="primary send" disabled={!canSend} onClick={send} title="Enter to send, Shift+Enter for a new line">Send</button>
          )}
        </div>
      </div>
    </div>
  )
}
