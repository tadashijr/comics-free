// Contraste pela fórmula WCAG. Regra do app: texto e página nunca ficam abaixo de 4,5:1.
export type RGB = [number, number, number]
export const rgb = (h: string): RGB => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as RGB
export const hex = (c: number[]) => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
export const lum = (h: string) => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }); return .2126 * r + .7152 * g + .0722 * b }
export const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)) }
/** Aproxima a cor do branco ou do preto, o que contrastar mais com o fundo, só até o mínimo pedido. */
export const ensure = (fg: string, bg: string, min: number) => {
    const to = contrast('#ffffff', bg) >= contrast('#000000', bg) ? '#ffffff' : '#000000'
    for (let t = 0; t <= 1; t += .04) { const c = mix(fg, to, t); if (contrast(c, bg) >= min) return c }
    return to
}
export const isDark = (h: string) => contrast('#ffffff', h) > contrast('#000000', h)
/** Página escura recebe texto claro; página clara, texto escuro, com um leve tom da própria página. */
export const autoText = (page: string) => ensure(mix(isDark(page) ? '#dde1e4' : '#16191c', page, .06), page, 7)
export const toHsl = (h: string): RGB => {
    const [r, g, b] = rgb(h).map(v => v / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2
    const H = !d ? 0 : M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4
    return [Math.round(H * 60), Math.round(d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0), Math.round(l * 100)]
}
export const fromHsl = (h: number, s: number, l: number) => {
    s /= 100; l /= 100; const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h / 30) % 12; return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255 }
    return hex([f(0), f(8), f(4)])
}
