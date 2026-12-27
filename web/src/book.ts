import 'foliate-js/view.js'
import { Overlayer } from 'foliate-js/overlayer.js'
import * as CFI from 'foliate-js/epubcfi.js'
import { call } from './native'
import { $, esc, icon, sheet, closeSheet, seg, bindSeg, bars, toast } from './ui'
import { db, save, notesOf, saveNotes, type Item, type Note } from './store'
import { openBook } from './importer'
import { define } from './dict'
import { translate } from './translate'
import { openSpeech } from './speech'
import { bookCss, colors, formatSheet } from './format'
import { autoText } from './color'
import { planTag, track } from './plan'
import type { Reader } from './main'

export const COLORS: [string, string][] = [['#ffd400', 'Amarelo'], ['#35b8e8', 'Ciano'], ['#ff6fae', 'Magenta'], ['#7bcf5c', 'Verde']]
const dots = (cur: string) => `<div class="colors">${COLORS.map(([c, n]) => `<button class="dot" style="--hl:${c}" data-c="${c}" aria-label="${n}" aria-pressed="${c === cur}"></button>`).join('')}</div>`

export const toMarkdown = (it: Item, notes: Note[]) => {
    const e = (s: string) => s.replace(/([\\`*_[\]<>#])/g, '\\$1')
    let ch: string | null = null, o = `# ${e(it.title)}\n\n${it.author ? `*${e(it.author)}*\n\n` : ''}`
    for (const n of notes) {
        if (n.chapter !== ch) { ch = n.chapter; o += `## ${e(ch || 'Sem capítulo')}\n\n` }
        o += n.text.trim().split(/\n+/).map(l => '> ' + e(l.trim())).join('\n>\n') + '\n\n'
        if (n.note) o += `**Nota:** ${e(n.note)}\n\n`
        o += `*${COLORS.find(c => c[0] === n.color)?.[1] ?? ''}, ${Math.round(n.pct * 100)}%, ${new Date(n.at).toLocaleDateString('pt-BR')}*\n\n`
    }
    return o
}

export const openBookReader = (it: Item, el: HTMLElement, exit: () => void, swap?: () => void): Reader => {
    const P = db.prefs
    let notes = notesOf(it.id), view: any, dead = false, loc: any = {}, sel: { range: Range; index: number; text: string } | null = null, hit = false
    let voice: ReturnType<typeof openSpeech> | null = null
    const bookLang = () => { const m = view?.book?.metadata?.language, l = String(it.set.lang ?? (Array.isArray(m) ? m[0] : m) ?? 'pt').replace('_', '-'); return /^(pt|por)$/i.test(l) || !/^[a-z]{2,3}(-|$)/i.test(l) || /^und/i.test(l) ? 'pt-BR' : l }
    el.className = 'off'
    el.innerHTML = `<div class="book"></div><div class="spin"><p>Abrindo ${esc(it.title)}…</p></div>
      <div class="chrome t"><button aria-label="Voltar" data-a="x">${icon('back')}</button><h1>${esc(it.title)}</h1>
        ${swap ? `<button aria-label="Ver páginas do PDF" data-a="pages">${icon('page')}</button>` : ''}<button aria-label="Ouvir" data-a="hear">${icon('voice')}</button><button aria-label="Buscar no livro" data-a="find">${icon('find')}</button><button aria-label="Sumário" data-a="toc">${icon('toc')}</button>
        <button aria-label="Destaques e notas" data-a="notes">${icon('note')}</button><button aria-label="Formatação" data-a="set">${icon('type')}</button></div>
      <div class="chrome b"><input type="range" min="0" max="1000" aria-label="Posição no livro"><div class="pos"><span></span><span></span></div></div>
      <div class="sel" hidden><div class="r">${dots('')}<button data-s="note">Nota</button></div><div class="r"><button data-s="def">Dicionário</button><button data-s="tr">Traduzir</button><button data-s="hear">Ouvir</button><button data-s="copy">Copiar</button><button data-s="x" aria-label="Cancelar">${icon('x')}</button></div></div>`
    const range = $('input', el), [pl, pr] = el.querySelectorAll('.pos span') as any, bar = $('.sel', el)

    const style = () => {
        const c = colors()
        el.style.cssText = `--rbg:${c.around};--rfg:${autoText(c.around)};--page:${c.page}`
        el.classList.toggle('card', c.around !== c.page)
        bars(c.around, 'hide')
        if (!view) return
        const r = view.renderer
        r.setAttribute('gap', { estreita: '5%', media: '9%', larga: '15%' }[P.margin as string] ?? '9%')
        r.setAttribute('margin', '34px'); r.setAttribute('max-inline-size', '720px')
        r.setAttribute('flow', P.flow); r.setStyles?.(bookCss())
    }
    const chrome = (on?: boolean) => {
        const off = on === undefined ? !el.classList.contains('off') : !on
        el.classList.toggle('off', off); bars(colors().around, 'hide')
    }
    /** Página do PDF no topo da tela: a última marca antes do trecho visível. */
    const pageAt = (d: any) => {
        const r: Range | undefined = d.range, doc = r?.startContainer?.ownerDocument; let p = it.pos?.page ?? 0
        if (r && doc) { const m = [...doc.querySelectorAll('span[id^=p]')]; if (m[0]) p = +m[0].id.slice(1) - 1; for (const s of m) { if (r.comparePoint(s, 0) > 0) break; p = +s.id.slice(1) - 1 } }
        return p
    }
    const turn = (d: number) => view && (d > 0 ? view.next() : view.prev())

    // ---------- seleção, destaques e notas ----------
    const unselect = () => { sel = null; bar.hidden = true; view?.deselect() }
    const draw = (n: Note) => view.addAnnotation({ value: n.cfi, color: n.color })
    const persist = () => { try { saveNotes(it.id, notes) } catch (e: any) { toast('Não foi possível salvar: ' + e.message) } }
    const add = (color: string): Note | undefined => {
        if (!sel) return
        const cfi = view.getCFI(sel.index, sel.range), old = notes.find(n => n.cfi === cfi)
        P.hl = color; save()
        const n: Note = old ?? { cfi, text: sel.text, note: '', color, chapter: view.getProgressOf(sel.index, sel.range).tocItem?.label?.trim() ?? '', at: Date.now(), pct: loc.fraction ?? 0 }
        n.color = color
        if (!old) notes.push(n)
        notes.sort((a, b) => CFI.compare(a.cfi, b.cfi)); persist(); draw(n); unselect()
        return n
    }
    const edit = (n: Note) => {
        const b = sheet('Destaque', `<blockquote style="--hl:${n.color}">${esc(n.text)}</blockquote>${dots(n.color)}
          <label class="opt" style="display:block"><span>Nota</span><textarea>${esc(n.note)}</textarea></label>
          <div class="btns"><button class="danger" data-x="del">Excluir</button><button class="pri" data-x="ok">Salvar nota</button></div>`)
        b.querySelectorAll<HTMLElement>('.dot').forEach(d => d.onclick = () => {
            n.color = d.dataset.c!; persist(); draw(n); $('blockquote', b).style.setProperty('--hl', n.color)
            b.querySelectorAll('.dot').forEach(x => x.setAttribute('aria-pressed', String(x === d)))
        })
        $('[data-x=ok]', b).onclick = () => { n.note = $('textarea', b).value.trim(); persist(); closeSheet() }
        $('[data-x=del]', b).onclick = () => { view.deleteAnnotation({ value: n.cfi }); notes = notes.filter(x => x !== n); persist(); closeSheet() }
    }
    const listNotes = () => {
        const b = sheet('Destaques e notas', notes.length ? `<div class="btns" style="padding:0 0 8px"><button data-x="save">Salvar em Markdown</button><button data-x="share">Compartilhar</button></div>` +
            notes.map((n, i) => `<button class="note" data-i="${i}"><blockquote style="--hl:${n.color};margin:0">${esc(n.text.slice(0, 260))}</blockquote>${n.note ? `<p>${esc(n.note)}</p>` : ''}<small>${esc(n.chapter)}${n.chapter ? ', ' : ''}${Math.round(n.pct * 100)}%</small></button>`).join('')
            : '<p>Selecione um trecho do texto para destacar ou escrever uma nota.</p>')
        if (!notes.length) return
        b.querySelectorAll<HTMLElement>('.note').forEach(x => x.onclick = () => { closeSheet(); chrome(false); view.goTo(notes[+x.dataset.i!].cfi) })
        const file = it.title.replace(/[^\p{L}\d ._-]/gu, '').trim().slice(0, 80) + ' - notas.md'
        $('[data-x=save]', b).onclick = () => call('ui.save', file, toMarkdown(it, notes))
        $('[data-x=share]', b).onclick = () => call('ui.share', it.title, toMarkdown(it, notes))
    }
    bar.onclick = (e: Event) => {
        const t = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!t || !sel) return
        if (t.dataset.c) add(t.dataset.c)
        else if (t.dataset.s === 'note') { const n = add(P.hl); if (n) edit(n) }
        else if (t.dataset.s === 'def') { const w = sel.text; unselect(); define(w) }
        else if (t.dataset.s === 'tr') { const w = sel.text; unselect(); translate(w, bookLang().slice(0, 2)) }
        else if (t.dataset.s === 'hear') { const r = sel.range; unselect(); voice!.start(r) }
        else if (t.dataset.s === 'copy') { call('ui.copy', sel.text); unselect(); toast('Texto copiado') }
        else unselect()
    }

    // ---------- folhas ----------
    const toc = () => {
        const flat: any[] = [], walk = (l: any[], d: number) => l?.forEach(x => { flat.push([x, d]); walk(x.subitems, d + 1) })
        walk(view.book.toc, 0)
        const b = sheet('Sumário', flat.length ? `<div class="list">${flat.map(([x, d], i) => `<button class="li${loc.tocItem?.id === x.id && loc.tocItem?.href === x.href ? ' on' : ''}" data-i="${i}" style="padding-left:${d * 18}px">${esc(x.label?.trim() || 'Sem título')}</button>`).join('')}</div>` : '<p>Este livro não tem sumário.</p>')
        b.querySelector('.on')?.scrollIntoView({ block: 'center' })
        b.querySelectorAll<HTMLElement>('.li').forEach(x => x.onclick = () => { closeSheet(); chrome(false); view.goTo(flat[+x.dataset.i!][0].href) })
    }
    const find = () => {
        let run = 0
        const b = sheet('Buscar no livro', `<form><input class="field" type="search" enterkeyhint="search" aria-label="Texto a buscar"></form><div class="list"></div>`, () => { run++; view.clearSearch() })
        const inp = $('input', b), out = $('.list', b); inp.focus()
        $('form', b).onsubmit = async (e: Event) => {
            e.preventDefault(); inp.blur()
            const q = inp.value.trim(), r = ++run; if (!q) return
            out.innerHTML = '<p class="opt">Buscando…</p>'; let k = 0
            for await (const x of view.search({ query: q })) {
                if (r !== run) return
                for (const s of x.subitems ?? []) {
                    if (!k++) out.innerHTML = ''
                    const btn = document.createElement('button'); btn.className = 'li'
                    btn.innerHTML = `${esc(s.excerpt.pre)}<b class="on">${esc(s.excerpt.match)}</b>${esc(s.excerpt.post)}`
                    btn.onclick = () => { closeSheet(); chrome(false); view.select(s.cfi) }
                    out.append(btn)
                }
                if (k > 200) break
            }
            if (!k) out.innerHTML = `<p class="opt">Nada encontrado para “${esc(q)}”.</p>`
        }
    }
    const settings = () => {
        const b = sheet('Formatação', '<div></div>', undefined, true)
        formatSheet(b.firstElementChild as HTMLElement, style)(seg('Idioma do livro (voz e tradução)', 'lang', it.set.lang ?? 'auto', [['auto', 'Automático'], ['pt-BR', 'Português'], ['en-US', 'Inglês'], ['es-ES', 'Espanhol']]),
            r => bindSeg(r, (_, v) => { it.set.lang = v === 'auto' ? undefined : v; save() }))
    }

    // ---------- abertura ----------
    const tapAt = (x: number) => {
        const w = innerWidth
        if (P.flow === 'scrolled') chrome()
        else if (x < w * .28) view.goLeft(); else if (x > w * .72) view.goRight(); else chrome()
    }
    const onLoad = ({ detail: { doc, index } }: any) => {
        let t: any
        doc.addEventListener('selectionchange', () => {
            clearTimeout(t)
            t = setTimeout(() => {
                const s = doc.getSelection(), text = s?.toString().trim()
                if (!s?.rangeCount || s.isCollapsed || !text) { if (sel) { sel = null; bar.hidden = true } return }
                sel = { range: s.getRangeAt(0).cloneRange(), index, text }; bar.hidden = false; chrome(false)
            }, 250)
        })
        let hadSel = false
        doc.addEventListener('pointerdown', () => { hadSel = !!sel }, true)
        doc.addEventListener('click', (e: MouseEvent) => {
            if ((e.target as Element).closest?.('a[href]')) return
            if (hadSel) return unselect()
            const x = e.clientX + doc.defaultView.frameElement.getBoundingClientRect().left
            setTimeout(() => {
                if (hit) { hit = false; return }
                if (sel) return
                tapAt(x)
            })
        })
    }
    const fail = (e: any) => { console.error(e); if (!dead) $('.spin', el).innerHTML = `<p>Não foi possível abrir este livro.</p><p><small>${esc(e?.message ?? e)}</small></p><button class="cta">Voltar à biblioteca</button>`, $('.spin .cta', el).onclick = exit }
    ;(async () => {
        const book = await openBook(it)
        if (dead) return
        const v: any = document.createElement('foliate-view')
        $('.book', el).append(v)
        // margens e área vazia abaixo do texto ficam fora do iframe do livro
        $('.book', el).onclick = (e: MouseEvent) => { if (!view) return; if (sel) unselect(); else tapAt(e.clientX) }
        await v.open(book); if (dead) return
        view = v
        v.addEventListener('load', onLoad)
        v.addEventListener('relocate', ({ detail: d }: any) => {
            loc = d; it.pos = swap ? { cfi: d.cfi, page: pageAt(d) } : d.cfi; it.progress = Math.min(1, d.fraction ?? 0); track(it); save()
            range.value = String(Math.round(it.progress * 1000))
            pl.textContent = (swap ? `Página ${it.pos.page + 1} de ${it.pages}. ` : '') + (d.tocItem?.label?.trim() ?? ''); pr.textContent = Math.round(it.progress * 100) + '%' + planTag(it)
        })
        v.addEventListener('create-overlay', ({ detail: { index } }: any) => { for (const n of notes) if (v.resolveNavigation(n.cfi)?.index === index) draw(n) })
        v.addEventListener('draw-annotation', ({ detail: { draw: d, annotation: a } }: any) => d(Overlayer.highlight, { color: a.color }))
        v.addEventListener('show-annotation', ({ detail: { value } }: any) => { const n = notes.find(x => x.cfi === value); if (n) { hit = true; edit(n) } })
        v.addEventListener('external-link', (e: any) => { e.preventDefault(); call('ui.copy', e.detail.href); toast('Link copiado: ' + e.detail.href) })
        voice = openSpeech(v, el, bookLang)
        style()
        await v.init({ lastLocation: swap ? it.pos?.cfi ?? `#p${(it.pos?.page ?? 0) + 1}` : it.pos, showTextStart: false })
        $('.spin', el)?.remove(); chrome(false)
    })().catch(fail)

    style()
    range.oninput = () => pr.textContent = Math.round(range.value / 10) + '%'
    range.onchange = () => view?.goToFraction(range.value / 1000)
    const acts: any = { x: exit, pages: () => swap?.(), find, hear: () => { chrome(false); voice!.active() ? voice!.stop() : voice!.start() }, toc, notes: listNotes, set: settings }
    el.querySelectorAll<HTMLElement>('[data-a]').forEach(b => b.onclick = () => (b.dataset.a === 'x' || view) && acts[b.dataset.a!]())
    return {
        turn, key: k => k === 'ArrowRight' ? view?.goRight() : view?.goLeft(),
        back: () => { if (sel) { unselect(); return true } if (voice?.active()) { voice.stop(); return true } return false },
        speech: (e, id) => voice?.event(e, id),
        close: () => { dead = true; voice?.stop(); try { view?.close(); view?.book?.destroy?.() } catch (e) { console.warn(e) } el.innerHTML = '' },
    }
}
