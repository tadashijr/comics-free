import { call, b64 } from './native'
import { db, save, flush, type Item } from './store'
import { makeBook } from 'foliate-js/view.js'
import { pdf } from './pdfkit'

const text = (v: any): string => !v ? '' : typeof v === 'string' ? v : Array.isArray(v) ? v.map(text).filter(Boolean).join(', ')
    : v.name ? text(v.name) : String(Object.values(v)[0] ?? '')
const clean = (n: string) => n.replace(/\.(cb[rz]|zip|rar|epub|mobi|azw3?|prc|pdf)$/i, '').replace(/_/g, ' ').trim()

const convertRar = async (id: string, progress: (t: string) => void) => {
    const [data, wasm] = await Promise.all(['/file/' + id, 'unrar.wasm'].map(async u => {
        const r = await fetch(u); if (!r.ok) throw new Error('Falha ao ler o arquivo.'); return r.arrayBuffer()
    }))
    const w = new Worker('rar.worker.js')
    call('zipBegin', id)
    try {
        await new Promise<void>((ok, no) => {
            w.onerror = e => no(new Error(e.message || 'Falha ao abrir o CBR.'))
            w.onmessage = ({ data: m }) => {
                try {
                    if (m.error) return no(new Error(m.error))
                    if (m.done) return ok()
                    call('zipEntry', m.name.replace(/\\/g, '/').replace(/^\/+|\.\.\//g, ''))
                    for (let i = 0; i < m.bytes.length; i += 3 << 18) call('zipData', b64(m.bytes.subarray(i, i + (3 << 18))))
                    progress(`página ${m.i} de ${m.n}`)
                    w.postMessage('ok')
                } catch (e) { no(e) }
            }
            w.postMessage({ data, wasm }, [data, wasm])
        })
        call('zipEnd')
    } catch (e) { call('zipAbort'); throw e } finally { w.terminate() }
}

const thumb = async (src: Blob): Promise<string | null> => {
    try {
        const bmp = await createImageBitmap(src)
        const W = 360, k = Math.min(1, W / bmp.width), c = document.createElement('canvas')
        // página dupla como capa: usa só a metade direita (a frente)
        const sx = bmp.width > bmp.height * 1.1 ? bmp.width / 2 : 0, sw = bmp.width - sx
        c.width = Math.round(sx ? W : bmp.width * k); c.height = Math.round(bmp.height * c.width / sw)
        const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
        g.drawImage(bmp, sx, 0, sw, bmp.height, 0, 0, c.width, c.height); bmp.close()
        return c.toDataURL('image/jpeg', .82).split(',')[1]
    } catch (e) { console.warn('capa', e); return null }
}

export const openBook = async (it: { id: string; name: string; kind?: string; title?: string }) => {
    if (it.kind === 'pdf') return (await pdf(it)).book(it.title ?? '')
    const r = await fetch('/file/' + it.id)
    if (!r.ok) throw new Error('Arquivo não encontrado.')
    return makeBook(new File([await r.blob()], 'livro'))
}

/** Transforma um arquivo recebido em item da biblioteca. */
export const ingest = async (p: { id: string; name: string; size?: number }, progress: (t: string) => void): Promise<Item | null> => {
    const known = db.items.find(i => i.id === p.id)
    if (known) return null
    try {
        let info = JSON.parse(call('info', p.id)), fmt = info.kind === 'cbz' ? 'CBZ' : ''
        if (info.kind === 'rar') { fmt = 'CBR'; await convertRar(p.id, progress); info = JSON.parse(call('info', p.id)) }
        if (info.error) throw new Error(info.error)
        const it: Item = { id: p.id, name: p.name, size: p.size, title: clean(p.name), author: '', kind: 'comic', fmt, added: Date.now(), opened: 0, progress: 0, pos: null, cover: false, set: {} }
        let img: Blob | null = null
        if (info.kind === 'cbz') {
            it.pages = info.pages
            if (info.comicInfo) {
                const x = new DOMParser().parseFromString(info.comicInfo, 'text/xml'), v = (t: string) => x.querySelector(t)?.textContent?.trim() ?? ''
                const s = v('Series')
                if (s) it.title = s + (v('Number') ? ' #' + v('Number') : '') + (v('Title') ? ': ' + v('Title') : '')
                else if (v('Title')) it.title = v('Title')
                if (s) { it.series = s; if (v('Number') && !isNaN(+v('Number'))) it.num = +v('Number') }
                it.author = v('Writer')
                if (v('Manga') === 'YesAndRightToLeft') it.set.rtl = true
            }
            img = await (await fetch(`/page/${p.id}/0`)).blob()
        } else if (info.kind === 'pdf') {
            it.kind = 'pdf'; it.fmt = 'PDF'
            const d = await pdf(p)
            try {
                it.pages = d.n; it.author = d.author
                const im = await d.image(0, 360)
                if (im && !im.dataset.bad) { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d')!.drawImage(im, 0, 0); img = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)) }
            } finally { d.close() }
        } else {
            it.kind = 'book'
            it.fmt = info.kind === 'epub' ? 'EPUB' : /\.azw3?$/i.test(p.name) ? 'AZW3' : 'MOBI'
            const book: any = await openBook(p)
            it.title = text(book.metadata?.title) || it.title
            it.author = text(book.metadata?.author)
            img = await Promise.resolve(book.getCover?.()).catch(() => null)
            book.destroy?.()
        }
        const c = img && await thumb(img)
        if (c) { call('cover', p.id, c); it.cover = true }
        db.items.push(it); save(); flush()
        return it
    } catch (e: any) {
        console.error(e); call('delete', p.id)
        throw new Error(e?.message ?? String(e))
    }
}
