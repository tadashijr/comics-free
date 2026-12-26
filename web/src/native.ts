// Ponte com o Android. `Native` é injetado pela MainActivity (no PC, por dev/shim.js).
declare const Native: { call(m: string, a: string, b: string, c: string): string }

export const call = (m: string, a = '', b = '', c = ''): string => {
    const r = Native.call(m, a, b, c)
    if (r[0] === '!') throw new Error(r.slice(1))
    return r
}
export const get = <T>(key: string, dflt: T): T => {
    try { const s = call('get', key); return s ? JSON.parse(s) : dflt } catch (e) { console.error(e); return dflt }
}
export const put = (key: string, v: unknown) => call('put', key, JSON.stringify(v))

export const b64 = (u: Uint8Array): string => {
    let s = ''
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
    return btoa(s)
}
