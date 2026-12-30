// Teste de ponta a ponta. Uso: node dev/e2e.mjs <pasta-com-arquivos> <pasta-de-capturas>
import { chromium } from 'playwright-core'
import fs from 'fs'
const [, , FX, OUT] = process.argv, B = 'http://127.0.0.1:8123'
const br = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const cx = await br.newContext({ viewport: { width: 400, height: 820 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'pt-BR' })
await cx.addInitScript({ path: new URL('shim.js', import.meta.url).pathname })
cx.setDefaultTimeout(8000)
const pg = await cx.newPage(), errs = []
pg.on('pageerror', e => errs.push('pageerror ' + e.message)); pg.on('console', m => m.type() === 'error' && errs.push(m.text()))
let online = true
await cx.route(/wiktionary/, r => online ? r.fulfill({ json: { query: { pages: [{ title: 'porto', extract: '= Português =\n== Substantivo ==\nlugar onde navios atracam\n= Italiano =\n== Verbo ==\nporto (eu levo)' }] } }, headers: { 'access-control-allow-origin': '*' } }) : r.abort())
let ok = 0, bad = 0
const t = async (n, f) => { try { const r = await f(); if (r === false) throw Error('falso'); ok++; console.log('ok   ', n, r === true || r === undefined ? '' : r) } catch (e) { bad++; console.log('FALHA', n, '-', e.message.split('\n')[0]); await pg.screenshot({ path: `${OUT}/falha${bad}.png` }) } }
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`) }
const shot = n => pg.screenshot({ path: `${OUT}/${n}.png` })
const wait = ms => pg.waitForTimeout(ms)
const imp = async (...fs_) => { for (const f of fs_) await fetch(`${B}/__import?${encodeURIComponent(f)}`, { method: 'POST', body: fs.readFileSync(`${FX}/${f}`) }); await pg.evaluate(async () => { await appImported() }) }
const lib = () => pg.evaluate(async () => { appPause(); return JSON.parse(Native.call('get', 'library', '', '')).items })
const openIt = async (title, fmt) => { const i = (await lib()).find(x => x.title === title && (!fmt || x.fmt === fmt)); await pg.locator(`.grid [data-o="${i.id}"]`).tap(); return i }
const chrome = async on => { if (await pg.evaluate(() => document.querySelector('#reader').classList.contains('off')) === on) { await pg.touchscreen.tap(200, 410); await wait(500) } }
const tap = async (x, y = 410) => { await pg.touchscreen.tap(x, y); await wait(550) }
const pos = () => pg.locator('#reader .pos').evaluate(e => [...e.children].map(x => x.textContent).join('\n'))
const cdp = await cx.newCDPSession(pg)
const swipe = async (a, b) => { const q = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 400 }] }); await q('touchStart', a); for (let i = 1; i <= 8; i++) { await q('touchMove', a + (b - a) * i / 8); await wait(16) } await q('touchEnd'); await wait(800) }
const back = async () => { await pg.evaluate(() => appBack()); await wait(150) }

await pg.goto(B); await shot('00-vazia')
const folder = o => pg.evaluate(o => { fakeFound = JSON.stringify(o); appFound() }, o)
await t('pasta: botão abre o seletor de pasta', async () => { await pg.locator('.cta').tap(); await shot('20-adicionar'); await pg.locator('[data-x=folder]').tap(); eq(await pg.evaluate(() => uiLog.at(-1)[0]), 'ui.folder') })
await t('pasta: lista, zip desmarcado, confirma só os escolhidos', async () => {
    await folder({ files: [{ i: 0, name: 'A 10.cbr', dir: 'HQs/', size: 52e6 }, { i: 1, name: 'A 2.cbz', dir: 'HQs/', size: 31e6 }, { i: 2, name: 'x.zip', dir: '', size: 9e6 }, { i: 3, name: 'l.epub', dir: 'Livros/', size: 0 }], other: { pdf: 2 }, error: '' })
    await shot('21-pasta'); eq(await pg.locator('[data-go]').innerText(), 'Adicionar 3 (83 MB)'); await pg.locator('.files label', { hasText: 'A 10' }).tap(); await pg.locator('[data-go]').tap(); eq(await pg.evaluate(() => uiLog.at(-1)), ['ui.take', '1,3', ''])
})
await t('pasta sem compatíveis explica o que viu', async () => { await folder({ files: [], other: { pdf: 7, jpg: 2 }, error: '' }); if (!/pdf \(7\), jpg \(2\)/.test(await pg.locator('#sheet').innerText())) throw Error('sem detalhe'); await back() })
await t('pasta REAL: acha em subpastas, importa e abre a página', async () => {
    const R = `${OUT}/pasta`; fs.rmSync(R, { recursive: true, force: true })
    for (const d of ['HQs/Série Á/vol 1', 'Livros', 'vazia', '.oculta']) fs.mkdirSync(`${R}/${d}`, { recursive: true })
    const cp = (a, b) => fs.copyFileSync(`${FX}/${a}`, `${R}/${b}`)
    cp('quadrinho.cbr', 'HQs/Série Á/vol 1/Edição #1 (2020) & cia.CBR'); cp('manga.cbz', 'HQs/manga.cbz'); cp('livro.epub', 'Livros/livro.epub'); cp('livro.mobi', 'raiz.mobi'); cp('livro.azw3', '.oculta/x.azw3'); fs.writeFileSync(`${R}/leia.doc`, 'x'); fs.writeFileSync(`${R}/bloqueada`, 'x')
    await fetch(`${B}/__scan?${encodeURIComponent(R)}`); await pg.evaluate(() => appFound()); await shot('22-pasta-real')
    eq(await pg.locator('.files label').count(), 4); if (!/bloqueada/.test(await pg.locator('#sheet').innerText())) throw Error('não avisou da pasta ilegível')
    await pg.locator('[data-go]').tap(); const idx = await pg.evaluate(() => uiLog.at(-1)[1]); await fetch(`${B}/__take?${idx}`); await pg.evaluate(async () => { await appImported() })
    const l = await lib(); eq(l.map(i => i.fmt).sort(), ['CBR', 'CBZ', 'EPUB', 'MOBI'])
    await openIt('Edição #1 (2020) & cia'); await wait(700); if (!await pg.locator('.stage img').evaluate(i => i.naturalWidth)) throw Error('página não abriu'); await back()
    await fetch(`${B}/__scan?${encodeURIComponent(R)}`); await pg.evaluate(() => appFound()); eq(await pg.locator('#sheet').isVisible(), false)
    for (const i of await lib()) { await pg.locator(`[data-m="${i.id}"]`).tap(); await pg.locator('[data-x=del]').tap(); await pg.locator('[data-y]').tap() }
    eq((await lib()).length, 0)
})
await t('pasta de imagens: 26 JPG viram um quadrinho em ordem, sem duplicar', async () => {
    const R = `${OUT}/Meu Gibi`; fs.rmSync(R, { recursive: true, force: true }); fs.mkdirSync(`${R}/Cap 2`, { recursive: true }); fs.mkdirSync(`${R}/com cbz`)
    for (let i = 1; i <= 26; i++) fs.copyFileSync(`${FX}/pg/pag${(i - 1) % 24 + 1}.jpg`, `${R}/pag${i}.jpg`)
    for (const i of [1, 2, 10]) { fs.copyFileSync(`${FX}/pg/pag${i}.jpg`, `${R}/Cap 2/${i}.jpg`); fs.copyFileSync(`${FX}/pg/pag${i}.jpg`, `${R}/com cbz/capa${i}.jpg`) }
    fs.copyFileSync(`${FX}/manga.cbz`, `${R}/com cbz/m.cbz`)
    const scan = async () => { await fetch(`${B}/__scan?${encodeURIComponent(R)}`); await pg.evaluate(() => appFound()) }
    const go = async () => { await pg.locator('[data-go]').tap(); const idx = await pg.evaluate(() => uiLog.at(-1)[1]); await fetch(`${B}/__take?${idx}`); await pg.evaluate(async () => { await appImported() }) }
    await scan(); await shot('23-pasta-imagens'); eq(await pg.locator('.files input').evaluateAll(l => l.filter(x => x.checked).length), 3); await go()
    eq((await lib()).map(i => [i.title, i.pages, i.cover]).sort(), [['Meu Gibi', 26, true], ['Meu Gibi - Cap 2', 3, true], ['Série Teste #3: Início', 24, true]].sort())
    const g = (await lib()).find(i => i.title === 'Meu Gibi'), same = async (n, f) => Buffer.compare(Buffer.from(await (await fetch(`${B}/page/${g.id}/${n}`)).arrayBuffer()), fs.readFileSync(f)) === 0
    eq([await same(1, `${R}/pag2.jpg`), await same(9, `${R}/pag10.jpg`), await same(25, `${R}/pag26.jpg`)], [true, true, true])
    await openIt('Meu Gibi'); await wait(700); if (!await pg.locator('.stage img').evaluate(i => i.naturalWidth)) throw Error('não abriu'); await shot('24-gibi'); await back()
    await scan(); eq(await pg.locator('.files label').count(), 1); await back()
    for (const i of await lib()) { await pg.locator(`[data-m="${i.id}"]`).tap(); await pg.locator('[data-x=del]').tap(); await pg.locator('[data-y]').tap() }
})
await t('importa CBR (RAR5), CBR sólido, CBZ, EPUB, MOBI, AZW3', async () => {
    await imp('quadrinho.cbr', 'solido.cbr', 'manga.cbz', 'livro.epub', 'livro.mobi', 'livro.azw3')
    eq((await lib()).map(i => [i.fmt, i.title, i.pages ?? 0, i.cover]), [['CBR', 'quadrinho', 24, true], ['CBR', 'solido', 24, true], ['CBZ', 'Série Teste #3: Início', 24, true], ['EPUB', 'O Porto das Marés', 0, true], ['MOBI', 'O Porto das Marés', 0, true], ['AZW3', 'O Porto das Marés', 0, true]])
})
await t('reimportar não duplica', async () => { await imp('manga.cbz'); eq((await lib()).length, 6) })
await t('pasta: não relista o que já existe', async () => { const i = (await lib())[2]; await folder({ files: [{ i: 0, name: i.name, dir: '', size: i.size }], other: {}, error: '' }); eq(await pg.locator('#sheet').isVisible(), false) })
for (const [f, m] of [['cortado.cbr', /corrompido/], ['cortado.cbz', /corrompido/], ['nada.cbz', /não reconhecido/], ['senha.cbr', /senha/], ['drm.epub', /DRM/], ['drm.mobi', /DRM/]])
    await t(`recusa ${f}`, async () => { await imp(f); const x = await pg.locator('#sheet').innerText(); if (!m.test(x)) throw Error(x); await back(); eq((await lib()).length, 6) })
errs.length = 0
await wait(4500); await shot('01-biblioteca')
await t('busca sem acento e filtro', async () => { await pg.fill('.search', 'mares'); eq(await pg.locator('.item').count(), 3); await pg.fill('.search', ''); await pg.locator('[data-f=CBR]').tap(); eq(await pg.locator('.item').count(), 2); await pg.locator('[data-f=Todos]').tap() })

await t('quadrinho: toque avança, volta e ordem natural', async () => {
    await openIt('quadrinho'); await wait(2300); await tap(380); await tap(380); await tap(20); await chrome(true)
    if (!/Página 2 de 24/.test(await pos())) throw Error(await pos()); eq(await pg.locator('.stage img').getAttribute('src').then(s => s.split('/').pop()), '1'); await shot('02-quadrinho')
})
await t('modo duplo: capa só, pares, página larga sozinha', async () => {
    await pg.locator('#reader [data-a=set]').tap(); await shot('03-ajustes'); await pg.locator('[data-v=double]').tap(); await back(); await chrome(false)
    const seen = []; for (let i = 0; i < 4; i++) { seen.push(await pg.locator('.stage img').evaluateAll(l => l.map(x => +x.getAttribute('src').split('/').pop() + 1))); await tap(380) }
    await tap(20); await tap(20); seen.push(await pg.locator('.stage img').evaluateAll(l => l.map(x => +x.getAttribute('src').split('/').pop() + 1)))
    eq(seen, [[2, 3], [4, 5], [6], [7, 8], [6]]); await tap(20); await shot('04-dupla')
})
await t('quadrinho: deslizar', async () => { const a = await pos(); await swipe(330, 60); const b = await pos(); await swipe(60, 330); if (a === b) throw Error('não virou'); eq(a, await pos()) })
await t('zoom por toque duplo', async () => { await pg.touchscreen.tap(200, 300); await wait(60); await pg.touchscreen.tap(200, 300); await wait(400); const x = await pg.locator('.sheetpg').getAttribute('style'); if (!/scale\(2.5\)/.test(x)) throw Error(x); await pg.touchscreen.tap(200, 300); await wait(60); await pg.touchscreen.tap(200, 300); await wait(400) })
await t('rolagem contínua, memória limitada e posição mantida', async () => {
    await chrome(true); await pg.locator('#reader [data-a=set]').tap(); await pg.locator('[data-v=scroll]').tap(); await back(); await wait(2700)
    await pg.evaluate(() => { const s = document.querySelector('.strip'); s.scrollTop = s.scrollHeight * .6 }); await wait(900)
    const n = await pg.locator('.strip img').count(); if (n > 10) throw Error(n + ' imagens'); const p = await pos(); await shot('05-continua'); await back(); await openIt('quadrinho'); await wait(2800)
    const q = await pos(); eq(p, q); await pg.evaluate(() => { const s = document.querySelector('.strip'); s.dispatchEvent(new Event('wheel')); s.scrollTop = s.scrollHeight }); await wait(700); if (!/100%/.test(await pos())) throw Error(await pos()); return p.replace(/\n/g, ' ') + `, ${n} imagens`
})
await back()
await t('mangá: ComicInfo define sentido, toque à esquerda avança', async () => { await pg.evaluate(() => { }); const i = await openIt('Série Teste #3: Início'); await wait(2700); await chrome(true); await pg.locator('#reader [data-a=set]').tap(); eq(await pg.locator('[data-k=rtl] [aria-pressed=true]').innerText(), 'Mangá'); await pg.locator('[data-v=single]').tap(); await back(); await chrome(false); await tap(20); await chrome(true); if (!/Página 2/.test(await pos())) throw Error(await pos()); await back() })

const body = () => pg.frames().filter(f => f.url().startsWith('blob:')).at(-1)
const select = word => body().evaluate(w => { const it = document.createTreeWalker(document.body, 4); let n; while (n = it.nextNode()) { const r = document.createRange(), i = n.data.indexOf(w); if (i < 0) continue; r.setStart(n, i); r.setEnd(n, i + w.length); const b = r.getBoundingClientRect(), off = frameElement.getBoundingClientRect().left; if (b.left + off < 0 || b.left + off > 400) continue; const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true } return false }, word)
for (const fmt of ['EPUB', 'MOBI', 'AZW3']) {
    await t(`${fmt}: abre, imagem interna, sumário, vira página`, async () => {
        await openIt('O Porto das Marés', fmt); await pg.waitForSelector('.spin', { state: 'detached', timeout: 15000 }); await wait(600)
        await chrome(true); await pg.locator('#reader [data-a=toc]').tap(); const n = await pg.locator('#sheet .li').count(); if (n < 5) throw Error('sumário ' + n)
        await pg.locator('#sheet .li', { hasText: 'Capítulo 1' }).first().tap(); await wait(900)
        const im = await body().evaluate(() => [...document.images].map(i => i.naturalWidth)); if (!im.some(x => x > 0)) throw Error('imagens ' + im)
        if (fmt === 'EPUB') await shot('06-livro')
        await chrome(true); const a = await pos(); await chrome(false); await tap(380); await tap(380); await tap(380); await chrome(true); const b = await pos(); if (a === b) throw Error('não virou ' + a); await chrome(false); return `${a} → ${b}`.replace(/\n/g, ' ')
    })
    await t(`${fmt}: destaque com nota persiste após reabrir`, async () => {
        eq(await select('capitão contava'), true); await wait(600); if (fmt === 'EPUB') await shot('07-selecao')
        await pg.locator('[data-s=note]').tap(); await pg.fill('#sheet textarea', 'Checar *este* trecho'); if (fmt === 'EPUB') await shot('08-nota'); await pg.locator('[data-x=ok]').tap(); await wait(300)
        await back(); await openIt('O Porto das Marés', fmt); await pg.waitForSelector('.spin', { state: 'detached' }); await wait(900)
        const d = await pg.evaluate(id => 0); if (fmt === 'EPUB') await shot('09-destaque')
        await chrome(true); await pg.locator('#reader [data-a=notes]').tap(); if (!/capitão contava/.test(await pg.locator('#sheet').innerText())) throw Error('sem nota')
        await pg.locator('[data-x=save]').tap(); const md = (await pg.evaluate(() => uiLog.filter(x => x[0] === 'ui.save').at(-1))); if (fmt === 'EPUB') console.log('---\n' + md[1] + '\n' + md[2] + '---')
        if (!/^# O Porto/.test(md[2]) || !/> capitão contava/.test(md[2]) || !/\*\*Nota:\*\* Checar \\\*este/.test(md[2])) throw Error(md[2]); await back(); await chrome(false)
    })
    if (fmt !== 'AZW3') await back()
}
await t('dicionário pelo Wikcionário e cache offline', async () => {
    const w = async () => { await select('porto'); await wait(500); await pg.locator('[data-s=def]').tap(); await wait(500); const x = await pg.locator('#sheet .def.on-d').innerText(); await back(); return x }
    const a = await w(); if (!/navios atracam/.test(a) || /levo/.test(a)) throw Error(a); online = false; const b = await w(); eq(a, b)
    await select('estrelas'); await wait(500); await pg.locator('[data-s=def]').tap(); await wait(500); if (!/Sem conexão/.test(await pg.locator('#sheet').innerText())) throw Error('sem aviso'); await back()
})
await t('dicionário StarDict offline, plural "canções" → "canção"', async () => { await imp('dic.zip'); await select('canções'); await wait(500); await pg.locator('[data-s=def]').tap(); await wait(400); const x = await pg.locator('#sheet').innerText(); if (!/ser cantada/.test(x)) throw Error(x); await shot('10-dicionario'); await back(); eq((await lib()).length, 6) })
await t('livro: deslizar vira exatamente uma página', async () => { const f = () => pg.evaluate(() => 0).then(pos); const a = await f(); await swipe(330, 60); const b = await f(); await swipe(60, 330); const c = await f(); if (a === b) throw Error('não virou'); eq(a, c) })
await t('busca no livro', async () => { await chrome(true); await pg.locator('#reader [data-a=find]').tap(); await pg.fill('#sheet input', 'parágrafo 4.7'); await pg.locator('#sheet input').press('Enter'); await wait(900); eq(await pg.locator('#sheet .li').count(), 1); await pg.locator('#sheet .li').tap(); await wait(800); if (await pg.locator('.sel').isVisible()) await back() })
const cs = () => body().evaluate(() => { const p = document.querySelector('p'), c = getComputedStyle(p); return { cor: c.color, tam: getComputedStyle(document.documentElement).fontSize, fonte: c.fontFamily, al: c.textAlign, peso: c.fontWeight, let: c.letterSpacing } })
const razao = (a, b) => { const L = s => { const [r, g, b] = s.match(/\d+/g).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b }, x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
const pagina = () => pg.evaluate(() => getComputedStyle(document.querySelector('foliate-view')).backgroundColor)
const fmt_ = async () => { await chrome(true); await pg.locator('#reader [data-a=set]').tap() }
await t('formatação: as 8 fontes embutidas carregam no livro', async () => {
    await fmt_(); await shot('40-texto')
    for (const f of ['literata', 'merriweather', 'lora', 'bitter', 'inter', 'atkinson', 'dislexia', 'mono']) { await pg.locator(`[data-f=${f}]`).tap(); await wait(350); const r = await body().evaluate(async () => { await document.fonts.ready; const fam = getComputedStyle(document.querySelector('p')).fontFamily.split(',')[0]; return [fam, [...document.fonts].some(x => x.status === 'loaded' && x.family.replace(/"/g, '') === fam.replace(/"/g, ''))] }); if (!r[1] || !/CF /.test(r[0])) throw Error(f + ' ' + r) }
    await pg.locator('[data-f=literata]').tap(); await pg.locator('[data-k=weight] [data-v="700"]').tap(); await pg.locator('[data-k=align] [data-v=esq]').tap(); await pg.locator('[data-k=letter] [data-v="0.07"]').tap(); await pg.locator('[data-z="1"]').tap(); await wait(300); const c = await cs(); eq([c.peso, c.al, c.tam, parseFloat(c.let) > 1], ['700', 'left', '20px', true])
    await pg.locator('[data-k=weight] [data-v=livro]').tap(); await pg.locator('[data-k=letter] [data-v="0"]').tap()
})
await t('cores: em toda página o texto automático tem contraste ≥ 7', async () => {
    await pg.locator('.tabs [data-v=cores]').tap(); const out = []; for (const h of await pg.locator('.sw[data-k=page] [style]:not(.mix)').evaluateAll(l => l.map(x => x.dataset.c))) { await pg.locator(`.sw[data-k=page] [data-c="${h}"]`).tap(); await wait(120); const r = razao((await cs()).cor, await pagina()); out.push(r.toFixed(1)); if (r < 6.95) throw Error(h + ' ' + r) } await shot('41-cores'); return out.join(' ')
})
await t('cores: texto ruim é corrigido, bom é mantido', async () => {
    await pg.locator('.sw[data-k=page] [data-c="#000000"]').tap(); await pg.locator('.sw[data-k=text] [data-c="#1d3a5f"]').tap(); await wait(200); const r = razao((await cs()).cor, await pagina()); if (r < 4.45) throw Error(r); if (!/foi ajustada/.test(await pg.locator('[data-note]').innerText())) throw Error('sem aviso')
    await pg.locator('.sw[data-k=text] [data-c="#ffc766"]').tap(); await wait(200); eq((await cs()).cor, 'rgb(255, 199, 102)')
})
await t('cores: personalizada em qualquer tom continua legível; fundo separado da página', async () => {
    await pg.locator('.sw[data-k=page] .mix').tap(); let min = 99
    for (const [h, s, l] of [[0, 100, 50], [60, 100, 50], [210, 60, 45], [120, 40, 55], [300, 80, 60], [30, 20, 50]]) { await pg.evaluate(v => { const g = document.querySelector('.hsl'); ['h', 's', 'l'].forEach((k, i) => g.querySelector(`[data-h=${k}]`).value = v[i]); g.dispatchEvent(new Event('input')) }, [h, s, l]); await wait(100); min = Math.min(min, razao((await cs()).cor, await pagina())) }
    if (min < 4.45) throw Error(min); await pg.locator('.sw[data-k=page] [data-c="#f4e9d3"]').tap(); await pg.locator('.sw[data-k=text] [data-c=auto]').tap(); await pg.locator('.sw[data-k=around] [data-c="#16202e"]').tap(); await wait(300); await shot('42-fundo'); eq([await pagina(), await pg.evaluate(() => getComputedStyle(document.querySelector('#reader')).backgroundColor)], ['rgb(244, 233, 211)', 'rgb(22, 32, 46)']); await back(); await chrome(false); await shot('43-livro'); return 'mínimo ' + min.toFixed(1)
})
await t('formatação persiste ao reabrir e rolagem', async () => { const a = await cs(); await back(); await openIt('O Porto das Marés', 'AZW3'); await pg.waitForSelector('.spin', { state: 'detached' }); await wait(700); eq(await cs(), a); await fmt_(); await pg.locator('.sw[data-k=page] [data-c="#000000"]').tap(); await pg.locator('.sw[data-k=around] [data-c=igual]').tap(); await pg.locator('.tabs [data-v=pagina]').tap(); await pg.locator('[data-v=scrolled]').tap(); await wait(400); await back(); await wait(300); await chrome(false) })
await t('tradução: divide, mostra, troca idioma, limite e Google Tradutor', async () => {
    let mode = 'ok'; const asked = []; await cx.route(/mymemory/, r => { const u = new URL(r.request().url()); asked.push([u.searchParams.get('langpair'), Buffer.byteLength(u.searchParams.get('q'))]); return mode === 'off' ? r.abort() : r.fulfill({ json: mode === 'ok' ? { responseData: { translatedText: 'Texto &quot;traduzido&quot;' }, responseStatus: 200 } : { quotaFinished: true, responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL' }, responseStatus: 429 }, headers: { 'access-control-allow-origin': '*' } }) })
    await select('estrelas'); await wait(500); await shot('30-barra'); await pg.locator('[data-s=tr]').tap(); await wait(400); eq(await pg.locator('.tr').innerText(), 'Texto "traduzido"'); eq(asked.at(-1)[0], 'pt-br|en'); await shot('31-traducao')
    await pg.locator('[data-k=from] [data-v=en]').tap(); await pg.locator('[data-k=to] [data-v=pt]').tap(); await wait(300); eq(asked.at(-1)[0], 'en|pt-br')
    mode = 'lim'; await pg.locator('[data-k=from] [data-v=es]').tap(); await wait(300); if (!/limite diário/.test(await pg.locator('.tr').innerText())) throw Error('limite'); mode = 'off'; await pg.locator('[data-k=from] [data-v=fr]').tap(); await wait(300); if (!/Verifique a internet/.test(await pg.locator('.tr').innerText())) throw Error('offline')
    await pg.locator('[data-x=g]').tap(); eq(await pg.evaluate(() => uiLog.at(-1).slice(0, 2)), ['ui.translate', 'estrelas']); if (asked.some(a => a[1] > 500)) throw Error('pedido grande'); await back()
})
await t('voz: fala em ordem, enfileira, marca a frase, pausa e retoma', async () => {
    await chrome(true); await pg.locator('#reader [data-a=toc]').tap(); await pg.locator('#sheet .li', { hasText: 'Capítulo 2' }).first().tap(); await wait(700)
    const log = () => pg.evaluate(() => uiLog.filter(x => x[0] === 'ui.speak').map(x => x[1]))
    await pg.evaluate(() => { uiLog = []; window.falas = []; voz = (a, b, c) => falas.push([b, c]) })
    await chrome(true); await pg.locator('#reader [data-a=hear]').tap(); await wait(500); eq((await log()).length, 1); eq((await log())[0], 'Capítulo 2')
    const ev = e => pg.evaluate(e => appSpeech(e, falas.at(-1)[0]), e); const conf = await pg.evaluate(() => falas[0][1]); eq(conf, 'pt-BR|1|1')
    await ev('start'); await wait(200); eq((await log()).length, 2); await ev('start'); await wait(200); const l = await log(); eq(l.slice(1, 3), ['Parágrafo 2.1.', 'O velho capitão contava estrelas enquanto as canções do porto atravessavam a noite.']); await shot('32-voz')
    await pg.locator('[data-v=play]').tap(); eq(await pg.evaluate(() => uiLog.at(-1)[0]), 'ui.speakStop'); await ev('start'); eq((await log()).length, 3); await pg.locator('[data-v=play]').tap(); eq((await log()).at(-1), 'Parágrafo 2.1.')
    await pg.evaluate(() => appSpeech('lost', '')); eq(await pg.locator('[data-v=play]').getAttribute('aria-label'), 'Continuar')
})
await t('voz: lê até o fim do livro sozinha, virando páginas e capítulos', async () => {
    const r = await pg.evaluate(async () => { const said = []; let last = Date.now(); voz = (a, b, c) => { last = Date.now(); if (c.endsWith('|1')) window.q = Promise.resolve(); q = q.then(async () => { appSpeech('start', b); said.push(a); await new Promise(r => setTimeout(r, 4)); appSpeech('done', b) }) }; document.querySelector('[data-v=play]').click(); while (Date.now() - last < 2500) await new Promise(r => setTimeout(r, 100)); return said })
    console.log('   fim:', r.slice(-7).join(' | ')); eq(r.filter(x => /^Capítulo/.test(x)).slice(0, 3), ['Capítulo 3', 'Capítulo 4', 'Capítulo 5']); eq(r.filter(x => /^Parágrafo/.test(x)).length, 60); eq(await pg.locator('.player').count(), 0); return r.length + ' frases'
})
await t('página curta: tocar na área vazia abre o menu', async () => { await chrome(false); await pg.touchscreen.tap(200, 700); await wait(400); eq(await pg.evaluate(() => document.querySelector('#reader').classList.contains('off')), false); await pg.touchscreen.tap(200, 700); await wait(400) })
await t('voz no modo páginas: começa na página visível e marca a frase', async () => { await chrome(true); await pg.locator('#reader [data-a=set]').tap(); await pg.locator('.tabs [data-v=pagina]').tap(); await pg.locator('[data-v=paginated]').tap(); await back(); await wait(300); await chrome(true); await pg.locator('#reader [data-a=toc]').tap(); await pg.locator('#sheet .li', { hasText: 'Capítulo 3' }).first().tap(); await wait(700); await tap(380); await tap(380); await pg.evaluate(() => { voz = null; uiLog = [] }); await chrome(true); await pg.locator('#reader [data-a=hear]').tap(); await wait(500); const m = await pg.evaluate(() => [...document.querySelector('foliate-view').renderer.getContents()[0].overlayer.element.querySelectorAll('rect')].map(e => { const b = e.getBoundingClientRect(); return b.x > 0 && b.right < 400 && b.width > 20 })); if (!m.length || !m.some(Boolean)) throw Error('sem marca ' + m); await back(); await chrome(true); await pg.locator('#reader [data-a=set]').tap(); await pg.locator('[data-v=scrolled]').tap(); await back(); await chrome(true); await pg.locator('#reader [data-a=toc]').tap(); await pg.locator('#sheet .li').last().tap(); await wait(600); await chrome(false) })
await t('voz ausente orienta a instalar', async () => { await chrome(true); await pg.locator('#reader [data-a=hear]').tap(); await wait(300); await pg.evaluate(() => { voz = null; appSpeech('novoice', '') }); await pg.locator('#sheet .pri').tap(); eq(await pg.evaluate(() => uiLog.at(-1)[0]), 'ui.voiceData') })
await back()
await t('quadro a quadro em páginas reais, ida, volta e sentido mangá', async () => {
    await imp('quadros.cbz'); await openIt('quadros'); await wait(2300); await chrome(true); await pg.locator('#reader [data-a=set]').tap(); await pg.locator('[data-v=panel]').tap(); await wait(300); await shot('33-ajuste'); await back(); await wait(600); await chrome(false)
    const st = async () => (await pos()).split('\n')[0]; const seq = [await st()]; for (let i = 0; i < 8; i++) { await tap(380); seq.push(await st()); if (i === 1) await shot('34-quadro') }
    eq(seq, ['Página 1 de 3', ...[1, 2, 3, 4, 5].map(i => `Página 1 de 3, quadro ${i} de 5`), 'Página 2 de 3', 'Página 3 de 3', 'Página 3 de 3, quadro 1 de 7'])
    for (let i = 0; i < 3; i++) await tap(20); eq(await st(), 'Página 1 de 3, quadro 5 de 5'); await tap(20); await tap(20); await tap(20)
    const fit = await pg.evaluate(() => { const i = document.querySelector('.sheetpg img'), r = i.getBoundingClientRect(), c = getComputedStyle(i).clipPath.match(/[\d.]+/g).map(Number), k = r.width / i.offsetWidth; return [r.left + c[3] * k, r.right - c[1] * k, r.top + c[0] * k, r.bottom - c[2] * k].map(Math.round) })
    if (fit[0] < -1 || fit[1] > 401 || fit[2] < -1 || fit[3] > 821 || (fit[1] - fit[0] < 398 && fit[3] - fit[2] < 818)) throw Error('enquadramento ' + fit)
    const box = () => pg.evaluate(() => getComputedStyle(document.querySelector('.sheetpg img')).clipPath); const a = await box(); await chrome(true); await pg.locator('#reader [data-a=set]').tap(); await pg.locator('[data-k=rtl] [data-v=true]').tap(); await wait(400); await back(); await chrome(false); await tap(20); await tap(20); const b = await box(); if (a === b) throw Error('mangá não inverteu'); return `quadro em ${fit}`
})
await t('quadros: girar a tela reenquadra', async () => { await pg.setViewportSize({ width: 820, height: 400 }); await wait(400); const r = await pg.evaluate(() => { const i = document.querySelector('.sheetpg img'), b = i.getBoundingClientRect(), c = getComputedStyle(i).clipPath.match(/[\d.]+/g).map(Number), k = b.width / i.offsetWidth; return Math.round(b.bottom - c[2] * k - b.top - c[0] * k) }); await pg.setViewportSize({ width: 400, height: 820 }); if (r > 401) throw Error(r); await back() })
await t('câmera: na rolagem a HQ vai até o topo; nas páginas e livros há recuo', async () => {
    await pg.evaluate(() => appInsets('44,0,0,0')); const top = s => pg.evaluate(s => Math.round(document.querySelector(s).getBoundingClientRect().top), s)
    await openIt('quadrinho'); await wait(500); await chrome(true); await pg.locator('#reader [data-a=set]').tap(); await pg.locator('[data-v=scroll]').tap(); await back(); await wait(2700); await chrome(false)
    await pg.evaluate(() => { const s = document.querySelector('.strip'); s.dispatchEvent(new Event('wheel')); s.scrollTop = 0 }); await wait(300); eq([await top('.strip'), await top('.pg')], [0, 44])
    await pg.evaluate(() => document.querySelector('.strip').scrollTop = 900); await wait(500); eq(await pg.evaluate(() => document.elementFromPoint(200, 5).tagName), 'IMG'); await shot('50-camera')
    await chrome(true); eq(await pg.evaluate(() => document.querySelector('[data-a=x]').getBoundingClientRect().top >= 44), true); await pg.locator('#reader [data-a=set]').tap(); await pg.locator('[data-v=single]').tap(); await back(); await wait(400); eq(await top('.stage'), 44); await back()
    await openIt('O Porto das Marés', 'EPUB'); await pg.waitForSelector('.spin', { state: 'detached' }); await wait(500); eq(await top('foliate-view'), 44); await back(); await pg.evaluate(() => appInsets('0,0,0,0'))
})
await t('plano: dias, horário, % por dia, previsão e lembrete', async () => {
    const at = async s => { await pg.clock.setFixedTime(new Date(s + '-03:00')); }, alarm = async s => (await (await fetch(`${B}/__alarm?${+new Date(s + '-03:00')}`)).text()).split(';'), when = ms => new Date(+ms).toLocaleString('sv', { timeZone: 'America/Sao_Paulo' }).slice(0, 16)
    await at('2026-12-28T10:00:00'); await pg.reload(); await wait(300) // segunda-feira
    await pg.evaluate(() => { const l = JSON.parse(Native.call('get', 'library', '', '')); l.items = l.items.slice(0, 6); for (const i of l.items) { i.progress = 0; i.pos = null; delete i.day } Native.call('put', 'library', JSON.stringify(l), '') }); await pg.goto('about:blank'); await pg.goto(B)
    const q = (await lib()).find(i => i.title === 'quadrinho'); await pg.locator(`[data-m="${q.id}"]`).tap(); await pg.locator('[data-x=plan]').tap(); await shot('60-plano')
    if (!/Seg, qua e sex, às 20:00. 10% por dia \(cerca de 2 páginas\). Você termina por volta de 18 jan/.test(await pg.locator('.sum').innerText())) throw Error(await pg.locator('.sum').innerText())
    await pg.locator('[data-t=h]').selectOption('21'); await pg.locator('[data-t=m]').selectOption('30'); await pg.locator('[data-x=ok]').tap(); eq(await pg.evaluate(() => uiLog.at(-1).slice(0, 2)), ['ui.notify', 'ask'])
    let a = await alarm('2026-12-28T10:00:00'); eq([when(a[0]), a[1], a[2]], ['2026-12-28 21:30', 'quadrinho', 'Meta: 10% (cerca de 2 páginas)']); eq(when((await alarm('2026-12-28T21:30:00'))[0]), '2026-12-30 21:30'); await wait(4500); await shot('61-hoje')
    if (!/Hoje: 0% de 10%/.test(await pg.locator('.today').innerText())) throw Error(await pg.locator('.today').innerText())
})
await t('plano: ler cumpre a meta e silencia o lembrete do dia; dia perdido acumula', async () => {
    const at = s => pg.clock.setFixedTime(new Date(s + '-03:00')), alarm = async s => new Date(+(await (await fetch(`${B}/__alarm?${+new Date(s + '-03:00')}`)).text()).split(';')[0]).toLocaleString('sv', { timeZone: 'America/Sao_Paulo' }).slice(0, 16)
    await pg.locator('.today [data-o]').tap(); await wait(600); await chrome(false); await tap(380); if (!/hoje 4,3% de 10%/.test(await pos())) throw Error(await pos()); await tap(380); await tap(380); if (!/meta de hoje cumprida/.test(await pos())) throw Error(await pos()); await back()
    eq(await alarm('2026-12-28T12:00:00'), '2026-12-30 21:30'); if (!/cumprida/.test(await pg.locator('.today').innerText())) throw Error('hoje')
    await at('2026-12-29T10:00:00'); await pg.reload(); await wait(300); eq(await pg.locator('.today').count(), 0) // terça não é dia
    await at('2027-01-01T10:00:00'); await pg.reload(); await wait(300); if (!/0% de 17%/.test(await pg.locator('.today').innerText())) throw Error(await pg.locator('.today').innerText()) // quarta perdida: 30% esperados - 13% lidos
    await pg.locator('.today [data-p]').tap(); await pg.locator('[data-k=carry] [data-v=false]').tap(); await pg.locator('[data-x=ok]').tap(); await wait(200); if (!/0% de 10%/.test(await pg.locator('.today').innerText())) throw Error('manter')
})
await t('plano: prazo final divide o que falta e valida datas; notificação abre a leitura', async () => {
    await pg.locator('.today [data-p]').tap(); await pg.locator('[data-k=mode] [data-v=date]').tap(); await pg.locator('[data-u=d]').selectOption('15'); await pg.locator('[data-u=m]').selectOption('0'); await pg.locator('[data-u=y]').selectOption('2027'); if (!/São 7 dias de leitura: 12% por dia/.test(await pg.locator('.sum').innerText())) throw Error(await pg.locator('.sum').innerText()); await shot('62-prazo')
    await pg.locator('.days button').evaluateAll(l => l.filter(x => x.ariaPressed === 'true').forEach(x => x.click())); eq(await pg.locator('[data-x=ok]').isDisabled(), true); await pg.locator('[data-d="5"]').tap(); await pg.locator('[data-x=ok]').tap(); await wait(200); if (!/0% de 29%/.test(await pg.locator('.today').innerText())) throw Error(await pg.locator('.today').innerText())
    const q = (await lib()).find(i => i.plan); await pg.evaluate(id => { abrir = id; appOpen() }, q.id); await wait(500); eq(await pg.locator('#reader h1').innerText(), 'quadrinho'); await back()
    await pg.evaluate(() => appNotify(false)); if (!/bloqueando/.test(await pg.locator('#sheet').innerText())) throw Error('aviso'); await back()
    await pg.locator('[data-a=plans]').tap(); await shot('63-planos'); await pg.locator('#sheet [data-p]').first().tap(); await pg.locator('[data-x=del]').tap(); eq((await (await fetch(`${B}/__alarm?0`)).text()), '-1')
})
await t('plano: ao concluir a edição, segue para a próxima', async () => {
    await imp(...[1, 2].map(n => `Heróis - Mundo - 0${n} (2024).cbz`)); await pg.locator('[data-a=plans]').tap(); await pg.locator('#sheet .li', { hasText: 'edição 1' }).tap(); await pg.locator('[data-x=ok]').tap(); await wait(200)
    await pg.evaluate(() => 0); await pg.locator('.today [data-o]').tap(); await wait(600); await chrome(false); await tap(380); await tap(380); await back(); await wait(200)
    eq((await lib()).slice(6).map(i => [i.series ?? i.title.slice(-9), !!i.plan]), [['01 (2024)', false], ['02 (2024)', true]].map(x => x)); 
    for (const i of (await lib()).slice(6)) await pg.evaluate(id => Native.call('delete', id, '', ''), i.id)
    await pg.evaluate(() => { const l = JSON.parse(Native.call('get', 'library', '', '')); l.items = l.items.slice(0, 6); Native.call('put', 'library', JSON.stringify(l), '') }); await pg.clock.setFixedTime(new Date()); await pg.goto('about:blank'); await pg.goto(B)
})
const setT = async v => { await chrome(true); await pg.locator('#reader [data-a=set]').tap(); for (const x of v) await pg.locator(`#sheet ${x}`).tap(); await wait(200); await back(); await wait(300) }
const lido = () => pg.waitForSelector('.spin', { state: 'detached', timeout: 20000 })
await t('PDF: importa com capa e páginas; recusa senha e corrompido', async () => {
    await imp('livro.pdf', 'colunas.pdf', 'digitalizado.pdf'); const l = (await lib()).filter(i => i.fmt === 'PDF'); eq(l.map(i => [i.title, i.kind, i.cover, i.pages > 0]), [['livro', 'pdf', true, true], ['colunas', 'pdf', true, true], ['digitalizado', 'pdf', true, true]])
    for (const [f, m] of [['senha.pdf', /senha/], ['cortado.pdf', /corrompido/]]) { await imp(f); const x = await pg.locator('#sheet').innerText(); if (!m.test(x)) throw Error(x); await back() }
    errs.length = 0; await pg.locator('[data-f=PDF]').tap(); eq(await pg.locator('.item').count(), 3); await shot('70-estante-pdf'); await pg.locator('[data-f=Todos]').tap(); return l.map(i => i.pages).join('/') + ' páginas'
})
await t('PDF em páginas: rolagem, nitidez, sumário, busca, duplo e invertido', async () => {
    await openIt('livro'); await lido(); await wait(3200); const im = await pg.locator('.strip img').first().evaluate(i => [i.naturalWidth, i.clientWidth]); if (im[0] < 1100) throw Error('baixa resolução ' + im); if (await pg.locator('.strip img').count() > 8) throw Error('imagens demais'); await shot('71-paginas')
    await chrome(true); await pg.locator('#reader [data-a=toc]').tap(); await pg.locator('#sheet .li').first().waitFor(); eq(await pg.locator('#sheet .li').count(), 6); await pg.locator('#sheet .li').nth(3).tap(); await wait(900); const alvo = +(await pos()).match(/Página (\d+)/)[1]
    await chrome(true); await pg.locator('#reader [data-a=find]').tap(); await pg.fill('#sheet input', 'capitulo 4'); await pg.locator('#sheet input').press('Enter'); await wait(1500); eq(await pg.locator('#sheet .li').count(), 1); eq(+(await pg.locator('#sheet .li small').innerText()).match(/\d+/)[0], alvo); await pg.locator('#sheet .li').tap(); await wait(500)
    await setT(['[data-v=single]', '[data-k=night] [data-v=true]']); await wait(900); if (!/invert/.test(await pg.locator('.stage img').evaluate(i => getComputedStyle(i).filter))) throw Error('invertido'); await chrome(false); await tap(380); await wait(500); eq(+(await pos()).match(/Página (\d+)/)[1], alvo + 1); await shot('72-invertido')
    await setT(['[data-k=night] [data-v=false]']); return `capítulo 4 na página ${alvo}, imagem de ${im[0]} px`
})
await t('PDF: a página em leitura é desenhada antes das vizinhas', async () => {
    const volta = +(await pos()).match(/Página (\d+)/)[1]; await setT(['[data-v=scroll]']); await wait(1500); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
    const ordem = await pg.evaluate(async () => { const s = document.querySelector('.strip'), pgs = [...s.querySelectorAll('.pg')], out = []; s.dispatchEvent(new Event('wheel')); const ob = new MutationObserver(l => l.forEach(m => m.addedNodes.length && out.push(+m.target.dataset.n))); pgs.forEach(p => ob.observe(p, { childList: true })); s.scrollTop = pgs[27].offsetTop; const t = Date.now(); while (!out.length && Date.now() - t < 9000) await new Promise(r => setTimeout(r, 20)); return out })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); if (Math.abs(ordem[0] - 28) > 1) throw Error('primeira desenhada: ' + ordem); await wait(1500); await setT(['[data-v=single]']); await wait(600); await chrome(true)
    await pg.locator('#reader input[type=range]').evaluate((r, v) => { r.value = v; r.dispatchEvent(new Event('change')) }, volta); await wait(700); eq(+(await pos()).match(/Página (\d+)/)[1], volta); return 'primeira: ' + ordem[0]
})
await t('PDF em modo texto: mesmo ponto, parágrafos inteiros, sem cabeçalho nem hífen', async () => {
    const p0 = +(await pos()).match(/Página (\d+)/)[1]; await chrome(true); await pg.locator('#reader [data-a=text]').tap(); await wait(1500); await lido(); await wait(900); const p1 = +(await pos()).match(/Página (\d+)/)[1]; if (Math.abs(p1 - p0) > 1) throw Error(`${p0} → ${p1}`); await shot('73-texto')
    const bad = [], ps = []; const n = await pg.evaluate(() => document.querySelector('foliate-view').book.sections.length)
    for (let i = 0; i < n; i++) ps.push(...await pg.evaluate(async i => [...(await document.querySelector('foliate-view').book.sections[i].createDocument()).querySelectorAll('p,h2')].map(p => [p.tagName, p.textContent]), i))
    if (ps.some(x => /LIVRO DO PORTO/.test(x[1]))) bad.push('cabeçalho'); if (ps.some(x => /\p{L}[-\u00ad\u2010] ?\p{Ll}/u.test(x[1]))) bad.push('hífen'); if (ps.some(x => /^\d+$/.test(x[1]))) bad.push('número de página')
    const full = ps.filter(x => /^Marca \d+\.\d+\./.test(x[1])), ok = full.filter(x => { const m = x[1].match(/^Marca (\d+\.\d+)\./)[1]; return x[1].endsWith(`Fim ${m}.`) }).length; eq(ps.filter(x => x[0] === 'H2').map(x => x[1]), [1, 2, 3, 4, 5, 6].map(i => 'Capítulo ' + i)); if (bad.length || full.length !== 96 || ok < 93) throw Error(`${bad} ${ok}/${full.length} ` + full.filter(x => !/Fim [\d.]+$/.test(x[1])).map(x => x[1].slice(0, 12) + '…' + x[1].slice(-40)).join(' | '))
    return `página ${p0} → ${p1}, ${ok} de 96 parágrafos inteiros`
})
await t('PDF em modo texto: formatação, nota, voz, sumário e volta às páginas', async () => {
    await chrome(true); await pg.locator('#reader [data-a=toc]').tap(); await pg.locator('#sheet .li', { hasText: 'Capítulo 2' }).tap(); await wait(800); eq(await select('Marca 2.1'), true); await wait(500); await pg.locator('[data-s=note]').tap(); await pg.fill('#sheet textarea', 'nota pdf'); await pg.locator('[data-x=ok]').tap()
    await pg.evaluate(() => { uiLog = [] }); await chrome(true); await pg.locator('#reader [data-a=hear]').tap(); await wait(400); eq(await pg.evaluate(() => uiLog.find(x => x[0] === 'ui.speak')?.[1]), 'Capítulo 2'); await back()
    const p = +(await pos()).match(/Página (\d+)/)[1]; await chrome(true); await pg.locator('#reader [data-a=pages]').tap(); await wait(400); await lido().catch(() => { }); await wait(1200); eq(+(await pos()).match(/Página (\d+)/)[1], p); await chrome(true); await pg.locator('#reader [data-a=text]').tap(); await wait(1500); await lido(); await wait(500); await chrome(true); await pg.locator('#reader [data-a=notes]').tap(); if (!/Marca 2\.1[^]*nota pdf/.test(await pg.locator('#sheet').innerText())) throw Error('nota'); await back(); await back()
    await openIt('livro'); await wait(1500); await lido(); eq(await pg.locator('foliate-view').count(), 1); await back(); return 'página ' + p
})
await t('PDF em duas colunas mantém a ordem; digitalizado avisa que não tem texto', async () => {
    await openIt('colunas'); await lido(); await wait(800); await chrome(true); await pg.locator('#reader [data-a=text]').tap(); await wait(1200); await lido(); await wait(400); const x = await pg.evaluate(async () => (await document.querySelector('foliate-view').book.sections[0].createDocument()).body.textContent); eq([...x.matchAll(/Início (\d+)/g)].map(m => +m[1]), Array.from({ length: 20 }, (_, i) => i + 1)); await back()
    await openIt('digitalizado'); await lido(); await wait(1500); await chrome(true); await pg.locator('#reader [data-a=text]').tap(); await wait(900); if (!/só imagem/.test(await pg.locator('#toast').innerText())) throw Error(await pg.locator('#toast').innerText()); await back()
    await pg.evaluate(() => { const l = JSON.parse(Native.call('get', 'library', '', '')); l.items = l.items.filter(i => i.fmt !== 'PDF'); Native.call('put', 'library', JSON.stringify(l), '') }); await pg.goto('about:blank'); await pg.goto(B)
})
await t('séries: agrupa, ordena 1, 2, 3, 10, volta e edita', async () => {
    await imp(...[10, 1, 3, 2].map(n => `Heróis - Mundo - ${String(n).padStart(2, '0')} (2024).cbz`)); await wait(300); eq(await pg.locator('.stack').count(), 1); await shot('35-series'); await pg.locator('.stack .open').tap(); eq(await pg.locator('.item .num').allInnerTexts(), ['1', '2', '3', '10']); await shot('36-serie')
    await pg.locator('.item .open').nth(1).tap(); await wait(500); await back(); eq(await pg.locator('.sname').innerText(), 'Heróis - Mundo')
    await pg.locator('.item [data-m]').nth(3).tap(); await pg.locator('[data-x=ren]').tap(); await pg.fill('[name=n]', '4'); await pg.locator('#sheet .pri').tap(); eq(await pg.locator('.item .num').allInnerTexts(), ['1', '2', '3', '4']); await back(); eq(await pg.locator('.sname').count(), 0)
    for (const i of (await lib()).slice(6)) await pg.evaluate(id => Native.call('delete', id, '', ''), i.id)
    await pg.evaluate(() => { const l = JSON.parse(Native.call('get', 'library', '', '')); l.items = l.items.slice(0, 6); l.prefs.mode = 'single'; Native.call('put', 'library', JSON.stringify(l), '') }); await pg.goto('about:blank'); await pg.goto(B); eq((await lib()).length, 6)
})
const real = errs.filter(e => !/ERR_FAILED/.test(e)); await t('sem erros no console', () => eq(real, [])); errs.length = 0
await t('script embutido em EPUB é bloqueado', async () => {
    let track = 0; await cx.route(/example\.com/, r => { track++; r.abort() }); await imp('script.epub'); const l = await lib(), i = l.at(-1); eq(l.length, 7); await pg.locator(`.grid [data-o="${i.id}"]`).tap(); await pg.waitForSelector('.spin', { state: 'detached' }); await wait(800)
    for (let k = 0; k < 3; k++) { await chrome(true); await pg.locator('#reader [data-a=toc]').tap(); await pg.locator('#sheet .li').nth(k + 1).tap(); await wait(500) }
    eq([await pg.evaluate(() => window.PWNED ?? null), track], [null, 0]); await back()
})
if (fs.existsSync(`${FX}/grande.cbr`)) await t('CBR grande', async () => { const t0 = Date.now(); await imp('grande.cbr'); const i = (await lib()).at(-1), r = `${i.pages} páginas, ${((Date.now() - t0) / 1000).toFixed(1)} s`; await pg.evaluate(id => { Native.call('delete', id, '', '') }, i.id); await pg.locator(`[data-m="${i.id}"]`).tap(); await pg.locator('[data-x=del]').tap(); await pg.locator('[data-y]').tap(); return r })
await t('remover item', async () => { const i = (await lib()).at(-1); await pg.locator(`[data-m="${i.id}"]`).tap(); await wait(100); await pg.locator('[data-x=del]').tap(); await pg.locator('[data-y]').tap(); await wait(100); eq((await lib()).length, 6); eq((await fetch(`${B}/file/${i.id}`)).status, 404) })
await wait(4500); await shot('13-final')
console.log(`\n${ok} ok, ${bad} falhas`); await br.close(); process.exit(bad ? 1 : 0)
