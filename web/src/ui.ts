import { call } from './native'
export const $ = (s: string, r: ParentNode = document): any => r.querySelector(s)
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

const P: Record<string, string> = {
    back: '<path d="M15 5l-7 7 7 7"/>', more: '<path d="M12 5v.01M12 12v.01M12 19v.01"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>',
    toc: '<path d="M8 6h12M8 12h12M8 18h12M4 6v.01M4 12v.01M4 18v.01"/>', note: '<path d="M5 4h14v11l-5 5H5zM14 20v-5h5M8.500 9h7M8.500 13h3"/>',
    find: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.500-4.500"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    type: '<path d="M3 18L8.500 5 14 18M5 13.500h7M15 18l3-7.500 3 7.500M16 15.500h4"/>',
    play: '<path d="M8 5l11 7-11 7z"/>', pause: '<path d="M8 5v14M16 5v14"/>', prev: '<path d="M18 6l-8 6 8 6zM6 6v12"/>', next: '<path d="M6 6l8 6-8 6zM18 6v12"/>',
    voice: '<path d="M4 10v4h4l5 4V6L8 10zM16.500 9a4 4 0 010 6M19 6.500a8 8 0 010 11"/>',
    cal: '<path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M9 15l2 2 4-4"/>',
    text: '<path d="M4 6h16M4 10h16M4 14h16M4 18h9"/>', page: '<path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h3"/>',
    folder: '<path d="M3 6h6l2 2h10v11H3z"/>', file: '<path d="M6 3h8l4 4v14H6zM14 3v4h4"/>',
    edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', del: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>', check: '<path d="M5 13l4 4L19 7"/>',
}
export const icon = (n: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`

let tt: any
export const toast = (t: string) => {
    const e = $('#toast'); e.textContent = t; e.classList.toggle('on', !!t)
    clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 4200)
}

let onClose: (() => void) | null = null
export const sheetOpen = () => !$('#sheet').hidden
export const closeSheet = () => {
    if (!sheetOpen()) return
    $('#sheet').hidden = $('#veil').hidden = true
    const f = onClose; onClose = null; f?.()
}
/** Abre a folha inferior e devolve o elemento do conteúdo. */
export const sheet = (title: string, html: string, closed?: () => void, preview = false): HTMLElement => {
    const s = $('#sheet')
    onClose = closed ?? null
    s.innerHTML = `<header><h2>${esc(title)}</h2><button class="icon" aria-label="Fechar">${icon('x')}</button></header><div class="body">${html}</div>`
    s.setAttribute('aria-label', title)
    s.classList.toggle('preview', preview); $('#veil').classList.toggle('clear', preview) // deixa ver o livro mudando ao fundo
    s.hidden = $('#veil').hidden = false
    $('header button', s).onclick = closeSheet
    $('#veil').onclick = closeSheet
    return $('.body', s)
}
export const seg = (label: string, key: string, val: unknown, opts: [string, string][]) =>
    `<div class="opt"><span>${label}</span><div class="seg" data-k="${key}">${opts.map(([v, t]) =>
        `<button data-v="${v}" aria-pressed="${String(val) === v}">${t}</button>`).join('')}</div></div>`
export const bindSeg = (root: HTMLElement, f: (k: string, v: string) => void) =>
    root.querySelectorAll<HTMLElement>('.seg').forEach(g => g.onclick = e => {
        const b = (e.target as HTMLElement).closest('button'); if (!b) return
        g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)))
        f(g.dataset.k!, b.dataset.v!)
    })
export const bars = (color: string, mode: 'hide' | 'light' | 'dark') => call('ui.bars', color, mode)
