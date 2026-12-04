/* Zambonini Flow — construtor visual de fluxos */
const NT = {
  start: { name: 'Gatilho', ic: '▶', col: '#16a34a' },
  message: { name: 'Mensagem', ic: '💬', col: '#2563eb' },
  action: { name: 'Ação', ic: '⚙', col: '#f59e0b' },
  condition: { name: 'Condição', ic: '⑂', col: '#7c3aed' },
  random: { name: 'Randomizador', ic: '🎲', col: '#db2777' },
  delay: { name: 'Atraso inteligente', ic: '⏱', col: '#0891b2' },
  goto: { name: 'Iniciar automação', ic: '↪', col: '#475569' },
  ai: { name: 'IA (Claude)', ic: '✦', col: '#c2410c' },
  note: { name: 'Comentário', ic: '📝', col: '#a3a3a3' }
};
const ACTS = [['add_tag', 'Adicionar tag'], ['remove_tag', 'Remover tag'], ['set_field', 'Definir campo'], ['inc_field', 'Somar ao campo (número)'], ['clear_field', 'Limpar campo'], ['sub_seq', 'Inscrever em sequência'], ['unsub_seq', 'Remover de sequência'], ['conv_open', 'Abrir conversa no Inbox'], ['conv_close', 'Fechar conversa'], ['assign', 'Atribuir conversa'], ['pause_bot', 'Pausar bot (min)'], ['notify', 'Notificar equipe'], ['http', 'Requisição HTTP / webhook'], ['conversion', 'Registrar conversão'], ['unsubscribe', 'Descadastrar contato'], ['subscribe', 'Recadastrar contato'], ['delete_contact', 'Excluir contato']];
const actName = t => (ACTS.find(a => a[0] === t) || [, t])[1];
const ITEM_TYPES = [['text', '💬 Texto + botões'], ['image', '🖼 Imagem'], ['video', '🎬 Vídeo'], ['audio', '🎤 Áudio'], ['file', '📄 Arquivo'], ['card', '🃏 Card / Galeria (carrossel)'], ['input', '❓ Pergunta (coleta de dados)'], ['delay', '⌛ Digitando… (pausa)']];

const B = { aut: null, zoom: 1, px: 0, py: 0, sel: null, undo: [], redo: [], lastSnap: '' };

Pages.flow = {
  render(el, id) {
    const a = S.config.automations.find(x => x.id === id);
    if (!a) { el.innerHTML = '<div class="page empty">Automação não encontrada. <a href="#/automations">Voltar</a></div>'; return; }
    if (B.aut !== a) { B.aut = a; B.sel = null; B.undo = []; B.redo = []; B.lastSnap = JSON.stringify(a); const v = a.view || {}; B.zoom = v.z || 1; B.px = v.x ?? 40; B.py = v.y ?? 20; }
    el.innerHTML = `<div class="bld"><div class="top"><a href="#/automations" class="btn ghost">←</a><input class="nm" id="fname" value="${esc(a.name)}">
      <span class="chip ${a.status === 'live' ? 'g' : 'gr'}" id="fst">${a.status === 'live' ? '● Ativa' : 'Rascunho'}</span>
      <div class="right row"><button class="btn s" id="fundo" title="Desfazer (Ctrl+Z)">↶</button><button class="btn s" id="fredo" title="Refazer (Ctrl+Y)">↷</button><button class="btn s" id="farr">Organizar</button><button class="btn s" id="ftest">📱 Testar</button>
      <button class="btn ${a.status === 'live' ? '' : 'p'}" id="fpub">${a.status === 'live' ? 'Pausar' : 'Publicar'}</button></div></div>
      <div class="cv" id="cv"><div class="world" id="world"><svg class="edges" id="edges" width="1" height="1"></svg><div id="nodes"></div></div>
      <div class="zoomer"><button class="btn s" id="zin">＋</button><button class="btn s" id="zout">－</button><button class="btn s" id="zfit">⤢</button></div>
      <div class="hint">Duplo clique no fundo para adicionar · arraste a bolinha ● para ligar · clique numa linha para apagar</div></div><div id="panel"></div></div>`;
    $('#fname').oninput = e => { a.name = e.target.value; changed(); };
    $('#fpub').onclick = () => { a.status = a.status === 'live' ? 'draft' : 'live'; changed(true); toast(a.status === 'live' ? 'Publicada! ✅' : 'Pausada'); this.render(el, id); };
    $('#ftest').onclick = () => Sim.open(a.id);
    $('#fundo').onclick = undo; $('#fredo').onclick = redo;
    $('#farr').onclick = () => { autoArrange(a); changed(); drawNodes(); };
    $('#zin').onclick = () => zoomAt(1.2); $('#zout').onclick = () => zoomAt(1 / 1.2); $('#zfit').onclick = fit;
    setupCanvas();
    drawNodes();
    drawPanel();
  },
  refresh() { if (B.aut && $('#nodes') && !B.dragging) drawStats(); }
};

/* ---------- histórico ---------- */
let chT = null;
function changed(now) {
  const a = B.aut; a.view = { z: B.zoom, x: B.px, y: B.py };
  clearTimeout(chT);
  const snap = () => { const s = JSON.stringify(a); if (s !== B.lastSnap) { B.undo.push(B.lastSnap); if (B.undo.length > 60) B.undo.shift(); B.redo = []; B.lastSnap = s; } };
  if (now) snap(); else chT = setTimeout(snap, 500);
  persist();
}
function restore(json) { const a = B.aut; const o = JSON.parse(json); Object.keys(a).forEach(k => delete a[k]); Object.assign(a, o); B.lastSnap = json; if (B.sel && !a.nodes[B.sel]) B.sel = null; persist(); drawNodes(); drawPanel(); }
function undo() { if (!B.undo.length) return; B.redo.push(JSON.stringify(B.aut)); restore(B.undo.pop()); }
function redo() { if (!B.redo.length) return; B.undo.push(JSON.stringify(B.aut)); restore(B.redo.pop()); }
document.addEventListener('keydown', e => {
  if (!PAGE || PAGE.name !== 'flow') return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && B.sel) { e.preventDefault(); dupNode(B.sel); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && B.sel) { delNode(B.sel); }
});

/* ---------- canvas: pan / zoom ---------- */
function applyView() { const w = $('#world'); if (w) w.style.transform = `translate(${B.px}px,${B.py}px) scale(${B.zoom})`; }
function zoomAt(f, cx, cy) {
  const cv = $('#cv').getBoundingClientRect(); cx = cx ?? cv.width / 2; cy = cy ?? cv.height / 2;
  const nz = Math.min(2, Math.max(0.25, B.zoom * f)); const k = nz / B.zoom;
  B.px = cx - (cx - B.px) * k; B.py = cy - (cy - B.py) * k; B.zoom = nz; applyView(); B.aut.view = { z: B.zoom, x: B.px, y: B.py }; persist();
}
function fit() {
  const ns = Object.values(B.aut.nodes); if (!ns.length) return;
  const cv = $('#cv').getBoundingClientRect();
  const minX = Math.min(...ns.map(n => n.x)), minY = Math.min(...ns.map(n => n.y)), maxX = Math.max(...ns.map(n => n.x + 280)), maxY = Math.max(...ns.map(n => n.y + 220));
  B.zoom = Math.min(1.2, Math.max(0.25, Math.min((cv.width - 80) / (maxX - minX), (cv.height - 80) / (maxY - minY))));
  B.px = 40 - minX * B.zoom; B.py = 40 - minY * B.zoom; applyView();
}
function toWorld(e) { const r = $('#cv').getBoundingClientRect(); return { x: (e.clientX - r.left - B.px) / B.zoom, y: (e.clientY - r.top - B.py) / B.zoom }; }
function setupCanvas() {
  const cv = $('#cv'); applyView();
  cv.addEventListener('wheel', e => {
    if (e.target.closest('.addmenu')) return; e.preventDefault(); const r = cv.getBoundingClientRect();
    if (e.shiftKey) { B.px -= e.deltaY; applyView(); } else zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  cv.addEventListener('mousedown', e => {
    closeMenu();
    if (e.target !== cv && e.target.id !== 'world' && e.target.id !== 'nodes' && e.target.id !== 'edges') return;
    if (B.sel) { B.sel = null; $$('.node.sel').forEach(n => n.classList.remove('sel')); drawPanel(); }
    const sx = e.clientX, sy = e.clientY, ox = B.px, oy = B.py; cv.classList.add('panning');
    const mv = ev => { B.px = ox + ev.clientX - sx; B.py = oy + ev.clientY - sy; applyView(); };
    const up = () => { cv.classList.remove('panning'); document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); B.aut.view = { z: B.zoom, x: B.px, y: B.py }; persist(); };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  });
  cv.addEventListener('dblclick', e => { if (e.target.closest('.node')) return; const p = toWorld(e); openMenu(e, p, null); });
}

/* ---------- menu de adicionar ---------- */
function closeMenu() { const m = $('#addmenu'); if (m) m.remove(); }
function openMenu(e, p, link) {
  closeMenu();
  const r = $('#cv').getBoundingClientRect();
  const m = document.createElement('div'); m.className = 'addmenu'; m.id = 'addmenu';
  m.style.left = Math.min(e.clientX - r.left, r.width - 220) + 'px'; m.style.top = Math.min(e.clientY - r.top, r.height - 340) + 'px';
  m.innerHTML = Object.entries(NT).filter(([k]) => k !== 'start').map(([k, t]) => `<div data-nt="${k}"><span class="ic" style="background:${t.col};width:22px;height:22px;border-radius:6px;display:grid;place-items:center;color:#fff;font-size:12px">${t.ic}</span>${t.name}</div>`).join('');
  $('#cv').appendChild(m);
  m.addEventListener('mousedown', ev => ev.stopPropagation());
  $$('[data-nt]', m).forEach(d => d.onclick = () => {
    const n = newNode(d.dataset.nt, p.x, p.y);
    if (link) B.aut.nodes[link.from].next[link.port] = n.id;
    closeMenu(); B.sel = n.id; changed(true); drawNodes(); drawPanel();
  });
}
function newNode(type, x, y) {
  const data = {
    message: { items: [{ id: uid('i'), t: 'text', text: '', buttons: [] }] },
    action: { actions: [{ t: 'add_tag', tag: '' }] },
    condition: { match: 'all', rules: [{ kind: 'tag', op: 'has', tag: '' }] },
    random: { variants: [{ id: uid('v'), name: 'A', pct: 50 }, { id: uid('v'), name: 'B', pct: 50 }] },
    delay: { value: 1, unit: 'h' },
    goto: { autId: '' },
    ai: { system: 'Você é atendente da Zambonini Imports. Responda curto e simpático.', prompt: 'Responda a última mensagem do cliente: {{last_input}}', sendReply: true, saveField: '' },
    note: { text: 'Anotação' }
  }[type];
  const n = { id: uid('n'), type, x: Math.round(x), y: Math.round(y), data, next: {} };
  B.aut.nodes[n.id] = n; return n;
}
function dupNode(id) {
  const o = B.aut.nodes[id]; if (!o || o.type === 'start') return;
  const n = JSON.parse(JSON.stringify(o)); n.id = uid('n'); n.x += 40; n.y += 40; n.next = {};
  const remap = arr => (arr || []).forEach(x => { const old = x.id; x.id = uid('b'); });
  (n.data.items || []).forEach(it => { it.id = uid('i'); remap(it.buttons); remap(it.quick); (it.cards || []).forEach(cd => { cd.id = uid('c'); remap(cd.buttons); }); }); remap(n.data.quick); remap(n.data.variants);
  B.aut.nodes[n.id] = n; B.sel = n.id; changed(true); drawNodes(); drawPanel();
}
function delNode(id) {
  const a = B.aut; if (!a.nodes[id] || a.nodes[id].type === 'start') return;
  delete a.nodes[id]; Object.values(a.nodes).forEach(n => { for (const k in n.next) if (n.next[k] === id) delete n.next[k]; });
  if (B.sel === id) B.sel = null; changed(true); drawNodes(); drawPanel();
}

/* ---------- portas de saída de cada bloco ---------- */
function ports(n) {
  const P = [];
  if (n.type === 'start') P.push({ id: 'next', label: 'Então' });
  if (n.type === 'message') {
    (n.data.items || []).forEach(it => {
      if (it.t === 'text') (it.buttons || []).forEach(b => (!b.type || b.type === 'flow') && P.push({ id: b.id, label: b.title || 'Botão', btn: true }));
      if (it.t === 'card') (it.cards || []).forEach((cd, ci) => (cd.buttons || []).forEach(b => (!b.type || b.type === 'flow') && P.push({ id: b.id, label: ((it.cards.length > 1 ? (cd.title || 'Card ' + (ci + 1)) + ' › ' : '') + (b.title || 'Botão')), btn: true })));
      if (it.t === 'input') { (it.quick || []).forEach(b => P.push({ id: b.id, label: b.title || 'Resposta', btn: true })); P.push({ id: 'skip', label: 'Se não responder certo (3x)', mute: true }); }
    });
    (n.data.quick || []).forEach(b => P.push({ id: b.id, label: b.title || 'Resposta rápida', btn: true }));
    P.push({ id: 'next', label: 'Próximo passo' });
  }
  if (['action', 'delay', 'ai'].includes(n.type)) P.push({ id: 'next', label: 'Próximo passo' });
  if (n.type === 'condition') { P.push({ id: 'yes', label: '✔ Atende', col: '#16a34a' }); P.push({ id: 'no', label: '✖ Não atende', col: '#dc2626' }); }
  if (n.type === 'random') (n.data.variants || []).forEach(v => P.push({ id: v.id, label: `${v.name} · ${v.pct}%` }));
  return P;
}
function preview(n) {
  const d = n.data;
  switch (n.type) {
    case 'start': return (B.aut.triggers || []).length ? B.aut.triggers.map(t => `<div class="prow">${esc(TRIG_TXT(t))}</div>`).join('') : '<div class="pv">Sem gatilho — clique para adicionar (ou dispare por outro fluxo, transmissão, sequência)</div>';
    case 'message': return (d.items || []).map(it => it.t === 'text' ? `<div class="pv">${esc(it.text || '(texto vazio)')}</div>` : it.t === 'input' ? `<div class="pv">❓ ${esc(it.text || '')}<div class="sm mute">salva em {{${esc(it.fieldKey || '—')}}} · ${esc(it.format)}</div></div>` : it.t === 'delay' ? `<div class="pv mute">⌛ digitando ${it.sec || 1}s</div>` : it.t === 'card' ? `<div class="pv" style="display:flex;gap:6px;overflow:hidden">${(it.cards || []).map(cd => `<div style="min-width:110px;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:#fff">${cd.image ? `<img src="${esc(cd.image)}" style="width:100%;height:60px;object-fit:cover;display:block">` : '<div style="height:40px;background:#f1f5f9;display:grid;place-items:center">🖼</div>'}<div style="padding:4px 6px"><b class="sm">${esc(cd.title || 'Título')}</b><div class="sm mute">${esc(cd.subtitle || '')}</div></div></div>`).join('')}</div>` : `<div class="pv">${{ image: '🖼', video: '🎬', audio: '🎤', file: '📄' }[it.t]} ${esc(it.caption || it.url || it.t)}</div>`).join('');
    case 'action': return (d.actions || []).map(x => `<div class="pv">${esc(actName(x.t))}${x.tag ? ': ' + esc(tagName(x.tag) === '?' ? x.tag : tagName(x.tag)) : ''}${x.field ? ': ' + esc(x.field) + (x.value ? ' = ' + esc(x.value) : '') : ''}${x.seq ? ': ' + esc((S.config.sequences.find(s => s.id === x.seq) || {}).name || '') : ''}${x.url ? ' ' + esc(x.url) : ''}</div>`).join('') || '<div class="pv">Sem ações</div>';
    case 'condition': return `<div class="pv">${(d.rules || []).map(r => esc(r.kind === 'tag' ? (r.op === 'not' ? 'não tem ' : 'tem ') + 'tag ' + tagName(r.tag) : r.kind === 'field' ? (r.field || '?') + ' ' + r.op + ' ' + (r.value || '') : r.kind === 'sys' ? r.key + ' ' + r.op + ' ' + (r.value || '') : r.kind)).join(d.match === 'any' ? ' OU ' : ' E ') || 'Sem regras'}</div>`;
    case 'delay': return `<div class="pv">Esperar ${d.value} ${{ min: 'minuto(s)', h: 'hora(s)', d: 'dia(s)' }[d.unit]}</div>`;
    case 'goto': return `<div class="pv">→ ${esc((S.config.automations.find(x => x.id === d.autId) || {}).name || 'escolher automação')}</div>`;
    case 'ai': return `<div class="pv">${esc(d.prompt || '')}</div><div class="sm mute" style="margin-top:4px">${d.sendReply !== false ? 'envia resposta' : ''}${d.saveField ? ' · salva em ' + esc(d.saveField) : ''}</div>`;
    case 'note': return `<div class="pv" style="background:#fefce8">${esc(d.text)}</div>`;
    default: return '';
  }
}

/* ---------- desenho ---------- */
function drawNodes() {
  const a = B.aut; const box = $('#nodes'); if (!box) return;
  const st = (a.stats || {}).nodes || {};
  box.innerHTML = Object.values(a.nodes).map(n => {
    const t = NT[n.type]; const P = ports(n); const s = st[n.id];
    return `<div class="node ${B.sel === n.id ? 'sel' : ''}" data-id="${n.id}" style="left:${n.x}px;top:${n.y}px">
      ${n.type !== 'start' ? `<div class="inport"></div><div class="tools"><button data-dup="${n.id}" title="Duplicar">⧉</button><button data-del="${n.id}" title="Excluir">🗑</button></div>` : ''}
      <div class="nh" style="background:${t.col}14"><span class="ic" style="background:${t.col}">${t.ic}</span>${t.name}${n.type === 'start' && B.aut.status === 'live' ? '<span class="chip g right" style="font-size:10px">ativa</span>' : ''}</div>
      <div class="nb">${preview(n)}
        ${P.map(p => `<div class="prow ${p.btn ? 'btnrow' : ''}" style="${p.mute ? 'color:#94a3b8;font-size:11px' : ''}${p.col ? ';color:' + p.col : ''}">${esc(p.label)}<span class="st2" data-sp="${n.id}:${p.id}"></span><span class="port ${n.next[p.id] ? 'on' : ''}" data-port="${p.id}" data-node="${n.id}"></span></div>`).join('')}
        <div class="st" data-st="${n.id}">${s ? `📊 ${s.sent} contatos passaram` : ''}</div></div></div>`;
  }).join('');
  $$('.node', box).forEach(el => {
    const id = el.dataset.id;
    el.addEventListener('mousedown', e => {
      if (e.target.closest('.port') || e.target.closest('.tools')) return;
      e.stopPropagation(); closeMenu();
      if (B.sel !== id) { B.sel = id; $$('.node.sel').forEach(x => x.classList.remove('sel')); el.classList.add('sel'); drawPanel(); }
      const n = a.nodes[id]; const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y; let moved = false;
      const mv = ev => { moved = true; B.dragging = true; n.x = Math.round(ox + (ev.clientX - sx) / B.zoom); n.y = Math.round(oy + (ev.clientY - sy) / B.zoom); el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; drawEdges(); };
      const up = () => { B.dragging = false; document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); if (moved) changed(); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    });
  });
  $$('[data-dup]', box).forEach(b => b.onclick = e => { e.stopPropagation(); dupNode(b.dataset.dup); });
  $$('[data-del]', box).forEach(b => b.onclick = e => { e.stopPropagation(); delNode(b.dataset.del); });
  $$('.port', box).forEach(p => p.addEventListener('mousedown', e => startLink(e, p.dataset.node, p.dataset.port)));
  requestAnimationFrame(() => { drawEdges(); drawStats(); });
}
function drawStats() {
  const st = (B.aut.stats || {}).nodes || {};
  $$('[data-st]').forEach(el => { const s = st[el.dataset.st]; el.textContent = s ? `📊 ${s.sent} contatos passaram` : ''; });
  $$('[data-sp]').forEach(el => { const [nid, pid] = el.dataset.sp.split(':'); const s = st[nid]; const c = s && s.clicks && s.clicks[pid]; el.textContent = c ? ` · ${c}` + (s.sent ? ` (${Math.round(c / s.sent * 100)}%)` : '') : ''; });
}
function portPos(nodeId, portId) {
  const el = $(`.port[data-node="${nodeId}"][data-port="${portId}"]`); const n = B.aut.nodes[nodeId]; if (!el || !n) return null;
  const nodeEl = el.closest('.node'); const r = el.getBoundingClientRect(), nr = nodeEl.getBoundingClientRect();
  return { x: n.x + (r.left - nr.left + r.width / 2) / B.zoom, y: n.y + (r.top - nr.top + r.height / 2) / B.zoom };
}
const curve = (p, q) => { const dx = Math.max(60, Math.abs(q.x - p.x) / 2); return `M${p.x},${p.y} C${p.x + dx},${p.y} ${q.x - dx},${q.y} ${q.x},${q.y}`; };
function drawEdges(tmp) {
  const svg = $('#edges'); if (!svg) return; const a = B.aut; let h = '';
  Object.values(a.nodes).forEach(n => Object.entries(n.next || {}).forEach(([pid, tid]) => {
    const t = a.nodes[tid]; const p = portPos(n.id, pid); if (!t || !p) return;
    h += `<path d="${curve(p, { x: t.x, y: t.y + 22 })}" data-from="${n.id}" data-port="${pid}"/>`;
  }));
  if (tmp) h += `<path class="tmp" d="${curve(tmp.p, tmp.q)}"/>`;
  svg.innerHTML = h;
  $$('path[data-from]', svg).forEach(pth => pth.addEventListener('mousedown', e => { e.stopPropagation(); delete a.nodes[pth.dataset.from].next[pth.dataset.port]; changed(true); drawNodes(); }));
}
function startLink(e, from, port) {
  e.stopPropagation(); e.preventDefault(); closeMenu();
  const p = portPos(from, port);
  const mv = ev => drawEdges({ p, q: toWorld(ev) });
  const up = ev => {
    document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up);
    const tgt = document.elementFromPoint(ev.clientX, ev.clientY); const nodeEl = tgt && tgt.closest('.node');
    if (nodeEl && nodeEl.dataset.id !== from && B.aut.nodes[nodeEl.dataset.id].type !== 'start') { B.aut.nodes[from].next[port] = nodeEl.dataset.id; changed(true); drawNodes(); }
    else if (!nodeEl && tgt && tgt.closest('#cv')) { const q = toWorld(ev); if (Math.hypot(q.x - p.x, q.y - p.y) > 30) openMenu(ev, { x: q.x, y: q.y - 20 }, { from, port }); drawEdges(); }
    else drawEdges();
  };
  document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
}
function autoArrange(a) {
  const lvl = {}; const start = a.nodes[a.startId]; const q = [[a.startId, 0]]; const seen = new Set();
  while (q.length) { const [id, l] = q.shift(); if (seen.has(id) || !a.nodes[id]) continue; seen.add(id); lvl[id] = l; Object.values(a.nodes[id].next || {}).forEach(t => q.push([t, l + 1])); }
  let extra = Math.max(0, ...Object.values(lvl)) + 1;
  Object.keys(a.nodes).forEach(id => { if (!(id in lvl)) lvl[id] = extra; });
  const cols = {}; Object.entries(lvl).forEach(([id, l]) => (cols[l] = cols[l] || []).push(id));
  Object.entries(cols).forEach(([l, ids]) => { let y = 60; ids.forEach(id => { const n = a.nodes[id]; n.x = 60 + l * 360; n.y = y; const el = $(`.node[data-id="${id}"]`); y += (el ? el.offsetHeight : 180) + 40; }); });
}

/* ---------- painel de edição ---------- */
function drawPanel() {
  const box = $('#panel'); if (!box) return;
  const n = B.aut.nodes[B.sel];
  if (!n) { box.innerHTML = ''; return; }
  const t = NT[n.type];
  box.innerHTML = `<div class="panel"><div class="ph"><span class="ic" style="background:${t.col};width:24px;height:24px;border-radius:6px;display:grid;place-items:center;color:#fff">${t.ic}</span><b>${t.name}</b><button class="btn s ghost right" id="pclose">✕</button></div><div class="pb" id="pb"></div></div>`;
  $('#pclose').onclick = () => { B.sel = null; drawNodes(); drawPanel(); };
  const pb = $('#pb');
  const upd = (structural) => { changed(); if (structural) { drawNodes(); drawPanel(); } else { const el = $(`.node[data-id="${n.id}"] .nb`); if (el) { drawNodes(); } } };
  Editors[n.type](pb, n, upd);
}
/* atualização leve: redesenha nós sem perder foco do painel */
const Editors = {
  start(pb, n, upd) {
    const a = B.aut; a.triggers = a.triggers || [];
    pb.innerHTML = `<p class="sm mute">Quando a automação começa. Pode ter vários gatilhos.</p>` + a.triggers.map((tr, i) => {
      let f = '';
      if (tr.type === 'keyword') f = `<select class="i" data-k="${i}.mode">${opt('contains', 'Mensagem contém', tr.mode)}${opt('is', 'É exatamente', tr.mode)}${opt('starts', 'Começa com', tr.mode)}</select><label class="f">Palavras (vírgula)</label><input class="i" data-words="${i}" value="${esc((tr.words || []).join(', '))}">`;
      if (tr.type === 'ref') f = `<label class="f">Código</label><input class="i" data-k="${i}.ref" value="${esc(tr.ref || '')}"><div class="sm mute">Link: wa.me/SEUNUMERO?text=ref:${esc(tr.ref || 'codigo')}</div>`;
      if (tr.type === 'tag_added') f = `<label class="f">Tag</label><select class="i" data-k="${i}.value">${tagOpts(tr.value)}</select>`;
      if (tr.type === 'field_changed') f = `<label class="f">Campo</label><select class="i" data-k="${i}.value">${fieldOpts(tr.value)}</select>`;
      if (tr.type === 'ig_comment') f = `<div class="sm mute">Quando alguém comenta num post/reel seu, o bot manda DM pra pessoa.</div>
        <label class="f">Só se o comentário tiver (vírgula, vazio = qualquer comentário)</label><input class="i" data-words="${i}" value="${esc((tr.words || []).join(', '))}" placeholder="eu quero, preço, link">
        <label class="f">ID do post (vazio = todos os posts)</label><input class="i mono" data-k="${i}.mediaId" value="${esc(tr.mediaId || '')}">
        <label class="f">Responder publicamente no comentário (uma opção por linha, sorteia)</label><textarea class="i" data-k="${i}.publicReplies" placeholder="Te chamei no direct! 📩">${esc(tr.publicReplies || '')}</textarea>
        <div class="sm mute">⚠️ Instagram só deixa 1 mensagem até a pessoa responder: coloque um botão na 1ª mensagem.</div>`;
      if (tr.type === 'ig_story_reply') f = `<div class="sm mute">Quando alguém responde um story seu no direct.</div><label class="f">Só se a resposta tiver (vírgula, vazio = qualquer resposta)</label><input class="i" data-words="${i}" value="${esc((tr.words || []).join(', '))}" placeholder="quero, preço, 🔥">`;
      if (tr.type === 'ig_story_mention') f = '<div class="sm mute">Quando alguém marca @zambonini.imports no story dela.</div>';
      if (tr.type === 'ig_ad') f = `<div class="sm mute">Quando a pessoa chega pelo botão "Enviar mensagem" de um anúncio do Instagram (Click-to-DM).</div><label class="f">ID do anúncio (vazio = qualquer anúncio)</label><input class="i mono" data-k="${i}.adId" value="${esc(tr.adId || '')}"><div class="sm mute">O ID fica salvo no campo {{anuncio}} do contato.</div>`;
      if (tr.type === 'new_contact') f = '<div class="sm mute">Dispara na primeira mensagem de um contato novo.</div>';
      return `<div class="item"><div class="ih">${esc({ keyword: '🔑 Palavra-chave', new_contact: '👋 Novo contato', ref: '🔗 Link de referência', tag_added: '🏷️ Tag adicionada', field_changed: '✏️ Campo alterado', ig_comment: '📸 Comentário no Instagram', ig_story_reply: '💬 Resposta ao story', ig_story_mention: '🙌 Menção no story', ig_ad: '📣 Anúncio Click-to-DM' }[tr.type])}<button class="btn s ghost right" data-dt="${i}">✕</button></div>${f}</div>`;
    }).join('') + `<select class="i" id="addtr"><option value="">+ Novo gatilho…</option><option value="keyword">Palavra-chave na mensagem</option><option value="new_contact">Novo contato (boas-vindas)</option><option value="ref">Link / QR de referência</option><option value="tag_added">Quando tag é adicionada</option><option value="field_changed">Quando campo muda</option><option value="ig_comment">Comentário no Instagram → DM</option><option value="ig_story_reply">Resposta ao story (Instagram)</option><option value="ig_story_mention">Menção no story (Instagram)</option><option value="ig_ad">Anúncio Click-to-DM (Instagram)</option></select>
    <p class="sm mute" style="margin-top:14px">Também pode ser iniciada por: botão em outro fluxo (Iniciar automação), Resposta padrão, Transmissão, Sequência ou manualmente no Inbox/Contatos.</p>`;
    bind(pb, a.triggers, () => upd());
    $$('[data-words]', pb).forEach(i => i.oninput = () => { a.triggers[+i.dataset.words].words = i.value.split(',').map(s => s.trim()).filter(Boolean); upd(); });
    $$('[data-dt]', pb).forEach(b => b.onclick = () => { a.triggers.splice(+b.dataset.dt, 1); upd(true); });
    $('#addtr').onchange = e => { if (!e.target.value) return; const tr = { id: uid('t'), type: e.target.value }; if (tr.type === 'keyword') { tr.mode = 'contains'; tr.words = []; } if (tr.type === 'ref') tr.ref = 'r' + Math.random().toString(36).slice(2, 6); a.triggers.push(tr); upd(true); };
  },
  message(pb, n, upd) {
    const d = n.data; d.items = d.items || []; d.quick = d.quick || [];
    const draw = () => {
      pb.innerHTML = d.items.map((it, i) => {
        let body = '';
        const head = `<div class="ih">${esc((ITEM_TYPES.find(x => x[0] === it.t) || [])[1])}<span class="right"><button class="btn s ghost" data-up="${i}">↑</button><button class="btn s ghost" data-rm="${i}">✕</button></span></div>`;
        if (it.t === 'text') body = `<textarea class="i" id="tx_${it.id}" data-k="items.${i}.text" placeholder="Digite a mensagem…">${esc(it.text)}</textarea>${varsHTML('tx_' + it.id)}
          ${(it.buttons || []).map((b, j) => `<div class="row" style="margin-top:6px;flex-wrap:nowrap"><input class="i" data-k="items.${i}.buttons.${j}.title" value="${esc(b.title)}" placeholder="Texto do botão"><select class="i" style="width:110px" data-k="items.${i}.buttons.${j}.type" data-re>${opt('flow', 'Próx. passo', b.type)}${opt('url', 'Abrir link', b.type)}${opt('call', 'Ligar / WhatsApp', b.type)}</select><button class="btn s ghost" data-rb="${i}.${j}">✕</button></div>${b.type === 'url' ? `<input class="i" style="margin-top:4px" data-k="items.${i}.buttons.${j}.url" value="${esc(b.url || '')}" placeholder="https://...">` : b.type === 'call' ? `<input class="i" style="margin-top:4px" data-k="items.${i}.buttons.${j}.phone" value="${esc(b.phone || '')}" placeholder="5516999999999">` : ''}`).join('')}
          <button class="btn s" style="margin-top:6px" data-ab="${i}">+ Botão</button>`;
        else if (it.t === 'card') body = (it.cards || []).map((cd, ci) => `<div style="border:1px solid var(--line);border-radius:8px;padding:8px;margin-bottom:8px;background:#fafafa">
            <div class="row"><b class="sm">Card ${ci + 1}</b><span class="right">${ci > 0 ? `<button class="btn s ghost" data-cup="${i}.${ci}">←</button>` : ''}<button class="btn s ghost" data-cdup="${i}.${ci}" title="Duplicar">⧉</button><button class="btn s ghost" data-crm="${i}.${ci}">✕</button></span></div>
            ${cd.image ? `<img src="${esc(cd.image)}" style="width:100%;max-height:140px;object-fit:cover;border-radius:6px;margin:4px 0">` : ''}
            <label class="f">Imagem (URL pública)</label><input class="i" data-k="items.${i}.cards.${ci}.image" value="${esc(cd.image || '')}" placeholder="https://...jpg">
            <label class="f">Título</label><input class="i" maxlength="80" data-k="items.${i}.cards.${ci}.title" value="${esc(cd.title || '')}" placeholder="Apple Watch Series 10">
            <label class="f">Subtítulo</label><input class="i" maxlength="80" data-k="items.${i}.cards.${ci}.subtitle" value="${esc(cd.subtitle || '')}" placeholder="R$ 2.999 à vista ou 12x">
            <label class="f">Link ao tocar no card (opcional)</label><input class="i" data-k="items.${i}.cards.${ci}.url" value="${esc(cd.url || '')}" placeholder="https://...">
            ${(cd.buttons || []).map((b, j) => `<div class="row" style="margin-top:6px;flex-wrap:nowrap"><input class="i" maxlength="20" data-k="items.${i}.cards.${ci}.buttons.${j}.title" value="${esc(b.title)}" placeholder="Texto do botão"><select class="i" style="width:110px" data-k="items.${i}.cards.${ci}.buttons.${j}.type" data-re>${opt('flow', 'Próx. passo', b.type)}${opt('url', 'Abrir link', b.type)}${opt('call', 'Ligar / WhatsApp', b.type)}</select><button class="btn s ghost" data-crb="${i}.${ci}.${j}">✕</button></div>${b.type === 'url' ? `<input class="i" style="margin-top:4px" data-k="items.${i}.cards.${ci}.buttons.${j}.url" value="${esc(b.url || '')}" placeholder="https://...">` : b.type === 'call' ? `<input class="i" style="margin-top:4px" data-k="items.${i}.cards.${ci}.buttons.${j}.phone" value="${esc(b.phone || '')}" placeholder="5516999999999">` : ''}`).join('')}
            ${(cd.buttons || []).length < 3 ? `<button class="btn s" style="margin-top:6px" data-cab="${i}.${ci}">+ Botão</button>` : '<div class="sm mute" style="margin-top:4px">Máximo 3 botões por card</div>'}
          </div>`).join('') + ((it.cards || []).length < 10 ? `<button class="btn s" data-cadd="${i}">+ Card (vira galeria)</button>` : '<div class="sm mute">Máximo 10 cards</div>') + `<div class="sm mute" style="margin-top:6px">Instagram: carrossel de verdade. WhatsApp: cada card vai como foto com legenda e botões numerados.</div>`;
        else if (it.t === 'delay') body = `<div class="row"><span class="sm">Pausa de</span><input class="i" style="width:80px" type="number" data-num data-k="items.${i}.sec" value="${it.sec || 2}"><span class="sm">segundos</span></div>`;
        else if (it.t === 'input') body = `<textarea class="i" id="tx_${it.id}" data-k="items.${i}.text" placeholder="Pergunta">${esc(it.text)}</textarea>${varsHTML('tx_' + it.id)}
          <label class="f">Formato esperado</label><select class="i" data-k="items.${i}.format">${[['any', 'Texto livre'], ['number', 'Número'], ['email', 'E-mail'], ['phone', 'Telefone'], ['date', 'Data'], ['cpf', 'CPF']].map(x => opt(x[0], x[1], it.format)).join('')}</select>
          <label class="f">Salvar resposta no campo</label><select class="i" data-k="items.${i}.fieldKey">${fieldOpts(it.fieldKey)}</select>
          <label class="f">Mensagem se responder errado</label><input class="i" data-k="items.${i}.retry" value="${esc(it.retry || '')}" placeholder="Não entendi, pode enviar novamente?">
          <label class="f">Respostas rápidas (opcional)</label>${(it.quick || []).map((b, j) => `<div class="row" style="margin-top:4px;flex-wrap:nowrap"><input class="i" data-k="items.${i}.quick.${j}.title" value="${esc(b.title)}"><button class="btn s ghost" data-rq="${i}.${j}">✕</button></div>`).join('')}<button class="btn s" style="margin-top:6px" data-aq="${i}">+ Resposta rápida</button>`;
        else body = `<label class="f">URL pública</label><input class="i" data-k="items.${i}.url" value="${esc(it.url || '')}" placeholder="https://...">${it.t === 'file' ? `<label class="f">Nome do arquivo</label><input class="i" data-k="items.${i}.fileName" value="${esc(it.fileName || '')}">` : ''}${it.t !== 'audio' ? `<label class="f">Legenda</label><input class="i" data-k="items.${i}.caption" value="${esc(it.caption || '')}">` : ''}${it.url && it.t === 'image' ? `<img src="${esc(it.url)}" style="max-width:100%;margin-top:6px;border-radius:6px">` : ''}`;
        return `<div class="item">${head}${body}</div>`;
      }).join('') +
        `<select class="i" id="additem"><option value="">+ Adicionar conteúdo…</option>${ITEM_TYPES.map(x => `<option value="${x[0]}">${x[1]}</option>`).join('')}</select>
        <label class="f" style="margin-top:14px">Respostas rápidas no fim do bloco</label>${d.quick.map((b, j) => `<div class="row" style="margin-top:4px;flex-wrap:nowrap"><input class="i" data-k="quick.${j}.title" value="${esc(b.title)}"><button class="btn s ghost" data-rqq="${j}">✕</button></div>`).join('')}<button class="btn s" style="margin-top:6px" id="aqq">+ Resposta rápida</button>
        <p class="sm mute" style="margin-top:12px">No WhatsApp os botões aparecem numerados (1️⃣ 2️⃣…). O cliente pode responder o número ou o texto do botão.</p>`;
      bind(pb, d, (k, v, el) => { if (el.dataset.re !== undefined) { upd(true); return; } upd(); });
      $$('[data-rm]', pb).forEach(b => b.onclick = () => { d.items.splice(+b.dataset.rm, 1); upd(true); });
      $$('[data-up]', pb).forEach(b => b.onclick = () => { const i = +b.dataset.up; if (i > 0) { [d.items[i - 1], d.items[i]] = [d.items[i], d.items[i - 1]]; upd(true); } });
      $$('[data-ab]', pb).forEach(b => b.onclick = () => { const it = d.items[+b.dataset.ab]; it.buttons = it.buttons || []; if (it.buttons.length >= 10) return toast('Máximo 10 botões'); it.buttons.push({ id: uid('b'), title: 'Botão ' + (it.buttons.length + 1), type: 'flow' }); upd(true); });
      $$('[data-rb]', pb).forEach(b => b.onclick = () => { const [i, j] = b.dataset.rb.split('.').map(Number); const bt = d.items[i].buttons.splice(j, 1)[0]; delete n.next[bt.id]; upd(true); });
      $$('[data-aq]', pb).forEach(b => b.onclick = () => { const it = d.items[+b.dataset.aq]; it.quick = it.quick || []; it.quick.push({ id: uid('b'), title: 'Opção ' + (it.quick.length + 1) }); upd(true); });
      $$('[data-rq]', pb).forEach(b => b.onclick = () => { const [i, j] = b.dataset.rq.split('.').map(Number); const bt = d.items[i].quick.splice(j, 1)[0]; delete n.next[bt.id]; upd(true); });
      $$('[data-rqq]', pb).forEach(b => b.onclick = () => { const bt = d.quick.splice(+b.dataset.rqq, 1)[0]; delete n.next[bt.id]; upd(true); });
      const ci2 = s => s.split('.').map(Number);
      const newCard = () => ({ id: uid('c'), image: '', title: '', subtitle: '', url: '', buttons: [{ id: uid('b'), title: 'Quero esse', type: 'flow' }] });
      $$('[data-cadd]', pb).forEach(b => b.onclick = () => { const it = d.items[+b.dataset.cadd]; it.cards = it.cards || []; it.cards.push(newCard()); upd(true); });
      $$('[data-crm]', pb).forEach(b => b.onclick = () => { const [i, ci] = ci2(b.dataset.crm); const cd = d.items[i].cards.splice(ci, 1)[0]; (cd.buttons || []).forEach(x => delete n.next[x.id]); upd(true); });
      $$('[data-cup]', pb).forEach(b => b.onclick = () => { const [i, ci] = ci2(b.dataset.cup); const L = d.items[i].cards; [L[ci - 1], L[ci]] = [L[ci], L[ci - 1]]; upd(true); });
      $$('[data-cdup]', pb).forEach(b => b.onclick = () => { const [i, ci] = ci2(b.dataset.cdup); const L = d.items[i].cards; if (L.length >= 10) return toast('Máximo 10 cards'); const cp = JSON.parse(JSON.stringify(L[ci])); cp.id = uid('c'); (cp.buttons || []).forEach(x => x.id = uid('b')); L.splice(ci + 1, 0, cp); upd(true); });
      $$('[data-cab]', pb).forEach(b => b.onclick = () => { const [i, ci] = ci2(b.dataset.cab); const cd = d.items[i].cards[ci]; cd.buttons = cd.buttons || []; if (cd.buttons.length >= 3) return; cd.buttons.push({ id: uid('b'), title: 'Botão ' + (cd.buttons.length + 1), type: 'flow' }); upd(true); });
      $$('[data-crb]', pb).forEach(b => b.onclick = () => { const [i, ci, j] = ci2(b.dataset.crb); const bt = d.items[i].cards[ci].buttons.splice(j, 1)[0]; delete n.next[bt.id]; upd(true); });
      $('#aqq', pb).onclick = () => { d.quick.push({ id: uid('b'), title: 'Opção ' + (d.quick.length + 1) }); upd(true); };
      $('#additem', pb).onchange = e => { const t = e.target.value; if (!t) return; const it = { id: uid('i'), t }; if (t === 'text') { it.text = ''; it.buttons = []; } if (t === 'input') { it.text = ''; it.format = 'any'; it.quick = []; } if (t === 'delay') it.sec = 2; if (t === 'card') it.cards = [newCard()]; d.items.push(it); upd(true); };
    };
    draw();
  },
  action(pb, n, upd) {
    const d = n.data; d.actions = d.actions || [];
    pb.innerHTML = d.actions.map((x, i) => {
      let f = '';
      if (['add_tag', 'remove_tag'].includes(x.t)) f = `<select class="i" data-k="actions.${i}.tag">${tagOpts(x.tag)}</select>${x.t === 'add_tag' ? `<input class="i" style="margin-top:4px" placeholder="ou criar nova tag (Enter)" data-newtag="${i}">` : ''}`;
      if (['set_field', 'inc_field', 'clear_field'].includes(x.t)) f = `<select class="i" data-k="actions.${i}.field">${fieldOpts(x.field)}</select>${x.t !== 'clear_field' ? `<input class="i" style="margin-top:4px" id="av_${i}" data-k="actions.${i}.value" value="${esc(x.value || '')}" placeholder="${x.t === 'inc_field' ? 'quanto somar (ex: 1)' : 'valor — aceita {{variáveis}}'}">${x.t === 'set_field' ? varsHTML('av_' + i) : ''}` : ''}`;
      if (['sub_seq', 'unsub_seq'].includes(x.t)) f = `<select class="i" data-k="actions.${i}.seq">${seqOpts(x.seq)}</select>`;
      if (x.t === 'assign') f = `<select class="i" data-k="actions.${i}.member">${teamOpts(x.member)}</select>`;
      if (x.t === 'pause_bot') f = `<input class="i" type="number" data-k="actions.${i}.value" value="${esc(x.value || 30)}" placeholder="minutos">`;
      if (x.t === 'notify') f = `<textarea class="i" id="an_${i}" data-k="actions.${i}.text" placeholder="Texto do alerta">${esc(x.text || '')}</textarea>${varsHTML('an_' + i)}<div class="sm mute">Vai para o seu WhatsApp de alertas e/ou webhook (Configurações → WhatsApp).</div>`;
      if (x.t === 'http') f = `<div class="row" style="flex-wrap:nowrap"><select class="i" style="width:90px" data-k="actions.${i}.method">${['POST', 'GET', 'PUT'].map(m => opt(m, m, x.method || 'POST')).join('')}</select><input class="i" data-k="actions.${i}.url" value="${esc(x.url || '')}" placeholder="https://seu-n8n/webhook/..."></div>
        <label class="f">Corpo JSON (vazio = envia dados do contato)</label><textarea class="i mono" data-k="actions.${i}.body">${esc(x.body || '')}</textarea>
        <label class="f">Salvar da resposta: caminho → campo</label><div class="row" style="flex-wrap:nowrap"><input class="i mono" data-k="actions.${i}.path" value="${esc(x.path || '')}" placeholder="ex: data.preco"><select class="i" data-k="actions.${i}.saveField">${fieldOpts(x.saveField)}</select></div>`;
      if (x.t === 'conversion') f = `<input class="i" data-k="actions.${i}.name" value="${esc(x.name || '')}" placeholder="Nome (ex: venda)"><input class="i" style="margin-top:4px" type="number" data-k="actions.${i}.value" value="${esc(x.value || '')}" placeholder="Valor R$">`;
      return `<div class="item"><div class="ih"><select class="i" data-k="actions.${i}.t" data-re style="font-weight:600">${ACTS.map(a => opt(a[0], a[1], x.t)).join('')}</select><button class="btn s ghost" data-rm="${i}">✕</button></div>${f}</div>`;
    }).join('') + '<button class="btn" id="aact">+ Adicionar ação</button><p class="sm mute">As ações rodam em ordem, todas no mesmo passo.</p>';
    bind(pb, d, (k, v, el) => upd(el.dataset.re !== undefined));
    $$('[data-rm]', pb).forEach(b => b.onclick = () => { d.actions.splice(+b.dataset.rm, 1); upd(true); });
    $$('[data-newtag]', pb).forEach(i => i.onkeydown = e => { if (e.key === 'Enter' && i.value.trim()) { const g = { id: uid('g'), name: i.value.trim() }; S.config.tags.push(g); d.actions[+i.dataset.newtag].tag = g.id; upd(true); } });
    $('#aact', pb).onclick = () => { d.actions.push({ t: 'add_tag', tag: '' }); upd(true); };
  },
  condition(pb, n, upd) { pb.innerHTML = '<p class="sm mute">Divide o caminho: quem atende às regras vai por “Atende”, o resto por “Não atende”.</p><div id="crules"></div>'; mountRules($('#crules', pb), n.data, () => upd()); },
  random(pb, n, upd) {
    const d = n.data;
    const draw = () => {
      const tot = d.variants.reduce((s, v) => s + (+v.pct || 0), 0);
      pb.innerHTML = '<p class="sm mute">Envia cada contato para um caminho aleatório (teste A/B). Até 6 variações.</p>' + d.variants.map((v, i) => `<div class="row" style="margin-bottom:6px;flex-wrap:nowrap"><input class="i" style="width:90px" data-k="variants.${i}.name" value="${esc(v.name)}"><input class="i" type="number" data-num data-k="variants.${i}.pct" value="${v.pct}"><span>%</span><button class="btn s ghost" data-rm="${i}">✕</button></div>`).join('') + `<div class="sm ${tot === 100 ? 'mute' : ''}" style="${tot !== 100 ? 'color:var(--red)' : ''}">Total: ${tot}%</div>${d.variants.length < 6 ? '<button class="btn s" id="av">+ Variação</button>' : ''}`;
      bind(pb, d, (k) => { upd(); if (/pct/.test(k)) { const t2 = d.variants.reduce((s, v) => s + (+v.pct || 0), 0); const el = $$('.sm', pb).pop(); el.textContent = 'Total: ' + t2 + '%'; el.style.color = t2 !== 100 ? 'var(--red)' : ''; } });
      $$('[data-rm]', pb).forEach(b => b.onclick = () => { if (d.variants.length <= 2) return; const v = d.variants.splice(+b.dataset.rm, 1)[0]; delete n.next[v.id]; upd(true); });
      if ($('#av', pb)) $('#av', pb).onclick = () => { d.variants.push({ id: uid('v'), name: String.fromCharCode(65 + d.variants.length), pct: 0 }); upd(true); };
    };
    draw();
  },
  delay(pb, n, upd) {
    pb.innerHTML = `<p class="sm mute">Espera antes de seguir. O contato continua recebendo outras automações enquanto isso.</p><div class="row" style="flex-wrap:nowrap"><input class="i" type="number" data-num data-k="value" value="${n.data.value}"><select class="i" data-k="unit">${opt('min', 'minutos', n.data.unit)}${opt('h', 'horas', n.data.unit)}${opt('d', 'dias', n.data.unit)}</select></div><p class="sm mute">No simulador, use ⏩ para pular a espera.</p>`;
    bind(pb, n.data, () => upd());
  },
  goto(pb, n, upd) {
    pb.innerHTML = `<p class="sm mute">Passa o contato para outra automação.</p><select class="i" data-k="autId">${autOpts(n.data.autId, '— escolher —')}</select>${n.data.autId ? `<a class="sm" href="#/flow/${n.data.autId}">Abrir automação →</a>` : ''}<button class="btn s" style="margin-top:8px" id="gnew">+ Criar nova automação</button>`;
    bind(pb, n.data, () => upd(true));
    $('#gnew', pb).onclick = () => { const a = Templates.blank.make(); a.name = 'Sub-fluxo ' + (S.config.automations.length + 1); S.config.automations.push(a); n.data.autId = a.id; upd(true); };
  },
  ai(pb, n, upd) {
    pb.innerHTML = `<p class="sm mute">O Claude lê as últimas mensagens da conversa e gera uma resposta. ${S.config.settings.anthropicKey ? '' : '<b style="color:var(--red)">Configure a chave em Configurações → IA.</b>'}</p>
      <label class="f">Instruções / personalidade</label><textarea class="i" data-k="system" style="min-height:110px">${esc(n.data.system || '')}</textarea>
      <label class="f">Tarefa</label><textarea class="i" id="aip" data-k="prompt">${esc(n.data.prompt || '')}</textarea>${varsHTML('aip')}
      <label class="row" style="margin-top:8px"><input type="checkbox" data-k="sendReply" ${n.data.sendReply !== false ? 'checked' : ''}> Enviar a resposta ao cliente</label>
      <label class="f">Salvar resultado no campo (opcional)</label><select class="i" data-k="saveField">${fieldOpts(n.data.saveField)}</select>
      <label class="f">Mensagem se a IA falhar</label><input class="i" data-k="fallback" value="${esc(n.data.fallback || '')}" placeholder="Já te respondo!">
      <p class="sm mute">Dica: use “Salvar no campo” + Condição para classificar intenção (ex: tarefa “Responda só COMPRA, DUVIDA ou OUTRO”).</p>`;
    bind(pb, n.data, () => upd());
  },
  note(pb, n, upd) { pb.innerHTML = '<p class="sm mute">Só para você — não é enviado.</p><textarea class="i" data-k="text" style="min-height:120px">' + esc(n.data.text) + '</textarea>'; bind(pb, n.data, () => upd()); }
};
