// Detecção de quadros. Ideia: achar a cor das calhas (o espaço entre quadros), marcar as calhas e tratar o que sobra como quadros.
export interface Box { x: number; y: number; w: number; h: number } // frações da página, 0 a 1
interface R { x0: number; y0: number; x1: number; y1: number }
const area = (r: R) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0)
const inter = (a: R, b: R): R => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })

/** Marca como calha os pixels da cor dada ligados à borda da página ou a uma faixa reta longa. */
const gutters = (px: Uint8ClampedArray, w: number, h: number, c: number[], tol: number) => {
    const n = w * h, m = new Uint8Array(n), st: number[] = []
    for (let i = 0, p = 0; i < n; i++, p += 4)
        if (Math.abs(px[p] - c[0]) <= tol && Math.abs(px[p + 1] - c[1]) <= tol && Math.abs(px[p + 2] - c[2]) <= tol) m[i] = 1
    const seed = (i: number) => { if (m[i] === 1) { m[i] = 2; st.push(i) } }
    for (let x = 0; x < w; x++) for (const y of [0, 1, 2, h - 3, h - 2, h - 1]) seed(y * w + x)
    for (let y = 0; y < h; y++) for (const x of [0, 1, 2, w - 3, w - 2, w - 1]) seed(y * w + x)
    const run = (len: number, cross: number, at: (a: number, b: number) => number, min: number) => {
        for (let b = 0; b < cross; b++) for (let a = 0, s = 0; a <= len; a++)
            if (a === len || !m[at(a, b)]) { if (a - s >= min) for (let k = s; k < a; k++) seed(at(k, b)); s = a + 1 }
    }
    run(w, h, (a, b) => b * w + a, w * .42); run(h, w, (a, b) => a * w + b, h * .3)
    while (st.length) {
        const i = st.pop()!, x = i % w
        if (x) seed(i - 1); if (x < w - 1) seed(i + 1); if (i >= w) seed(i - w); if (i < n - w) seed(i + w)
    }
    for (let i = 0; i < n; i++) m[i] = m[i] === 2 ? 1 : 0
    return m
}

const components = (m: Uint8Array, w: number, h: number): R[] => {
    const seen = m.slice(), out: R[] = [], st: number[] = []
    for (let s = 0; s < seen.length; s++) {
        if (seen[s]) continue
        const r = { x0: w, y0: h, x1: 0, y1: 0 }; seen[s] = 1; st.push(s)
        while (st.length) {
            const i = st.pop()!, x = i % w, y = (i - x) / w
            if (x < r.x0) r.x0 = x; if (x >= r.x1) r.x1 = x + 1; if (y < r.y0) r.y0 = y; if (y >= r.y1) r.y1 = y + 1
            const go = (j: number) => { if (!seen[j]) { seen[j] = 1; st.push(j) } }
            if (x) go(i - 1); if (x < w - 1) go(i + 1); if (y) go(i - w); if (y < h - 1) go(i + w)
        }
        out.push(r)
    }
    return out
}

/** Balões que atravessam a calha unem dois quadros: corta onde uma linha é quase toda calha. */
const split = (m: Uint8Array, w: number, r: R, minW: number, minH: number, d = 0): R[] => {
    const W = r.x1 - r.x0, H = r.y1 - r.y0
    let best = 0, cut: [R, R] | null = null
    const tryAxis = (len: number, cross: number, min: number, at: (a: number, b: number) => number, mk: (a: number, b: number) => [R, R]) => {
        let s = -1, sum = 0
        for (let a = Math.ceil(min); a <= len - min; a++) {
            let k = 0
            for (let b = 0; b < cross; b++) k += m[at(a, b)]
            const f = k / cross
            if (f >= .78) { if (s < 0) { s = a; sum = 0 } sum += f; if (sum > best) { best = sum; cut = mk(s, a + 1) } } else s = -1
        }
    }
    if (d < 6) {
        tryAxis(H, W, minH, (a, b) => (r.y0 + a) * w + r.x0 + b, (a, b) => [{ ...r, y1: r.y0 + a }, { ...r, y0: r.y0 + b }])
        tryAxis(W, H, minW, (a, b) => (r.y0 + b) * w + r.x0 + a, (a, b) => [{ ...r, x1: r.x0 + a }, { ...r, x0: r.x0 + b }])
    }
    return cut && best >= 1.5 ? (cut as [R, R]).flatMap(x => split(m, w, trim(m, w, x), minW, minH, d + 1)) : [r]
}
const trim = (m: Uint8Array, w: number, r: R): R => {
    const o = { ...r }, row = (y: number) => { for (let x = o.x0; x < o.x1; x++) if (!m[y * w + x]) return false; return true }
    const col = (x: number) => { for (let y = o.y0; y < o.y1; y++) if (!m[y * w + x]) return false; return true }
    while (o.y0 < o.y1 && row(o.y0)) o.y0++; while (o.y1 > o.y0 && row(o.y1 - 1)) o.y1--
    while (o.x0 < o.x1 && col(o.x0)) o.x0++; while (o.x1 > o.x0 && col(o.x1 - 1)) o.x1--
    return o
}

const merge = (l: R[]): R[] => {
    for (let again = true; again;) {
        again = false
        outer: for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++)
            if (area(inter(l[i], l[j])) > .6 * Math.min(area(l[i]), area(l[j]))) {
                l[i] = { x0: Math.min(l[i].x0, l[j].x0), y0: Math.min(l[i].y0, l[j].y0), x1: Math.max(l[i].x1, l[j].x1), y1: Math.max(l[i].y1, l[j].y1) }
                l.splice(j, 1); again = true; break outer
            }
    }
    return l
}

/** Ordem de leitura: separa em faixas de cima para baixo; dentro da faixa, em colunas no sentido da leitura. */
export const order = (l: R[], rtl: boolean): R[] => {
    if (l.length < 2) return l
    const cutAt = (lo: 'x0' | 'y0', hi: 'x1' | 'y1') => {
        let best: [R[], R[]] | null = null, gap = -Infinity
        for (const c of l) {
            const at = c[hi], a = l.filter(r => (r[lo] + r[hi]) / 2 <= at), b = l.filter(r => (r[lo] + r[hi]) / 2 > at)
            if (!a.length || !b.length) continue
            const over = Math.max(...a.map(r => r[hi])) - Math.min(...b.map(r => r[lo])), size = Math.min(...l.map(r => r[hi] - r[lo]))
            if (over <= size * .3 && -over > gap) { gap = -over; best = [a, b] }
        }
        return best
    }
    const v = cutAt('y0', 'y1'); if (v) return [...order(v[0], rtl), ...order(v[1], rtl)]
    const u = cutAt('x0', 'x1'); if (u) return rtl ? [...order(u[1], rtl), ...order(u[0], rtl)] : [...order(u[0], rtl), ...order(u[1], rtl)]
    return [...l].sort((a, b) => a.y0 - b.y0 || (rtl ? b.x1 - a.x1 : a.x0 - b.x0))
}

const border = (px: Uint8ClampedArray, w: number, h: number) => {
    const c = new Map<number, number[]>(), add = (x: number, y: number) => {
        const p = (y * w + x) * 4, k = (px[p] >> 4) << 8 | (px[p + 1] >> 4) << 4 | px[p + 2] >> 4, e = c.get(k) ?? [0, 0, 0, 0]
        e[0]++; e[1] += px[p]; e[2] += px[p + 1]; e[3] += px[p + 2]; c.set(k, e)
    }
    for (let x = 0; x < w; x++) { add(x, 1); add(x, h - 2) } for (let y = 0; y < h; y++) { add(1, y); add(w - 2, y) }
    const e = [...c.values()].sort((a, b) => b[0] - a[0])[0]
    return [e[1] / e[0], e[2] / e[0], e[3] / e[0]]
}

/** Devolve os quadros em ordem de leitura, ou lista vazia quando não há confiança (a página é mostrada inteira). */
export const detect = (px: Uint8ClampedArray, w: number, h: number, rtl = false): Box[] => {
    let best: R[] = [], top = 0
    for (const [c, tol] of [[border(px, w, h), 22], [[255, 255, 255], 30], [[0, 0, 0], 30]] as [number[], number][]) {
        const m = gutters(px, w, h, c, tol), minW = w * .09, minH = h * .055
        let l = components(m, w, h).filter(r => r.x1 - r.x0 > w * .04 && r.y1 - r.y0 > h * .025)
        l = merge(l.flatMap(r => split(m, w, r, minW, minH))).filter(r => r.x1 - r.x0 >= minW && r.y1 - r.y0 >= minH && area(r) >= w * h * .012)
        if (l.length < 2 || l.length > 20) continue
        // muitos blocos minúsculos são linhas de texto (créditos), não quadros
        if (l.filter(r => area(r) < w * h * .03).length > l.length / 2) continue
        const cover = l.reduce((s, r) => s + area(r), 0) / (w * h), sc = Math.min(cover, 1) + Math.min(l.length, 9) * .03
        if (cover >= .5 && sc > top) { top = sc; best = l }
    }
    return order(best, rtl).map(r => ({ x: r.x0 / w, y: r.y0 / h, w: (r.x1 - r.x0) / w, h: (r.y1 - r.y0) / h }))
}

export const panelsOf = (im: HTMLImageElement, rtl: boolean): Box[] => {
    const k = Math.min(1, 560 / Math.min(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k)
    if (w < 80 || h < 80 || w * h > 4e6) return []
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h)
    return detect(g.getImageData(0, 0, w, h).data, w, h, rtl)
}
