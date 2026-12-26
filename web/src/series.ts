import type { Item } from './store'
export const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const tidy = (s: string) => s.replace(/[\s\-–—_:,.(\[#]+$/, '').trim()

/** Separa "Nome da série - 03 (2024)" em série e número. Devolve null quando não há número de edição claro. */
export const parse = (title: string): { series: string; num: number } | null => {
    const hit = (m: RegExpExecArray | null) => { if (!m || !m.index) return null; const series = tidy(title.slice(0, m.index)); return series ? { series, num: +m[1] } : null }
    return hit(/#\s*0*(\d{1,4})\b/.exec(title))
        ?? hit(/(?<![\p{L}\p{N}])(?:edi[çc][ãa]o|ed\.?|n[º°.]|n(?=\s?\d)|volume|vol\.?|v\.?(?=\d)|cap[íi]tulo|cap\.?|parte)\s*0*(\d{1,4})(?!\d)/iu.exec(title))
        ?? hit(/(?<![\p{L}\p{N}])0*(\d{1,3})\s*(?:de|of|\/)\s*0*\d{1,3}(?!\d)/iu.exec(title))
        ?? hit(/\s(0\d{1,2})\s+[-–—:]\s/.exec(title))
        ?? (() => {
            const m = /^(.*?)[\s\-–—_]+0*(\d{1,3})$/u.exec(title.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[\s\-–—_.]+$/, '')), s = m && tidy(m[1])
            return s ? { series: s, num: +m![2] } : null
        })()
}
export const seriesOf = (i: Item): { key: string; series: string; num: number | null } | null => {
    if (i.series !== undefined) return i.series ? { key: norm(i.series), series: i.series, num: i.num ?? null } : null
    if (i.kind !== 'comic') return null
    const p = parse(i.title); return p && { key: norm(p.series), ...p }
}
