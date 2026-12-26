import { createExtractorFromData } from 'node-unrar-js/esm/index.esm.js'
// Extrai uma imagem por vez e espera o "ok" da tela, para não acumular o quadrinho inteiro na memória.
let next: () => void
onmessage = async ({ data: m }: any) => {
    if (m === 'ok') return next()
    try {
        const ex: any = await createExtractorFromData({ wasmBinary: m.wasm, data: m.data })
        const list = [...ex.getFileList().fileHeaders]
        if (list.some((f: any) => f.flags.encrypted)) throw new Error('CBR protegido por senha.')
        const want = new Set(list.filter((f: any) => !f.flags.directory && /\.(jpe?g|jfif|png|webp|gif|avif|bmp)$|comicinfo\.xml$/i.test(f.name)).map((f: any) => f.name))
        if (!want.size) throw new Error('Nenhuma imagem encontrada no arquivo.')
        let i = 0
        for (const f of ex.extract({ files: (h: any) => want.has(h.name) }).files) {
            const name = f.fileHeader.name
            const bytes = f.extraction as Uint8Array
            if (bytes) {
                const wait = new Promise<void>(r => next = r)
                ;(postMessage as any)({ name, bytes, i: ++i, n: want.size })
                await wait
            }
            delete ex.dataFiles[ex.getExtractedFileName(name)]
        }
        ;(postMessage as any)({ done: true, i, n: want.size })
    } catch (e: any) {
        const r = e?.reason
        ;(postMessage as any)({ error: r === 'ERAR_MISSING_PASSWORD' || r === 'ERAR_BAD_PASSWORD' ? 'CBR protegido por senha.'
            : r === 'ERAR_EOPEN' ? 'CBR dividido em volumes não é suportado.' : r ? 'CBR corrompido ou incompleto.' : e?.message ?? String(e) })
    }
}
