import { db, save } from './store'
import { esc, seg, bindSeg, $ } from './ui'
import { autoText, contrast, ensure, fromHsl, isDark, toHsl } from './color'

/** arquivo em fonts/, pesos variáveis (exceto OpenDyslexic, que tem 400 e 700) */
export const FONTS: Record<string, { name: string; css: string; file?: string; fixed?: boolean }> = {
    livro: { name: 'Do livro', css: '' },
    literata: { name: 'Literata', css: '"CF Literata",serif', file: 'literata' },
    merriweather: { name: 'Merriweather', css: '"CF Merriweather",serif', file: 'merriweather' },
    lora: { name: 'Lora', css: '"CF Lora",serif', file: 'lora' },
    bitter: { name: 'Bitter', css: '"CF Bitter",serif', file: 'bitter' },
    inter: { name: 'Inter', css: '"CF Inter",sans-serif', file: 'inter' },
    atkinson: { name: 'Atkinson Hyperlegible', css: '"CF Atkinson",sans-serif', file: 'atkinson' },
    dislexia: { name: 'OpenDyslexic', css: '"CF OpenDyslexic",sans-serif', file: 'opendyslexic', fixed: true },
    mono: { name: 'JetBrains Mono', css: '"CF JetBrains",monospace', file: 'jetbrains' },
}
const face = (k: string) => {
    const f = FONTS[k]; if (!f.file) return ''
    const fam = f.css.split(',')[0], u = (n: string) => `url("${location.origin}/fonts/${f.file}-${n}.woff2") format("woff2")`
    return f.fixed ? ['400', '700'].flatMap(w => ['normal', 'italic'].map(s => `@font-face{font-family:${fam};font-weight:${w};font-style:${s};src:${u(w + '-' + s)}}`)).join('')
        : ['normal', 'italic'].map(s => `@font-face{font-family:${fam};font-weight:100 900;font-style:${s};src:${u(s)}}`).join('')
}
const app = document.createElement('style'); app.textContent = Object.keys(FONTS).map(face).join(''); document.head.append(app)

// versões anteriores guardavam um tema pronto
const OLD: Record<string, string> = { claro: '#ffffff', sepia: '#f4e9d3', cinza: '#2a2f34', escuro: '#000000' }
const P = db.prefs
P.page ??= OLD[P.bookTheme] ?? '#ffffff'; P.around ??= 'igual'; P.text ??= 'auto'
P.align ??= 'livro'; P.weight ??= 'livro'; P.para ??= 'livro'; P.letter ??= '0'
if (!FONTS[P.font]) P.font = ({ serifa: 'literata', sans: 'inter' } as any)[P.font] ?? 'livro'

export const colors = () => {
    const page: string = P.page, dark = isDark(page), text = P.text === 'auto' ? autoText(page) : ensure(P.text, page, 4.5)
    return { page, dark, text, around: P.around === 'igual' ? page : P.around as string, link: ensure(dark ? '#7cc8f0' : '#0069a8', page, 4.5), fixed: P.text !== 'auto' && text !== P.text }
}
export const bookCss = () => {
    const c = colors(), f = FONTS[P.font] ?? FONTS.livro, own = P.page === '#ffffff' && P.text === 'auto', all = 'body,body *:not(pre,code,kbd,samp)'
    return `@namespace epub "http://www.idpf.org/2007/ops";${face(P.font)}
    html{font-size:${P.size}px!important;color:${c.text};-webkit-text-size-adjust:none}
    body{font-size:1rem;-webkit-touch-callout:none}
    p,li,blockquote,dd{line-height:${P.line}!important;hyphens:auto;orphans:2;widows:2}
    ${f.css ? `${all}{font-family:${f.css}!important}` : ''}
    ${P.align === 'livro' ? '' : `p,li,blockquote,dd{text-align:${P.align === 'just' ? 'justify' : 'left'}!important;${P.align === 'esq' ? 'hyphens:manual!important' : ''}}`}
    ${P.weight === 'livro' ? '' : `body :not(h1,h2,h3,h4,h5,h6,b,strong,h1 *,h2 *,h3 *,b *,strong *){font-weight:${P.weight}!important}`}
    ${P.para === 'livro' ? '' : `p{margin-top:0!important;margin-bottom:${P.para}em!important}`}
    ${P.letter === '0' ? '' : `body *{letter-spacing:${P.letter}em!important}`}
    ${own ? '' : `html,body,body *:not(a,a *){color:${c.text}!important}body *:not(img,svg,svg *){background-color:transparent!important;border-color:currentColor}`}
    a:any-link,a:any-link *{color:${c.link}!important}pre{white-space:pre-wrap!important}`
}

const PAGES: [string, string][] = [['#ffffff', 'Branco'], ['#faf6ec', 'Papel'], ['#f4e9d3', 'Sépia'], ['#dfead9', 'Verde claro'], ['#dfe9f4', 'Azul claro'], ['#f6e3e6', 'Rosa claro'], ['#2a2f34', 'Grafite'], ['#16202e', 'Azul noite'], ['#1f2a22', 'Verde escuro'], ['#2b211a', 'Café'], ['#000000', 'Preto']]
const TEXTS: [string, string][] = [['#16191c', 'Preto'], ['#4a3423', 'Marrom'], ['#1d3a5f', 'Azul'], ['#ffffff', 'Branco'], ['#f1e3c6', 'Creme'], ['#ffc766', 'Âmbar'], ['#a9d8a0', 'Verde']]
let tab = 'texto'

/** Conteúdo da folha "Formatação". `apply` redesenha o livro a cada mudança. */
export const formatSheet = (b: HTMLElement, apply: () => void) => {
    let edit = '' // cor personalizada em edição: page, around ou text
    const step = `<div class="opt"><span>Tamanho</span><div class="step"><button data-z="-1" aria-label="Diminuir">A−</button><b>${P.size}</b><button data-z="1" aria-label="Aumentar">A+</button></div></div>`
    const swatches = (k: string, title: string, list: [string, string][], lead: [string, string] | null) => {
        const v = P[k], custom = v !== lead?.[0] && !list.some(x => x[0] === v)
        return `<div class="opt"><span>${title}</span><div class="sw" data-k="${k}">${lead ? `<button class="word" data-c="${lead[0]}" aria-pressed="${v === lead[0]}">${lead[1]}</button>` : ''}${list.map(([c, n]) =>
            `<button style="--s:${c}" data-c="${c}" aria-label="${n}" title="${n}" aria-pressed="${v === c}"></button>`).join('')}<button class="mix" data-c="+" aria-label="Escolher outra cor" aria-pressed="${custom}"${custom ? ` style="--s:${v}"` : ''}></button></div>${edit === k ? sliders(k) : ''}</div>`
    }
    const now = (k: string) => { const c = colors(); return k === 'page' ? c.page : k === 'around' ? c.around : c.text }
    const sliders = (k: string) => { const [h, s, l] = toHsl(now(k)); return `<div class="hsl" data-e="${k}">${[['h', 'Cor', 360, h], ['s', 'Intensidade', 100, s], ['l', 'Claridade', 100, l]].map(([n, t, m, v]) => `<label><span>${t}</span><input type="range" data-h="${n}" min="0" max="${m}" value="${v}"></label>`).join('')}</div>` }
    const note = () => { const c = colors(); return c.fixed ? 'A cor de texto escolhida ficaria difícil de ler nesta página, então ela foi ajustada até dar leitura.' : P.text === 'auto' ? 'Automático: página escura usa letra clara, e página clara usa letra escura.' : `Contraste bom para leitura (${contrast(c.text, c.page).toFixed(1).replace('.', ',')}:1).` }
    const draw = () => {
        const body = b.closest('.body') ?? b, top = body.scrollTop
        b.innerHTML = `<div class="seg tabs" data-k="tab">${[['texto', 'Texto'], ['cores', 'Cores'], ['pagina', 'Página']].map(([v, t]) => `<button data-v="${v}" aria-pressed="${tab === v}">${t}</button>`).join('')}</div>` + (tab === 'texto' ? step
            + `<div class="opt"><span>Fonte</span><div class="fonts">${Object.entries(FONTS).map(([k, f]) => `<button data-f="${k}" aria-pressed="${P.font === k}" style='font-family:${f.css || 'inherit'}'>${esc(f.name)}</button>`).join('')}</div></div>`
            + seg('Espessura', 'weight', P.weight, [['livro', 'Do livro'], ['300', 'Fina'], ['500', 'Média'], ['700', 'Forte']])
            + seg('Alinhamento', 'align', P.align, [['livro', 'Do livro'], ['just', 'Justificado'], ['esq', 'À esquerda']])
            + seg('Entrelinha', 'line', P.line, [['1.3', 'Justa'], ['1.55', 'Média'], ['1.85', 'Ampla'], ['2.2', 'Dupla']])
            + seg('Espaço entre parágrafos', 'para', P.para, [['livro', 'Do livro'], ['0', 'Nenhum'], ['0.6', 'Médio'], ['1.2', 'Grande']])
            + seg('Espaço entre letras', 'letter', P.letter, [['0', 'Normal'], ['0.03', 'Médio'], ['0.07', 'Amplo']])
            : tab === 'cores' ? swatches('page', 'Página', PAGES, null) + swatches('text', 'Texto', TEXTS, ['auto', 'Automático']) + `<p class="hint" data-note>${note()}</p>` + swatches('around', 'Fundo em volta da página', PAGES, ['igual', 'Igual à página'])
            : seg('Margens', 'margin', P.margin, [['estreita', 'Estreitas'], ['media', 'Médias'], ['larga', 'Largas']]) + seg('Navegação', 'flow', P.flow, [['paginated', 'Páginas'], ['scrolled', 'Rolagem']]) + '<div data-more></div>')
            + '<div class="btns"><button data-reset>Restaurar formatação padrão</button></div>'
        body.scrollTop = top; bind()
    }
    const done = () => { save(); apply() }
    const extra: { html: string; bind: (r: HTMLElement) => void } = { html: '', bind: () => { } }
    const bind = () => {
        bindSeg(b, (k, v) => { if (k === 'tab') { tab = v; edit = ''; draw(); (b.closest('.body') ?? b).scrollTop = 0; return } if (!(k in P)) return; P[k] = k === 'line' ? +v : v; done() })
        b.querySelectorAll<HTMLElement>('[data-z]').forEach(x => x.onclick = () => { P.size = Math.max(12, Math.min(44, P.size + +x.dataset.z!)); $('.step b', b).textContent = P.size; done() })
        b.querySelectorAll<HTMLElement>('[data-f]').forEach(x => x.onclick = () => { P.font = x.dataset.f; b.querySelectorAll('[data-f]').forEach(y => y.setAttribute('aria-pressed', String(x === y))); done() })
        b.querySelectorAll<HTMLElement>('.sw').forEach(g => g.onclick = e => {
            const c = (e.target as HTMLElement).closest<HTMLElement>('button')?.dataset.c, k = g.dataset.k!; if (!c) return
            if (c === '+') { P[k] = now(k); edit = edit === k ? '' : k } else { P[k] = c; edit = '' }
            draw(); done()
        })
        b.querySelectorAll<HTMLElement>('.hsl').forEach(g => g.oninput = () => {
            const v = (n: string) => +$(`[data-h=${n}]`, g).value, k = g.dataset.e!
            P[k] = fromHsl(v('h'), v('s'), v('l'))
            const m = $(`.sw[data-k=${k}] .mix`, b); m.style.setProperty('--s', P[k])
            b.querySelectorAll(`.sw[data-k=${k}] button`).forEach(x => x.setAttribute('aria-pressed', String(x === m)))
            $('[data-note]', b).textContent = note(); done()
        })
        $('[data-reset]', b).onclick = () => { Object.assign(P, { page: '#ffffff', around: 'igual', text: 'auto', font: 'livro', size: 19, line: 1.55, align: 'livro', weight: 'livro', para: 'livro', letter: '0', margin: 'media' }); edit = ''; draw(); done() }
        const more = b.querySelector<HTMLElement>('[data-more]'); if (more) { more.innerHTML = extra.html; extra.bind(more) }
    }
    return (html: string, bindMore: (r: HTMLElement) => void) => { extra.html = html; extra.bind = bindMore; draw() }
}
