// Substitui a ponte Android ao rodar no PC com dev/DevServer.java
window.uiLog = []
window.Native = { call(m, a, b, c) {
    if (m === 'plans') { b = a; a = 'plans'; m = 'put' }
    if (m === 'opened') { const o = window.abrir || ''; window.abrir = ''; return o }
    if (m === 'insets') return window.recorte || '0,0,0,0'
    if (m === 'found' && window.fakeFound) { const f = window.fakeFound || ''; window.fakeFound = ''; return f }
    if (m === 'ui.speak') window.voz?.(a, b, c)
    if (m.startsWith('ui.')) { window.uiLog.push([m, a, b]); return 'ok' }
    const x = new XMLHttpRequest(); x.open('POST', '/__call', false); x.send([m, a, b, c].join('\u0002')); return x.responseText
} }
