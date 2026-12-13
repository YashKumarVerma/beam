import { useEffect, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { Trash2 } from "lucide-react"
import "./beam.css"

type Item = { id: string; name: string; size: number; image: boolean; time: string; source: "upload" | "folder" }

const fmt = (b: number) => (b < 1024 ? `${b} B` : b < 1 << 20 ? `${(b / 1024).toFixed(1)} KB` : b < 1 << 30 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${(b / (1 << 30)).toFixed(2)} GB`)
const ago = (t: string) => {
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000)
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`
}
const kind = (it: Item) => (it.image ? "Image" : it.name.split(".").pop()?.toUpperCase().slice(0, 4) || "File")

const send = (f: File, onProgress: (p: number) => void) =>
  new Promise<Item>((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open("POST", "/api/upload")
    x.setRequestHeader("x-filename", encodeURIComponent(f.name))
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
    x.onload = () => (x.status === 201 ? resolve(JSON.parse(x.responseText)) : reject(new Error(x.responseText || String(x.status))))
    x.onerror = () => reject(new Error("network error"))
    x.send(f)
  })

function Thumb({ it, className }: { it: Item; className: string }) {
  return <div className={`thumb ${className}`}>{it.image ? <img src={`/t/${it.id}`} alt="" loading="lazy" /> : kind(it)}</div>
}

type ShelfProps = {
  title: string
  items: Item[]
  current?: Item
  onSelect: (id: string) => void
  onRemove?: (id: string) => void
  empty: string
  delay: string
}

function Shelf({ title, items, current, onSelect, onRemove, empty, delay }: ShelfProps) {
  return (
    <section className="shelf rise" style={{ animationDelay: delay }}>
      <div className="lbl"><span>{title}</span><span className="m">{String(items.length).padStart(2, "0")}</span></div>
      {items.length === 0 && <p className="empty">{empty}</p>}
      {items.map((it, i) => (
        <div
          key={it.id}
          role="button"
          tabIndex={0}
          className={`r ${it.id === current?.id ? "sel" : ""}`}
          onClick={() => onSelect(it.id)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect(it.id))}
        >
          <span className="idx m">{String(i + 1).padStart(2, "0")}</span>
          <Thumb it={it} className="" />
          <div style={{ minWidth: 0 }}><div className="nm" title={it.name}>{it.name}</div><div className="sub m">{ago(it.time)}</div></div>
          <span className="sz m">{fmt(it.size)}</span>
          <span className="tg">{it.id === current?.id ? "Showing" : kind(it)}</span>
          {onRemove ? (
            <button type="button" className="del" aria-label={`Delete ${it.name}`} onClick={(e) => (e.stopPropagation(), onRemove(it.id))}><Trash2 size={16} /></button>
          ) : (
            <span />
          )}
        </div>
      ))}
    </section>
  )
}

export default function App() {
  const [base, setBase] = useState("")
  const [folder, setFolder] = useState<string | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState<{ name: string; p: number } | null>(null)
  const [error, setError] = useState("")
  const [over, setOver] = useState(false)
  const [copied, setCopied] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch("/api/info").then((r) => r.json()).then((d) => (setBase(d.base), setFolder(d.folder)))
    fetch("/api/files").then((r) => r.json()).then(setItems)
  }, [])

  const upload = async (files: FileList | File[]) => {
    setError("")
    for (const f of Array.from(files)) {
      try {
        const item = await send(f, (p) => setBusy({ name: f.name, p }))
        setItems((xs) => [item, ...xs])
        setSelected(item.id)
      } catch (e) {
        setError(`${f.name}: ${(e as Error).message}`)
      }
    }
    setBusy(null)
  }

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.clipboardData?.files.length) upload(e.clipboardData.files)
    }
    document.addEventListener("paste", onPaste)
    return () => document.removeEventListener("paste", onPaste)
  }, [])

  const remove = async (id: string) => {
    await fetch(`/api/files/${id}`, { method: "DELETE" })
    setItems((xs) => xs.filter((x) => x.id !== id))
  }

  const uploads = items.filter((x) => x.source === "upload")
  const inFolder = items.filter((x) => x.source === "folder")
  const current = items.find((x) => x.id === selected) ?? items[0]
  const url = current ? `${base}/f/${current.id}` : ""
  const copy = () => navigator.clipboard.writeText(url).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))

  return (
    <main
      className="beam"
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={(e) => (e.preventDefault(), setOver(false), upload(e.dataTransfer.files))}
    >
      <div className="top rise">
        <div className="brand"><i />Beam</div>
        {base && <div className="live m">{base.replace("http://", "")} · live</div>}
      </div>

      <div className={`stage ${current ? "" : "solo"}`}>
        <div>
          <div className="lbl rise" style={{ animationDelay: ".05s" }}>Local file transfer</div>
          <h1 className="rise" style={{ animationDelay: ".1s" }}>Desk to<br />pocket,<br /><span className="dim">one scan.</span></h1>
          <p className="lede rise" style={{ animationDelay: ".2s" }}>Drop a file, point your phone at the code, and it downloads over your Wi-Fi. It never touches the internet.</p>
          <button type="button" className={`drop rise ${over ? "over" : ""}`} style={{ animationDelay: ".3s" }} onClick={() => input.current?.click()} disabled={!!busy}>
            <div className="plus">+</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              {busy ? (
                <>
                  <b>Uploading {busy.name}</b>
                  <div className="progress"><div style={{ transform: `scaleX(${busy.p})` }} /></div>
                </>
              ) : (
                <>
                  <b>{over ? "Let go to upload" : "Drop, paste or browse"}</b>
                  <small>Images get a preview. Anything else just works.</small>
                </>
              )}
            </div>
            <kbd>⌘V</kbd>
          </button>
          <input ref={input} type="file" multiple hidden onChange={(e) => (e.target.files && upload(e.target.files), (e.target.value = ""))} />
          {error && <p className="error">{error}</p>}
        </div>

        {current && (
          <div className="scan rise" style={{ animationDelay: ".25s" }}>
            <div className="head"><span className="lbl">Scan to download</span><span className="lbl ready">● Ready</span></div>
            <div className="qrbox"><QRCodeSVG value={url} size={512} marginSize={0} fgColor="oklch(0.13 0.005 260)" bgColor="transparent" /></div>
            <div className="file">
              <Thumb it={current} className="" />
              <div><h2 title={current.name}>{current.name}</h2><p className="m">{fmt(current.size)} · {ago(current.time)}</p></div>
            </div>
            <div className="acts">
              <button type="button" className="btn" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
              {current.source === "upload" && <button type="button" className="btn ghost" onClick={() => remove(current.id)}>Delete</button>}
            </div>
          </div>
        )}
      </div>

      <Shelf title="Dropped" items={uploads} current={current} onSelect={setSelected} onRemove={remove} empty="Nothing dropped yet. Drop a file above." delay=".4s" />
      {folder && <Shelf title={`In ${folder}`} items={inFolder} current={current} onSelect={setSelected} empty="No files in this folder." delay=".5s" />}
    </main>
  )
}
