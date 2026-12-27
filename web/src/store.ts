import { get, put, call } from './native'
export type Kind = 'comic' | 'book' | 'pdf'
export interface Item {
    id: string; name: string; size?: number; title: string; author: string; kind: Kind; fmt: string
    added: number; opened: number; progress: number; pos: any; pages?: number; cover: boolean
    set: { mode?: string; rtl?: boolean; lang?: string; text?: boolean /* PDF em modo texto */ }
    plan?: Plan; day?: { d: string; p: number; m: number } // dia corrente: progresso no início e máximo atingido
    series?: string; num?: number // ausentes: deduzidos do título
}
/** mode pct: pct% por dia de leitura. mode date: terminar até until. since/base: de onde conta o acumulado. */
export interface Plan { days: number[]; time: string; mode: 'pct' | 'date'; pct: number; until: string; carry: boolean; remind: boolean; next: boolean; since: string; base: number }
export interface Note { cfi: string; text: string; note: string; color: string; chapter: string; at: number; pct: number }
export const db: { items: Item[]; prefs: any } = get('library', { items: [], prefs: {} })
db.prefs = Object.assign({ theme: 'auto', sort: 'opened', mode: 'single', font: 'livro', size: 19, line: 1.55, flow: 'paginated', margin: 'media', wiki: 'pt', whole: true, group: true, rate: 1, hl: '#ffd400' }, db.prefs)

let t: any
export const flush = () => { if (t) { clearTimeout(t); t = null; put('library', db) } }
export const save = () => { clearTimeout(t); t = setTimeout(flush, 400) }
export const notesOf = (id: string): Note[] => get('notes_' + id, [])
export const saveNotes = (id: string, n: Note[]) => put('notes_' + id, n)
export const remove = (id: string) => { call('delete', id); db.items = db.items.filter(i => i.id !== id); save(); flush() }
