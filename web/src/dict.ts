import { call, get, put } from './native'
import { $, esc, sheet, seg, bindSeg } from './ui'
import { db, save } from './store'

const strip = (h: string) => new DOMParser().parseFromString(h.replace(/<br\s*\/?>|<\/(p|div|li|dt|dd|tr)>/gi, '\n'), 'text/html').body.textContent ?? ''

/** Verbete do Wikcionário em texto; fica guardado no aparelho para consultas repetidas sem internet. */
const wiki = async (word: string, lang: string): Promise<string> => {
    const cache = get<Record<string, string>>('wiki_' + lang, {}), k = word.toLowerCase()
    if (Object.hasOwn(cache, k)) return cache[k]
    const u = `https://${lang}.wiktionary.org/w/api.php?` + new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', origin: '*', prop: 'extracts', explaintext: '1', exsectionformat: 'wiki', redirects: '1',
        titles: [...new Set([word, k])].join('|'),
    })
    const c = new AbortController(), t = setTimeout(() => c.abort(), 12000)
    try {
        const r = await fetch(u, { signal: c.signal })
        if (!r.ok) throw new Error('HTTP ' + r.status)
        const pages = (await r.json()).query?.pages ?? []
        const txt = (pages.find((p: any) => p.title === k && p.extract) ?? pages.find((p: any) => p.extract))?.extract ?? ''
        if (txt) {
            const keys = Object.keys(cache); if (keys.length > 400) delete cache[keys[0]]
            cache[k] = section(txt, lang).slice(0, 6000); put('wiki_' + lang, cache)
            return cache[k]
        }
        return ''
    } finally { clearTimeout(t) }
}
/** Mantém só a seção do idioma do dicionário, quando existe. */
export const section = (t: string, lang: string) => {
    const L = t.split('\n'), want = lang === 'pt' ? /^(=+)\s*Português\s*=+$/ : /^(=+)\s*English\s*=+$/
    const i = L.findIndex(l => want.test(l.trim()))
    if (i < 0) return t
    const d = want.exec(L[i].trim())![1].length
    const j = L.findIndex((l, k) => k > i && new RegExp(`^={1,${d}}[^=].*=$`).test(l.trim()))
    return L.slice(i + 1, j < 0 ? undefined : j).join('\n')
}
const render = (t: string) => {
    const out: string[] = []; let head = ''
    for (const l of t.split('\n')) {
        const m = /^=+\s*(.*?)\s*=+$/.exec(l.trim())
        if (m) { head = m[1]; continue } // títulos sem conteúdo não aparecem
        if (!l.trim()) continue
        if (head) { out.push(`<h3>${esc(head)}</h3>`); head = '' }
        out.push(`<p>${esc(l.trim())}</p>`)
        if (out.length > 60) break
    }
    return out.join('')
}

export const define = (raw: string) => {
    const word = raw.trim().replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '').slice(0, 80)
    const b = sheet(word || 'Dicionário', `<div class="def off-d"></div><div class="def on-d"></div>
      ${seg('Wikcionário (internet)', 'wiki', db.prefs.wiki, [['pt', 'Português'], ['en', 'Inglês']])}
      <div class="btns"><button data-ext>Abrir em outro app</button></div>`)
    const off = $('.off-d', b), on = $('.on-d', b)
    let hits: any[] = []
    try { hits = JSON.parse(call('dictLookup', word)) } catch (e: any) { off.innerHTML = `<p>${esc(e.message)}</p>` }
    if (hits.length) off.innerHTML = hits.map(h => `<h3>${esc(h.word)} <small>${esc(h.dict)}</small></h3>` +
        (h.html ? strip(h.text) : h.text).split('\n').filter((x: string) => x.trim()).map((x: string) => `<p>${esc(x)}</p>`).join('')).join('')
    let tk = 0
    const net = async () => {
        const t = ++tk, lang = db.prefs.wiki
        on.innerHTML = '<p><small>Consultando o Wikcionário…</small></p>'
        let h: string
        try {
            const x = await wiki(word, lang)
            h = x ? render(x) + '<p><small>Wikcionário, CC BY-SA</small></p>' : `<p>Sem verbete para “${esc(word)}” no Wikcionário em ${lang === 'pt' ? 'português' : 'inglês'}.</p>`
        } catch { h = `<p>Sem conexão com o Wikcionário.${hits.length ? '' : ' Para consultar offline, adicione um dicionário StarDict nos ajustes do app.'}</p>` }
        if (t === tk && on.isConnected) on.innerHTML = h
    }
    if (hits.length) on.innerHTML = '<div class="btns"><button>Ver também no Wikcionário</button></div>', $('button', on).onclick = net
    else net()
    bindSeg(b, (_, v) => { db.prefs.wiki = v; save(); net() })
    $('[data-ext]', b).onclick = () => call('ui.define', word)
}
