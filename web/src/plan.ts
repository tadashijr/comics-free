import { call } from './native'
import { $, esc, icon, sheet, closeSheet, seg, bindSeg, toast } from './ui'
import { db, save, type Item, type Plan } from './store'
import { seriesOf } from './series'

export const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const day = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12) }
const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)
const DONE = .995, EPS = 1e-6
/** Dias de leitura entre duas datas, contando as duas pontas. */
export const sessions = (p: Plan, from: string, to: string) => { let n = 0; for (let d = day(from), e = day(to); d <= e && n < 4000; d = plus(d, 1)) if (p.days.includes(d.getDay())) n++; return n }

const roll = (i: Item) => { const t = iso(); if (i.day?.d !== t) i.day = { d: t, p: i.progress, m: i.progress }; return i.day }

/** Meta de hoje, em fração do livro. read e due contam a partir do ponto em que o dia começou. */
export const goal = (i: Item) => {
    const p = i.plan!, t = iso(), d = i.day?.d === t ? i.day : { d: t, p: i.progress, m: i.progress }
    const session = p.days.includes(new Date().getDay()), left = 1 - d.p, read = Math.max(0, d.m - d.p)
    let due = 0
    if (session) {
        if (p.mode === 'date') due = left / Math.max(1, sessions(p, t, p.until))
        else if (p.carry) due = p.base + p.pct / 100 * sessions(p, p.since, t) - d.p
        else due = p.pct / 100
        due = Math.max(0, Math.min(left, due))
    }
    const done = i.progress >= DONE
    return { session, due, read, done, met: done || (session && read >= due - EPS), late: p.mode === 'date' && p.until < t && !done }
}
const nextSession = (p: Plan, skipToday: boolean) => { for (let n = skipToday ? 1 : 0; n < 8; n++) { const d = plus(new Date(), n); if (p.days.includes(d.getDay())) return d } return null }
/** Data prevista do fim, no modo de % por dia. */
export const forecast = (i: Item, p: Plan) => {
    let r = 1 - i.progress - (iso() === i.day?.d && p.days.includes(new Date().getDay()) ? Math.max(0, p.pct / 100 - (i.day.m - i.day.p)) : 0)
    if (!(iso() === i.day?.d) && p.days.includes(new Date().getDay())) r -= p.pct / 100
    let d = plus(new Date(), 0); for (let n = 0; r > EPS && n < 4000; n++) { d = plus(d, 1); if (p.days.includes(d.getDay())) r -= p.pct / 100 }
    return d
}
const pc = (v: number) => { const n = v * 100; return (n > 0 && n < 9.95 && Math.abs(n - Math.round(n)) > .05 ? n.toFixed(1).replace('.', ',') : String(Math.round(n))) + '%' }
const pages = (i: Item, v: number) => i.pages ? ` (cerca de ${Math.max(1, Math.round(v * i.pages))} página${Math.round(v * i.pages) > 1 ? 's' : ''})` : ''
const short = (d: Date) => d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }).replace(/ de /g, ' ').replace('.', '')
const list = (a: string[]) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1]
const daysText = (p: Plan) => p.days.length === 7 ? 'Todos os dias' : list([...p.days].sort().map(d => DAYS[d])).replace(/^./, c => c.toUpperCase())
export const label = (i: Item) => { const s = seriesOf(i); return s?.num != null ? `${s.series}, edição ${s.num}` : i.title }

/** Resumo curto para o rodapé do leitor. */
export const planTag = (i: Item) => { if (!i.plan) return ''; const g = goal(i); return !g.session || g.done ? '' : g.met ? ' · meta de hoje cumprida' : ` · hoje ${pc(g.read)} de ${pc(g.due)}` }

/** Envia ao Android só o que o lembrete precisa: id, hora, dias, data já cumprida, título e texto. */
export const sync = () => {
    const l = db.items.filter(i => i.plan?.remind && i.progress < DONE).map(i => {
        const p = i.plan!, g = goal(i), v = p.mode === 'pct' ? p.pct / 100 : g.session && !g.met ? g.due : (1 - i.progress) / Math.max(1, sessions(p, iso(plus(new Date(), 1)), p.until))
        return [i.id, p.time, [...p.days].sort().join(''), g.session && g.met ? iso() : '', label(i), `Meta: ${pc(v)}${pages(i, v)}`].map(x => x.replace(/[\u0001\n]/g, ' ')).join('\u0001')
    })
    try { call('plans', l.join('\n')) } catch (e) { console.error(e) }
}
/** Chamar depois de cada avanço na leitura. */
export const track = (i: Item) => {
    const was = i.day?.d === iso() && i.plan ? goal(i).met : false
    if (i.day?.d !== iso()) i.day = { d: iso(), p: i.day ? Math.min(i.day.m, i.progress) : i.progress, m: i.progress }
    i.day.m = Math.max(i.day.m, i.progress)
    if (!i.plan) return
    const g = goal(i)
    if (g.session && g.met && !was && g.read > 0) { toast(g.done ? 'Leitura concluída!' : 'Meta de hoje cumprida!'); sync() }
}
export const startDay = (i: Item) => { roll(i) }
/** Ao concluir uma edição, passa o plano para a próxima da série. */
export const advance = (i: Item) => {
    const p = i.plan; if (!p || i.progress < DONE) return
    const s = seriesOf(i); i.plan = undefined
    if (p.next && p.mode === 'pct' && s?.num != null) {
        const n = db.items.filter(x => x !== i && !x.plan && x.progress < DONE && seriesOf(x)?.key === s.key && (seriesOf(x)!.num ?? -1) > s.num!).sort((a, b) => seriesOf(a)!.num! - seriesOf(b)!.num!)[0]
        if (n) { const t = iso(plus(new Date(), 1)); n.plan = { ...p, since: t, base: n.progress }; toast(`Plano segue na edição ${seriesOf(n)!.num}`) }
    }
    save(); sync()
}

const describe = (i: Item) => {
    const p = i.plan!, g = goal(i)
    if (g.done) return 'Concluído'
    if (g.late) return `Prazo vencido em ${short(day(p.until))}. Edite o plano.`
    if (g.session) return g.met ? (g.due < EPS ? 'Adiantado: nada pendente hoje' : 'Meta de hoje cumprida') : `Hoje: ${pc(g.read)} de ${pc(g.due)}${pages(i, g.due)}`
    const n = nextSession(p, true); return n ? `Próxima leitura: ${DAYS[n.getDay()]}, ${p.time}` : ''
}
const row = (i: Item) => { const g = goal(i), w = g.session ? (g.met ? 100 : g.read / g.due * 100) : i.progress * 100; return `<div class="plan"><button data-o="${i.id}"><b>${esc(label(i))}</b><small>${esc(describe(i))}</small><span class="pbar${g.met ? ' ok' : ''}"><i style="width:${Math.min(100, w)}%"></i></span></button><button class="icon" data-p="${i.id}" aria-label="Editar plano de ${esc(label(i))}">${icon('edit')}</button></div>` }
/** Bloco "Leitura de hoje" da estante. */
export const todayHtml = () => { const l = db.items.filter(i => i.plan && i.progress < DONE && goal(i).session); return l.length ? `<section class="today"><h2>Leitura de hoje</h2>${l.map(row).join('')}</section>` : '' }

export const allPlans = (open: (id: string) => void, changed: () => void) => {
    const l = db.items.filter(i => i.plan), rest = db.items.filter(i => !i.plan && i.progress < DONE).sort((a, b) => b.opened - a.opened || label(a).localeCompare(label(b), 'pt-BR', { numeric: true }))
    const b = sheet('Plano de leitura', `${l.map(row).join('') || '<p>Escolha uma leitura para definir os dias, o horário do lembrete e quanto ler por dia.</p>'}
      ${rest.length ? `<div class="opt"><span>Criar plano para</span><div class="list">${rest.map(i => `<button class="li" data-p="${i.id}">${esc(label(i))}</button>`).join('')}</div></div>` : ''}`)
    b.onclick = e => { const t = (e.target as HTMLElement).closest<HTMLElement>('[data-o],[data-p]'); if (!t) return; if (t.dataset.o) open(t.dataset.o); else editPlan(db.items.find(i => i.id === t.dataset.p)!, changed) }
}

export const editPlan = (i: Item, changed: () => void) => {
    const in30 = plus(new Date(), 30)
    const p: Plan = i.plan ? { ...i.plan, days: [...i.plan.days] } : { days: [1, 3, 5], time: '20:00', mode: 'pct', pct: 10, until: iso(in30), carry: true, remind: true, next: true, since: iso(), base: i.progress }
    const [hh, mm] = p.time.split(':'), opts = (n: number, step: number, cur: string) => Array.from({ length: n / step }, (_, k) => pad(k * step)).concat(+cur % step ? [cur] : []).sort().map(v => `<option${v === cur ? ' selected' : ''}>${v}</option>`).join('')
    const M = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'], s = seriesOf(i)
    const b = sheet('Plano de leitura', `<p class="ptitle">${esc(label(i))} <small>${pc(i.progress)} lido</small></p>
      <div class="opt"><span>Dias da semana</span><div class="days">${DAYS.map((n, d) => `<button data-d="${d}" aria-pressed="${p.days.includes(d)}">${n}</button>`).join('')}</div></div>
      <div class="opt"><span>Horário preferido</span><div class="time"><select aria-label="Hora" data-t="h">${opts(24, 1, hh)}</select><b>:</b><select aria-label="Minutos" data-t="m">${opts(60, 5, mm)}</select></div></div>
      ${seg('Lembrete no horário', 'remind', p.remind, [['true', 'Ligado'], ['false', 'Desligado']])}
      ${seg('Meta', 'mode', p.mode, [['pct', '% por dia de leitura'], ['date', 'Terminar até uma data']])}
      <div data-m="pct"><div class="opt"><span>Quanto ler em cada dia</span><div class="step"><button data-z="-1" aria-label="Diminuir">−</button><b></b><button data-z="1" aria-label="Aumentar">+</button></div><input type="range" min="1" max="100" aria-label="Percentual por dia"></div>
        ${seg('Se eu perder um dia', 'carry', p.carry, [['true', 'Somar na próxima'], ['false', 'Manter a meta']])}
        ${s?.num != null ? seg('Ao terminar esta edição', 'next', p.next, [['true', 'Seguir para a próxima'], ['false', 'Encerrar']]) : ''}</div>
      <div data-m="date"><div class="opt"><span>Terminar até</span><div class="time"><select aria-label="Dia" data-u="d">${Array.from({ length: 31 }, (_, k) => `<option value="${k + 1}">${k + 1}</option>`).join('')}</select><select aria-label="Mês" data-u="m">${M.map((n, k) => `<option value="${k}">${n}</option>`).join('')}</select><select aria-label="Ano" data-u="y">${[0, 1, 2, 3].map(k => new Date().getFullYear() + k).map(y => `<option>${y}</option>`).join('')}</select></div></div></div>
      <p class="sum" aria-live="polite"></p>
      <div class="btns">${i.plan ? '<button class="danger" data-x="del">Excluir plano</button>' : ''}<button class="pri" data-x="ok">Salvar plano</button></div>
      <div class="btns"><button data-x="test">Testar lembrete agora</button></div>`)
    const q = (k: string) => $(`[data-u=${k}]`, b), u0 = day(p.until); q('d').value = u0.getDate(); q('m').value = u0.getMonth(); q('y').value = u0.getFullYear()
    const ok = $('[data-x=ok]', b)
    const upd = () => {
        b.querySelectorAll<HTMLElement>('[data-m]').forEach(x => x.hidden = x.dataset.m !== p.mode)
        $('.step b', b).textContent = p.pct + '%'; $('input[type=range]', b).value = p.pct
        const when = p.days.length ? `${daysText(p)}, às ${p.time}. ` : ''; let t: string, bad = !p.days.length
        if (bad) t = 'Escolha pelo menos um dia da semana.'
        else if (p.mode === 'pct') t = `${when}${p.pct}% por dia${pages(i, p.pct / 100)}. Você termina por volta de ${short(forecast(i, p))}.`
        else { const n = sessions(p, iso(), p.until); bad = p.until < iso() || !n; t = bad ? 'Não há dia de leitura até essa data. Escolha uma data mais à frente ou outros dias.' : `${when}São ${n} dia${n > 1 ? 's' : ''} de leitura: ${pc((1 - i.progress) / n)} por dia${pages(i, (1 - i.progress) / n)}. A meta se ajusta se você atrasar ou adiantar.` }
        $('.sum', b).textContent = t; ok.disabled = bad
    }
    $('.days', b).onclick = (e: Event) => { const x = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!x) return; const d = +x.dataset.d!; p.days = p.days.includes(d) ? p.days.filter(v => v !== d) : [...p.days, d]; x.setAttribute('aria-pressed', String(p.days.includes(d))); upd() }
    b.querySelectorAll<HTMLSelectElement>('[data-t]').forEach(x => x.onchange = () => { p.time = $('[data-t=h]', b).value + ':' + $('[data-t=m]', b).value; upd() })
    b.querySelectorAll<HTMLSelectElement>('[data-u]').forEach(x => x.onchange = () => { const last = new Date(+q('y').value, +q('m').value + 1, 0).getDate(); if (+q('d').value > last) q('d').value = last; p.until = iso(new Date(+q('y').value, +q('m').value, +q('d').value, 12)); upd() })
    bindSeg(b, (k, v) => { (p as any)[k] = k === 'mode' ? v : v === 'true'; upd() })
    b.querySelectorAll<HTMLElement>('[data-z]').forEach(x => x.onclick = () => { p.pct = Math.max(1, Math.min(100, p.pct + +x.dataset.z!)); upd() })
    $('input[type=range]', b).oninput = (e: any) => { p.pct = +e.target.value; upd() }
    $('[data-x=test]', b).onclick = () => { call('ui.notify', 'test'); }
    ok.onclick = () => {
        roll(i)
        const o = i.plan // mudar dias ou meta recomeça a conta do acumulado a partir de hoje
        if (!o || o.pct !== p.pct || o.mode !== p.mode || String([...o.days].sort()) !== String([...p.days].sort())) { p.since = iso(); p.base = i.day!.p }
        i.plan = p; save(); closeSheet(); sync(); if (p.remind) call('ui.notify', 'ask'); toast('Plano salvo'); changed()
    }
    const del = b.querySelector<HTMLElement>('[data-x=del]'); if (del) del.onclick = () => { i.plan = undefined; save(); closeSheet(); sync(); toast('Plano excluído'); changed() }
    upd()
}
/** Retorno do pedido de permissão de notificações. */
export const notifyResult = (ok: boolean) => {
    if (ok) return
    const b = sheet('Lembretes bloqueados', '<p>O Android está bloqueando as notificações do Comics Free. O plano continua valendo, mas sem aviso no horário.</p><div class="btns"><button class="pri">Abrir configurações</button></div>')
    $('.pri', b).onclick = () => { closeSheet(); call('ui.notifySettings') }
}
