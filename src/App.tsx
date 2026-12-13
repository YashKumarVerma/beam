import { useEffect, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { Check, Copy, FileIcon, QrCode, Smartphone, Trash2, UploadCloud, Wifi } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

type Item = { id: string; name: string; size: number; image: boolean; time: string }

const fmt = (b: number) => (b < 1 << 20 ? `${(b / 1024).toFixed(1)} KB` : `${(b / (1 << 20)).toFixed(1)} MB`)
const ago = (t: string) => {
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000)
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`
}

function Thumb({ it, className }: { it: Item; className: string }) {
  return it.image ? (
    <img src={`/t/${it.id}`} alt="" loading="lazy" className={`${className} object-cover`} />
  ) : (
    <div className={`${className} grid place-items-center bg-white/5`}>
      <FileIcon className="size-1/3 text-zinc-500" />
    </div>
  )
}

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

function CopyButton({ url, size = "sm" }: { url: string; size?: "sm" | "default" }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      variant="secondary"
      size={size}
      onClick={() => navigator.clipboard.writeText(url).then(() => (setDone(true), setTimeout(() => setDone(false), 1500)))}
    >
      {done ? <Check /> : <Copy />} {done ? "Copied" : "Copy link"}
    </Button>
  )
}

function QR({ url, size }: { url: string; size: number }) {
  return (
    <div className="rounded-2xl bg-white p-3 shadow-[0_0_60px_-10px] shadow-violet-500/40">
      <QRCodeSVG value={url} size={size} marginSize={0} />
    </div>
  )
}

export default function App() {
  const [base, setBase] = useState("")
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState<{ name: string; p: number } | null>(null)
  const [error, setError] = useState("")
  const [drag, setDrag] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.documentElement.classList.add("dark")
    fetch("/api/info").then((r) => r.json()).then((d) => setBase(d.base))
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

  const latest = items.find((x) => x.id === selected) ?? items[0]
  const host = base.replace("http://", "")

  return (
    <main
      className="relative min-h-svh overflow-hidden bg-zinc-950 text-zinc-100 antialiased"
      onDragOver={(e) => (e.preventDefault(), setDrag(true))}
      onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
      onDrop={(e) => (e.preventDefault(), setDrag(false), upload(e.dataTransfer.files))}
    >
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#ffffff08_1px,transparent_1px),linear-gradient(to_bottom,#ffffff08_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" />
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[480px] w-[900px] -translate-x-1/2 rounded-full bg-gradient-to-r from-violet-600/30 via-fuchsia-500/20 to-cyan-500/30 blur-3xl" />

      <div className="relative mx-auto max-w-5xl px-4 py-8 sm:px-8 sm:py-12">
        <nav className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold tracking-tight">
            <div className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-violet-500 to-cyan-400 text-zinc-950">
              <Smartphone className="size-4" />
            </div>
            Beam
          </div>
          {host && (
            <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-zinc-400 backdrop-blur">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
              </span>
              <Wifi className="size-3" /> {host}
            </div>
          )}
        </nav>

        <section className="mt-14 text-center">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">
            Laptop to phone,{" "}
            <span className="bg-gradient-to-r from-violet-400 via-fuchsia-400 to-cyan-300 bg-clip-text text-transparent">one scan.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-md text-zinc-400">Drop a file here. Point your phone camera at the QR. It downloads over your Wi-Fi, nothing leaves the room.</p>
        </section>

        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={!!busy}
          className={`group relative mx-auto mt-10 block w-full max-w-2xl rounded-3xl border-2 border-dashed p-10 text-center transition-all duration-300 ${
            drag ? "scale-[1.02] border-violet-400 bg-violet-500/10 shadow-[0_0_80px_-20px] shadow-violet-500" : "border-white/15 bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.05]"
          }`}
        >
          <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-violet-500/20 to-cyan-400/20 ring-1 ring-white/10 transition-transform group-hover:-translate-y-1">
            <UploadCloud className="size-7 text-violet-300" />
          </div>
          {busy ? (
            <div className="mx-auto mt-5 max-w-sm">
              <p className="truncate text-sm text-zinc-300">Uploading {busy.name}</p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-[width]" style={{ width: `${busy.p * 100}%` }} />
              </div>
              <p className="mt-2 text-xs text-zinc-500">{Math.round(busy.p * 100)}%</p>
            </div>
          ) : (
            <>
              <p className="mt-5 font-medium">{drag ? "Let go to upload" : "Drop files, or click to browse"}</p>
              <p className="mt-1 text-sm text-zinc-500">
                or paste with <kbd className="rounded-md border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-xs text-zinc-300">⌘V</kbd>
              </p>
            </>
          )}
          {error && <p className="mt-4 text-sm text-red-400">{error}</p>}
        </button>
        <input ref={input} type="file" multiple hidden onChange={(e) => (e.target.files && upload(e.target.files), (e.target.value = ""))} />

        {latest && (
          <Card className="mx-auto mt-10 max-w-2xl gap-0 border-white/10 bg-white/[0.04] p-0 text-zinc-100 backdrop-blur-xl">
            <div className="flex flex-col items-center gap-8 p-8 sm:flex-row">
              <QR url={`${base}/f/${latest.id}`} size={200} />
              <div className="min-w-0 flex-1 text-center sm:text-left">
                {latest.image && <Thumb it={latest} className="mb-4 h-36 w-full rounded-xl ring-1 ring-white/10" />}
                <span className="rounded-full bg-emerald-400/10 px-2.5 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-400/20">Ready to scan</span>
                <h2 className="mt-4 truncate text-xl font-semibold" title={latest.name}>{latest.name}</h2>
                <p className="mt-1 text-sm text-zinc-400">{fmt(latest.size)} · {ago(latest.time)}</p>
                <p className="mt-4 break-all rounded-lg bg-black/30 px-3 py-2 font-mono text-xs text-zinc-400">{base}/f/{latest.id}</p>
                <div className="mt-4 flex justify-center gap-2 sm:justify-start">
                  <CopyButton url={`${base}/f/${latest.id}`} />
                  <Button variant="ghost" size="sm" className="text-zinc-400 hover:text-red-400" onClick={() => remove(latest.id)}>
                    <Trash2 /> Delete
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        )}

        {items.length > 0 && (
          <section className="mx-auto mt-10 max-w-2xl">
            <h3 className="mb-3 flex items-center justify-between text-sm font-medium text-zinc-400">
              Available to download <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs text-zinc-500">{items.length}</span>
            </h3>
            <ul className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
              {items.map((it) => (
                <li
                  key={it.id}
                  onClick={() => setSelected(it.id)}
                  className={`flex cursor-pointer items-center gap-4 px-4 py-3 transition-colors hover:bg-white/[0.04] ${it.id === latest?.id ? "bg-violet-500/10" : ""}`}
                >
                  <Thumb it={it} className="size-12 shrink-0 rounded-lg ring-1 ring-white/10" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={it.name}>{it.name}</p>
                    <p className="text-xs text-zinc-500">{fmt(it.size)} · {ago(it.time)}</p>
                  </div>
                  {it.id === latest?.id ? (
                    <span className="flex items-center gap-1 text-xs text-violet-300"><QrCode className="size-3.5" /> Showing</span>
                  ) : (
                    <Button variant="ghost" size="icon-sm" className="text-zinc-400" aria-label="Show QR"><QrCode /></Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-zinc-500 hover:text-red-400"
                    aria-label="Delete"
                    onClick={(e) => (e.stopPropagation(), remove(it.id))}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!latest && (
          <ol className="mx-auto mt-12 grid max-w-2xl gap-3 text-sm sm:grid-cols-3">
            {["Drop or paste a file", "Scan the QR with your phone", "File downloads instantly"].map((s, i) => (
              <li key={s} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-zinc-400">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-semibold text-zinc-200">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        )}
      </div>
    </main>
  )
}
