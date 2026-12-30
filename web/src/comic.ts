import { $, esc, icon, sheet, closeSheet, seg, bindSeg, bars } from './ui'
import { db, save, type Item } from './store'
import { autoText } from './color'
import { panelsOf, type Box } from './panels'
import { planTag, track } from './plan'
import type { Pdf } from './pdfkit'
import type { Reader } from './main'

/** Com `doc`, as páginas vêm de um PDF; sem ele, das imagens do quadrinho. `swap` alterna para o modo texto. */
export const openComic = (it: Item, el: HTMLElement, exit: () => void, doc?: Pdf, swap?: () => void): Reader => {
    const n = doc?.n ?? it.pages!, url = (i: number) => `/page/${it.id}/${i}`, px = Math.min(innerWidth, innerHeight) * devicePixelRatio, big = Math.min(2600, px * 2), mid = Math.min(2200, px * 1.5), modeKey = doc ? 'pdfMode' : 'mode'
    let mode = it.set.mode ?? db.prefs[modeKey] ?? 'scroll', rtl = !!it.set.rtl
    let cur = Math.min(it.pos?.page ?? 0, n - 1), shown: number[] = [], token = 0
    let s = 1, tx = 0, ty = 0
    let boxes: Box[] = [], at = -1, free = false // quadro atual (-1 é a página inteira); free: o leitor deu zoom à mão
    const found = new Map<number, Box[]>()
    const cache = new Map<number, Promise<HTMLImageElement>>()
    let io: IntersectionObserver | null = null
    el.className = 'off'
    const paint = () => { const c = db.prefs.comicBg ?? '#000000'; el.style.cssText = `--rbg:${c};--rfg:${autoText(c)}`; bars(c, 'hide') }
    el.classList.remove('card'); paint(); el.classList.toggle('night', !!doc && !!db.prefs.pdfNight)
    el.innerHTML = `<div class="view"></div>
      <div class="chrome t"><button aria-label="Voltar" data-a="x">${icon('back')}</button><h1>${esc(it.title)}</h1>${doc ? `<button aria-label="Modo texto" data-a="text">${icon('text')}</button><button aria-label="Buscar no PDF" data-a="find">${icon('find')}</button><button aria-label="Sumário" data-a="toc">${icon('toc')}</button>` : ''}<button aria-label="Ajustes de leitura" data-a="set">${icon('gear')}</button></div>
      <div class="chrome b"><input type="range" min="1" max="${n}" aria-label="Página"><div class="pos"><span></span><span></span></div></div>`
    const view = $('.view', el), range = $('input', el), [pl, pr] = el.querySelectorAll('.pos span') as any

    const load = (i: number) => {
        let p = cache.get(i)
        if (!p) {
            p = doc ? doc.image(i, big) as Promise<HTMLImageElement> : new Promise(ok => {
                const im = new Image(); im.draggable = false; im.alt = `Página ${i + 1}`
                im.onload = () => (im.decode ? im.decode().catch(() => { }) : Promise.resolve()).then(() => ok(im))
                im.onerror = () => { im.dataset.bad = '1'; ok(im) }
                im.src = url(i)
            })
            cache.set(i, p)
            if (cache.size > 8) for (const k of cache.keys()) if (Math.abs(k - cur) > 3) { cache.delete(k); if (cache.size <= 8) break }
        }
        return p
    }
    const panels = async (i: number) => {
        let b = found.get(i)
        if (!b) { const im = await load(i); b = im.dataset.bad ? [] : panelsOf(im, rtl); found.set(i, b) }
        return b
    }
    const first = () => boxes.length && !db.prefs.whole ? 0 : -1
    /** Enquadra o quadro atual e escurece o resto da página. */
    const focus = (anim: boolean) => {
        const pg = $('.sheetpg', view), im = pg?.querySelector('img'); if (!im) return
        const W = pg.clientWidth, H = pg.clientHeight, k = Math.min(im.offsetWidth / im.naturalWidth, im.offsetHeight / im.naturalHeight)
        const iw = im.naturalWidth * k, ih = im.naturalHeight * k, ox = (W - iw) / 2, oy = (H - ih) / 2, b = boxes[at]
        pg.classList.toggle('anim', anim); free = false
        if (!b) { s = 1; tx = ty = 0; im.style.clipPath = 'inset(0)' } else {
            const m = .008, x0 = Math.max(0, b.x - m), y0 = Math.max(0, b.y - m), x1 = Math.min(1, b.x + b.w + m), y1 = Math.min(1, b.y + b.h + m)
            s = Math.min(W / ((x1 - x0) * iw), H / ((y1 - y0) * ih), 6)
            tx = W / 2 - (ox + (x0 + x1) / 2 * iw) * s; ty = H / 2 - (oy + (y0 + y1) / 2 * ih) * s
            const px = (im.offsetWidth - iw) / 2, py = (im.offsetHeight - ih) / 2
            im.style.clipPath = `inset(${py + y0 * ih}px ${px + (1 - x1) * iw}px ${py + (1 - y1) * ih}px ${px + x0 * iw}px)`
        }
        apply(); progress()
    }
    const wide = async (i: number) => { const m = await load(i); return m.naturalWidth > m.naturalHeight }
    const spread = async (i: number): Promise<number[]> =>
        mode !== 'double' || i === 0 || i + 1 >= n || await wide(i) || await wide(i + 1) ? [i] : [i, i + 1]

    const progress = () => {
        const last = mode === 'scroll' ? cur : shown[shown.length - 1] ?? cur
        doc?.focus(cur, mode === 'scroll' ? mid : big)
        it.pos = { page: cur }; it.progress = n < 2 ? 1 : last / (n - 1); track(it); save()
        range.value = String(cur + 1); range.dir = rtl && mode !== 'scroll' ? 'rtl' : 'ltr'
        pl.textContent = `Página ${cur + 1}${last > cur ? '–' + (last + 1) : ''} de ${n}` + (mode === 'panel' && at >= 0 ? `, quadro ${at + 1} de ${boxes.length}` : '')
        pr.textContent = Math.round(it.progress * 100) + '%' + planTag(it)
    }
    const apply = () => { const p = $('.sheetpg', view); if (p) p.style.transform = `translate(${tx}px,${ty}px) scale(${s})` }
    const clamp = () => {
        const w = view.firstChild.clientWidth, h = view.firstChild.clientHeight
        s = Math.max(1, Math.min(6, s))
        if (mode === 'panel') return apply()
        tx = Math.min(0, Math.max(w - w * s, tx)); ty = Math.min(0, Math.max(h - h * s, ty)); apply()
    }
    const zoomAt = (x: number, y: number, k: number) => { const o = s; s = Math.max(1, Math.min(6, k)); tx = x - (x - tx) * s / o; ty = y - (y - ty) * s / o; clamp() }

    const show = async (i: number, end = false) => {
        const t = ++token
        cur = Math.max(0, Math.min(n - 1, i)); doc?.focus(cur, big)
        const sp = await spread(cur), ims = await Promise.all(sp.map(load))
        const bx = mode === 'panel' ? await panels(cur) : []
        if (t !== token) return
        boxes = bx; at = end ? bx.length - 1 : first(); free = false
        shown = sp; s = 1; tx = ty = 0
        const pg = document.createElement('div'); pg.className = 'sheetpg' + (sp.length > 1 ? ' two' : '')
        ims.forEach((im, k) => {
            if (im.dataset.bad) { const d = document.createElement('p'); d.className = 'miss'; d.textContent = `Não foi possível abrir a página ${sp[k] + 1}.`; pg.append(d) } else pg.append(im)
        })
        if (rtl) pg.style.flexDirection = 'row-reverse'
        $('.stage', view).replaceChildren(pg)
        if (mode === 'panel') { focus(false); if (cur + 1 < n) setTimeout(() => { if (t === token) panels(cur + 1) }, 350) } else progress()
        for (const k of [sp[sp.length - 1] + 1, sp[sp.length - 1] + 2, cur - 1]) if (k >= 0 && k < n) load(k)
    }
    let busy = false
    const turn = async (d: number) => {
        if (mode === 'scroll') { $('.strip', view).scrollBy({ top: d * view.firstChild.clientHeight * .85, behavior: 'smooth' }); return }
        if (busy) return
        if (mode === 'panel') {
            const to = at + d
            if (to >= first() && to < boxes.length) { at = to; focus(true); return }
        }
        busy = true
        try {
            if (d > 0) {
                const to = cur + (await spread(cur)).length
                if (to >= n) { it.progress = 1; track(it); save(); chrome(true); return }
                await show(to)
            } else if (cur > 0) {
                const j = cur - 1
                await show(mode === 'double' && j >= 2 && !await wide(j) && !await wide(j - 1) ? j - 1 : j, true)
            }
        } finally { busy = false }
    }
    const chrome = (on?: boolean) => {
        const off = on === undefined ? !el.classList.contains('off') : !on
        el.classList.toggle('off', off); bars(db.prefs.comicBg ?? '#000000', 'hide')
    }
    const tap = (x: number, w: number) => {
        if (x < w * .3) turn(rtl ? 1 : -1); else if (x > w * .7) turn(rtl ? -1 : 1); else chrome()
    }

    const paged = () => {
        view.innerHTML = '<div class="stage"></div>'
        const st = $('.stage', view), pts = new Map<number, { x: number; y: number }>()
        let sx = 0, sy = 0, t0 = 0, moved = false, multi = false, dist = 0, lastTap = 0, wait: any
        st.onpointerdown = (e: PointerEvent) => {
            try { st.setPointerCapture(e.pointerId) } catch { }
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); $('.sheetpg', st)?.classList.remove('anim')
            if (pts.size === 1) { sx = e.clientX; sy = e.clientY; t0 = e.timeStamp; moved = multi = false } else { multi = true; dist = 0 }
        }
        st.onpointermove = (e: PointerEvent) => {
            const p = pts.get(e.pointerId); if (!p) return
            const dx = e.clientX - p.x, dy = e.clientY - p.y
            p.x = e.clientX; p.y = e.clientY
            if (Math.hypot(p.x - sx, p.y - sy) > 10) moved = true
            if (pts.size === 2) {
                const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y)
                if (dist) free = true, zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, s * d / dist)
                dist = d
            } else if (!fixed()) { tx += dx; ty += dy; clamp() }
        }
        const fixed = () => mode === 'panel' ? !free : s === 1 // sem zoom manual: arrastar vira a página
        const up = (e: PointerEvent) => {
            if (!pts.delete(e.pointerId) || pts.size) return
            if (multi || e.type === 'pointercancel') return
            const dx = e.clientX - sx, dy = e.clientY - sy
            if (moved) { if (fixed() && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) turn((dx < 0 ? 1 : -1) * (rtl ? -1 : 1)); return }
            if (e.timeStamp - t0 > 500) return
            const w = st.clientWidth, side = e.clientX < w * .3 || e.clientX > w * .7
            if (side && (fixed() || mode === 'panel')) return tap(e.clientX, w)
            if (mode === 'panel') return chrome()
            if (e.timeStamp - lastTap < 280) { clearTimeout(wait); lastTap = 0; zoomAt(e.clientX, e.clientY, s > 1 ? 1 : 2.5) }
            else { lastTap = e.timeStamp; wait = setTimeout(() => chrome(), 280) }
        }
        st.onpointerup = st.onpointercancel = up
        show(cur)
    }
    const resized = () => { if (mode === 'panel') focus(false) }
    addEventListener('resize', resized)
    const strip = () => {
        shown = []
        view.innerHTML = `<div class="strip"><div>${Array.from({ length: n }, (_, i) => `<div class="pg" data-i="${i}" data-n="${i + 1}" style="aspect-ratio:${doc?.ratio ?? 2 / 3}"></div>`).join('')}</div></div>`
        const st: HTMLElement = $('.strip', view), pgs = [...st.querySelectorAll<HTMLElement>('.pg')]
        let z = 1, lock = true
        // Fora da área visível, troca a imagem por um espaço do mesmo tamanho: memória constante em arquivos longos.
        io = new IntersectionObserver(es => es.forEach(e => {
            const p = e.target as HTMLElement
            if (e.isIntersecting) {
                if (p.firstChild) return
                p.dataset.on = '1'
                const fit = (im: HTMLImageElement) => {
                    const h0 = p.offsetHeight, above = p.offsetTop + h0 <= st.scrollTop
                    p.style.aspectRatio = `${im.naturalWidth}/${im.naturalHeight}`
                    if (lock) pgs[cur].scrollIntoView(); else if (above) st.scrollTop += p.offsetHeight - h0
                }
                const bad = () => { p.innerHTML = `<p class="miss">Não foi possível abrir a página ${+p.dataset.i! + 1}.</p>` }
                if (doc) return void doc.image(+p.dataset.i!, mid, () => !!p.dataset.on && p.isConnected, c => { if (p.dataset.on && !p.firstChild) { p.append(c); fit({ naturalWidth: c.width, naturalHeight: c.height } as any) } })
                    .then(im => { if (!im || !p.dataset.on || p.querySelector('img')) return; if (im.dataset.bad) return bad(); p.replaceChildren(im); fit(im) })
                const im = new Image(); im.alt = `Página ${+p.dataset.i! + 1}`; im.src = url(+p.dataset.i!)
                im.onload = () => fit(im); im.onerror = bad
                p.append(im)
            } else { delete p.dataset.on; p.replaceChildren() }
        }), { root: st, rootMargin: '150% 0px' })
        st.style.overflowAnchor = 'none'
        pgs[cur].scrollIntoView()
        pgs.forEach(p => io!.observe(p))
        const free = () => lock = false
        st.addEventListener('pointerdown', free); st.addEventListener('wheel', free); setTimeout(free, 2500)
        st.onscroll = () => {
            if (lock) return
            const y = st.scrollTop + st.clientHeight * .4
            let a = 0, b = n - 1
            while (a < b) { const m = (a + b + 1) >> 1; if (pgs[m].offsetTop <= y) a = m; else b = m - 1 }
            if (st.scrollTop + st.clientHeight >= st.scrollHeight - 4) a = n - 1
            if (a !== cur) { cur = a; progress() }
        }
        let last = 0, wait: any
        st.onclick = e => {
            if (e.timeStamp - last < 280) {
                clearTimeout(wait); last = 0
                const fy = (st.scrollTop + e.clientY) / st.scrollHeight, fx = (st.scrollLeft + e.clientX) / st.scrollWidth
                z = z === 1 ? 2 : 1; st.classList.toggle('z', z > 1); (st.firstChild as HTMLElement).style.width = z * 100 + '%'
                st.scrollTop = fy * st.scrollHeight - e.clientY; st.scrollLeft = fx * st.scrollWidth - e.clientX
            } else { last = e.timeStamp; wait = setTimeout(() => chrome(), 280) }
        }
        progress()
    }
    const layout = () => { view.classList.toggle('full', mode === 'scroll'); token++; io?.disconnect(); io = null; mode === 'scroll' ? strip() : paged() }
    const jump = (i: number) => {
        if (mode !== 'scroll') return show(i)
        cur = i; $('.strip', view).querySelectorAll('.pg')[i].scrollIntoView(); progress()
    }
    const settings = () => {
        const b = sheet('Ajustes de leitura', seg('Páginas', 'mode', mode, [['single', 'Única'], ['double', 'Dupla'], ['scroll', 'Contínua'], ['panel', 'Quadros']])
            + (mode === 'panel' ? seg('Ao virar a página', 'whole', db.prefs.whole, [['true', 'Mostrar inteira'], ['false', 'Ir ao quadro 1']]) + '<p class="hint">Os quadros são reconhecidos automaticamente. Quando não há certeza, a página aparece inteira.</p>' : '')
            + seg('Fundo', 'bg', db.prefs.comicBg ?? '#000000', [['#000000', 'Preto'], ['#2a2f34', 'Grafite'], ['#f4e9d3', 'Sépia'], ['#ffffff', 'Branco']])
            + (doc ? seg('Cores da página', 'night', !!db.prefs.pdfNight, [['false', 'Originais'], ['true', 'Invertidas']]) + '<p class="hint">Para mudar a letra, o tamanho e as cores do texto, use o modo texto, no ícone de linhas no topo.</p>' : seg('Sentido da leitura', 'rtl', rtl, [['false', 'Ocidental'], ['true', 'Mangá']])))
        bindSeg(b, (k, v) => {
            if (k === 'bg') { db.prefs.comicBg = v; save(); paint(); return }
            if (k === 'night') { db.prefs.pdfNight = v === 'true'; el.classList.toggle('night', db.prefs.pdfNight); save(); return }
            if (k === 'mode') { const was = mode; mode = it.set.mode = db.prefs[modeKey] = v; if (was !== v && (v === 'panel' || was === 'panel')) setTimeout(settings) }
            else if (k === 'whole') db.prefs.whole = v === 'true'
            else { rtl = it.set.rtl = v === 'true'; found.clear() }
            save(); layout()
        })
    }
    const toc = async () => {
        const l = await doc!.toc(), now = l.reduce((a, o, i) => o.page <= cur ? i : a, -1)
        const b = sheet('Sumário', l.length ? `<div class="list">${l.map((o, i) => `<button class="li${i === now ? ' on' : ''}" data-i="${i}" style="padding-left:${o.d * 18}px">${esc(o.label)}<small> ${o.page + 1}</small></button>`).join('')}</div>` : '<p>Este PDF não tem sumário.</p>')
        b.querySelector('.on')?.scrollIntoView({ block: 'center' })
        b.querySelectorAll<HTMLElement>('.li').forEach(x => x.onclick = () => { closeSheet(); chrome(false); jump(l[+x.dataset.i!].page) })
    }
    const find = () => {
        let run = 0
        const b = sheet('Buscar no PDF', `<form><input class="field" type="search" enterkeyhint="search" aria-label="Texto a buscar"></form><div class="list"></div>`, () => { run++ })
        const inp = $('input', b), out = $('.list', b); inp.focus()
        $('form', b).onsubmit = async (e: Event) => {
            e.preventDefault(); inp.blur(); const q = inp.value.trim(), r = ++run; if (!q) return
            out.innerHTML = '<p class="opt">Buscando…</p>'; let k = 0
            for await (const x of doc!.search(q, () => r === run)) {
                if (r !== run) return
                if (!k++) out.innerHTML = ''
                const t = document.createElement('button'); t.className = 'li'; t.innerHTML = `<small>Página ${x.page + 1}</small><br>${esc(x.pre)}<b class="on">${esc(x.hit)}</b>${esc(x.post)}`
                t.onclick = () => { closeSheet(); chrome(false); jump(x.page) }; out.append(t)
                if (k >= 200) break
            }
            if (r === run && !k) out.innerHTML = `<p class="opt">Nada encontrado para “${esc(q)}”. PDFs digitalizados não têm texto para buscar.</p>`
        }
    }
    range.oninput = () => pl.textContent = `Página ${range.value} de ${n}`
    range.onchange = () => jump(+range.value - 1)
    el.querySelectorAll<HTMLElement>('[data-a]').forEach(b => b.onclick = () => ({ x: exit, set: settings, toc, find, text: () => swap?.() } as any)[b.dataset.a!]())
    layout(); chrome(true); setTimeout(() => { if (el.isConnected && !el.hidden && !document.querySelector('#sheet:not([hidden])')) chrome(false) }, 1800)
    return { turn, key: k => k === 'ArrowRight' ? turn(rtl ? -1 : 1) : turn(rtl ? 1 : -1), close: () => { removeEventListener('resize', resized); token++; io?.disconnect(); cache.clear(); doc?.close(); el.classList.remove('night'); el.innerHTML = '' } }
}
