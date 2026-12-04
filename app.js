/* Zambonini Flow — painel */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => Engine.uid(p);
const fmtDate = t => t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const ago = t => { if (!t) return '—'; const s = (Date.now() - t) / 1000; if (s < 60) return 'agora'; if (s < 3600) return Math.floor(s / 60) + ' min'; if (s < 86400) return Math.floor(s / 3600) + ' h'; return Math.floor(s / 86400) + ' d'; };
const initials = n => String(n || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase();

let S = null, MODE = 'local', saveTimer = null, PAGE = null, INFO = {};
const QS = new URLSearchParams(location.search);
const EMBED = QS.get('embed') === '1';
let KEY = QS.get('k') || (() => { try { return localStorage.getItem('zf_key') || ''; } catch (e) { return ''; } })();
if (QS.get('k')) { try { localStorage.setItem('zf_key', KEY); } catch (e) { } }
function apiFetch(u, o = {}) { o.headers = Object.assign({}, o.headers || {}, KEY ? { 'X-ZF-Key': KEY } : {}); return fetch(u, o); }
function showLogin(msg) {
  document.body.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;background:#111827;font:14px system-ui"><form id="lf" style="background:#fff;padding:28px;border-radius:14px;width:320px"><div style="font-weight:800;font-size:18px;margin-bottom:4px">Zambonini Flow</div><div style="color:#6b7280;margin-bottom:14px">${msg || 'Digite a senha do painel'}</div><input id="lp" type="password" placeholder="Senha" style="width:100%;padding:10px;border:1px solid #e5e7eb;border-radius:8px;font:inherit" autofocus><button style="margin-top:12px;width:100%;padding:10px;border:0;border-radius:8px;background:#16a34a;color:#fff;font-weight:700;font:inherit;cursor:pointer">Entrar</button></form></div>`;
  document.getElementById('lf').onsubmit = e => { e.preventDefault(); KEY = document.getElementById('lp').value; try { localStorage.setItem('zf_key', KEY); } catch (x) { } location.reload(); };
}
const BASE = () => INFO.publicUrl || location.origin;
const LS = 'zflow_state_v1';
const lsGet = () => { try { return JSON.parse(localStorage.getItem(LS)); } catch (e) { return null; } };
const lsSet = v => { try { localStorage.setItem(LS, JSON.stringify(v)); } catch (e) { } };

/* ---------- adaptador local (modo sem servidor) ---------- */
const LocalAdapter = {
  sleep: ms => new Promise(r => setTimeout(r, Math.min(ms, 400))),
  async ai(state, { system, prompt, history }) {
    const st = state.config.settings;
    if (!st.anthropicKey) throw new Error('Configure a chave da IA em Configurações → IA');
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': st.anthropicKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: st.aiModel || 'claude-sonnet-5-5', max_tokens: 700, system: system || 'Você é atendente da loja. Responda curto, em português do Brasil.', messages: [{ role: 'user', content: (history ? 'Conversa até agora:\n' + history + '\n\n' : '') + 'Tarefa: ' + prompt }] })
    });
    const j = await r.json(); if (!r.ok) throw new Error(j.error ? j.error.message : r.status);
    return (j.content || []).map(c => c.text || '').join('').trim();
  },
  async http({ method, url, body, headers }) {
    const r = await fetch(url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: method === 'GET' ? undefined : body });
    const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
  },
  async notify(state, c, text) { const u = state.config.settings.notifyWebhook; if (u) try { await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, contact: { name: c.name, phone: c.phone } }) }); } catch (e) { } }
};

/* ---------- persistência ---------- */
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 350);
}
async function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  if (MODE === 'server') { try { await apiFetch('api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(S.config) }); } catch (e) { toast('Falha ao salvar no servidor'); } }
  else lsSet(S);
}
async function op(o, opts = {}) {
  let res = {};
  if (MODE === 'server') {
    if (saveTimer) await flush();
    const r = await apiFetch('api/op', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
    const j = await r.json(); S.runtime = j.state.runtime; Engine.mergeServerConfig(S.config, j.state.config); res = j.result || {};
  } else {
    res = await Engine.applyOp(S, o, LocalAdapter) || {}; lsSet(S);
  }
  if (!opts.silent) refresh(true);
  return res;
}

async function loop() {
  try {
    if (MODE === 'server') {
      const r = await apiFetch('api/state', { cache: 'no-store' }); const st = await r.json();
      const before = JSON.stringify(S.runtime).length; S.runtime = st.runtime; Engine.mergeServerConfig(S.config, st.config);
      if (JSON.stringify(S.runtime).length !== before) refresh(false);
    } else {
      const ch = await Engine.tick(S, LocalAdapter); if (ch) { lsSet(S); refresh(false); }
    }
  } catch (e) { }
}

/* ---------- UI helpers ---------- */
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); }
function modal(title, body, buttons = [], opts = {}) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" style="${opts.width ? 'width:' + opts.width + 'px' : ''}"><div class="hd">${esc(title)}<button class="btn ghost right x">✕</button></div><div class="bd">${body}</div>${buttons.length ? '<div class="ft"></div>' : ''}</div>`;
  const close = () => bg.remove();
  $('.x', bg).onclick = close; bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  buttons.forEach(b => { const el = document.createElement('button'); el.className = 'btn ' + (b.cls || ''); el.textContent = b.t; el.onclick = async () => { const r = await b.fn(bg); if (r !== false) close(); }; $('.ft', bg).appendChild(el); });
  document.body.appendChild(bg); const f = $('input,textarea,select', $('.bd', bg)); if (f && !opts.nofocus) f.focus();
  return { el: bg, close };
}
function ask(text, okText = 'Confirmar', danger) { return new Promise(res => { modal('Confirmação', `<div>${text}</div>`, [{ t: 'Cancelar', fn: () => res(false) }, { t: okText, cls: danger ? 'd' : 'p', fn: () => res(true) }], { nofocus: true }); }); }
function prompt2(title, label, val = '') { return new Promise(res => { const m = modal(title, `<label class="f">${esc(label)}</label><input class="i" id="pv" value="${esc(val)}">`, [{ t: 'Cancelar', fn: () => res(null) }, { t: 'OK', cls: 'p', fn: () => res($('#pv', m.el).value.trim()) }]); $('#pv', m.el).onkeydown = e => { if (e.key === 'Enter') { res($('#pv', m.el).value.trim()); m.close(); } }; }); }
function download(name, text, type = 'text/plain') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); }
function setPath(o, p, v) { const ks = p.split('.'); let x = o; for (let i = 0; i < ks.length - 1; i++) { if (x[ks[i]] == null) x[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; x = x[ks[i]]; } x[ks[ks.length - 1]] = v; }
function getPath(o, p) { return p.split('.').reduce((x, k) => x == null ? x : x[k], o); }
/* liga inputs com data-k ao objeto */
function bind(root, obj, cb) {
  $$('[data-k]', root).forEach(el => {
    const ev = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.num !== undefined) v = v === '' ? '' : parseFloat(v);
      setPath(obj, el.dataset.k, v); cb && cb(el.dataset.k, v, el);
    });
  });
}
const tagOpts = (sel, allowEmpty = true) => (allowEmpty ? '<option value="">— escolher —</option>' : '') + S.config.tags.map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
const fieldOpts = sel => '<option value="">— campo —</option>' + S.config.fields.map(f => `<option value="${f.key}" ${f.key === sel ? 'selected' : ''}>${esc(f.name)}</option>`).join('');
const autOpts = (sel, empty = '— nenhuma —') => `<option value="">${empty}</option>` + S.config.automations.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}${a.status !== 'live' ? ' (rascunho)' : ''}</option>`).join('');
const seqOpts = sel => '<option value="">— sequência —</option>' + S.config.sequences.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
const teamOpts = sel => '<option value="">Ninguém</option>' + S.config.team.map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
const tagName = id => (S.config.tags.find(t => t.id === id) || {}).name || '?';
const opt = (v, l, cur) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`;
const chIcon = c => c.channel === 'instagram' ? '<span title="Instagram" style="color:#d6249f">◎</span>' : c.channel === 'teste' ? '🧪' : '<span title="WhatsApp" style="color:#16a34a">●</span>';
const contacts = () => Object.values(S.runtime.contacts);
const realContacts = () => contacts().filter(c => c.channel !== 'teste');
const VARS = () => ['first_name', 'name', 'phone', 'last_input', ...S.config.fields.map(f => f.key)];
const varsHTML = target => `<div class="vars">${VARS().map(v => `<span data-ins="${target}" data-v="{{${v}}}">{{${v}}}</span>`).join('')}</div>`;
document.addEventListener('mousedown', e => {
  const s = e.target.closest('[data-ins]'); if (!s) return; e.preventDefault();
  const ta = document.getElementById(s.dataset.ins) || $(s.dataset.ins); if (!ta) return;
  const p = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, p) + s.dataset.v + ta.value.slice(ta.selectionEnd ?? p); ta.dispatchEvent(new Event('input')); ta.focus();
});

/* ---------- componente: regras (filtros/condições) ---------- */
const OPS_TXT = [['eq', 'é igual a'], ['neq', 'é diferente de'], ['contains', 'contém'], ['ncontains', 'não contém'], ['starts', 'começa com'], ['gt', 'maior que'], ['lt', 'menor que'], ['set', 'está preenchido'], ['unset', 'está vazio']];
const SYS = [['name', 'Nome'], ['phone', 'Telefone'], ['last_input', 'Última resposta'], ['created_days', 'Dias desde inscrição'], ['seen_days', 'Dias sem interação'], ['status', 'Status (subscribed/unsubscribed)'], ['conv', 'Conversa (open/closed/none)'], ['channel', 'Canal'], ['ig_follows', 'Segue o Instagram (sim/nao)'], ['username', '@ do Instagram']];
function mountRules(el, f, onChange) {
  f.rules = f.rules || []; f.match = f.match || 'all';
  const draw = () => {
    el.innerHTML = `<div class="row" style="margin-bottom:6px"><span class="sm">Corresponder</span><select class="i" style="width:auto" data-k="match">${opt('all', 'TODAS as regras', f.match)}${opt('any', 'QUALQUER regra', f.match)}</select></div>` +
      f.rules.map((r, i) => {
        let mid = '';
        if (r.kind === 'tag') mid = `<select class="i" data-k="rules.${i}.op">${opt('has', 'tem a tag', r.op)}${opt('not', 'não tem a tag', r.op)}</select><select class="i" data-k="rules.${i}.tag">${tagOpts(r.tag)}</select>`;
        else if (r.kind === 'seq') mid = `<select class="i" data-k="rules.${i}.op">${opt('in', 'está na', r.op)}${opt('not', 'não está na', r.op)}</select><select class="i" data-k="rules.${i}.seq">${seqOpts(r.seq)}</select>`;
        else if (r.kind === 'segment') mid = `<select class="i" data-k="rules.${i}.segment"><option value="">— segmento —</option>${S.config.segments.map(s => opt(s.id, esc(s.name), r.segment)).join('')}</select>`;
        else {
          const left = r.kind === 'field' ? `<select class="i" data-k="rules.${i}.field">${fieldOpts(r.field)}</select>` : `<select class="i" data-k="rules.${i}.key">${SYS.map(s => opt(s[0], s[1], r.key)).join('')}</select>`;
          mid = left + `<select class="i" data-k="rules.${i}.op">${OPS_TXT.map(o => opt(o[0], o[1], r.op)).join('')}</select>` + (['set', 'unset'].includes(r.op) ? '' : `<input class="i" data-k="rules.${i}.value" value="${esc(r.value || '')}" placeholder="valor">`);
        }
        return `<div class="row" style="margin-bottom:6px;flex-wrap:nowrap"><select class="i" style="width:110px" data-k="rules.${i}.kind" data-re>${opt('tag', 'Tag', r.kind)}${opt('field', 'Campo', r.kind)}${opt('sys', 'Sistema', r.kind)}${opt('seq', 'Sequência', r.kind)}${opt('segment', 'Segmento', r.kind)}</select>${mid}<button class="btn s ghost" data-del="${i}">✕</button></div>`;
      }).join('') + `<button class="btn s" data-add>+ Regra</button>`;
    bind(el, f, (k, v, inp) => { if (inp.dataset.re !== undefined || /\.op$/.test(k)) draw(); onChange && onChange(); });
    $$('[data-del]', el).forEach(b => b.onclick = () => { f.rules.splice(+b.dataset.del, 1); draw(); onChange && onChange(); });
    $('[data-add]', el).onclick = () => { f.rules.push({ kind: 'tag', op: 'has', tag: '' }); draw(); onChange && onChange(); };
  };
  draw();
}

/* ---------- navegação ---------- */
const NAV = [['dashboard', '📊', 'Início'], ['inbox', '💬', 'Inbox'], ['instagram', '📸', 'Instagram'], ['contacts', '👥', 'Contatos'], ['automations', '⚡', 'Automações'], ['basics', '🧩', 'Básico & Palavras'], ['broadcasts', '📣', 'Transmissões'], ['sequences', '⏱️', 'Sequências'], ['growth', '🌱', 'Crescimento'], ['settings', '⚙️', 'Configurações']];
function drawNav(cur) {
  const open = realContacts().filter(c => c.conv && c.conv.status === 'open' && c.conv.unread).length;
  $('#side').innerHTML = `<div class="brand"><i>Z</i><span>${esc(S.config.settings.botName || 'Zambonini Flow')}</span></div>` +
    NAV.map(n => `<a href="#/${n[0]}" class="${cur === n[0] || (cur === 'flow' && n[0] === 'automations') ? 'on' : ''}"><b>${n[1]}</b><span>${n[2]}</span>${n[0] === 'inbox' && open ? `<em class="badge">${open}</em>` : ''}</a>`).join('') +
    `<a href="#" id="simbtn"><b>📱</b><span>Testar bot</span></a><div class="foot">${MODE === 'server' ? '🟢 Servidor conectado' : '🟡 Modo local (navegador)'}</div>`;
  $('#simbtn').onclick = e => { e.preventDefault(); Sim.open(); };
}
function route() {
  const h = (location.hash || '#/dashboard').slice(2).split('/');
  const name = h[0] || 'dashboard';
  PAGE = Pages[name] ? { name, arg: h[1] } : { name: 'dashboard' };
  drawNav(PAGE.name);
  $('#main').scrollTop = 0;
  Pages[PAGE.name].render($('#main'), PAGE.arg);
}
function refresh(force) {
  drawNav(PAGE.name);
  const p = Pages[PAGE.name];
  const ae = document.activeElement;
  const typing = ae && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName) && $('#main').contains(ae);
  if (p.refresh) p.refresh(force);
  else if (force || (!typing && p.live)) p.render($('#main'), PAGE.arg);
  Sim.draw();
}

const Pages = {};

/* ---------- Início ---------- */
Pages.dashboard = {
  live: true,
  render(el) {
    const cs = realContacts(), day = 864e5, t = Date.now();
    const ev = S.runtime.events || [];
    const sentToday = cs.reduce((n, c) => n + (c.messages || []).filter(m => m.dir === 'out' && m.at > t - day).length, 0);
    const days = [...Array(14)].map((_, i) => { const d0 = new Date(); d0.setHours(0, 0, 0, 0); const s = d0.getTime() - (13 - i) * day; return { l: new Date(s).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), n: cs.filter(c => c.createdAt >= s && c.createdAt < s + day).length }; });
    const mx = Math.max(1, ...days.map(d => d.n));
    const top = [...S.config.automations].sort((a, b) => ((b.stats || {}).runs || 0) - ((a.stats || {}).runs || 0)).slice(0, 6);
    const st = S.config.settings;
    el.innerHTML = `<div class="page"><h1>Olá, ${esc(st.ownerName || 'Caio')} 👋</h1><div class="sub">Visão geral do seu bot de WhatsApp</div>
    <div class="grid g4">
      ${[['Contatos', cs.length], ['Novos (7 dias)', cs.filter(c => c.createdAt > t - 7 * day).length], ['Conversas abertas', cs.filter(c => c.conv && c.conv.status === 'open').length], ['Automações ativas', S.config.automations.filter(a => a.status === 'live').length], ['Mensagens enviadas hoje', sentToday], ['Conversões', ev.length + (ev.length ? ' · R$ ' + ev.reduce((s, e) => s + (e.value || 0), 0).toLocaleString('pt-BR') : '')]].map(k => `<div class="card kpi"><div class="l">${k[0]}</div><div class="n">${k[1]}</div></div>`).join('')}
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Novos contatos — 14 dias</h2>
        <svg viewBox="0 0 420 160" width="100%">${days.map((d, i) => `<rect x="${i * 30 + 4}" y="${130 - d.n / mx * 115}" width="22" height="${Math.max(1, d.n / mx * 115)}" rx="3" fill="#16a34a"><title>${d.l}: ${d.n}</title></rect>${i % 2 === 0 ? `<text x="${i * 30 + 15}" y="150" font-size="9" text-anchor="middle" fill="#6b7280">${d.l}</text>` : ''}`).join('')}</svg></div>
      <div class="card"><h2>Automações mais usadas</h2>${top.length ? `<table class="t">${top.map(a => `<tr class="click" onclick="location.hash='#/flow/${a.id}'"><td>${esc(a.name)}</td><td class="mute">${(a.stats || {}).runs || 0} execuções</td><td>${a.status === 'live' ? '<span class="chip g">Ativa</span>' : '<span class="chip gr">Rascunho</span>'}</td></tr>`).join('')}</table>` : '<div class="empty">Nenhuma automação</div>'}</div>
      <div class="card"><h2>Status da conexão</h2>
        <div>Modo: <b>${MODE === 'server' ? 'Servidor (WhatsApp real)' : 'Local — só testes no simulador'}</b></div>
        <div style="margin-top:6px">Evolution API: ${st.evoUrl && st.evoInstance ? `<span class="chip g">configurada · ${esc(st.evoInstance)}</span>` : '<span class="chip y">não configurada</span>'}</div>
        <div style="margin-top:6px">IA (Claude): ${st.anthropicKey ? '<span class="chip g">configurada</span>' : '<span class="chip y">sem chave</span>'}</div>
        ${MODE !== 'server' ? '<p class="sm mute">Para responder no WhatsApp de verdade, rode o <span class="mono">server.js</span> (veja o LEIA-ME).</p>' : ''}
      </div>
      <div class="card"><h2>Atividade recente</h2><div style="max-height:220px;overflow:auto">${(S.runtime.log || []).slice(0, 30).map(l => `<div class="sm"><span class="mute">${fmtDate(l.at)}</span> ${esc(l.t)}</div>`).join('') || '<div class="mute">Sem eventos</div>'}</div></div>
    </div></div>`;
  }
};

/* ---------- Contatos ---------- */
const CF = { q: '', filter: { match: 'all', rules: [] }, sel: new Set(), seg: '', showTest: false };
function filteredContacts() {
  const q = Engine.norm(CF.q);
  return contacts().filter(c => (CF.showTest || c.channel !== 'teste') && (!q || Engine.norm(c.name + ' ' + c.phone + ' ' + JSON.stringify(c.fields)).includes(q)) && Engine.matchFilter(S, c, CF.filter)).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
}
Pages.contacts = {
  render(el) {
    el.innerHTML = `<div class="page"><div class="row"><div><h1>Contatos</h1><div class="sub">Filtre, segmente e faça ações em massa</div></div>
      <div class="right row"><button class="btn" id="imp">⬆ Importar CSV</button><button class="btn" id="exp">⬇ Exportar CSV</button><button class="btn p" id="newc">+ Novo contato</button></div></div>
      <div class="card" style="margin-bottom:12px"><div class="row"><input class="i grow" style="max-width:320px" id="q" placeholder="Buscar nome, telefone, campo..." value="${esc(CF.q)}">
        <select class="i" style="width:auto" id="seg"><option value="">Todos os contatos</option>${S.config.segments.map(s => opt(s.id, '📁 ' + esc(s.name), CF.seg)).join('')}</select>
        <label class="sm row" style="gap:4px"><input type="checkbox" id="st" ${CF.showTest ? 'checked' : ''}> mostrar contatos de teste</label>
        <button class="btn s right" id="saveseg">Salvar como segmento</button>${CF.seg ? '<button class="btn s d" id="delseg">Excluir segmento</button>' : ''}</div>
        <div id="rules" style="margin-top:10px"></div></div>
      <div id="bulk"></div><div id="tbl"></div></div>`;
    $('#q').oninput = e => { CF.q = e.target.value; this.table(); };
    $('#st').onchange = e => { CF.showTest = e.target.checked; this.table(); };
    $('#seg').onchange = e => { CF.seg = e.target.value; const s = S.config.segments.find(x => x.id === CF.seg); CF.filter = s ? JSON.parse(JSON.stringify(s.filter)) : { match: 'all', rules: [] }; this.render(el); };
    $('#saveseg').onclick = async () => { const n = await prompt2('Novo segmento', 'Nome do segmento'); if (n) { const s = { id: uid('s'), name: n, filter: JSON.parse(JSON.stringify(CF.filter)) }; S.config.segments.push(s); CF.seg = s.id; persist(); this.render(el); toast('Segmento salvo'); } };
    if ($('#delseg')) $('#delseg').onclick = async () => { if (await ask('Excluir segmento?', 'Excluir', 1)) { S.config.segments = S.config.segments.filter(s => s.id !== CF.seg); CF.seg = ''; persist(); this.render(el); } };
    mountRules($('#rules'), CF.filter, () => this.table());
    $('#newc').onclick = () => { const m = modal('Novo contato', `<label class="f">Nome</label><input class="i" id="nn"><label class="f">WhatsApp (com DDD, ex: 5516999999999)</label><input class="i" id="np">`, [{ t: 'Cancelar', fn: () => { } }, { t: 'Criar', cls: 'p', fn: async () => { const r = await op({ type: 'create', name: $('#nn', m.el).value, phone: $('#np', m.el).value.replace(/\D/g, '') }); openContact(r.contactId); } }]); };
    $('#exp').onclick = () => exportCSV(filteredContacts());
    $('#imp').onclick = importCSV;
    this.table();
  },
  refresh(force) { if ($('#tbl')) this.table(); },
  table() {
    const list = filteredContacts();
    const sel = CF.sel; [...sel].forEach(id => { if (!S.runtime.contacts[id]) sel.delete(id); });
    $('#bulk').innerHTML = sel.size ? `<div class="card row" style="margin-bottom:10px;background:#f0fdf4"><b>${sel.size} selecionado(s)</b>
      <select class="i" style="width:auto" id="bact"><option value="">Ação em massa…</option><option value="add_tag">Adicionar tag</option><option value="remove_tag">Remover tag</option><option value="set_field">Definir campo</option><option value="run_automation">Executar automação</option><option value="sub_seq">Inscrever em sequência</option><option value="unsub_seq">Remover da sequência</option><option value="unsubscribe">Descadastrar</option><option value="subscribe">Recadastrar</option><option value="delete">Excluir</option></select>
      <button class="btn s" id="bclr">Limpar seleção</button></div>` : '';
    if (sel.size) { $('#bact').onchange = e => bulkAction(e.target.value, [...sel]); $('#bclr').onclick = () => { sel.clear(); this.table(); }; }
    $('#tbl').innerHTML = `<div class="card" style="padding:0;overflow:auto"><table class="t"><tr><th style="width:30px"><input type="checkbox" id="all"></th><th>Nome</th><th>Canal</th><th>Tags</th><th>Status</th><th>Inscrito</th><th>Última interação</th></tr>
      ${list.slice(0, 500).map(c => `<tr class="click" data-id="${c.id}"><td><input type="checkbox" data-ck="${c.id}" ${sel.has(c.id) ? 'checked' : ''}></td><td><div class="row" style="gap:8px;flex-wrap:nowrap"><div class="av" style="width:28px;height:28px;font-size:11px">${initials(c.name)}</div><b>${esc(c.name)}</b>${c.channel === 'teste' ? '<span class="chip y">teste</span>' : ''}</div></td><td class="mono">${chIcon(c)} ${esc(c.channel === 'instagram' ? '@' + (c.username || '') : c.phone)}</td><td>${(c.tags || []).map(t => `<span class="chip">${esc(tagName(t))}</span>`).join('')}</td><td>${c.status === 'unsubscribed' ? '<span class="chip r">Descadastrado</span>' : '<span class="chip g">Inscrito</span>'}</td><td class="sm">${fmtDate(c.createdAt)}</td><td class="sm">${ago(c.lastSeen)}</td></tr>`).join('')}
      </table>${list.length ? `<div class="sm mute" style="padding:8px 10px">${list.length} contato(s)${list.length > 500 ? ' — mostrando 500' : ''}</div>` : '<div class="empty">Nenhum contato encontrado</div>'}</div>`;
    $('#all').onchange = e => { list.forEach(c => e.target.checked ? sel.add(c.id) : sel.delete(c.id)); this.table(); };
    $$('#tbl tr[data-id]').forEach(tr => tr.onclick = e => { if (e.target.dataset.ck) { e.target.checked ? sel.add(e.target.dataset.ck) : sel.delete(e.target.dataset.ck); this.table(); return; } openContact(tr.dataset.id); });
  }
};
async function bulkAction(a, ids) {
  if (!a) return;
  const sel = (title, html, fn) => { const m = modal(title, html, [{ t: 'Cancelar', fn: () => Pages.contacts.table() }, { t: 'Aplicar', cls: 'p', fn: async () => { await fn(m.el); toast('Feito ✔'); } }]); };
  if (a === 'add_tag' || a === 'remove_tag') sel(a === 'add_tag' ? 'Adicionar tag' : 'Remover tag', `<label class="f">Tag</label><select class="i" id="v">${tagOpts('', false)}</select>${a === 'add_tag' ? '<label class="f">ou nova tag</label><input class="i" id="nv">' : ''}`, async m => op({ type: a, ids, tag: ($('#nv', m) && $('#nv', m).value.trim()) || $('#v', m).value }));
  else if (a === 'set_field') sel('Definir campo', `<label class="f">Campo</label><select class="i" id="f">${fieldOpts('')}</select><label class="f">Valor</label><input class="i" id="v">`, async m => op({ type: 'set_field', ids, field: $('#f', m).value, value: $('#v', m).value }));
  else if (a === 'run_automation') sel('Executar automação', `<label class="f">Automação</label><select class="i" id="v">${autOpts('', '— escolher —')}</select><p class="sm mute">Cuidado: no WhatsApp real, enviar para muitos contatos de uma vez pode gerar bloqueio do número.</p>`, async m => op({ type: 'run_automation', ids, autId: $('#v', m).value }));
  else if (a === 'sub_seq' || a === 'unsub_seq') sel('Sequência', `<label class="f">Sequência</label><select class="i" id="v">${seqOpts('')}</select>`, async m => op({ type: a, ids, seq: $('#v', m).value }));
  else if (a === 'unsubscribe' || a === 'subscribe') { await op({ type: 'status', ids, status: a === 'unsubscribe' ? 'unsubscribed' : 'subscribed' }); toast('Feito ✔'); }
  else if (a === 'delete') { if (await ask(`Excluir ${ids.length} contato(s) permanentemente?`, 'Excluir', 1)) { await op({ type: 'delete', ids }); CF.sel.clear(); } else Pages.contacts.table(); }
}
function exportCSV(list) {
  const fk = S.config.fields.map(f => f.key);
  const rows = [['name', 'phone', 'tags', 'status', 'created', ...fk]].concat(list.map(c => [c.name, c.phone, (c.tags || []).map(tagName).join(';'), c.status, new Date(c.createdAt).toISOString(), ...fk.map(k => (c.fields || {})[k] ?? '')]));
  download('contatos.csv', '﻿' + rows.map(r => r.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\n'), 'text/csv');
}
function parseCSV(t) {
  const out = []; let row = [], v = '', q = false; const sep = (t.split('\n')[0].match(/;/g) || []).length > (t.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"' && t[i + 1] === '"') { v += '"'; i++; } else if (ch === '"') q = false; else v += ch; } else if (ch === '"') q = true; else if (ch === sep) { row.push(v); v = ''; } else if (ch === '\n') { row.push(v); out.push(row); row = []; v = ''; } else if (ch !== '\r') v += ch; }
  if (v || row.length) { row.push(v); out.push(row); } return out;
}
function importCSV() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.csv,text/csv';
  inp.onchange = async () => {
    const t = (await inp.files[0].text()).replace(/^﻿/, ''); const rows = parseCSV(t).filter(r => r.some(x => x.trim()));
    if (rows.length < 2) return toast('CSV vazio');
    const map = h => { const n = Engine.norm(h); return /nome|name/.test(n) ? 'name' : /tel|phone|whats|celular|numero/.test(n) ? 'phone' : /tag|etiqueta/.test(n) ? 'tags' : n.replace(/\W+/g, '_'); };
    const hd = rows[0].map(map);
    const data = rows.slice(1).map(r => Object.fromEntries(hd.map((h, i) => [h, (r[i] || '').trim()])));
    if (await ask(`Importar <b>${data.length}</b> contatos? Colunas detectadas: ${hd.map(h => `<span class="chip">${esc(h)}</span>`).join(' ')}<p class="sm mute">Colunas que não são nome/telefone/tags viram campos personalizados.</p>`, 'Importar')) {
      hd.filter(h => !['name', 'phone', 'tags'].includes(h)).forEach(h => { if (!S.config.fields.find(f => f.key === h)) S.config.fields.push({ id: uid('f'), name: h, key: h, type: 'text' }); });
      persist(); const r = await op({ type: 'import', rows: data }); toast(r.imported + ' contatos importados');
    }
  };
  inp.click();
}
function openContact(id) {
  const c = S.runtime.contacts[id]; if (!c) return;
  $('#overlay').innerHTML = `<div class="drawer"><div class="hd"><div class="av">${initials(c.name)}</div><div class="grow"><b>${esc(c.name)}</b><div class="sm mute">${esc(c.phone)} · ${c.channel}</div></div><button class="btn ghost" id="cx">✕</button></div><div class="bd">
    <div class="row"><button class="btn s" id="cinbox">💬 Abrir no Inbox</button><button class="btn s" id="crun">⚡ Executar automação</button><button class="btn s d right" id="cdel">Excluir</button></div>
    <label class="f">Nome</label><input class="i" id="cn" value="${esc(c.name)}"><label class="f">WhatsApp</label><input class="i" id="cp" value="${esc(c.phone)}">
    <label class="f">Status</label><select class="i" id="cs">${opt('subscribed', 'Inscrito', c.status)}${opt('unsubscribed', 'Descadastrado', c.status)}</select>
    <label class="f">Tags</label><div>${(c.tags || []).map(t => `<span class="chip">${esc(tagName(t))} <b data-rt="${t}">✕</b></span>`).join('') || '<span class="mute sm">sem tags</span>'}</div>
    <div class="row" style="margin-top:6px"><select class="i grow" id="ct">${tagOpts('')}</select><input class="i grow" id="ctn" placeholder="ou nova tag"><button class="btn s" id="cta">+</button></div>
    <label class="f">Campos personalizados</label>${S.config.fields.map(f => `<div class="row" style="margin-bottom:5px;flex-wrap:nowrap"><span class="sm" style="width:110px">${esc(f.name)}</span><input class="i" data-fk="${f.key}" value="${esc((c.fields || {})[f.key] ?? '')}"></div>`).join('')}
    <label class="f">Sequências</label><div>${Object.keys(c.seqs || {}).map(s => `<span class="chip g">${esc((S.config.sequences.find(x => x.id === s) || {}).name || s)} <b data-us="${s}">✕</b></span>`).join('') || '<span class="mute sm">nenhuma</span>'}</div>
    <div class="row" style="margin-top:6px"><select class="i grow" id="csq">${seqOpts('')}</select><button class="btn s" id="csqa">Inscrever</button></div>
    <label class="f">Anotações</label><textarea class="i" id="cnotes">${esc(c.notes || '')}</textarea>
    <label class="f">Info</label><div class="sm mute">Inscrito em ${fmtDate(c.createdAt)} · última interação ${ago(c.lastSeen)} · ${(c.messages || []).length} mensagens${c.refs ? ' · origem: ' + esc(c.refs.join(', ')) : ''}</div>
    </div></div>`;
  const close = () => $('#overlay').innerHTML = '';
  $('#cx').onclick = close;
  const upd = patch => op({ type: 'update', contactId: id, patch }, { silent: true });
  $('#cn').onchange = e => upd({ name: e.target.value }); $('#cp').onchange = e => upd({ phone: e.target.value.replace(/\D/g, '') });
  $('#cs').onchange = e => op({ type: 'status', contactId: id, status: e.target.value }, { silent: true });
  $('#cnotes').onchange = e => upd({ notes: e.target.value });
  $$('[data-fk]').forEach(i => i.onchange = () => op({ type: 'set_field', contactId: id, field: i.dataset.fk, value: i.value }, { silent: true }));
  $$('[data-rt]').forEach(b => b.onclick = async () => { await op({ type: 'remove_tag', contactId: id, tag: b.dataset.rt }); openContact(id); });
  $$('[data-us]').forEach(b => b.onclick = async () => { await op({ type: 'unsub_seq', contactId: id, seq: b.dataset.us }); openContact(id); });
  $('#cta').onclick = async () => { const t = $('#ctn').value.trim() || $('#ct').value; if (t) { await op({ type: 'add_tag', contactId: id, tag: t }); openContact(id); } };
  $('#csqa').onclick = async () => { if ($('#csq').value) { await op({ type: 'sub_seq', contactId: id, seq: $('#csq').value }); openContact(id); } };
  $('#cinbox').onclick = () => { IB.sel = id; IB.status = 'all'; close(); location.hash = '#/inbox'; };
  $('#crun').onclick = () => { const m = modal('Executar automação', `<select class="i" id="v">${autOpts('', '— escolher —')}</select>`, [{ t: 'Cancelar', fn: () => { } }, { t: 'Executar', cls: 'p', fn: async () => { await op({ type: 'run_automation', contactId: id, autId: $('#v', m.el).value }); toast('Automação enviada'); } }]); };
  $('#cdel').onclick = async () => { if (await ask('Excluir este contato?', 'Excluir', 1)) { await op({ type: 'delete', contactId: id }); close(); } };
}

/* ---------- Inbox ---------- */
const IB = { sel: null, status: 'open', who: 'all', q: '', note: false, ch: 'all' };
Pages.inbox = {
  render(el, arg) {
    if (arg && ['whatsapp', 'instagram', 'all'].includes(arg)) IB.ch = arg;
    el.innerHTML = `<div class="inbox"><div class="col list"><div style="padding:12px;border-bottom:1px solid var(--line)"><h2 style="margin:0 0 8px">Inbox</h2>
      <div class="row" style="flex-wrap:nowrap"><select class="i" id="ist">${opt('open', 'Abertas', IB.status)}${opt('closed', 'Fechadas', IB.status)}${opt('all', 'Todas', IB.status)}</select><select class="i" id="iwho">${opt('all', 'Todos', IB.who)}${opt('me', 'Minhas', IB.who)}${opt('none', 'Não atribuídas', IB.who)}${S.config.team.map(m => opt(m.id, esc(m.name), IB.who)).join('')}</select></div>
      <div class="row" style="margin-top:6px;flex-wrap:nowrap"><select class="i" id="ich">${opt('all', 'Todos os canais', IB.ch)}${opt('whatsapp', '● WhatsApp', IB.ch)}${opt('instagram', '◎ Instagram', IB.ch)}</select></div><input class="i" style="margin-top:6px" id="iq" placeholder="Buscar" value="${esc(IB.q)}"></div><div id="ilist" style="overflow:auto;flex:1"></div></div>
      <div class="col" id="ichat"></div><div class="col side" id="iside" style="overflow:auto"></div></div>`;
    $('#ist').onchange = e => { IB.status = e.target.value; this.list(); };
    $('#iwho').onchange = e => { IB.who = e.target.value; this.list(); };
    $('#iq').oninput = e => { IB.q = e.target.value; this.list(); };
    $('#ich').onchange = e => { IB.ch = e.target.value; this.list(); };
    this.list(); this.chat(true); this.side();
  },
  refresh() { if (!$('#ilist')) return; this.list(); this.chat(false); if (!$('#iside').contains(document.activeElement)) this.side(); },
  convs() {
    const me = S.config.team[0] && S.config.team[0].id; const q = Engine.norm(IB.q);
    return realContacts().filter(c => (c.messages || []).length && (IB.status === 'all' || (c.conv && c.conv.status) === IB.status || (IB.status === 'closed' && !(c.conv && c.conv.status)))
      && (IB.who === 'all' || (IB.who === 'none' ? !(c.conv && c.conv.assignee) : IB.who === 'me' ? c.conv && c.conv.assignee === me : c.conv && c.conv.assignee === IB.who))
      && (IB.ch === 'all' || c.channel === IB.ch)
      && (!q || Engine.norm(c.name + c.phone + (c.username || '')).includes(q))).sort((a, b) => ((b.conv || {}).lastAt || 0) - ((a.conv || {}).lastAt || 0));
  },
  list() {
    const l = this.convs();
    $('#ilist').innerHTML = l.map(c => `<div class="conv ${IB.sel === c.id ? 'on' : ''}" data-id="${c.id}"><div class="av">${initials(c.name)}</div><div style="min-width:0;flex:1"><div class="row" style="flex-wrap:nowrap"><b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${chIcon(c)} ${esc(c.name)}</b><span class="sm mute right">${ago((c.conv || {}).lastAt)}</span></div><div class="sm mute" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc((c.conv || {}).lastText || '')}</div></div>${(c.conv || {}).unread ? `<span class="badge" style="background:var(--acc);color:#fff;border-radius:9px;padding:0 7px;font-size:11px;height:18px">${c.conv.unread}</span>` : ''}</div>`).join('') || '<div class="empty">Nenhuma conversa</div>';
    $$('#ilist .conv').forEach(d => d.onclick = () => { IB.sel = d.dataset.id; this.list(); this.chat(true); this.side(); op({ type: 'read', contactId: IB.sel }, { silent: true }); });
  },
  chat(full) {
    const c = S.runtime.contacts[IB.sel]; const box = $('#ichat');
    if (!c) { box.innerHTML = '<div class="empty" style="margin:auto">Selecione uma conversa</div>'; return; }
    if (full || !$('#imsgs')) {
      const paused = c.pausedUntil && c.pausedUntil > Date.now();
      box.innerHTML = `<div style="padding:10px 14px;border-bottom:1px solid var(--line);display:flex;gap:8px;align-items:center;flex-wrap:wrap"><div class="av">${initials(c.name)}</div><div><b>${chIcon(c)} ${esc(c.name)}</b><div class="sm mute">${esc(c.channel === 'instagram' ? 'Instagram @' + (c.username || '') + ' · janela 24h ' + (Date.now() - (c.lastSeen || 0) < 864e5 ? 'aberta' : 'fechada') : c.phone)}</div></div>
        <div class="right row"><span id="ipause">${paused ? `<span class="chip y">🤖 bot pausado até ${new Date(c.pausedUntil).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span> <button class="btn s" id="iresume">Retomar bot</button>` : '<span class="chip g">🤖 bot ativo</span>'}</span>
        <select class="i" style="width:auto" id="iasg">${teamOpts((c.conv || {}).assignee)}</select>
        ${(c.conv || {}).status === 'open' ? '<button class="btn s" id="iclose">✔ Fechar</button>' : '<button class="btn s" id="iopen">Reabrir</button>'}</div></div>
        <div class="msgs" id="imsgs"></div>
        <div class="composer"><div id="icanned"></div><div class="row" style="margin-bottom:6px"><label class="sm row" style="gap:4px"><input type="checkbox" id="inote" ${IB.note ? 'checked' : ''}> nota interna</label><span class="sm mute">Digite / para respostas rápidas</span><button class="btn s right" id="imedia">📎 Mídia</button><button class="btn s" id="iflow">⚡ Enviar automação</button></div>
        <div class="row" style="flex-wrap:nowrap"><textarea class="i" id="itxt" style="min-height:44px;height:44px" placeholder="${IB.note ? 'Nota visível só para a equipe' : 'Mensagem (Enter envia, Shift+Enter quebra linha)'}"></textarea><button class="btn p" id="isend">Enviar</button></div></div>`;
      const send = async () => { const t = $('#itxt').value.trim(); if (!t) return; $('#itxt').value = ''; await op({ type: IB.note ? 'note' : 'agent_send', contactId: c.id, text: t, by: (S.config.team[0] || {}).name }); };
      $('#isend').onclick = send;
      $('#itxt').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !$('#icanned').innerHTML) { e.preventDefault(); send(); } };
      $('#itxt').oninput = e => {
        const v = e.target.value; const m = v.match(/^\/(\w*)$/);
        $('#icanned').innerHTML = m ? `<div class="canned">${S.config.canned.filter(x => x.short.startsWith(m[1])).map(x => `<div data-cn="${x.id}"><b>/${esc(x.short)}</b> <span class="mute">${esc(x.text.slice(0, 60))}</span></div>`).join('') || '<div class="mute">Nenhuma resposta rápida</div>'}</div>` : '';
        $$('[data-cn]').forEach(d => d.onmousedown = ev => { ev.preventDefault(); const x = S.config.canned.find(k => k.id === d.dataset.cn); $('#itxt').value = Engine.render(x.text, c, S); $('#icanned').innerHTML = ''; $('#itxt').focus(); });
      };
      $('#inote').onchange = e => { IB.note = e.target.checked; this.chat(true); };
      $('#iasg').onchange = e => op({ type: 'assign', contactId: c.id, member: e.target.value });
      if ($('#iclose')) $('#iclose').onclick = () => op({ type: 'conv', contactId: c.id, status: 'closed' });
      if ($('#iopen')) $('#iopen').onclick = () => op({ type: 'conv', contactId: c.id, status: 'open' });
      if ($('#iresume')) $('#iresume').onclick = () => op({ type: 'resume_bot', contactId: c.id });
      $('#imedia').onclick = () => { const m = modal('Enviar mídia', `<label class="f">Tipo</label><select class="i" id="mt"><option value="image">Imagem</option><option value="video">Vídeo</option><option value="audio">Áudio</option><option value="file">Arquivo</option></select><label class="f">URL pública do arquivo</label><input class="i" id="mu" placeholder="https://..."><label class="f">Legenda</label><input class="i" id="mc">`, [{ t: 'Cancelar', fn: () => { } }, { t: 'Enviar', cls: 'p', fn: () => op({ type: 'agent_send', contactId: c.id, mediaType: $('#mt', m.el).value, media: $('#mu', m.el).value, text: $('#mc', m.el).value }) }]); };
      $('#iflow').onclick = () => { const m = modal('Enviar automação', `<select class="i" id="v">${autOpts('', '— escolher —')}</select>`, [{ t: 'Cancelar', fn: () => { } }, { t: 'Enviar', cls: 'p', fn: () => op({ type: 'run_automation', contactId: c.id, autId: $('#v', m.el).value }) }]); };
    }
    const mb = $('#imsgs'); const atBottom = mb.scrollHeight - mb.scrollTop - mb.clientHeight < 60;
    mb.innerHTML = msgsHTML(c.messages || [], false);
    if (full || atBottom) mb.scrollTop = mb.scrollHeight;
  },
  side() {
    const c = S.runtime.contacts[IB.sel]; const el = $('#iside');
    if (!c) { el.innerHTML = ''; return; }
    el.innerHTML = `<div style="padding:14px"><h2>Perfil</h2><div class="sm mute">Inscrito ${fmtDate(c.createdAt)}</div>
      <label class="f">Tags</label><div>${(c.tags || []).map(t => `<span class="chip">${esc(tagName(t))} <b data-rt="${t}">✕</b></span>`).join('') || '<span class="sm mute">sem tags</span>'}</div>
      <div class="row" style="margin-top:6px;flex-wrap:nowrap"><select class="i" id="st2">${tagOpts('')}</select><button class="btn s" id="sta">+</button></div>
      <label class="f">Campos</label>${S.config.fields.map(f => `<div class="sm mute">${esc(f.name)}</div><input class="i" style="margin-bottom:5px" data-fk="${f.key}" value="${esc((c.fields || {})[f.key] ?? '')}">`).join('')}
      <label class="f">Anotações</label><textarea class="i" id="snotes">${esc(c.notes || '')}</textarea>
      <button class="btn s" style="margin-top:10px" id="sfull">Ver contato completo</button></div>`;
    $$('[data-rt]', el).forEach(b => b.onclick = () => op({ type: 'remove_tag', contactId: c.id, tag: b.dataset.rt }).then(() => this.side()));
    $('#sta').onclick = () => $('#st2').value && op({ type: 'add_tag', contactId: c.id, tag: $('#st2').value }).then(() => this.side());
    $$('[data-fk]', el).forEach(i => i.onchange = () => op({ type: 'set_field', contactId: c.id, field: i.dataset.fk, value: i.value }, { silent: true }));
    $('#snotes').onchange = e => op({ type: 'update', contactId: c.id, patch: { notes: e.target.value } }, { silent: true });
    $('#sfull').onclick = () => openContact(c.id);
  }
};
function msgsHTML(ms, clickable) {
  return ms.map(m => {
    const media = m.media ? (m.mediaType === 'image' ? `<img src="${esc(m.media)}">` : m.mediaType === 'video' ? `<video src="${esc(m.media)}" controls></video>` : m.mediaType === 'audio' ? `<audio src="${esc(m.media)}" controls style="width:220px"></audio>` : `<a href="${esc(m.media)}" target="_blank">📄 ${esc(m.fileName || 'arquivo')}</a>`) : '';
    let text = m.text || '';
    let btns = '';
    if (clickable && m.buttons && m.buttons.length) { text = m.plain != null ? m.plain : text; btns = m.buttons.map(b => b.type === 'url' ? `<a class="bt" href="${esc(b.url)}" target="_blank">🔗 ${esc(b.title)}</a>` : b.type === 'call' ? `<span class="bt">📞 ${esc(b.title)}</span>` : `<span class="bt" data-reply="${b.id ? 'zf:b:' + esc(b.id) : esc(b.title)}">${esc(b.title)}</span>`).join(''); }
    if (m.cards && m.cards.length) {
      return `<div class="bub ${m.dir}" style="max-width:96%;background:transparent;box-shadow:none;padding:0"><div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:4px">${m.cards.map(cd => `<div style="min-width:180px;max-width:200px;background:#fff;border:1px solid var(--line);border-radius:12px;overflow:hidden;color:#111">${cd.image ? `<img src="${esc(cd.image)}" style="width:100%;height:120px;object-fit:cover;display:block">` : ''}<div style="padding:8px"><b>${esc(cd.title || '')}</b><div class="sm mute">${esc(cd.subtitle || '')}</div></div>${(cd.buttons || []).map(b => b.type === 'url' ? `<a class="bt" style="display:block;border-top:1px solid var(--line);border-radius:0;margin:0;text-align:center" href="${esc(b.url)}" target="_blank">🔗 ${esc(b.title)}</a>` : b.type === 'call' ? `<span class="bt" style="display:block;border-top:1px solid var(--line);border-radius:0;margin:0;text-align:center">📞 ${esc(b.title)}</span>` : `<span class="bt" style="display:block;border-top:1px solid var(--line);border-radius:0;margin:0;text-align:center" ${clickable ? `data-reply="zf:b:${esc(b.id)}"` : ''}>${esc(b.title)}</span>`).join('')}</div>`).join('')}</div><div class="meta">${esc(m.by || '')} · ${new Date(m.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}${m.error ? ' ⚠️ ' + esc(m.error) : ''}</div></div>`;
    }
    return `<div class="bub ${m.dir}">${media}${esc(text)}${btns}<div class="meta">${m.dir === 'note' ? '📝 ' + esc(m.by || '') + ' · ' : m.dir === 'out' ? esc(m.by || '') + ' · ' : ''}${new Date(m.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}${m.error ? ' ⚠️ ' + esc(m.error) : ''}</div></div>`;
  }).join('');
}

/* ---------- Instagram: métricas ---------- */
const IGP = { data: null, loading: false, days: 30 };
const nfmt = n => n == null ? '—' : Number(n).toLocaleString('pt-BR');
Pages.instagram = {
  render(el) {
    if (MODE !== 'server') { el.innerHTML = '<div class="page"><h1>Instagram</h1><div class="empty card">As métricas aparecem quando o painel está rodando no servidor.</div></div>'; return; }
    const d = IGP.data;
    if (!d && !IGP.loading) this.load(false);
    const p = (d && d.profile) || {}, t = (d && d.totals) || {}, f = (d && d.flow) || {};
    const rd = (d && d.reachDaily) || [], mx = Math.max(1, ...rd.map(x => x.value || 0));
    const med = (d && d.media) || [];
    el.innerHTML = `<div class="page"><div class="row"><div class="row" style="gap:12px">${p.profile_picture_url ? `<img src="${esc(p.profile_picture_url)}" style="width:52px;height:52px;border-radius:50%">` : ''}<div><h1 style="margin:0">@${esc(p.username || 'instagram')}</h1><div class="sub" style="margin:0">${esc(p.name || '')} · últimos ${IGP.days} dias${d ? ' · atualizado ' + ago(d.at) : ''}</div></div></div>
      <div class="right row"><select class="i" id="igd" style="width:auto">${[7, 14, 30, 90].map(n => opt(String(n), n + ' dias', String(IGP.days))).join('')}</select><button class="btn" id="igr">${IGP.loading ? 'Carregando…' : '↻ Atualizar'}</button><a class="btn" href="#/automations">⚡ Automações</a><a class="btn" href="#/inbox/instagram">💭 Direct</a></div></div>
      <div class="grid g4" style="margin-top:14px">${[['Seguidores', p.followers_count], ['Novos seguidores', t.follows], ['Deixaram de seguir', t.unfollows], ['Alcance', t.reach], ['Visualizações', t.views], ['Visitas ao perfil', t.profile_views], ['Contas engajadas', t.accounts_engaged], ['Interações', t.total_interactions], ['Cliques no link', t.website_clicks], ['Publicações', p.media_count]].map(k => `<div class="card kpi"><div class="l">${k[0]}</div><div class="n">${nfmt(k[1])}</div></div>`).join('')}</div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h2>Alcance por dia</h2>${rd.length ? `<svg viewBox="0 0 ${rd.length * 14} 130" width="100%" preserveAspectRatio="none" style="height:150px">${rd.map((x, i) => `<rect x="${i * 14 + 2}" y="${120 - (x.value || 0) / mx * 110}" width="10" height="${Math.max(1, (x.value || 0) / mx * 110)}" rx="2" fill="#d6249f"><title>${new Date(x.end_time).toLocaleDateString('pt-BR')}: ${nfmt(x.value)}</title></rect>`).join('')}</svg>` : '<div class="mute">Sem dados</div>'}</div>
        <div class="card"><h2>Hoje no bot (Zambonini Flow)</h2><div class="grid" style="grid-template-columns:1fr 1fr;gap:10px">${[['Mensagens no direct', f.dmsHoje], ['Comentários captados', f.comentariosHoje], ['Respostas do bot', f.respondidosBot], ['Contatos novos', f.novosHoje], ['Contatos do Instagram', f.contatos], ['Automações de comentário ativas', f.automacoesIg]].map(k => `<div><div class="sm mute">${k[0]}</div><div class="b" style="font-size:20px">${nfmt(k[1])}</div></div>`).join('')}</div></div>
      </div>
      <div class="card" style="margin-top:14px"><h2>Últimas publicações</h2><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr))">${med.map(m => { const i = m.insights || {}; return `<a href="${esc(m.permalink)}" target="_blank" style="text-decoration:none;color:inherit;border:1px solid var(--line);border-radius:10px;overflow:hidden;display:block"><div style="aspect-ratio:1;background:#f3f4f6 center/cover url('${esc(m.thumbnail_url || m.media_url || '')}')"></div><div style="padding:8px" class="sm"><div class="mute">${new Date(m.timestamp).toLocaleDateString('pt-BR')} · ${esc(m.media_product_type === 'REELS' ? 'Reels' : m.media_type === 'CAROUSEL_ALBUM' ? 'Carrossel' : m.media_type === 'VIDEO' ? 'Vídeo' : 'Foto')}</div><div>❤️ ${nfmt(m.like_count)} · 💬 ${nfmt(m.comments_count)}</div>${m.insights ? `<div>👁 ${nfmt(i.views)} · 📣 ${nfmt(i.reach)}</div><div>🔖 ${nfmt(i.saved)} · ↗ ${nfmt(i.shares)}</div>` : ''}</div></a>`; }).join('') || '<div class="mute">Sem publicações</div>'}</div></div>
      ${d && d.errors && d.errors.length ? `<div class="card" style="margin-top:14px;background:#fffbeb"><b>Algumas métricas não vieram:</b><div class="sm mono">${d.errors.map(esc).join('<br>')}</div><div class="sm mute" style="margin-top:6px">Se aparecer erro de permissão, gere um token novo no app ZamboniniStories (ele inclui a permissão de insights) e cole em Configurações → Instagram.</div></div>` : ''}
    </div>`;
    $('#igr').onclick = () => this.load(true);
    $('#igd').onchange = e => { IGP.days = +e.target.value; this.load(true); };
  },
  async load(force) {
    IGP.loading = true; if (PAGE.name === 'instagram') this.render($('#main'));
    try { IGP.data = await (await apiFetch('api/ig/insights?days=' + IGP.days + (force ? '&force=1' : ''))).json(); } catch (e) { toast('Erro ao buscar métricas'); }
    IGP.loading = false; if (PAGE.name === 'instagram') this.render($('#main'));
  }
};

/* ---------- Automações (lista) ---------- */
const AF = { folder: '' };
const TRIG_TXT = t => t.type === 'keyword' ? `🔑 ${(t.words || []).join(', ') || '(sem palavras)'}` : t.type === 'new_contact' ? '👋 Novo contato' : t.type === 'ref' ? `🔗 ref:${t.ref || ''}` : t.type === 'tag_added' ? `🏷️ Tag ${tagName(t.value)}` : t.type === 'field_changed' ? `✏️ Campo ${t.value || ''}` : t.type === 'ig_story_reply' ? `💬 Resposta ao story${(t.words || []).length ? ': ' + t.words.join(', ') : ''}` : t.type === 'ig_story_mention' ? '🙌 Menção no story' : t.type === 'ig_ad' ? `📣 Anúncio${t.adId ? ' ' + t.adId : ''}` : t.type === 'ig_comment' ? `📸 Comentário no Instagram${(t.words || []).length ? ': ' + t.words.join(', ') : ''}${t.mediaId ? ' (post ' + t.mediaId + ')' : ''}` : '⚙️ ' + t.type;
Pages.automations = {
  render(el) {
    const folders = S.config.folders || (S.config.folders = []);
    const list = S.config.automations.filter(a => !AF.folder || a.folder === AF.folder);
    el.innerHTML = `<div class="page"><div class="row"><div><h1>Automações</h1><div class="sub">Fluxos de conversa do seu bot</div></div><button class="btn p right" id="newa">+ Nova automação</button></div>
      <div class="row" style="margin-bottom:12px"><span class="chip ${!AF.folder ? 'g' : 'gr'}" style="cursor:pointer" data-f="">Todas (${S.config.automations.length})</span>${folders.map(f => `<span class="chip ${AF.folder === f ? 'g' : 'gr'}" style="cursor:pointer" data-f="${esc(f)}">📁 ${esc(f)}</span>`).join('')}<button class="btn s" id="newf">+ Pasta</button></div>
      <div class="card" style="padding:0;overflow:auto"><table class="t"><tr><th>Nome</th><th>Gatilhos</th><th>Status</th><th>Execuções</th><th>Criada</th><th></th></tr>
      ${list.map(a => `<tr class="click" data-id="${a.id}"><td><b>${esc(a.name)}</b>${a.folder ? `<div class="sm mute">📁 ${esc(a.folder)}</div>` : ''}${S.config.basics.welcome === a.id ? ' <span class="chip">Boas-vindas</span>' : ''}${S.config.basics.defaultReply === a.id ? ' <span class="chip">Resposta padrão</span>' : ''}</td><td class="sm">${(a.triggers || []).map(TRIG_TXT).map(esc).join('<br>') || '<span class="mute">manual</span>'}</td>
        <td><label class="sw" data-stop><input type="checkbox" data-live="${a.id}" ${a.status === 'live' ? 'checked' : ''}><span></span></label></td><td>${(a.stats || {}).runs || 0}</td><td class="sm">${fmtDate(a.created)}</td>
        <td data-stop style="white-space:nowrap"><button class="btn s" data-dup="${a.id}">Duplicar</button> <button class="btn s" data-mv="${a.id}">Pasta</button> <button class="btn s d" data-del="${a.id}">Excluir</button></td></tr>`).join('')}</table>${list.length ? '' : '<div class="empty">Nenhuma automação aqui</div>'}</div></div>`;
    $$('[data-f]', el).forEach(c => c.onclick = () => { AF.folder = c.dataset.f; this.render(el); });
    $('#newf').onclick = async () => { const n = await prompt2('Nova pasta', 'Nome'); if (n) { folders.push(n); persist(); this.render(el); } };
    $('#newa').onclick = () => newAutomationModal();
    $$('tr[data-id]', el).forEach(tr => tr.onclick = e => { if (e.target.closest('[data-stop]')) return; location.hash = '#/flow/' + tr.dataset.id; });
    $$('[data-live]', el).forEach(i => i.onchange = () => { const a = S.config.automations.find(x => x.id === i.dataset.live); a.status = i.checked ? 'live' : 'draft'; persist(); toast(i.checked ? 'Automação ativada' : 'Automação pausada'); });
    $$('[data-dup]', el).forEach(b => b.onclick = () => { const a = JSON.parse(JSON.stringify(S.config.automations.find(x => x.id === b.dataset.dup))); a.id = uid('a'); a.name += ' (cópia)'; a.status = 'draft'; a.stats = { runs: 0, nodes: {} }; a.created = Date.now(); a.triggers = (a.triggers || []).filter(t => t.type !== 'new_contact'); S.config.automations.push(a); persist(); this.render(el); });
    $$('[data-mv]', el).forEach(b => b.onclick = () => { const a = S.config.automations.find(x => x.id === b.dataset.mv); const m = modal('Mover para pasta', `<select class="i" id="v"><option value="">Sem pasta</option>${folders.map(f => opt(f, esc(f), a.folder)).join('')}</select>`, [{ t: 'Cancelar', fn: () => { } }, { t: 'Mover', cls: 'p', fn: () => { a.folder = $('#v', m.el).value; persist(); this.render(el); } }]); });
    $$('[data-del]', el).forEach(b => b.onclick = async () => { if (await ask('Excluir esta automação?', 'Excluir', 1)) { S.config.automations = S.config.automations.filter(x => x.id !== b.dataset.del); ['welcome', 'defaultReply'].forEach(k => { if (S.config.basics[k] === b.dataset.del) S.config.basics[k] = null; }); persist(); this.render(el); } });
  }
};
function newAutomationModal(preset) {
  const T = Templates;
  const m = modal('Nova automação', `<div class="grid g2" style="grid-template-columns:1fr 1fr">${Object.entries(T).map(([k, t]) => `<div class="card" style="cursor:pointer" data-t="${k}"><div style="font-size:22px">${t.icon}</div><b>${t.name}</b><div class="sm mute">${t.desc}</div></div>`).join('')}</div>`, [], { width: 720 });
  $$('[data-t]', m.el).forEach(d => d.onclick = () => { const a = T[d.dataset.t].make(); if (preset) Object.assign(a, preset(a) || {}); S.config.automations.push(a); persist(); m.close(); location.hash = '#/flow/' + a.id; });
}
/* fábrica de fluxos */
function N(type, x, y, data = {}) { return { id: uid('n'), type, x, y, data, next: {} }; }
function mkAut(name, triggers, chain) {
  const st = N('start', 60, 200); const nodes = { [st.id]: st }; chain.forEach(n => nodes[n.id] = n);
  if (chain[0]) st.next.next = chain[0].id;
  return { id: uid('a'), name, folder: '', status: 'draft', created: Date.now(), triggers, startId: st.id, nodes, stats: { runs: 0, nodes: {} } };
}
const txt = (text, buttons = []) => ({ id: uid('i'), t: 'text', text, buttons });
const btn = title => ({ id: uid('b'), title, type: 'flow' });
const Templates = {
  blank: { icon: '✨', name: 'Começar do zero', desc: 'Canvas vazio com gatilho', make: () => mkAut('Nova automação', [], [N('message', 400, 180, { items: [txt('Olá {{first_name}}!')] })]) },
  catalog: {
    icon: '⌚', name: 'Catálogo com botões', desc: 'Menu de produtos que leva a cada resposta', make() {
      const b1 = btn('Apple Watch'), b2 = btn('Garmin'), b3 = btn('Falar com atendente');
      const m = N('message', 400, 160, { items: [txt('Oi {{first_name}}! Qual relógio você procura?', [b1, b2, b3])] });
      const r1 = N('message', 780, 40, { items: [txt('Temos Apple Watch Series e Ultra, lacrados com garantia. Quer receber a lista de preços?')] });
      const r2 = N('message', 780, 230, { items: [txt('Trabalhamos com Garmin Forerunner, Fenix e Venu. Qual modelo?')] });
      const r3 = N('action', 780, 420, { actions: [{ t: 'conv_open' }, { t: 'notify', text: '{{name}} pediu atendente' }, { t: 'pause_bot', value: 60 }] });
      const r3m = N('message', 1140, 420, { items: [txt('Já chamei o Caio, ele te responde em instantes 🙌')] });
      m.next[b1.id] = r1.id; m.next[b2.id] = r2.id; m.next[b3.id] = r3.id; r3.next.next = r3m.id;
      return mkAut('Catálogo', [{ id: uid('t'), type: 'keyword', mode: 'contains', words: ['catalogo', 'produtos', 'menu'] }], [m, r1, r2, r3, r3m]);
    }
  },
  lead: {
    icon: '📝', name: 'Captura de dados', desc: 'Pergunta nome, e-mail e cidade e salva nos campos', make() {
      const m = N('message', 400, 160, { items: [{ id: uid('i'), t: 'input', text: 'Pra eu te mandar as ofertas, qual seu e-mail?', format: 'email', fieldKey: 'email', retry: 'Esse e-mail parece inválido, pode conferir?' }, { id: uid('i'), t: 'input', text: 'E de qual cidade você é?', format: 'any', fieldKey: 'cidade' }, txt('Perfeito, {{first_name}}! Anotado ✅')] });
      const a = N('action', 780, 180, { actions: [{ t: 'add_tag', tag: 'lead' }] });
      m.next.next = a.id; return mkAut('Captura de lead', [{ id: uid('t'), type: 'keyword', mode: 'contains', words: ['ofertas', 'promoção'] }], [m, a]);
    }
  },
  igcomment: {
    icon: '📸', name: 'Comentário → DM (Instagram)', desc: 'Quem comentar a palavra no post recebe o link no direct', make() {
      const b1 = btn('Quero o link!');
      const m = N('message', 400, 160, { items: [txt('Oi {{first_name}}! Vi seu comentário 😍 Clica no botão que eu te mando os detalhes:', [b1])] });
      const r = N('message', 780, 160, { items: [txt('Aqui está! Modelos e preços atualizados 👇', [{ id: uid('b'), title: 'Ver catálogo', type: 'url', url: 'https://' }])] });
      const ac = N('action', 1140, 160, { actions: [{ t: 'add_tag', tag: 'lead' }] });
      m.next[b1.id] = r.id; r.next.next = ac.id;
      return mkAut('Comentário → DM', [{ id: uid('t'), type: 'ig_comment', mode: 'contains', words: ['eu quero', 'quero', 'link'], publicReplies: 'Te chamei no direct! 📩\nJá te mandei no direct 😉' }], [m, r, ac]);
    }
  },
  gallery: {
    icon: '🃏', name: 'Galeria de produtos (cards)', desc: 'Carrossel com foto, preço e botões', make() {
      const mk = (title, sub) => ({ id: uid('c'), image: '', title, subtitle: sub, url: '', buttons: [{ id: uid('b'), title: 'Quero esse', type: 'flow' }, { id: uid('b'), title: 'Ver mais fotos', type: 'url', url: 'https://' }] });
      const cards = [mk('Apple Watch Series', 'Lacrado, 1 ano de garantia'), mk('Apple Watch Ultra', 'Lacrado, 1 ano de garantia'), mk('Garmin', 'Forerunner, Fenix, Venu')];
      const m = N('message', 400, 160, { items: [txt('Oi {{first_name}}! Olha os mais vendidos 👇'), { id: uid('i'), t: 'card', cards }] });
      const r = N('action', 820, 160, { actions: [{ t: 'set_field', field: 'interesse', value: '{{last_input}}' }, { t: 'conv_open' }, { t: 'notify', text: '{{name}} quer: {{last_input}}' }] });
      const rm = N('message', 1180, 160, { items: [txt('Ótima escolha! Já te passo o valor certinho 🙌')] });
      cards.forEach(cd => m.next[cd.buttons[0].id] = r.id); r.next.next = rm.id;
      if (!S.config.fields.find(f => f.key === 'interesse')) S.config.fields.push({ id: uid('f'), name: 'Interesse', key: 'interesse', type: 'text' });
      return mkAut('Galeria de produtos', [{ id: uid('t'), type: 'keyword', mode: 'contains', words: ['catalogo', 'modelos', 'produtos'] }], [m, r, rm]);
    }
  },
  storyreply: {
    icon: '💬', name: 'Resposta ao story → DM', desc: 'Quem responder seu story recebe a oferta', make() {
      const b1 = btn('Quero saber o preço');
      const m = N('message', 400, 160, { items: [{ id: uid('i'), t: 'delay', sec: 2 }, txt('Oi {{first_name}}! Vi que você respondeu meu story 😍 Quer que eu te mande os valores?', [b1])] });
      const r = N('action', 780, 160, { actions: [{ t: 'add_tag', tag: 'lead' }, { t: 'conv_open' }, { t: 'notify', text: '{{name}} respondeu o story' }] });
      m.next[b1.id] = r.id;
      return mkAut('Resposta ao story', [{ id: uid('t'), type: 'ig_story_reply', words: [] }], [m, r]);
    }
  },
  storymention: {
    icon: '🙌', name: 'Agradecer menção no story', desc: 'Quem marcar sua loja no story recebe agradecimento', make() {
      const m = N('message', 400, 160, { items: [txt('Muito obrigado por marcar a gente, {{first_name}}! 🥰 Como presente, use o cupom VOLTEI no próximo pedido.')] });
      const ac = N('action', 780, 160, { actions: [{ t: 'add_tag', tag: 'divulgou' }] });
      m.next.next = ac.id;
      return mkAut('Menção no story', [{ id: uid('t'), type: 'ig_story_mention' }], [m, ac]);
    }
  },
  followgate: {
    icon: '➕', name: 'Pedir pra seguir antes do link', desc: 'Só manda o link se a pessoa seguir o perfil', make() {
      const b1 = btn('Já sigo! Manda o link');
      const c = N('condition', 400, 180, { match: 'all', rules: [{ kind: 'sys', key: 'ig_follows', op: 'eq', value: 'sim' }] });
      const ok = N('message', 760, 80, { items: [txt('Aqui está seu link 👇', [{ id: uid('b'), title: 'Abrir', type: 'url', url: 'https://' }])] });
      const no = N('message', 760, 300, { items: [txt('Pra liberar o link, segue a @zambonini.imports e toca no botão abaixo 😉', [b1])] });
      c.next.yes = ok.id; c.next.no = no.id; no.next[b1.id] = c.id;
      return mkAut('Seguir pra receber link', [{ id: uid('t'), type: 'ig_comment', mode: 'contains', words: ['link', 'quero'], publicReplies: 'Te chamei no direct! 📩' }], [c, ok, no]);
    }
  },
  ai: {
    icon: '🤖', name: 'Atendente com IA', desc: 'Claude responde perguntas livres (resposta padrão)', make() {
      const ai = N('ai', 400, 180, { system: 'Você é o atendente da Zambonini Imports (smartwatches, Ribeirão Preto). Responda curto, simpático, em português. Se o cliente quiser comprar, peça o modelo e diga que o Caio vai passar o valor.', prompt: 'Responda a última mensagem do cliente: {{last_input}}', sendReply: true });
      return mkAut('Atendente IA', [], [ai]);
    }
  },
  followup: {
    icon: '⏰', name: 'Follow-up com atraso', desc: 'Espera e manda mensagem se não comprou', make() {
      const d = N('delay', 400, 180, { value: 1, unit: 'd' });
      const c = N('condition', 720, 180, { match: 'all', rules: [{ kind: 'tag', op: 'not', tag: (S.config.tags.find(t => t.name === 'cliente') || {}).id || '' }] });
      const m = N('message', 1060, 120, { items: [txt('Oi {{first_name}}, ficou alguma dúvida sobre o relógio? Consigo uma condição especial pra fechar hoje 😉', [btn('Quero!'), btn('Agora não')])] });
      d.next.next = c.id; c.next.yes = m.id; return mkAut('Follow-up 24h', [], [d, c, m]);
    }
  },
  survey: {
    icon: '⭐', name: 'Pesquisa de satisfação', desc: 'Nota de 1 a 5 com ramificação', make() {
      const bs = ['⭐⭐⭐⭐⭐ Ótimo', '⭐⭐⭐ Regular', '⭐ Ruim'].map(btn);
      const m = N('message', 400, 160, { items: [txt('Como foi sua experiência com a Zambonini Imports?', bs)] });
      const g = N('action', 780, 60, { actions: [{ t: 'set_field', field: 'nps', value: 'promotor' }] });
      const gm = N('message', 1120, 60, { items: [txt('Que bom! Pode deixar uma avaliação pra gente no Google? 🙏', [{ id: uid('b'), title: 'Avaliar', type: 'url', url: 'https://g.page/' }])] });
      const bad = N('action', 780, 300, { actions: [{ t: 'conv_open' }, { t: 'notify', text: 'Cliente insatisfeito: {{name}}' }] });
      m.next[bs[0].id] = g.id; g.next.next = gm.id; m.next[bs[1].id] = bad.id; m.next[bs[2].id] = bad.id;
      if (!S.config.fields.find(f => f.key === 'nps')) S.config.fields.push({ id: uid('f'), name: 'NPS', key: 'nps', type: 'text' });
      return mkAut('Pesquisa de satisfação', [], [m, g, gm, bad]);
    }
  }
};

/* ---------- Básico & palavras-chave ---------- */
Pages.basics = {
  render(el) {
    const b = S.config.basics;
    const kws = []; S.config.automations.forEach(a => (a.triggers || []).forEach(t => { if (t.type === 'keyword') kws.push({ a, t }); }));
    el.innerHTML = `<div class="page"><h1>Básico & Palavras-chave</h1><div class="sub">O que o bot faz por padrão</div>
      <div class="grid g2">
        <div class="card"><h2>👋 Mensagem de boas-vindas</h2><div class="sm mute">Enviada para quem manda mensagem pela primeira vez.</div><select class="i" style="margin-top:8px" id="bw">${autOpts(b.welcome)}</select>${b.welcome ? `<a href="#/flow/${b.welcome}" class="sm">Editar fluxo →</a>` : ''}</div>
        <div class="card"><h2>💭 Resposta padrão</h2><div class="sm mute">Quando o bot não entende a mensagem (nenhuma palavra-chave).</div><select class="i" style="margin-top:8px" id="bd">${autOpts(b.defaultReply)}</select>
          <select class="i" style="margin-top:6px" id="bf">${opt('always', 'Sempre que não entender', b.defaultReplyFreq)}${opt('once_day', 'No máximo 1x por dia por contato', b.defaultReplyFreq)}</select>${b.defaultReply ? `<a href="#/flow/${b.defaultReply}" class="sm">Editar fluxo →</a>` : ''}</div>
      </div>
      <div class="card" style="margin-top:14px"><div class="row"><h2 style="margin:0">📸 Instagram — Iniciadores de conversa</h2><button class="btn right" id="ibadd">+ Pergunta</button><button class="btn p" id="ibsave">Salvar no Instagram</button></div>
      <p class="sm mute">Até 4 perguntas que aparecem como botões quando alguém abre o seu direct pela primeira vez. Cada uma dispara uma automação.</p>
      ${(S.config.iceBreakers = S.config.iceBreakers || []).map((x, i) => `<div class="row" style="margin-top:6px;flex-wrap:nowrap"><input class="i" maxlength="80" data-ibq="${i}" value="${esc(x.question || '')}" placeholder="Qual o preço do Apple Watch?"><select class="i" style="width:260px" data-iba="${i}">${autOpts(x.autId)}</select><button class="btn s ghost" data-ibd="${i}">✕</button></div>`).join('') || '<div class="empty">Nenhuma pergunta</div>'}</div>
      <div class="card" style="margin-top:14px"><div class="row"><h2 style="margin:0">🔑 Palavras-chave</h2><button class="btn p right" id="nk">+ Nova palavra-chave</button></div>
      <p class="sm mute">Quando a mensagem do cliente bate com a regra, a automação dispara. Palavras de sistema: <b>SAIR/PARAR</b> descadastra, <b>VOLTAR</b> recadastra.</p>
      <table class="t"><tr><th>Regra</th><th>Palavras</th><th>Automação</th><th>Ativa</th><th></th></tr>
      ${kws.map(({ a, t }, i) => `<tr><td>${{ contains: 'Contém', is: 'É exatamente', starts: 'Começa com' }[t.mode] || 'Contém'}</td><td>${(t.words || []).map(w => `<span class="chip">${esc(w)}</span>`).join('')}</td><td><a href="#/flow/${a.id}">${esc(a.name)}</a></td><td><label class="sw"><input type="checkbox" data-live="${a.id}" ${a.status === 'live' ? 'checked' : ''}><span></span></label></td><td><button class="btn s" data-ek="${i}">Editar</button> <button class="btn s d" data-dk="${i}">Remover</button></td></tr>`).join('')}</table>${kws.length ? '' : '<div class="empty">Nenhuma palavra-chave</div>'}</div></div>`;
    $('#bw').onchange = e => { b.welcome = e.target.value || null; persist(); this.render(el); };
    $('#bd').onchange = e => { b.defaultReply = e.target.value || null; persist(); this.render(el); };
    $('#bf').onchange = e => { b.defaultReplyFreq = e.target.value; persist(); };
    const IB = S.config.iceBreakers;
    $('#ibadd').onclick = () => { if (IB.length >= 4) return toast('Máximo 4 perguntas'); IB.push({ id: uid('ib'), question: '', autId: '' }); persist(); this.render(el); };
    $$('[data-ibq]', el).forEach(i => i.oninput = () => { IB[+i.dataset.ibq].question = i.value; persist(); });
    $$('[data-iba]', el).forEach(i => i.onchange = () => { IB[+i.dataset.iba].autId = i.value; persist(); });
    $$('[data-ibd]', el).forEach(x => x.onclick = () => { IB.splice(+x.dataset.ibd, 1); persist(); this.render(el); });
    $('#ibsave').onclick = async () => { if (MODE !== 'server') return toast('Só funciona com o servidor ligado'); await flush(); try { const j = await (await apiFetch('api/ig/icebreakers', { method: 'POST' })).json(); toast(j.ok ? `Pronto! ${j.n} pergunta(s) no Instagram ✅` : 'Erro: ' + j.error); } catch (e) { toast('Erro: ' + e.message); } };
    $$('[data-live]', el).forEach(i => i.onchange = () => { S.config.automations.find(x => x.id === i.dataset.live).status = i.checked ? 'live' : 'draft'; persist(); });
    $$('[data-dk]', el).forEach(x => x.onclick = () => { const { a, t } = kws[+x.dataset.dk]; a.triggers = a.triggers.filter(z => z !== t); persist(); this.render(el); });
    const edit = (k) => {
      const t = k ? k.t : { id: uid('t'), type: 'keyword', mode: 'contains', words: [] };
      const m = modal(k ? 'Editar palavra-chave' : 'Nova palavra-chave', `<label class="f">Regra</label><select class="i" id="km">${opt('contains', 'Mensagem contém', t.mode)}${opt('is', 'Mensagem é exatamente', t.mode)}${opt('starts', 'Mensagem começa com', t.mode)}</select>
        <label class="f">Palavras (separe por vírgula)</label><input class="i" id="kw" value="${esc((t.words || []).join(', '))}" placeholder="preço, valor, quanto custa">
        <label class="f">Automação</label><select class="i" id="ka">${autOpts(k ? k.a.id : '', '➕ Criar nova automação')}</select>`,
        [{ t: 'Cancelar', fn: () => { } }, {
          t: 'Salvar', cls: 'p', fn: () => {
            t.mode = $('#km', m.el).value; t.words = $('#kw', m.el).value.split(',').map(s => s.trim()).filter(Boolean);
            let a = S.config.automations.find(x => x.id === $('#ka', m.el).value);
            if (!a) { a = Templates.blank.make(); a.name = 'Palavra: ' + (t.words[0] || ''); a.status = 'live'; S.config.automations.push(a); }
            if (k && k.a !== a) k.a.triggers = k.a.triggers.filter(z => z !== t);
            if (!a.triggers.includes(t)) a.triggers.push(t);
            persist(); this.render(el);
          }
        }]);
    };
    $('#nk').onclick = () => edit(null);
    $$('[data-ek]', el).forEach(x => x.onclick = () => edit(kws[+x.dataset.ek]));
  }
};

/* ---------- Transmissões ---------- */
Pages.broadcasts = {
  live: true,
  render(el) {
    const L = [...S.config.broadcasts].sort((a, b) => b.createdAt - a.createdAt);
    const ST = { draft: '<span class="chip gr">Rascunho</span>', scheduled: '<span class="chip y">Agendada</span>', sending: '<span class="chip y">Enviando…</span>', sent: '<span class="chip g">Enviada</span>' };
    el.innerHTML = `<div class="page"><div class="row"><div><h1>Transmissões</h1><div class="sub">Mensagens em massa para um público filtrado</div></div><button class="btn p right" id="nb">+ Nova transmissão</button></div>
      <div class="card" style="background:#fffbeb;border-color:#fde68a;margin-bottom:12px" class="sm">⚠️ Em API não oficial (Evolution), disparos grandes podem bloquear o número. Use intervalo de vários segundos e envie só para quem conversou com você recentemente.</div>
      <div class="card" style="padding:0"><table class="t"><tr><th>Nome</th><th>Status</th><th>Público</th><th>Enviadas</th><th>Data</th><th></th></tr>
      ${L.map(b => `<tr class="click" data-id="${b.id}"><td><b>${esc(b.name)}</b><div class="sm mute">${esc((b.text || '').slice(0, 70))}</div></td><td>${ST[b.status] || ''}</td><td class="sm">${countAudience(b)} contatos</td><td>${b.sentCount ?? '—'}</td><td class="sm">${b.status === 'scheduled' ? 'para ' + fmtDate(b.scheduledAt) : fmtDate(b.sentAt || b.createdAt)}</td><td><button class="btn s d" data-del="${b.id}">Excluir</button></td></tr>`).join('')}</table>${L.length ? '' : '<div class="empty">Nenhuma transmissão</div>'}</div></div>`;
    $('#nb').onclick = () => editBroadcast();
    $$('tr[data-id]', el).forEach(tr => tr.onclick = e => { if (e.target.dataset.del) return; editBroadcast(S.config.broadcasts.find(b => b.id === tr.dataset.id)); });
    $$('[data-del]', el).forEach(b => b.onclick = async () => { if (await ask('Excluir transmissão?', 'Excluir', 1)) { S.config.broadcasts = S.config.broadcasts.filter(x => x.id !== b.dataset.del); persist(); this.render(el); } });
  }
};
const countAudience = b => contacts().filter(c => c.status !== 'unsubscribed' && (b.includeTest || c.channel !== 'teste') && Engine.matchFilter(S, c, b.filter)).length;
function editBroadcast(orig) {
  const b = orig ? JSON.parse(JSON.stringify(orig)) : { id: uid('b'), name: 'Transmissão ' + new Date().toLocaleDateString('pt-BR'), text: '', media: '', mediaType: 'image', autId: '', filter: { match: 'all', rules: [] }, interval: 8, status: 'draft', createdAt: Date.now() };
  const locked = orig && ['sent', 'sending'].includes(orig.status);
  const m = modal(locked ? 'Transmissão enviada' : 'Transmissão', `<label class="f">Nome interno</label><input class="i" data-k="name" value="${esc(b.name)}">
    <label class="f">Mensagem</label><textarea class="i" id="btxt" data-k="text" style="min-height:110px">${esc(b.text)}</textarea>${varsHTML('btxt')}
    <div class="row" style="margin-top:6px;flex-wrap:nowrap"><select class="i" style="width:120px" data-k="mediaType">${opt('image', 'Imagem', b.mediaType)}${opt('video', 'Vídeo', b.mediaType)}${opt('audio', 'Áudio', b.mediaType)}${opt('file', 'Arquivo', b.mediaType)}</select><input class="i" data-k="media" value="${esc(b.media)}" placeholder="URL da mídia (opcional)"></div>
    <label class="f">Depois enviar a automação (opcional)</label><select class="i" data-k="autId">${autOpts(b.autId)}</select>
    <label class="f">Público</label><div id="brules"></div><div class="sm" style="margin-top:6px">👥 <b id="bcount">${countAudience(b)}</b> contatos vão receber <label class="sm" style="margin-left:10px"><input type="checkbox" data-k="includeTest" ${b.includeTest ? 'checked' : ''}> incluir contatos de teste</label></div>
    <label class="f">Intervalo entre envios (segundos)</label><input class="i" type="number" data-num data-k="interval" value="${b.interval || 8}">
    <label class="f">Agendar para (opcional)</label><input class="i" type="datetime-local" id="bsch" value="${b.scheduledAt ? new Date(b.scheduledAt - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : ''}">
    ${locked ? `<p><b>Enviada para ${b.sentCount} contatos em ${fmtDate(b.sentAt)}.</b></p>` : ''}`,
    locked ? [{ t: 'Fechar', fn: () => { } }] : [
      { t: 'Salvar rascunho', fn: () => save('draft') },
      { t: 'Agendar', fn: () => { if (!$('#bsch', m.el).value) { toast('Escolha data e hora'); return false; } save('scheduled'); } },
      { t: 'Enviar agora', cls: 'p', fn: async () => { const n = countAudience(b); if (!n) { toast('Nenhum contato no público'); return false; } if (!await ask(`Enviar agora para <b>${n}</b> contatos?`, 'Enviar')) return false; save('draft'); toast('Enviando…'); await op({ type: 'broadcast', id: b.id }); toast('Transmissão enviada'); } }
    ], { width: 700 });
  const save = status => { b.status = status; b.scheduledAt = $('#bsch', m.el).value ? new Date($('#bsch', m.el).value).getTime() : null; const i = S.config.broadcasts.findIndex(x => x.id === b.id); if (i >= 0) S.config.broadcasts[i] = b; else S.config.broadcasts.push(b); persist(); refresh(true); };
  bind(m.el, b, () => { $('#bcount', m.el).textContent = countAudience(b); });
  mountRules($('#brules', m.el), b.filter, () => { $('#bcount', m.el).textContent = countAudience(b); });
}

/* ---------- Sequências ---------- */
Pages.sequences = {
  render(el) {
    const subs = sid => contacts().filter(c => (c.seqs || {})[sid]).length;
    el.innerHTML = `<div class="page"><div class="row"><div><h1>Sequências</h1><div class="sub">Séries de mensagens enviadas automaticamente ao longo dos dias</div></div><button class="btn p right" id="ns">+ Nova sequência</button></div>
      <div class="grid g2">${S.config.sequences.map(s => `<div class="card" style="cursor:pointer" data-id="${s.id}"><div class="row"><b>${esc(s.name)}</b><span class="chip g right">${subs(s.id)} inscritos</span></div><div class="sm mute" style="margin-top:6px">${s.steps.length} mensagens · ${s.steps.map(x => x.value + ({ min: 'min', h: 'h', d: 'd' }[x.unit])).join(' → ')}</div></div>`).join('') || '<div class="empty card">Nenhuma sequência. Use a ação “Inscrever em sequência” num fluxo para colocar contatos nela.</div>'}</div></div>`;
    $('#ns').onclick = async () => { const n = await prompt2('Nova sequência', 'Nome'); if (n) { const s = { id: uid('q'), name: n, steps: [] }; S.config.sequences.push(s); persist(); editSeq(s); } };
    $$('[data-id]', el).forEach(d => d.onclick = () => editSeq(S.config.sequences.find(s => s.id === d.dataset.id)));
  }
};
function editSeq(s) {
  const m = modal('Sequência: ' + s.name, '<div id="sq"></div>', [{ t: 'Excluir sequência', cls: 'd', fn: async () => { if (!await ask('Excluir?', 'Excluir', 1)) return false; S.config.sequences = S.config.sequences.filter(x => x !== s); persist(); refresh(true); } }, { t: 'Concluir', cls: 'p', fn: () => { persist(); refresh(true); } }], { width: 720 });
  const draw = () => {
    $('#sq', m.el).innerHTML = `<label class="f">Nome</label><input class="i" data-k="name" value="${esc(s.name)}">` + s.steps.map((st, i) => `<div class="item"><div class="ih">Mensagem ${i + 1}<span class="right"><label class="sm"><input type="checkbox" data-k="steps.${i}.active" ${st.active !== false ? 'checked' : ''}> ativa</label> <button class="btn s ghost" data-del="${i}">✕</button></span></div>
      <div class="row" style="flex-wrap:nowrap"><span class="sm">${i === 0 ? 'Após a inscrição, esperar' : 'Depois da anterior, esperar'}</span><input class="i" style="width:80px" type="number" data-num data-k="steps.${i}.value" value="${st.value}"><select class="i" style="width:100px" data-k="steps.${i}.unit">${opt('min', 'minutos', st.unit)}${opt('h', 'horas', st.unit)}${opt('d', 'dias', st.unit)}</select></div>
      <div class="row" style="margin-top:6px;flex-wrap:nowrap"><span class="sm">e enviar</span><select class="i" data-k="steps.${i}.autId">${autOpts(st.autId, '— automação —')}</select></div></div>`).join('') + '<button class="btn" id="sqa">+ Adicionar mensagem</button>';
    bind($('#sq', m.el), s, () => persist());
    $$('[data-del]', m.el).forEach(b => b.onclick = () => { s.steps.splice(+b.dataset.del, 1); persist(); draw(); });
    $('#sqa', m.el).onclick = () => { s.steps.push({ id: uid('st'), value: 1, unit: 'd', autId: '', active: true }); persist(); draw(); };
  };
  draw();
}

/* ---------- Crescimento ---------- */
Pages.growth = {
  render(el) {
    const st = S.config.settings;
    el.innerHTML = `<div class="page"><div class="row"><div><h1>Ferramentas de crescimento</h1><div class="sub">Links, QR codes e botão de site que trazem contatos já com origem rastreada</div></div><button class="btn p right" id="ng">+ Nova ferramenta</button></div>
      ${!st.whatsNumber ? '<div class="card" style="background:#fffbeb;margin-bottom:12px">Cadastre seu número de WhatsApp em <a href="#/settings">Configurações → Geral</a> para gerar os links.</div>' : ''}
      <div class="grid g2">${S.config.growth.map(g => { const link = growthLink(g); return `<div class="card"><div class="row"><b>${{ link: '🔗', qr: '🔳', widget: '🌐' }[g.type]} ${esc(g.name)}</b><span class="chip g right">${g.clicks || 0} entradas</span></div>
        <div class="sm mute" style="margin:4px 0">ref: <span class="mono">${esc(g.ref)}</span> · ${g.autId ? 'abre “' + esc((S.config.automations.find(a => a.id === g.autId) || {}).name || '?') + '”' : 'sem automação'}${g.tag ? ' · tag ' + esc(tagName(g.tag)) : ''}</div>
        <input class="i mono" readonly value="${esc(link)}" onclick="this.select()">
        ${g.type === 'qr' ? `<div class="qr" data-link="${esc(link)}" style="margin-top:10px"></div>` : ''}
        ${g.type === 'widget' ? `<textarea class="i mono" readonly style="margin-top:8px;min-height:90px">${esc(widgetCode(link))}</textarea>` : ''}
        <div class="row" style="margin-top:8px"><button class="btn s" data-cp="${esc(link)}">Copiar link</button><button class="btn s" data-ed="${g.id}">Editar</button><button class="btn s d" data-del="${g.id}">Excluir</button></div></div>`; }).join('') || '<div class="empty card">Nenhuma ferramenta criada</div>'}</div></div>`;
    $$('.qr', el).forEach(d => { try { new QRCode(d, { text: d.dataset.link, width: 160, height: 160 }); } catch (e) { d.textContent = 'QR indisponível offline'; } });
    $$('[data-cp]', el).forEach(b => b.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(b.dataset.cp); toast('Link copiado'); });
    $$('[data-del]', el).forEach(b => b.onclick = async () => { if (await ask('Excluir?', 'Excluir', 1)) { S.config.growth = S.config.growth.filter(g => g.id !== b.dataset.del); persist(); this.render(el); } });
    $$('[data-ed]', el).forEach(b => b.onclick = () => editGrowth(S.config.growth.find(g => g.id === b.dataset.ed)));
    $('#ng').onclick = () => editGrowth();
  }
};
const growthLink = g => `https://wa.me/${(S.config.settings.whatsNumber || '').replace(/\D/g, '')}?text=${encodeURIComponent((g.prefill || 'Olá!') + ' ref:' + g.ref)}`;
const widgetCode = link => `<a href="${link}" target="_blank" style="position:fixed;right:20px;bottom:20px;width:60px;height:60px;border-radius:50%;background:#25d366;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,.2);z-index:9999;color:#fff;font-size:30px;text-decoration:none">💬</a>`;
function editGrowth(orig) {
  const g = orig ? JSON.parse(JSON.stringify(orig)) : { id: uid('g'), name: '', type: 'link', ref: 'r' + Math.random().toString(36).slice(2, 7), autId: '', tag: '', prefill: 'Olá! Vim pelo anúncio', clicks: 0 };
  const m = modal(orig ? 'Editar ferramenta' : 'Nova ferramenta', `<label class="f">Nome</label><input class="i" data-k="name" value="${esc(g.name)}" placeholder="Ex: Anúncio Black Friday">
    <label class="f">Tipo</label><select class="i" data-k="type">${opt('link', 'Link do WhatsApp', g.type)}${opt('qr', 'QR Code (balcão da loja)', g.type)}${opt('widget', 'Botão para site', g.type)}</select>
    <label class="f">Código de referência</label><input class="i" data-k="ref" value="${esc(g.ref)}">
    <label class="f">Mensagem pré-preenchida</label><input class="i" data-k="prefill" value="${esc(g.prefill)}">
    <label class="f">Automação ao entrar</label><select class="i" data-k="autId">${autOpts(g.autId)}</select>
    <label class="f">Adicionar tag</label><select class="i" data-k="tag">${tagOpts(g.tag)}</select>`, [{ t: 'Cancelar', fn: () => { } }, { t: 'Salvar', cls: 'p', fn: () => { if (!g.name) g.name = g.ref; const i = S.config.growth.findIndex(x => x.id === g.id); if (i >= 0) S.config.growth[i] = g; else S.config.growth.push(g); persist(); refresh(true); } }]);
  bind(m.el, g);
}

/* ---------- Configurações ---------- */
const SETT = { tab: 'geral' };
Pages.settings = {
  render(el) {
    const st = S.config.settings; const T = [['geral', 'Geral'], ['whats', 'WhatsApp (Evolution)'], ['insta', 'Instagram'], ['ia', 'IA (Claude)'], ['tags', 'Tags'], ['fields', 'Campos'], ['team', 'Equipe'], ['canned', 'Respostas rápidas'], ['inbox', 'Inbox'], ['logs', 'Logs'], ['backup', 'Backup']];
    let body = '';
    const t = SETT.tab;
    if (t === 'geral') body = `<div class="card" style="max-width:620px"><label class="f">Nome do painel</label><input class="i" data-k="botName" value="${esc(st.botName)}"><label class="f">Seu nome</label><input class="i" data-k="ownerName" value="${esc(st.ownerName || '')}"><label class="f">Número do WhatsApp do bot (com 55 + DDD)</label><input class="i" data-k="whatsNumber" value="${esc(st.whatsNumber || '')}" placeholder="5516999999999">
      <label class="f">Estilo dos botões no WhatsApp</label><select class="i" data-k="buttonsStyle">${opt('numbers', 'Números 1️⃣ 2️⃣ 3️⃣ (cliente responde o número ou o texto)', st.buttonsStyle)}${opt('bullets', 'Marcadores ▪️', st.buttonsStyle)}</select></div>`;
    if (t === 'whats') body = `<div class="card" style="max-width:620px"><p class="sm mute">Conecte o mesmo Evolution API que você já usa no n8n. O servidor recebe as mensagens pelo webhook e responde pelo número conectado.</p>
      <label class="f">URL da Evolution API</label><input class="i" data-k="evoUrl" value="${esc(st.evoUrl)}" placeholder="https://evolution.seudominio.com"><label class="f">API Key</label><input class="i" type="password" data-k="evoKey" value="${esc(st.evoKey)}"><label class="f">Nome da instância</label><input class="i" data-k="evoInstance" value="${esc(st.evoInstance)}">
      <label class="f">Webhook para colar na Evolution (evento MESSAGES_UPSERT)</label><input class="i mono" readonly value="${MODE === 'server' ? esc(BASE() + '/webhook/evolution') : 'https://SEU-SERVIDOR/webhook/evolution'}">
      <div class="row" style="margin-top:10px"><button class="btn" id="evotest" ${MODE !== 'server' ? 'disabled' : ''}>Testar conexão</button><button class="btn" id="evohook" ${MODE !== 'server' ? 'disabled' : ''}>Configurar webhook automaticamente</button></div>${MODE !== 'server' ? '<p class="sm mute">Disponível com o server.js rodando.</p>' : ''}<div id="evores" class="sm" style="margin-top:8px"></div>
      <label class="f">Seu WhatsApp para alertas (ação “Notificar”)</label><input class="i" data-k="adminPhone" value="${esc(st.adminPhone || '')}" placeholder="5516999999999"><label class="f">Webhook de alertas (n8n, opcional)</label><input class="i" data-k="notifyWebhook" value="${esc(st.notifyWebhook || '')}"></div>`;
    if (t === 'insta') body = `<div class="card" style="max-width:720px"><p class="sm mute">Conexão oficial pela Meta (Instagram API com login do Instagram). Precisa de conta Profissional (Empresa ou Criador).</p>
      <ol class="sm" style="padding-left:18px;line-height:1.7"><li>Entre em <b>developers.facebook.com</b> → Meus apps → Criar app → caso de uso <b>“Gerenciar mensagens e conteúdo no Instagram”</b>.</li>
      <li>Em <b>Instagram → Configuração da API com login do Instagram</b>: adicione sua conta @zambonini.imports e clique em <b>Gerar token</b>. Cole abaixo.</li>
      <li>Na mesma tela, em <b>Configurar webhooks</b>: URL de callback = <span class="mono">${MODE === 'server' ? esc(BASE()) : 'https://SEU-SERVIDOR'}/webhook/instagram</span> e token de verificação = <span class="mono">${esc(st.igVerifyToken)}</span>. Assine os campos <b>messages</b>, <b>messaging_postbacks</b> e <b>comments</b>.</li>
      <li>Copie a <b>Chave secreta do app do Instagram</b> pro campo abaixo (protege o webhook).</li>
      <li>Coloque o app em modo <b>Ativo/Live</b> (a Meta só manda webhooks com o app publicado; pra uso só na sua conta não precisa de revisão).</li>
      <li>No Instagram do celular: Configurações → Mensagens → <b>Permitir acesso às mensagens</b> (ferramentas conectadas).</li></ol>
      ${MODE === 'server' ? `<div class="card" style="background:#f0fdf4;margin:8px 0">Endereço público: <b class="mono">${esc(INFO.publicUrl || 'sem túnel — rodando só local')}</b><br>Política de privacidade (colar em Configurações → Básico do app): <span class="mono">${esc(BASE())}/privacidade</span><br>Token em uso: <b>${esc(INFO.igSource || '?')}</b></div>` : ''}
      <label class="f">Token de acesso do Instagram (deixe vazio para usar o mesmo do postador de stories)</label><input class="i" type="password" data-k="igToken" value="${esc(st.igToken || '')}" placeholder="vazio = usa C:\\StoriesManager\\config.json">
      <label class="f">Chave secreta do app (opcional, recomendado)</label><input class="i" type="password" data-k="igAppSecret" value="${esc(st.igAppSecret || '')}">
      <label class="f">Token de verificação do webhook</label><input class="i mono" data-k="igVerifyToken" value="${esc(st.igVerifyToken || '')}">
      <div class="row" style="margin-top:10px"><button class="btn" id="igtest" ${MODE !== 'server' ? 'disabled' : ''}>Testar conexão</button><button class="btn" id="igsub" ${MODE !== 'server' ? 'disabled' : ''}>Assinar eventos da conta</button></div><div id="igres" class="sm" style="margin-top:8px"></div>
      <p class="sm mute">Regras do Instagram: só dá pra mandar mensagem até 24h depois da última mensagem do cliente; no comentário→DM vai 1 mensagem e o resto só depois que ele responder (por isso coloque um botão na 1ª mensagem, tipo “Quero o link”). Token dura 60 dias: gere de novo antes de vencer.</p></div>`;
    if (t === 'ia') body = `<div class="card" style="max-width:620px"><p class="sm mute">Usada pelo bloco “IA” nos fluxos (atendente automático, classificar intenção, resumir).</p><label class="f">Chave da API Anthropic</label><input class="i" type="password" data-k="anthropicKey" value="${esc(st.anthropicKey)}" placeholder="sk-ant-..."><label class="f">Modelo</label><select class="i" data-k="aiModel">${['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'].map(x => opt(x, x, st.aiModel)).join('')}</select></div>`;
    if (t === 'tags') body = `<div class="card" style="max-width:620px"><div class="row" style="flex-wrap:nowrap"><input class="i" id="nt" placeholder="Nova tag"><button class="btn p" id="nta">Criar</button></div><table class="t" style="margin-top:10px">${S.config.tags.map(g => `<tr><td><input class="i" data-tg="${g.id}" value="${esc(g.name)}"></td><td class="sm mute">${contacts().filter(c => (c.tags || []).includes(g.id)).length} contatos</td><td><button class="btn s d" data-dt="${g.id}">Excluir</button></td></tr>`).join('')}</table></div>`;
    if (t === 'fields') body = `<div class="card" style="max-width:720px"><p class="sm mute">Use nas mensagens como <span class="mono">{{chave}}</span>.</p><table class="t"><tr><th>Nome</th><th>Chave</th><th>Tipo</th><th></th></tr>${S.config.fields.map((f, i) => `<tr><td><input class="i" data-k="fields.${i}.name" value="${esc(f.name)}"></td><td><input class="i mono" data-k="fields.${i}.key" value="${esc(f.key)}"></td><td><select class="i" data-k="fields.${i}.type">${opt('text', 'Texto', f.type)}${opt('number', 'Número', f.type)}${opt('date', 'Data', f.type)}${opt('bool', 'Sim/Não', f.type)}</select></td><td><button class="btn s d" data-df="${i}">Excluir</button></td></tr>`).join('')}</table><button class="btn" style="margin-top:8px" id="nf">+ Campo</button></div>`;
    if (t === 'team') body = `<div class="card" style="max-width:720px"><table class="t"><tr><th>Nome</th><th>E-mail</th><th>Função</th><th></th></tr>${S.config.team.map((u, i) => `<tr><td><input class="i" data-k="team.${i}.name" value="${esc(u.name)}"></td><td><input class="i" data-k="team.${i}.email" value="${esc(u.email)}"></td><td><select class="i" data-k="team.${i}.role">${opt('admin', 'Admin', u.role)}${opt('agent', 'Atendente', u.role)}</select></td><td>${i ? `<button class="btn s d" data-du="${i}">Remover</button>` : ''}</td></tr>`).join('')}</table><button class="btn" style="margin-top:8px" id="nu">+ Membro</button><p class="sm mute">Membros aparecem para atribuir conversas no Inbox e na ação “Atribuir conversa”.</p></div>`;
    if (t === 'canned') body = `<div class="card" style="max-width:720px"><p class="sm mute">No Inbox, digite <b>/atalho</b>. Aceita variáveis {{first_name}}.</p>${S.config.canned.map((c, i) => `<div class="item"><div class="row" style="flex-wrap:nowrap"><span>/</span><input class="i" style="width:140px" data-k="canned.${i}.short" value="${esc(c.short)}"><button class="btn s d right" data-dc="${i}">Excluir</button></div><textarea class="i" style="margin-top:6px" data-k="canned.${i}.text">${esc(c.text)}</textarea></div>`).join('')}<button class="btn" id="nc">+ Resposta rápida</button></div>`;
    if (t === 'inbox') body = `<div class="card" style="max-width:620px"><label class="row"><input type="checkbox" data-k="allToInbox" ${st.allToInbox ? 'checked' : ''}> Toda mensagem recebida abre a conversa no Inbox</label><label class="f">Pausar o bot por quantos minutos quando um atendente responde</label><input class="i" type="number" data-num data-k="pauseMinutes" value="${st.pauseMinutes}"></div>`;
    if (t === 'logs') body = `<div class="card"><div class="row"><h2 style="margin:0">Registro de eventos</h2><button class="btn s right" id="clog">Limpar</button></div>${(S.runtime.log || []).map(l => `<div class="sm"><span class="mute mono">${fmtDate(l.at)}</span> ${esc(l.t)}</div>`).join('') || '<div class="mute">Vazio</div>'}<h2 style="margin-top:14px">Delays/agendamentos pendentes: ${S.runtime.jobs.length}</h2></div>`;
    if (t === 'backup') body = `<div class="card" style="max-width:620px"><p>Exporte tudo (automações, contatos, configurações) num arquivo JSON, ou restaure um backup.</p><div class="row"><button class="btn" id="bexp">⬇ Exportar backup</button><button class="btn" id="bimp">⬆ Restaurar backup</button><button class="btn d" id="breset">Apagar tudo</button></div></div>`;
    el.innerHTML = `<div class="page"><h1>Configurações</h1><div class="tabs">${T.map(x => `<a class="${t === x[0] ? 'on' : ''}" data-tab="${x[0]}">${x[1]}</a>`).join('')}</div><div id="sbody">${body}</div></div>`;
    $$('[data-tab]', el).forEach(a => a.onclick = () => { SETT.tab = a.dataset.tab; this.render(el); });
    const root = $('#sbody');
    if (['geral', 'whats', 'insta', 'ia', 'inbox'].includes(t)) bind(root, st, () => { persist(); if (t === 'geral') drawNav('settings'); });
    if (['fields', 'team', 'canned'].includes(t)) bind(root, S.config, () => persist());
    if (t === 'tags') {
      $('#nta').onclick = () => { const v = $('#nt').value.trim(); if (v) { S.config.tags.push({ id: uid('g'), name: v }); persist(); this.render(el); } };
      $$('[data-tg]', root).forEach(i => i.oninput = () => { S.config.tags.find(g => g.id === i.dataset.tg).name = i.value; persist(); });
      $$('[data-dt]', root).forEach(b => b.onclick = async () => { if (await ask('Excluir tag? Ela sai de todos os contatos.', 'Excluir', 1)) { S.config.tags = S.config.tags.filter(g => g.id !== b.dataset.dt); (S.config.deletedTags = S.config.deletedTags || []).push(b.dataset.dt); persist(); await op({ type: 'remove_tag', ids: contacts().map(c => c.id), tag: b.dataset.dt }, { silent: true }); this.render(el); } });
    }
    if (t === 'fields') { $('#nf').onclick = () => { S.config.fields.push({ id: uid('f'), name: 'Novo campo', key: 'campo' + (S.config.fields.length + 1), type: 'text' }); persist(); this.render(el); }; $$('[data-df]', root).forEach(b => b.onclick = () => { S.config.fields.splice(+b.dataset.df, 1); persist(); this.render(el); }); }
    if (t === 'team') { $('#nu').onclick = () => { S.config.team.push({ id: uid('m'), name: 'Atendente', email: '', role: 'agent' }); persist(); this.render(el); }; $$('[data-du]', root).forEach(b => b.onclick = () => { S.config.team.splice(+b.dataset.du, 1); persist(); this.render(el); }); }
    if (t === 'canned') { $('#nc').onclick = () => { S.config.canned.push({ id: uid('c'), short: 'atalho', text: '' }); persist(); this.render(el); }; $$('[data-dc]', root).forEach(b => b.onclick = () => { S.config.canned.splice(+b.dataset.dc, 1); persist(); this.render(el); }); }
    if (t === 'logs') $('#clog').onclick = () => op({ type: 'clear_log' });
    if (t === 'whats' && MODE === 'server') {
      $('#evotest').onclick = async () => { await flush(); const r = await (await apiFetch('api/evo/test', { method: 'POST' })).json(); $('#evores').innerHTML = r.ok ? '<span class="chip g">Conectado: ' + esc(r.state) + '</span>' : '<span class="chip r">' + esc(r.error) + '</span>'; };
      $('#evohook').onclick = async () => { await flush(); const r = await (await apiFetch('api/evo/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: BASE() + '/webhook/evolution' }) })).json(); $('#evores').innerHTML = r.ok ? '<span class="chip g">Webhook configurado</span>' : '<span class="chip r">' + esc(r.error) + '</span>'; };
    }
    if (t === 'insta' && MODE === 'server') {
      $('#igtest').onclick = async () => { await flush(); const r = await (await apiFetch('api/ig/test', { method: 'POST' })).json(); $('#igres').innerHTML = r.ok ? '<span class="chip g">Conectado: ' + esc(r.state) + '</span>' : '<span class="chip r">' + esc(r.error) + '</span>'; };
      $('#igsub').onclick = async () => { await flush(); const r = await (await apiFetch('api/ig/subscribe', { method: 'POST' })).json(); $('#igres').innerHTML = r.ok ? '<span class="chip g">Eventos assinados</span>' : '<span class="chip r">' + esc(r.error) + '</span>'; };
    }
    if (t === 'backup') {
      $('#bexp').onclick = async () => { await flush(); download('zambonini-flow-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(S, null, 1), 'application/json'); };
      $('#bimp').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json'; i.onchange = async () => { try { const d = JSON.parse(await i.files[0].text()); if (!d.config || !d.runtime) throw 0; if (!await ask('Substituir todos os dados atuais pelo backup?', 'Restaurar', 1)) return; await replaceAll(d); toast('Backup restaurado'); } catch (e) { toast('Arquivo inválido'); } }; i.click(); };
      $('#breset').onclick = async () => { if (await ask('Apagar TODAS as automações, contatos e configurações?', 'Apagar tudo', 1)) { await replaceAll(Engine.newState()); toast('Tudo apagado'); } };
    }
  }
};
async function replaceAll(d) {
  S = d;
  if (MODE === 'server') await apiFetch('api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }); else lsSet(S);
  route();
}

/* ---------- Simulador ---------- */
const Sim = {
  on: false, id: null,
  async open(autId) {
    this.on = true;
    let c = contacts().find(x => x.channel === 'teste');
    if (!c) { const r = await op({ type: 'create', name: 'Você (teste)', phone: 'teste', channel: 'teste' }, { silent: true }); this.id = r.contactId; }
    else this.id = c.id;
    if (autId) await op({ type: 'run_automation', contactId: this.id, autId }, { silent: true });
    this.draw(true);
  },
  close() { this.on = false; const p = $('#phone'); if (p) p.remove(); },
  draw(force) {
    if (!this.on) return;
    let p = $('#phone');
    const c = S.runtime.contacts[this.id];
    if (!p) { p = document.createElement('div'); p.className = 'phone'; p.id = 'phone'; document.body.appendChild(p); force = true; }
    if (force) {
      p.innerHTML = `<div class="ph"><div class="av" style="width:30px;height:30px;font-size:12px">Z</div><div class="grow"><b>${esc(S.config.settings.botName)}</b><div class="sm" style="opacity:.8">simulador</div></div><button class="btn s ghost" style="color:#fff" id="simskip" title="Pular atrasos">⏩</button><button class="btn s ghost" style="color:#fff" id="simreset" title="Recomeçar como contato novo">↺</button><button class="btn s ghost" style="color:#fff" id="simx">✕</button></div>
        <div class="msgs" id="simmsgs"></div><div class="row" style="padding:8px;gap:6px;flex-wrap:nowrap;border-top:1px solid var(--line)"><input class="i" id="simtxt" placeholder="Digite como se fosse o cliente"><button class="btn p" id="simsend">➤</button></div>`;
      const send = async t => { t = (t || '').trim(); if (!t) return; $('#simtxt').value = ''; let payload; if (/^zf:b:/.test(t)) { payload = t; const id = t.slice(5); let title = ''; const cc = S.runtime.contacts[this.id]; ((cc && cc.messages) || []).forEach(m => { (m.buttons || []).forEach(b => { if (b.id === id) title = b.title; }); (m.cards || []).forEach(cd => (cd.buttons || []).forEach(b => { if (b.id === id) title = b.title; })); }); t = title || t; } await op({ type: 'incoming', contactId: this.id, channel: 'teste', name: 'Você (teste)', phone: 'teste', text: t, payload }, { silent: true }); this.draw(); refresh(false); };
      $('#simsend').onclick = () => send($('#simtxt').value);
      $('#simtxt').onkeydown = e => { if (e.key === 'Enter') send(e.target.value); };
      $('#simx').onclick = () => this.close();
      $('#simreset').onclick = async () => { await op({ type: 'reset_test' }, { silent: true }); this.id = null; this.on = false; this.close(); toast('Simulador zerado — mande uma mensagem como contato novo'); this.on = true; this.id = 'teste_' + Date.now(); this.draw(true); };
      $('#simskip').onclick = async () => { await op({ type: 'skip_delays', contactId: this.id }, { silent: true }); this.draw(); toast('Atrasos pulados'); };
      p.addEventListener('click', e => { const b = e.target.closest('[data-reply]'); if (b) send(b.dataset.reply); });
    }
    const mb = $('#simmsgs');
    mb.innerHTML = c ? msgsHTML((c.messages || []).filter(m => m.dir !== 'note'), true) : '<div class="sm mute" style="text-align:center;margin-top:30px">Contato novo — mande “oi” para testar as boas-vindas</div>';
    mb.scrollTop = mb.scrollHeight;
  }
};

/* ---------- boot ---------- */
async function boot() {
  try { const r = await apiFetch('api/state', { cache: 'no-store' }); if (r.status === 401) { showLogin(KEY ? 'Senha incorreta, tente de novo' : ''); return; } if (r.ok && (r.headers.get('content-type') || '').includes('json')) { S = await r.json(); MODE = 'server'; } } catch (e) { }
  if (MODE === 'server') { try { INFO = await (await apiFetch('api/info')).json(); } catch (e) { } setInterval(async () => { try { INFO = await (await apiFetch('api/info')).json(); } catch (e) { } }, 15000); }
  if (!S) { S = lsGet() || Engine.newState(); }
  const d = Engine.newState();
  for (const k of Object.keys(d.config)) if (S.config[k] == null) S.config[k] = d.config[k];
  for (const k of Object.keys(d.config.settings)) if (S.config.settings[k] == null) S.config.settings[k] = d.config.settings[k];
  for (const k of Object.keys(d.runtime)) if (S.runtime[k] == null) S.runtime[k] = d.runtime[k];
  if (EMBED) { document.getElementById('side').style.display = 'none'; document.body.classList.add('embed'); }
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', () => { if (saveTimer) flush(); });
  route();
  setInterval(loop, MODE === 'server' ? 3000 : 2000);
}
window.addEventListener('DOMContentLoaded', boot);
