// Gera as imagens da página (docs/img) com obras de licença livre. Uso: node dev/telas.mjs <pasta com demo*.cbz e demo.epub>
import { chromium } from 'playwright-core'
import fs from 'fs'
const FX = process.argv[2], B = 'http://127.0.0.1:8123', O = 'docs/img/'
const br = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const cx = await br.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark' }); await cx.addInitScript({ path: 'dev/shim.js' })
const p = await cx.newPage(), w = t => p.waitForTimeout(t), shot = n => p.screenshot({ path: O + n + '.jpg', type: 'jpeg', quality: 84 })
const chrome = async on => { if (await p.evaluate(() => document.querySelector('#reader').classList.contains('off')) === on) { await p.touchscreen.tap(195, 400); await w(600) } }
await p.goto(B)
for (const f of ['demo.epub', 'demo17.cbz', 'demo11.cbz', 'demo03.cbz', 'demo06.cbz']) await fetch(`${B}/__import?${f}`, { method: 'POST', body: fs.readFileSync(`${FX}/${f}`) })
await p.evaluate(() => appImported()); await w(4600)
await p.locator('.stack .open').tap(); await w(300)
await p.locator('.item .open').nth(3).tap(); await w(2500); await chrome(true)
await p.locator('#reader [data-a=set]').tap(); await p.locator('[data-v=panel]').tap(); await w(400); await p.evaluate(() => appBack()); await chrome(false)
for (let i = 0; i < 40 && !/Página 6 de/.test(await p.locator('#reader .pos').evaluate(e => e.textContent)); i++) { await p.touchscreen.tap(375, 400); await w(450) }
await w(500); await shot('pagina'); for (let i = 0; i < 3; i++) { await p.touchscreen.tap(375, 400); await w(600) } await shot('quadro')
await p.evaluate(() => { appBack() }); await w(300); await p.evaluate(() => appBack()); await w(300)
await p.locator('.grid [data-o]').first().tap(); await p.waitForSelector('.spin', { state: 'detached' }); await w(800); await chrome(true)
await p.locator('#reader [data-a=set]').tap(); await p.locator('[data-f=literata]').tap(); await p.locator('.tabs [data-v=cores]').tap(); await p.locator('.sw[data-k=page] [data-c="#f4e9d3"]').tap(); await w(500); await shot('cores'); await p.evaluate(() => appBack()); await w(200)
await p.locator('#reader [data-a=hear]').tap(); await w(400); await p.evaluate(() => { const l = uiLog.filter(x => x[0] === 'ui.speak').at(-1)[2]; appSpeech('start', l) }); await w(200); await p.evaluate(() => { const l = uiLog.filter(x => x[0] === 'ui.speak').at(-1)[2]; appSpeech('start', l) }); await w(400); await shot('voz')
await p.evaluate(() => { appBack() }); await w(200); await p.evaluate(() => appBack()); await w(400)
await p.locator('[data-a=plans]').tap(); await p.locator('#sheet .li', { hasText: 'edição 11' }).tap(); await p.locator('.days [data-d="' + new Date().getDay() + '"]').evaluate(b => b.ariaPressed === 'false' && b.click()); await w(300); await shot('plano')
await p.locator('[data-x=ok]').tap(); await w(4800); await shot('estante'); await br.close()
