// Pacote separado (pdf.js), carregado só quando um PDF é aberto.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'

const PER = 10 // páginas por seção no modo texto
const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Busca só os trechos do arquivo que o pdf.js pede. */
class Range extends (pdfjs as any).PDFDataRangeTransport {
    constructor(private id: string, size: number) { super(size, null) }
    requestDataRange(a: number, b: number) {
        fetch(`/range/${this.id}/${a}/${b}`).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer() })
            .then(d => (this as any).onDataRange(a, new Uint8Array(d))).catch(e => { console.error('pdf', e); (this as any).onDataRange(a, null) })
    }
}
interface Line { x: number; y: number; r: number; h: number; t: string; page: number }

export const openPdf = async (id: string, size: number) => {
    const worker = new Worker('pdf.worker.js'), base = location.origin + '/pdf/'
    const pw = new (pdfjs as any).PDFWorker({ port: worker })
    let doc: any
    try {
        doc = await (pdfjs as any).getDocument({ range: new Range(id, size), worker: pw, disableAutoFetch: true, disableStream: true, rangeChunkSize: 1 << 18, cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'fonts/', wasmUrl: base + 'wasm/', enableXfa: false, isEvalSupported: false }).promise
    } catch (e: any) {
        worker.terminate(); console.error(e)
        throw new Error(e?.name === 'PasswordException' ? 'PDF protegido por senha.' : e?.name === 'InvalidPDFException' ? 'PDF corrompido ou incompleto.' : 'Não foi possível abrir o PDF.')
    }
    const n: number = doc.numPages
    const page1 = (await doc.getPage(1)).getViewport({ scale: 1 })

    // Uma página desenhada por vez, sempre a mais próxima do ponto de leitura. As prontas ficam guardadas, já comprimidas.
    let near = 0
    const dist = (i: number) => i >= near ? i - near : near - i + .5
    const queue: { i: number; run: () => Promise<void> }[] = []; let busy = false, closed = false
    const pump = async () => {
        if (busy) return; busy = true; await null // espera a fila deste instante se completar antes de escolher
        while (queue.length && !closed) { let k = 0; queue.forEach((q, j) => { if (dist(q.i) < dist(queue[k].i)) k = j }); await queue.splice(k, 1)[0].run() }
        busy = false
    }
    const done = new Map<string, Blob>(); let bytes = 0
    const keep = (k: string, b: Blob) => {
        if (done.has(k)) return
        done.set(k, b); bytes += b.size
        while (bytes > 120e6 && done.size > 1) { const far = [...done.keys()].reduce((x, y) => dist(parseInt(y)) > dist(parseInt(x)) ? y : x); if (far === k) break; bytes -= done.get(far)!.size; done.delete(far) }
    }
    const making = new Map<string, Promise<Blob | null>>()
    /** Página já comprimida. `early` recebe o desenho pronto, antes da compressão. Nulo quando deixou de ser necessária. */
    const make = (i: number, width: number, wanted: () => boolean, early?: (c: HTMLCanvasElement) => void): Promise<Blob | null> => {
        const k = `${i}:${Math.round(width)}`, hit = done.get(k); if (hit) return Promise.resolve(hit)
        const old = making.get(k); if (old) return old.then(b => b ?? (wanted() ? make(i, width, wanted, early) : null))
        const pr = new Promise<Blob | null>((ok, no) => {
            queue.push({ i, run: async () => {
                if (!wanted()) return ok(null)
                try {
                    const p = await doc.getPage(i + 1), v = p.getViewport({ scale: 1 })
                    const scale = Math.min(width / v.width, Math.sqrt(9e6 / (v.width * v.height))), vp = p.getViewport({ scale })
                    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height)
                    await p.render({ canvas: c, canvasContext: c.getContext('2d', { alpha: false }), viewport: vp, background: '#ffffff' }).promise
                    p.cleanup(); early?.(c)
                    const saved = new Promise<Blob>((y, n) => c.toBlob(x => x ? y(x) : n(new Error('imagem')), 'image/jpeg', .92))
                    saved.then(b => { keep(k, b); ok(b) }, no)
                    await saved.catch(() => { })
                } catch (e) { no(e) }
            } }); pump()
        })
        making.set(k, pr); const end = () => { making.delete(k) }; pr.then(end, end)
        return pr
    }
    /** Página como imagem, com até `width` pixels de largura. */
    const image = async (i: number, width: number, wanted: () => boolean = () => true, early?: (c: HTMLCanvasElement) => void): Promise<HTMLImageElement | null> => {
        const im = new Image(); im.draggable = false; im.alt = `Página ${i + 1}`
        try {
            const b = await make(i, width, wanted, early); if (!b) return null
            const u = URL.createObjectURL(b)
            await new Promise<void>((y, no) => { im.onload = () => y(); im.onerror = () => no(new Error('imagem')); im.src = u })
            await im.decode?.().catch(() => { }); URL.revokeObjectURL(u)
        } catch (e) { console.warn('página', i + 1, e); im.dataset.bad = '1' }
        return im
    }
    /** Informa a página em leitura e adianta as vizinhas. */
    const focus = (i: number, width: number) => {
        near = i
        for (const k of [1, 2, 3, 4, 5, 6, -1, -2]) if (i + k >= 0 && i + k < n) make(i + k, width, () => dist(i + k) <= 7).catch(() => { })
    }

    /** Linhas de texto da página, na ordem do arquivo. */
    const lines = async (i: number): Promise<Line[]> => {
        const p = await doc.getPage(i + 1), tc = await p.getTextContent(), H = p.getViewport({ scale: 1 }).height, out: Line[] = []
        let l: Line | null = null
        for (const it of tc.items as any[]) {
            if (it.str === undefined) continue
            const [a, b, , , x, y] = it.transform, h = it.height || Math.hypot(a, b)
            if (Math.abs(b) > Math.abs(a)) continue // texto na vertical, em geral marca lateral
            if (l && (Math.abs(l.y - y) > Math.max(l.h, h) * .55 || x < l.x - h)) l = null
            if (it.str) {
                if (!l) out.push(l = { x, y, r: x, h, t: '', page: i })
                if (x - l.r > h * .22 && l.t && !/\s$/.test(l.t) && !/^\s/.test(it.str)) l.t += ' '
                if (/\S/.test(it.str)) { l.h = Math.max(l.t.trim() ? l.h : 0, h); l.r = Math.max(l.r, x + it.width) }
                l.t += it.str
            }
            if (it.hasEOL) l = null
        }
        const r = out.map(o => ({ ...o, t: o.t.replace(/\s+/g, ' ').trim() })).filter(o => o.t)
        return r.map(o => Object.assign(o, { edge: o.y > H * .92 || o.y < H * .08 }))
    }
    const END = /[.!?…:;”"»)\]]$/
    const median = (a: number[]) => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0
    const mode = (a: number[]) => { const m = new Map<number, number>(); let b = 0, k = 0; for (const v of a) { const q = Math.round(v / 3), c = (m.get(q) ?? 0) + 1; m.set(q, c); if (c > k) { k = c; b = v } } return b }
    /** Junta linhas em parágrafos e descarta cabeçalhos, rodapés e números de página repetidos. */
    const html = async (s: number) => {
        const from = s * PER, to = Math.min(n, from + PER), pages: Line[][] = []
        for (let i = from; i < to; i++) pages.push(await lines(i).catch(() => []))
        const key = (l: Line) => fold(l.t).replace(/[\d\sivxlc.|–—-]+/g, ''), seen = new Map<string, number>()
        for (const p of pages) for (const k of new Set(p.filter((l: any) => l.edge).map(key))) seen.set(k, (seen.get(k) ?? 0) + 1)
        const all = pages.flat(), body = mode(all.flatMap(l => Array(Math.ceil(l.t.length / 20)).fill(l.h * 3))) / 3 || 10
        // textos com recuo na primeira linha: sem recuo no topo da página, o parágrafo continua da anterior
        const recuo = pages.filter(p => { const x = mode(p.map(l => l.x)); return p.some(l => l.x > x + l.h * .8 && l.x < x + l.h * 4) }).length > pages.length / 2
        const blocks: { tag: string; t: string }[] = []; let prev: Line | null = null
        pages.forEach((p, k) => {
            const keep = p.filter((l: any) => !(l.edge && (/^[\s\d.|–—-]*$|^p[áa]g(ina|e)?\.?\s*\d+/i.test(l.t) || (seen.get(key(l))! >= 3 && pages.length >= 3))))
            const left = mode(keep.map(l => l.x)), right = Math.max(0, ...keep.map(l => l.r)), gaps = keep.slice(1).map((l, j) => keep[j].y - l.y).filter(g => g > 0 && g < body * 4), sp = median(gaps) || body * 1.3
            let mark = `<span id="p${from + k + 1}"></span>`
            for (const l of keep) {
                const head = l.h > body * 1.18 && l.t.length < 160, last = blocks[blocks.length - 1]
                let cut = true
                if (prev && last) {
                    const size = Math.abs(l.h - prev.h) > body * .16, end = END.test(prev.t), indent = l.x > left + l.h * .8 && l.x < left + l.h * 6 && l.x > prev.x + l.h * .5
                    if (prev.page !== l.page) cut = size || head !== (last.tag === 'h2') || (end && !/^\p{Ll}/u.test(l.t) && (!recuo || l.x > left + l.h * .8 || prev.r < right - (right - left) * .14))
                    else {
                        const dy = prev.y - l.y
                        cut = size || (dy > sp * 1.45) || (dy < 0 && end) || (indent && (end || prev.x <= left + 2)) || (end && prev.r < right - (right - left) * .14 && dy > 0 && l.x <= left + l.h * 3)
                            || /^([•▪◦·*]|\d{1,2}[.)]|[a-z]\))\s/.test(l.t) || (/^[–—-]\s/.test(l.t) && end && (!recuo || l.x > left + l.h * .8))
                    }
                }
                if (cut || !last) blocks.push({ tag: head ? 'h2' : 'p', t: mark + esc(l.t) })
                else if (/\p{L}[-\u00ad\u2010]$/u.test(prev!.t) && /^\p{Ll}/u.test(l.t)) last.t = last.t.replace(/[-\u00ad\u2010]$/, '') + mark + esc(l.t)
                else last.t += ' ' + mark + esc(l.t)
                mark = ''; prev = l
            }
            if (mark) blocks.push({ tag: 'p', t: `${mark}<i>[Página ${from + k + 1}: sem texto]</i>` })
        })
        return `<!doctype html><html lang="${esc(lang ?? 'pt-BR')}"><head><meta charset="utf-8"><title>Texto</title></head><body>${blocks.map(b => `<${b.tag}>${b.t}</${b.tag}>`).join('\n')}</body></html>`
    }
    const meta = await doc.getMetadata().catch(() => null), lang: string | undefined = meta?.info?.Language || undefined

    let outline: Promise<{ label: string; page: number; d: number }[]> | null = null
    /** Sumário do PDF em lista plana, com a página de cada item. */
    const toc = () => outline ??= (async () => {
        const out: { label: string; page: number; d: number }[] = []
        const walk = async (l: any[], d: number) => {
            for (const o of l ?? []) {
                if (out.length > 800) return
                try {
                    const dest = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest, r = dest?.[0]
                    if (r != null) out.push({ label: String(o.title ?? '').trim() || 'Sem título', page: typeof r === 'number' ? r : await doc.getPageIndex(r), d })
                } catch { /* destino inválido */ }
                await walk(o.items, d + 1)
            }
        }
        await walk(await doc.getOutline().catch(() => []), 0); return out
    })()
    const text = async (i: number) => (await lines(i)).map(l => l.t).join(' ')
    /** Falso quando o PDF é só imagem (digitalizado). */
    const hasText = async () => { let c = 0; const k = Math.min(n, 10); for (let j = 0; j < k; j++) { c += (await text(Math.floor(j * n / k)).catch(() => '')).replace(/[^\p{L}]/gu, '').length; if (c > 150) return true } return n < 3 && c > 40 }
    async function* search(q: string, alive: () => boolean) {
        const f = fold(q)
        for (let i = 0; i < n && alive(); i++) {
            const t = await text(i).catch(() => ''), g = fold(t); if (g.length !== t.length) { if (g.includes(f)) yield { page: i, pre: '', hit: q, post: '' }; continue }
            for (let k = g.indexOf(f); k >= 0; k = g.indexOf(f, k + f.length)) yield { page: i, pre: (k > 40 ? '…' : '') + t.slice(Math.max(0, k - 40), k), hit: t.slice(k, k + f.length), post: t.slice(k + f.length, k + f.length + 60) }
        }
    }
    const close = () => { closed = true; queue.length = 0; done.clear(); doc.destroy?.(); setTimeout(() => worker.terminate(), 300) }

    /** Livro no formato que o leitor de EPUB entende, com o texto extraído. */
    const book = async (title: string) => {
        const cache = new Map<number, Promise<string>>(), get = (s: number) => { let p = cache.get(s); if (!p) { if (cache.size > 12) cache.delete(cache.keys().next().value!); cache.set(s, p = html(s)) } return p }
        const urls = new Map<number, string>(), count = Math.ceil(n / PER), t = await toc(), tree: any[] = [], stack: any[] = []
        t.forEach((o, i) => { const x: any = { id: i, label: o.label, href: '#p' + (o.page + 1), subitems: null }; stack.length = o.d; const up = stack[o.d - 1]; up ? (up.subitems ??= []).push(x) : tree.push(x); stack[o.d] = x })
        const at = (h: string) => { const p = Math.max(1, Math.min(n, +h.replace(/^.*#p/, '') || 1)); return { index: Math.floor((p - 1) / PER), id: 'p' + p } }
        return {
            metadata: { title, language: lang }, toc: tree, rendition: { layout: 'reflowable' }, dir: 'ltr',
            sections: Array.from({ length: count }, (_, s) => ({
                id: 's' + s, linear: 'yes', size: Math.min(PER, n - s * PER) * 1800,
                load: async () => { let u = urls.get(s); if (!u) urls.set(s, u = URL.createObjectURL(new Blob([await get(s)], { type: 'text/html' }))); return u },
                unload: () => { const u = urls.get(s); if (u) URL.revokeObjectURL(u); urls.delete(s) },
                createDocument: async () => new DOMParser().parseFromString(await get(s), 'text/html'),
            })),
            resolveHref: (h: string) => { const { index, id } = at(h); return { index, anchor: (d: Document) => d.getElementById(id) } },
            splitTOCHref: (h: string) => { const { index, id } = at(h); return ['s' + index, id] },
            getTOCFragment: (d: Document, id: string) => d.getElementById(id), isExternal: (h: string) => /^\w+:/i.test(h), destroy: close,
        }
    }
    return { n, ratio: page1.width / page1.height, author: String(meta?.info?.Author ?? '').trim(), image, focus, toc, search, hasText, book, close }
}
;(window as any).openPdf = openPdf
