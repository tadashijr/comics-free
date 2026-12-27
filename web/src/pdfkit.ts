import type { openPdf } from './pdf'
import { call } from './native'
export type Pdf = Awaited<ReturnType<typeof openPdf>>
let ready: Promise<void> | null = null
/** Abre um PDF, carregando a biblioteca na primeira vez. */
export const pdf = async (it: { id: string }): Promise<Pdf> => {
    ready ??= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'pdf.js'; s.onload = () => ok(); s.onerror = () => { ready = null; no(new Error('Falha ao carregar o leitor de PDF.')) }; document.head.append(s) })
    await ready
    const info = JSON.parse(call('info', it.id)); if (info.error) throw new Error(info.error)
    return (window as any).openPdf(it.id, info.size)
}
