import { call } from './native'
import { $, esc, icon, toast, sheet, closeSheet, sheetOpen, seg, bindSeg, bars } from './ui'
import { db, save, flush, remove, type Item } from './store'
import { ingest } from './importer'
import { openComic } from './comic'
import { openBookReader } from './book'
import { pdf, type Pdf } from './pdfkit'
import { advance, allPlans, editPlan, notifyResult, startDay, sync, todayHtml } from './plan'
import { norm, seriesOf } from './series'

export interface Reader { turn(d: number): any; key(k: string): any; back?(): boolean; speech?(ev: string, id: string): void; close(): void }
let cur: Item | null = null // em leitura
let reader: Reader | null = null, filter = 'Todos', query = '', inSeries = ''
const lib = $('#lib'), rd = $('#reader')
const TINT = ['#ffd400', '#5cc8ee', '#ff9ac4', '#e9edef']
const mq = matchMedia('(prefers-color-scheme: dark)')
const theme = () => {
    const t = db.prefs.theme === 'auto' ? (mq.matches ? 'dark' : 'light') : db.prefs.theme
    document.documentElement.dataset.t = t
    if (!reader) bars(t === 'dark' ? '#101820' : '#f3f5f6', t as any)
}
mq.addEventListener('change', theme)

const cover = (i: Item, n = seriesOf(i)?.num) => `<span class="cover${i.cover ? '' : ' none'}" style="--tint:${TINT[parseInt(i.id[0], 16) % 4]}">${i.cover ? `<img src="/cover/${i.id}" alt="" loading="lazy">` : `<i>${esc(i.title)}</i>`}<span class="tag">${i.fmt}</span>${n != null ? `<span class="num">${n}</span>` : ''}${i.progress > 0 ? `<span class="bar"><i style="width:${i.progress * 100}%"></i></span>` : ''}</span>`
const status = (i: Item) => i.progress >= .995 ? 'Concluído' : i.opened ? Math.round(i.progress * 100) + '% lido' : 'Não iniciado'

const byNum = (a: Item, b: Item) => (seriesOf(a)?.num ?? 1e9) - (seriesOf(b)?.num ?? 1e9) || a.title.localeCompare(b.title, 'pt-BR', { numeric: true })
const grid = () => {
    const f = db.items.filter(i => (filter === 'Todos' || (filter === 'MOBI' ? ['MOBI', 'AZW3'].includes(i.fmt) : i.fmt === filter)) && norm(i.title + ' ' + i.author + ' ' + (i.series ?? '')).includes(norm(query)))
    const s = db.prefs.sort
    f.sort((a, b) => s === 'title' ? a.title.localeCompare(b.title, 'pt-BR', { numeric: true }) : s === 'added' ? b.added - a.added : Math.max(b.opened, b.added) - Math.max(a.opened, a.added))
    const card = (i: Item) => `<div class="item"><button class="open" data-o="${i.id}" aria-label="Abrir ${esc(i.title)}, ${i.fmt}, ${status(i)}">${cover(i)}</button>
      <div class="meta"><p>${esc(i.title)}</p><button data-m="${i.id}" aria-label="Opções de ${esc(i.title)}">${icon('more')}</button></div></div>`
    const stack = (l: Item[]) => {
        const s = seriesOf(l[0])!, by = [...l].sort(byNum), top = by.find(i => i.progress < .995) ?? by[0], done = l.filter(i => i.progress >= .995).length
        return `<div class="item stack"><button class="open" data-s="${esc(s.key)}" aria-label="Abrir série ${esc(s.series)}, ${l.length} edições">${cover(top, null)}</button><div class="meta"><p>${esc(s.series)}<small>${l.length} edições${done ? `, ${done} lida${done > 1 ? 's' : ''}` : ''}</small></p></div></div>`
    }
    if (inSeries) {
        const l = f.filter(i => seriesOf(i)?.key === inSeries).sort(byNum)
        $('.grid', lib).innerHTML = l.map(i => { const k = seriesOf(i)!.num; return card(i).replace(/<p>.*?<\/p>/s, `<p>${k != null ? 'Edição ' + k : esc(i.title)}<small>${status(i)}</small></p>`) }).join('')
    } else {
        const g = new Map<string, Item[]>(), out: string[] = []
        if (db.prefs.group && !query) for (const i of f) { const k = seriesOf(i)?.key; if (k) g.set(k, [...g.get(k) ?? [], i]) }
        const did = new Set<string>()
        for (const i of f) { const k = seriesOf(i)?.key ?? '', l = g.get(k); if (!l || l.length < 2) out.push(card(i)); else if (!did.has(k)) { did.add(k); out.push(stack(l)) } }
        $('.grid', lib).innerHTML = out.join('')
    }
    $('.none-found', lib).hidden = f.length > 0
}
const render = () => {
    const group = inSeries ? db.items.filter(i => seriesOf(i)?.key === inSeries) : []
    if (inSeries && !group.length) inSeries = ''
    if (inSeries) {
        lib.innerHTML = `<header class="top"><button class="icon" data-a="up" aria-label="Voltar à biblioteca">${icon('back')}</button><h1 class="sname">${esc(seriesOf(group[0])!.series)}</h1></header><div class="grid"></div><p class="none-found opt" hidden></p>`
        const q = query, fl = filter; query = ''; filter = 'Todos'; grid(); query = q; filter = fl; return
    }
    const last = db.items.filter(i => i.opened && i.progress < .995).sort((a, b) => b.opened - a.opened)[0]
    const chips = ['Todos', 'CBR', 'CBZ', 'EPUB', 'MOBI', 'PDF']
    lib.innerHTML = `<header class="top"><h1 class="brand">Comics<b>Free</b></h1>${db.items.length ? `<button class="icon" data-a="plans" aria-label="Plano de leitura">${icon('cal')}</button>` : ''}<button class="icon" data-a="prefs" aria-label="Ajustes do app">${icon('gear')}</button></header>` + (db.items.length ? `
      <input class="search" type="search" placeholder="Buscar título ou autor" aria-label="Buscar na biblioteca" value="${esc(query)}">
      <div class="chips">${chips.map(c => `<button data-f="${c}" aria-pressed="${c === filter}">${c}</button>`).join('')}</div>
      ${todayHtml()}
      ${last ? `<button class="now" data-o="${last.id}">${cover(last)}<span><small>Continuar lendo</small><strong>${esc(seriesOf(last)?.series ?? last.title)}</strong><small>${seriesOf(last)?.num != null ? `Edição ${seriesOf(last)!.num}, ` : ''}${status(last)}</small></span></button>` : ''}
      <div class="row"><h2>Biblioteca</h2><select aria-label="Ordenar por">${[['opened', 'Recentes'], ['added', 'Adicionados'], ['title', 'Título']].map(([v, t]) => `<option value="${v}"${db.prefs.sort === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="grid"></div><p class="none-found opt" hidden>Nenhum item com esse filtro.</p><button class="cta fab" data-a="add">${icon('plus')}Adicionar</button>`
        : `<div class="empty"><h2>Sua estante está vazia</h2><p>Adicione quadrinhos em CBR, CBZ ou pastas de imagens e livros em EPUB, MOBI ou PDF. Os arquivos são copiados para o app e ficam só neste aparelho.</p><button class="cta" data-a="add">${icon('plus')}Adicionar</button></div>`)
    if (!db.items.length) return
    $('.search', lib).oninput = (e: any) => { query = e.target.value; grid() }
    $('.row select', lib).onchange = (e: any) => { db.prefs.sort = e.target.value; save(); grid() }
    grid()
}
lib.onclick = (e: Event) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-o],[data-p],[data-s],[data-m],[data-f],[data-a]'); if (!t) return
    const d = t.dataset
    if (d.o) open(d.o)
    else if (d.p) editPlan(db.items.find(i => i.id === d.p)!, render)
    else if (d.a === 'plans') allPlans(open, render)
    else if (d.s) { inSeries = d.s; render(); lib.scrollTop = 0 }
    else if (d.a === 'up') { inSeries = ''; render() }
    else if (d.m) menu(db.items.find(i => i.id === d.m)!)
    else if (d.f) { filter = d.f; lib.querySelectorAll('[data-f]').forEach((b: any) => b.setAttribute('aria-pressed', String(b === t))); grid() }
    else if (d.a === 'add') add()
    else prefs()
}

const open = (id: string) => {
    const it = db.items.find(i => i.id === id); if (!it || reader) return
    closeSheet(); startDay(it); it.opened = Date.now(); save()
    rd.hidden = false; lib.inert = true; call('ui.reading', '1')
    cur = it
    if (it.kind === 'pdf') openPdfReader(it)
    else reader = (it.kind === 'comic' ? openComic : openBookReader)(it, rd, exit)
}
/** PDF abre em páginas ou em modo texto; os botões do leitor alternam sem perder o ponto. */
const openPdfReader = (it: Item) => {
    const swap = async () => {
        const to = !it.set.text
        if (to) { toast('Preparando o texto…'); const ok = await (doc as Pdf).hasText().catch(() => false); if (reader !== mine) return; toast(''); if (!ok) { toast('Este PDF é só imagem, sem texto para reorganizar.'); return } }
        closeSheet(); it.set.text = to; if (to && it.pos) delete it.pos.cfi; save(); reader?.close(); openPdfReader(it)
    }
    let doc: Pdf | null = null, mine: Reader
    if (it.set.text) { reader = mine = openBookReader(it, rd, exit, swap); return }
    let dead = false
    rd.className = ''; rd.style.cssText = '--rbg:#000;--rfg:#fff'; bars('#000000', 'hide'); rd.innerHTML = `<div class="spin"><p>Abrindo ${esc(it.title)}…</p></div>`
    const wait: Reader = reader = { turn: () => { }, key: () => { }, close: () => { dead = true; rd.innerHTML = '' } }
    pdf(it).then(d => { if (dead || reader !== wait) return d.close(); doc = d; reader = mine = openComic(it, rd, exit, d, swap) })
        .catch(e => { console.error(e); if (dead) return; $('.spin', rd).innerHTML = `<p>${esc(e.message)}</p><button class="cta">Voltar à biblioteca</button>`; $('.spin .cta', rd).onclick = exit })
}
const exit = () => {
    if (!reader) return
    closeSheet(); const r = reader; reader = null; r.close(); if (cur) advance(cur); cur = null; sync()
    rd.hidden = true; lib.inert = false; call('ui.reading', '0'); flush(); theme(); render()
}
const menu = (i: Item) => {
    const done = i.progress >= .995
    const b = sheet(i.title, `<p style="color:var(--mut);padding-bottom:8px">${esc([i.author, i.fmt, i.pages ? i.pages + ' páginas' : '', status(i)].filter(Boolean).join(' · '))}</p>
      <button class="act" data-x="plan">${icon('cal')}${i.plan ? 'Editar plano de leitura' : 'Criar plano de leitura'}</button>
      <button class="act" data-x="ren">${icon('edit')}Editar título e série</button><button class="act" data-x="done">${icon('check')}${done ? 'Marcar como não lido' : 'Marcar como concluído'}</button>
      <button class="act danger" data-x="del">${icon('del')}Remover do app</button>`)
    b.onclick = e => {
        const x = (e.target as HTMLElement).closest<HTMLElement>('[data-x]')?.dataset.x
        if (x === 'plan') editPlan(i, render)
        if (x === 'done') { i.progress = done ? 0 : 1; if (done) { i.pos = null; i.opened = 0 } save(); sync(); closeSheet(); render() }
        if (x === 'ren') {
            const s0 = seriesOf(i)
            const c = sheet('Editar', `<form><label class="opt" style="display:block"><span>Título</span><input class="field" name="t" value="${esc(i.title)}"></label>
              <label class="opt" style="display:block"><span>Série (vazio para não agrupar)</span><input class="field" name="s" value="${esc(s0?.series ?? '')}"></label>
              <label class="opt" style="display:block"><span>Número da edição</span><input class="field" name="n" type="number" min="0" step="any" value="${s0?.num ?? ''}"></label><div class="btns"><button class="pri">Salvar</button></div></form>`)
            $('form', c).onsubmit = (ev: Event) => { ev.preventDefault(); const v = (k: string) => $(`[name=${k}]`, c).value.trim()
                i.title = v('t') || i.title
                if (v('s') !== (s0?.series ?? '') || v('n') !== String(s0?.num ?? '')) { i.series = v('s'); i.num = v('n') === '' ? undefined : +v('n') }
                save(); closeSheet(); render() }
        }
        if (x === 'del') {
            const c = sheet('Remover do app?', `<p>“${esc(i.title)}” e seus destaques e notas serão apagados do Comics Free. O arquivo original não é alterado.</p><div class="btns"><button data-n>Cancelar</button><button class="danger" data-y>Remover</button></div>`)
            $('[data-n]', c).onclick = closeSheet
            $('[data-y]', c).onclick = () => { remove(i.id); sync(); closeSheet(); render() }
        }
    }
}
const prefs = () => {
    const ds: any[] = JSON.parse(call('dictList'))
    const b = sheet('Ajustes do app', seg('Aparência', 'theme', db.prefs.theme, [['auto', 'Do sistema'], ['light', 'Clara'], ['dark', 'Escura']])
        + seg('Agrupar edições da mesma série', 'group', db.prefs.group, [['true', 'Sim'], ['false', 'Não']])
        + `<div class="opt"><span>Dicionários offline</span>${ds.map(d => `<div class="row" style="margin:0"><p>${esc(d.name)}<br><small>${esc(d.words)} verbetes</small></p><button class="icon danger" data-d="${d.id}" aria-label="Remover ${esc(d.name)}">${icon('del')}</button></div>`).join('') || '<p>Nenhum instalado. Sem dicionário offline, a consulta usa o Wikcionário pela internet.</p>'}
        <div class="btns"><button data-add>Adicionar dicionário (.zip StarDict)</button></div></div>
        <div class="opt"><span>Sobre</span><p>Comics Free 2.3.0. Usa foliate-js (MIT), pdf.js (Apache 2.0), zip.js (BSD-3), fflate (MIT) e node-unrar-js (MIT, com código UnRAR) e as fontes Literata, Merriweather, Lora, Bitter, Inter, Atkinson Hyperlegible, OpenDyslexic e JetBrains Mono (OFL 1.1).</p></div>`)
    bindSeg(b, (k, v) => { if (k === 'group') { db.prefs.group = v === 'true'; save(); render() } else { db.prefs.theme = v; save(); theme() } })
    $('[data-add]', b).onclick = () => { closeSheet(); call('ui.pick') }
    b.querySelectorAll<HTMLElement>('[data-d]').forEach(x => x.onclick = () => { call('dictDelete', x.dataset.d); prefs() })
}

// ---------- importação ----------
const add = () => {
    const b = sheet('Adicionar', `<button class="act" data-x="folder">${icon('folder')}<span><b>Escolher uma pasta</b><br><small>Acha arquivos e pastas de imagens (JPG, PNG, WebP)</small></span></button>
      <button class="act" data-x="files">${icon('file')}<span><b>Escolher arquivos</b><br><small>Um ou vários de uma vez</small></span></button>
      <p class="hint">Na tela da pasta, o Android pode não mostrar os arquivos. Abra a pasta e toque em “Usar esta pasta” mesmo assim. O Android não libera a pasta Download inteira: use uma subpasta ou escolha os arquivos.</p>`)
    b.querySelectorAll<HTMLElement>('[data-x]').forEach(x => x.onclick = () => { closeSheet(); call(x.dataset.x === 'folder' ? 'ui.folder' : 'ui.pick') })
}
const mb = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB'
/** Mostra o que a busca achou na pasta; nada é copiado antes da confirmação. */
const found = () => {
    const raw = call('found'); if (!raw) return
    const r: { files: { i: number; name: string; dir: string; size: number; pages?: number; off?: boolean }[]; other: Record<string, number>; error: string } = JSON.parse(raw)
    toast('')
    if (!r.files.length) {
        const o = Object.entries(r.other).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} (${n})`).join(', ')
        sheet('Nenhum arquivo compatível', `<p>${r.error ? esc(r.error) : 'Não há CBR, CBZ, EPUB, MOBI, AZW3, PDF nem pastas de imagens nessa pasta nem nas subpastas.'}</p><p class="opt">${o ? 'Outros tipos encontrados: ' + esc(o) + '.' : 'A pasta apareceu vazia para o app.'}</p><div class="btns"><button class="pri">Tentar de outro jeito</button></div>`)
        $('#sheet .pri').onclick = add
        return
    }
    const have = new Set(db.items.map(i => i.name + '|' + i.size)), known = (f: any) => have.has(f.name + '|' + f.size)
    const list = r.files.filter(f => !known(f)).sort((a, b) => (a.dir + a.name).localeCompare(b.dir + b.name, 'pt-BR', { numeric: true })), old = r.files.length - list.length
    if (!list.length) { toast('Tudo dessa pasta já está na biblioteca'); return }
    const b = sheet(`${list.length} ${list.length > 1 ? 'itens encontrados' : 'item encontrado'}`, `${r.error ? `<p>${esc(r.error)}</p>` : ''}${old ? `<p>${old} já na biblioteca.</p>` : ''}
      <button class="act" data-all></button><div class="files">${list.map(f => `<label><input type="checkbox" value="${f.i}" data-s="${f.size}"${f.off || /\.(zip|rar)$/i.test(f.name) ? '' : ' checked'}><span>${esc(f.name)}<br><small>${esc([f.pages ? `Pasta com ${f.pages} imagens` : '', f.dir.replace(/\/$/, ''), f.size ? mb(f.size) : ''].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div>
      <div class="btns stick"><button class="pri" data-go></button></div>`)
    const box = [...b.querySelectorAll<HTMLInputElement>('input')], go = $('[data-go]', b), all = $('[data-all]', b)
    const upd = () => {
        const on = box.filter(x => x.checked)
        go.disabled = !on.length; go.textContent = on.length ? `Adicionar ${on.length} (${mb(on.reduce((t, x) => t + +x.dataset.s!, 0))})` : 'Nada selecionado'
        all.textContent = on.length === box.length ? 'Desmarcar todos' : 'Marcar todos'
    }
    $('.files', b).onchange = upd; upd()
    all.onclick = () => { const v = !box.every(x => x.checked); box.forEach(x => x.checked = v); upd() }
    go.onclick = () => { const v = box.filter(x => x.checked).map(x => x.value).join(','); closeSheet(); call('ui.take', v) }
}
/** Recorte da câmera, em pixels CSS: topo, direita, base, esquerda. */
const insets = (v: string) => { const p = v.split(',').map(Number); if (p.length === 4 && !p.some(isNaN)) ['t', 'r', 'b', 'l'].forEach((k, i) => document.documentElement.style.setProperty('--c' + k, p[i] + 'px')) }
let chain = Promise.resolve()
const drain = () => chain = chain.then(async () => {
    const list: any[] = JSON.parse(call('pending')); if (!list.length) return
    const added: Item[] = [], bad: string[] = []; let dup = 0, dict = 0
    for (const p of list) {
        if (p.error) { bad.push(`${p.name}: ${p.error}`); continue }
        toast(`Adicionando ${p.name}…`)
        try {
            if (/\.zip$/i.test(p.name) && !db.items.some(i => i.id === p.id)) {
                const info = JSON.parse(call('info', p.id))
                if (!info.kind) { call('dictImport', p.id, p.name); dict++; continue }
            }
            const it = await ingest(p, t => toast(`Convertendo ${p.name}: ${t}`)); it ? added.push(it) : dup++
        } catch (e: any) { bad.push(`${p.name}: ${e.message}`) }
    }
    if (!reader) render()
    if (bad.length) sheet(bad.length > 1 ? `${bad.length} arquivos não foram adicionados` : 'Arquivo não adicionado', bad.map(x => `<p class="opt">${esc(x)}</p>`).join(''))
    toast([added.length && (added.length > 1 ? `${added.length} itens adicionados` : `“${added[0].title}” adicionado`), dup && `${dup} já estava${dup > 1 ? 'm' : ''} na biblioteca`, dict && 'Dicionário instalado'].filter(Boolean).join('. ') || 'Nada foi adicionado')
}).catch(e => { console.error(e); toast('Falha na importação: ' + e.message) })

Object.assign(window, {
    appImporting: (n: number) => toast(n > 1 ? `Copiando ${n} arquivos…` : 'Copiando arquivo…'), appImported: drain, appPause: flush,
    appScanning: () => toast('Procurando na pasta…'), appFound: found,
    appTurn: (d: number) => { if (reader && !sheetOpen()) reader.turn(d) },
    appBack: () => { if (sheetOpen()) { closeSheet(); return true } if (reader) { if (!reader.back?.()) exit(); return true } if (inSeries) { inSeries = ''; render(); return true } return false },
    appInsets: insets, appNotify: notifyResult, appOpen: () => { const id = call('opened'); if (!id) return; if (reader) exit(); open(id) },
    appSpeech: (ev: string, id: string) => reader?.speech?.(ev, id),
})
addEventListener('keydown', e => {
    if (e.key === 'Escape') (window as any).appBack()
    else if (reader && !sheetOpen() && /^Arrow(Left|Right)$/.test(e.key) && (e.target as HTMLElement).tagName !== 'INPUT') reader.key(e.key)
})
theme(); render(); drain(); found(); insets(call('insets')); sync(); (window as any).appOpen()
if (!('groupBy' in Map)) sheet('Atualize o Android System WebView', '<p>Os livros precisam do WebView 117 ou mais recente. Atualize “Android System WebView” na Play Store.</p>')
