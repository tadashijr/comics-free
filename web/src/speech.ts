import { Overlayer } from 'foliate-js/overlayer.js'
import { call } from './native'
import { $, icon, sheet, closeSheet, toast } from './ui'
import { db, save } from './store'

const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,dd,dt,td,th,figcaption,pre,div,section,article,body'
/** Frases do capítulo com a posição de cada uma no texto. */
export const sentences = (doc: Document, lang: string): { text: string; range: Range }[] => {
    const out: { text: string; range: Range }[] = [], sg = new (Intl as any).Segmenter(lang, { granularity: 'sentence' })
    const w = doc.createTreeWalker(doc.body, 4, { acceptNode: n => (n.parentElement?.closest('script,style,rt,rp,[hidden],[aria-hidden=true]') || (n.parentElement as any)?.checkVisibility?.() === false ? 2 : 1) })
    let nodes: { n: Text; at: number }[] = [], s = '', block: Element | null = null
    const flush = () => {
        for (const { segment, index } of sg.segment(s)) for (let o = 0; o < segment.length; o += 3000) {
            const part = segment.slice(o, o + 3000), lead = part.length - part.trimStart().length, t = part.trim()
            if (!/[\p{L}\p{N}]/u.test(t)) continue
            const a = index + o + lead, b = a + t.length, r = doc.createRange()
            const at = (p: number, end: boolean) => { let k = nodes.length - 1; while (k > 0 && (end ? nodes[k].at >= p : nodes[k].at > p)) k--; return [nodes[k].n, p - nodes[k].at] as [Text, number] }
            r.setStart(...at(a, false)); r.setEnd(...at(b, true)); out.push({ text: t.replace(/\s+/g, ' '), range: r })
        }
        nodes = []; s = ''
    }
    for (let n: any; n = w.nextNode();) {
        const b = n.parentElement.closest(BLOCK)
        if (b !== block) { flush(); block = b }
        nodes.push({ n, at: s.length }); s += n.data
    }
    flush()
    return out
}

const RATES = [.8, 1, 1.2, 1.5, 1.8]
export const openSpeech = (view: any, el: HTMLElement, lang: () => string) => {
    let list: { text: string; range: Range }[] = [], cur = 0, ses = 0, on = false, layer: any = null, bar: HTMLElement | null = null, queued = -1
    const unmark = () => { try { layer?.remove('voz') } catch { } layer = null }
    const paint = () => { if (bar) { const p = $('[data-v=play]', bar); p.innerHTML = icon(on ? 'pause' : 'play'); p.setAttribute('aria-label', on ? 'Pausar' : 'Continuar'); $('[data-v=rate]', bar).textContent = String(db.prefs.rate).replace('.', ',') + '×' } }
    const say = (i: number, flush: boolean) => { if (i < list.length) { queued = i; call('ui.speak', list[i].text, `${ses}:${i}`, `${lang()}|${db.prefs.rate}|${flush ? 1 : 0}`) } }
    const mark = (i: number) => {
        cur = i; unmark()
        const c = view.renderer.getContents()[0], r = list[i].range
        if (!c || c.doc !== r.startContainer.ownerDocument) return
        layer = c.overlayer; layer?.add('voz', r, Overlayer.highlight, { color: '#35b8e8' })
        const v = view.lastLocation?.range
        let off = true; try { off = !v || v.comparePoint(r.startContainer, r.startOffset) !== 0 } catch { }
        if (off) view.renderer.scrollToAnchor(r)
    }
    const load = () => { const c = view.renderer.getContents()[0]; list = c ? sentences(c.doc, lang()) : [] }
    const play = (i: number) => { ses++; on = true; mark(i); say(i, true); paint() }
    const pause = () => { ses++; on = false; call('ui.speakStop'); paint() }
    const chapter = async (d: number) => {
        const my = ++ses, start = view.renderer.getContents()[0]?.index
        for (let k = 0; k < 12; k++) { // pula seções sem texto, como páginas só de imagem
            const was = view.renderer.getContents()[0]?.index
            await (d > 0 ? view.renderer.nextSection() : view.renderer.prevSection())
            if (my !== ses) return
            if (view.renderer.getContents()[0]?.index === was) break
            load(); if (list.length) return play(d > 0 ? 0 : list.length - 1)
        }
        if (view.renderer.getContents()[0]?.index === start) load()
        stop(); toast(d > 0 ? 'Fim do livro' : 'Início do livro')
    }
    const stop = () => { if (!bar) return; pause(); unmark(); bar.remove(); bar = null; el.classList.remove('voz') }
    const start = (from?: Range) => {
        load(); if (!list.length) return void chapter(1)
        // começa na primeira frase que inicia dentro da tela, com folga para o arredondamento da fonte
        const host = view.getBoundingClientRect(), scrolled = view.renderer.scrolled
        let i = list.findIndex(s => {
            if (from) { try { return s.range.compareBoundaryPoints(Range.START_TO_END, from) > 0 } catch { return false } }
            const q = s.range.getClientRects()[0], f = s.range.startContainer.ownerDocument!.defaultView!.frameElement!.getBoundingClientRect()
            return !!q && (scrolled ? f.top + q.top > host.top - q.height / 2 : f.left + q.left > host.left - 2)
        })
        if (i < 0) i = list.length - 1
        if (!bar) {
            bar = document.createElement('div'); bar.className = 'player'
            bar.innerHTML = `<button data-v="prev" aria-label="Frase anterior">${icon('prev')}</button><button data-v="play"></button><button data-v="next" aria-label="Próxima frase">${icon('next')}</button><button data-v="rate" aria-label="Velocidade"></button><button data-v="stop" aria-label="Parar leitura">${icon('x')}</button>`
            bar.onclick = e => {
                const v = (e.target as HTMLElement).closest<HTMLElement>('button')?.dataset.v
                if (v === 'play') on ? pause() : play(cur)
                if (v === 'prev') cur > 0 ? play(cur - 1) : chapter(-1)
                if (v === 'next') cur < list.length - 1 ? play(cur + 1) : chapter(1)
                if (v === 'rate') { db.prefs.rate = RATES[(RATES.indexOf(db.prefs.rate) + 1) % RATES.length]; save(); on ? play(cur) : paint() }
                if (v === 'stop') stop()
            }
            el.append(bar); el.classList.add('voz')
        }
        play(i)
    }
    /** Avisos do sintetizador de voz do Android. */
    const event = (ev: string, id: string) => {
        if (ev === 'novoice') {
            stop()
            const b = sheet('Voz não instalada', '<p>O aparelho não tem voz para o idioma deste livro. Instale os dados de voz e tente de novo. Se o idioma estiver errado, mude em Ajustes de leitura.</p><div class="btns"><button class="pri">Instalar voz</button></div>')
            $('.pri', b).onclick = () => { closeSheet(); call('ui.voiceData') }
            return
        }
        if (ev === 'online') return toast('Só há voz deste idioma pela internet. Baixe a voz nas configurações do Android para usar offline.')
        if (ev === 'lost') { if (on) pause(); return }
        const [s, i] = id.split(':').map(Number)
        if (s !== ses || !on) return
        if (ev === 'start') { if (i !== cur || !layer) mark(i); if (queued === i) say(i + 1, false) }
        else if (ev === 'done') { if (i >= list.length - 1) chapter(1) }
        else if (ev === 'error') { pause(); toast('A voz do Android falhou nesta frase. Toque em continuar para tentar de novo.') }
    }
    return { start, stop, event, active: () => !!bar }
}
