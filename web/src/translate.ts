import { call } from './native'
import { $, esc, sheet, seg, bindSeg, toast } from './ui'
import { db, save } from './store'

const NAMES: Record<string, string> = { en: 'Inglês', es: 'Espanhol', fr: 'Francês', it: 'Italiano', pt: 'Português' }
const bytes = (s: string) => new TextEncoder().encode(s).length
/** O serviço aceita 500 bytes por pedido: divide em frases e, se preciso, em palavras. */
export const chunks = (t: string, max = 460): string[] => {
    const out: string[] = []; let cur = ''
    const push = (p: string) => { if (bytes(cur + p) > max && cur.trim()) { out.push(cur.trim()); cur = '' } cur += p }
    for (const s of t.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]*\s*/g) ?? [t]) bytes(s) > max ? s.split(/(?<=\s)/).forEach(push) : push(s)
    if (cur.trim()) out.push(cur.trim())
    return out
}
const code = (l: string) => l === 'pt' ? 'pt-br' : l
const run = async (text: string, from: string, to: string) => {
    const out: string[] = []
    for (const q of chunks(text)) {
        const c = new AbortController(), t = setTimeout(() => c.abort(), 15000)
        try {
            const r = await fetch('https://api.mymemory.translated.net/get?' + new URLSearchParams({ q, langpair: `${code(from)}|${code(to)}` }), { signal: c.signal })
            const j = r.status === 429 ? null : await r.json(), x: string = j?.responseData?.translatedText ?? ''
            if (!j || j.quotaFinished || /MYMEMORY WARNING/i.test(x)) throw new Error('limite')
            if (+j.responseStatus !== 200 || !x) throw new Error('resposta')
            out.push(new DOMParser().parseFromString(x, 'text/html').body.textContent!)
        } finally { clearTimeout(t) }
    }
    return out.join(' ')
}
export const translate = (raw: string, bookLang: string) => {
    const text = raw.trim(), P = db.prefs, long = text.length > 2000
    let from = P.trFrom ?? (NAMES[bookLang] ? bookLang : 'en'), to = P.trTo ?? 'pt', tk = 0
    if (from === to) from === 'pt' ? to = 'en' : to = 'pt'
    const b = sheet('Traduzir', `<div class="tr" aria-live="polite"></div>
      ${seg('De', 'from', from, ['en', 'es', 'fr', 'it', 'pt'].map(l => [l, NAMES[l]] as [string, string]))}${seg('Para', 'to', to, ['pt', 'en', 'es'].map(l => [l, NAMES[l]] as [string, string]))}
      <div class="btns"><button data-x="copy" disabled>Copiar tradução</button><button data-x="g">Google Tradutor</button></div>
      <p class="hint">Aqui, o trecho é enviado ao serviço gratuito MyMemory, que tem limite diário. O Google Tradutor abre com o texto pronto e funciona sem internet se você baixou o idioma nele.</p>`)
    const out = $('.tr', b), copy = $('[data-x=copy]', b); let done = ''
    const go = async () => {
        const t = ++tk; done = ''; copy.disabled = true
        if (long) { out.innerHTML = '<p>Trecho longo demais para traduzir aqui. Use o Google Tradutor ou selecione menos texto.</p>'; return }
        if (from === to) { out.innerHTML = '<p>Escolha idiomas diferentes.</p>'; return }
        out.innerHTML = '<p><small>Traduzindo…</small></p>'
        let h: string
        try { const r = await run(text, from, to); if (t !== tk) return; done = r; h = `<p class="big">${esc(r)}</p>` }
        catch (e: any) { h = `<p>${e.message === 'limite' ? 'O limite diário do serviço gratuito acabou. Use o Google Tradutor ou tente amanhã.' : 'Não foi possível traduzir agora. Verifique a internet ou use o Google Tradutor.'}</p>` }
        if (t === tk && out.isConnected) { out.innerHTML = h; copy.disabled = !done }
    }
    bindSeg(b, (k, v) => { if (k === 'from') from = P.trFrom = v; else to = P.trTo = v; save(); go() })
    copy.onclick = () => { call('ui.copy', done); toast('Tradução copiada') }
    $('[data-x=g]', b).onclick = () => call('ui.translate', text)
    go()
}
