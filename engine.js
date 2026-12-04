/* Zambonini Flow — motor de automação (roda no navegador e no Node) */
(function (root) {
  const uid = (p = '') => p + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  const now = () => Date.now();
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const UNIT = { min: 60e3, h: 3600e3, d: 86400e3, s: 1e3 };

  function newState() {
    const start = uid('n');
    const welcomeId = uid('a');
    const msg = uid('n');
    return {
      config: {
        automations: [{
          id: welcomeId, name: 'Boas-vindas', folder: '', status: 'live', created: now(),
          triggers: [{ id: uid('t'), type: 'new_contact' }],
          startId: start,
          nodes: {
            [start]: { id: start, type: 'start', x: 80, y: 160, data: {}, next: { next: msg } },
            [msg]: { id: msg, type: 'message', x: 420, y: 120, data: { items: [{ id: uid('i'), t: 'text', text: 'Olá {{first_name}}! 👋 Bem-vindo à Zambonini Imports. Como posso te ajudar?', buttons: [] }] }, next: {} }
          },
          stats: { runs: 0, nodes: {} }
        }],
        basics: { welcome: welcomeId, defaultReply: null, defaultReplyFreq: 'always' },
        tags: [{ id: uid('g'), name: 'cliente' }, { id: uid('g'), name: 'lead' }],
        fields: [{ id: uid('f'), name: 'E-mail', key: 'email', type: 'text' }, { id: uid('f'), name: 'Cidade', key: 'cidade', type: 'text' }],
        sequences: [], segments: [], canned: [{ id: uid('c'), short: 'pix', text: 'Segue a chave PIX: (coloque sua chave aqui)' }],
        team: [{ id: uid('m'), name: 'Caio', email: '', role: 'admin' }],
        broadcasts: [], growth: [], folders: [], iceBreakers: [],
        settings: { botName: 'Zambonini Flow', evoUrl: '', evoKey: '', evoInstance: '', anthropicKey: '', aiModel: 'claude-sonnet-5-5', pauseMinutes: 30, allToInbox: true, notifyWebhook: '', adminPhone: '', buttonsStyle: 'numbers', igToken: '', igUserId: '', igVerifyToken: 'zflow' + Math.random().toString(36).slice(2, 8), igAppSecret: '', igApiVersion: 'v25.0' }
      },
      runtime: { contacts: {}, jobs: [], events: [], log: [] }
    };
  }

  /* ---------- utilidades de contato ---------- */
  function firstName(c) { return String(c.name || '').replace(/^@/, '').split(' ')[0] || ''; }
  function render(tpl, c, state) {
    return String(tpl || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k) => {
      const key = k.replace(/^field\./, '');
      if (key === 'first_name') return firstName(c);
      if (key === 'name' || key === 'full_name') return c.name || '';
      if (key === 'phone') return c.phone || '';
      if (key === 'last_input') return c.lastInput || '';
      if (key === 'date') return new Date().toLocaleDateString('pt-BR');
      const v = (c.fields || {})[key];
      return v == null ? '' : String(v);
    });
  }
  function addMsg(c, m) {
    c.messages = c.messages || [];
    const msg = Object.assign({ id: uid('m'), at: now() }, m);
    c.messages.push(msg);
    if (c.messages.length > 500) c.messages.splice(0, c.messages.length - 500);
    c.conv = c.conv || {};
    c.conv.lastAt = msg.at; c.conv.lastText = msg.text || (msg.mediaType ? '[' + msg.mediaType + ']' : '');
    return msg;
  }
  function tagName(state, t) { const g = state.config.tags.find(x => x.id === t || x.name === t); return g ? g.name : t; }
  function ensureTag(state, name) {
    let g = state.config.tags.find(x => x.id === name || norm(x.name) === norm(name));
    if (!g) { g = { id: uid('g'), name }; state.config.tags.push(g); }
    return g;
  }
  function addTag(state, c, tag, adapter) {
    const g = ensureTag(state, tag); c.tags = c.tags || [];
    if (!c.tags.includes(g.id)) { c.tags.push(g.id); return fireEvent(state, c, 'tag_added', g.id, adapter); }
  }
  function removeTag(state, c, tag) { const g = state.config.tags.find(x => x.id === tag || x.name === tag); if (g) c.tags = (c.tags || []).filter(x => x !== g.id); }
  function setField(state, c, key, value, adapter) {
    c.fields = c.fields || {};
    const f = state.config.fields.find(x => x.key === key || x.id === key); const k = f ? f.key : key;
    let v = value;
    if (f && f.type === 'number') { const n = parseFloat(String(v).replace(',', '.')); v = isNaN(n) ? v : n; }
    if (f && f.type === 'bool') v = ['1', 'true', 'sim', 'yes', true].includes(typeof v === 'string' ? norm(v) : v);
    c.fields[k] = v;
    return fireEvent(state, c, 'field_changed', k, adapter);
  }

  /* ---------- regras / filtros ---------- */
  function evalRule(state, c, r) {
    const fv = r.field ? (c.fields || {})[r.field] : undefined;
    switch (r.kind) {
      case 'tag': { const g = state.config.tags.find(x => x.id === r.tag || x.name === r.tag); const has = !!g && (c.tags || []).includes(g.id); return r.op === 'not' ? !has : has; }
      case 'field': case 'sys': {
        let v = fv;
        if (r.kind === 'sys') v = r.key === 'name' ? c.name : r.key === 'phone' ? c.phone : r.key === 'channel' ? c.channel : r.key === 'last_input' ? c.lastInput : r.key === 'created_days' ? Math.floor((now() - c.createdAt) / 864e5) : r.key === 'seen_days' ? Math.floor((now() - (c.lastSeen || c.createdAt)) / 864e5) : r.key === 'status' ? c.status : r.key === 'conv' ? (c.conv && c.conv.status) || 'none' : r.key === 'ig_follows' ? (c.igFollows ? 'sim' : 'nao') : r.key === 'username' ? c.username : undefined;
        const a = norm(v), b = norm(r.value);
        switch (r.op) {
          case 'eq': return a === b; case 'neq': return a !== b;
          case 'contains': return a.includes(b); case 'ncontains': return !a.includes(b);
          case 'starts': return a.startsWith(b);
          case 'gt': return parseFloat(v) > parseFloat(r.value); case 'lt': return parseFloat(v) < parseFloat(r.value);
          case 'set': return v != null && v !== ''; case 'unset': return v == null || v === '';
        }
        return false;
      }
      case 'seq': { const in_ = !!(c.seqs || {})[r.seq]; return r.op === 'not' ? !in_ : in_; }
      case 'segment': { const s = state.config.segments.find(x => x.id === r.segment); return s ? matchFilter(state, c, s.filter) : false; }
    }
    return false;
  }
  function matchFilter(state, c, f) {
    if (!f || !f.rules || !f.rules.length) return true;
    return f.match === 'any' ? f.rules.some(r => evalRule(state, c, r)) : f.rules.every(r => evalRule(state, c, r));
  }

  /* ---------- execução de fluxo ---------- */
  function findAut(state, id) { return state.config.automations.find(a => a.id === id); }
  function stat(a, nodeId, key) { a.stats = a.stats || { runs: 0, nodes: {} }; const s = a.stats.nodes[nodeId] = a.stats.nodes[nodeId] || { sent: 0, clicks: {} }; if (key) s.clicks[key] = (s.clicks[key] || 0) + 1; else s.sent++; }

  async function startAutomation(state, c, autId, adapter, opts = {}) {
    const a = findAut(state, autId);
    if (!a) return;
    if (a.status !== 'live' && !opts.force && c.channel !== 'teste') return;
    a.stats = a.stats || { runs: 0, nodes: {} }; a.stats.runs++;
    const start = a.nodes[a.startId];
    const first = start ? start.next && start.next.next : null;
    if (first) await runNode(state, c, a, first, adapter, 0);
  }

  async function goNext(state, c, a, node, port, adapter, depth) {
    const target = node.next && node.next[port];
    if (target) await runNode(state, c, a, target, adapter, depth + 1);
  }

  async function deliver(state, c, msg, adapter) {
    const m = addMsg(c, Object.assign({ dir: 'out', by: 'bot' }, msg));
    if (adapter && adapter.deliver && c.channel !== 'teste') { try { await adapter.deliver(c, m, state); } catch (e) { log(state, 'Erro envio: ' + e.message); m.error = e.message; } }
    return m;
  }
  function log(state, t) { state.runtime.log.unshift({ at: now(), t }); state.runtime.log.length = Math.min(state.runtime.log.length, 300); }

  function buttonsText(btns, style) {
    if (!btns || !btns.length) return '';
    const nums = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
    let k = 0;
    return '\n\n' + btns.map((b, i) => b.type === 'url' ? `🔗 ${b.title}: ${b.url}` : b.type === 'call' ? `📞 ${b.title}: ${b.phone || ''}` : `${style === 'bullets' ? '▪️' : nums[k] || (k + 1) + '.'} ${(k++, b.title)}`).join('\n');
  }

  async function runMessage(state, c, a, node, adapter, depth, fromIdx = 0) {
    const items = node.data.items || [];
    for (let i = fromIdx; i < items.length; i++) {
      const it = items[i];
      if (it.t === 'delay') { const ms = Math.min(it.sec || 1, 20) * 1000; if (adapter && adapter.typing && c.channel !== 'teste') { try { await adapter.typing(c, ms); } catch (e) { } } await (adapter && adapter.sleep ? adapter.sleep(ms) : null); continue; }
      if (it.t === 'card') {
        const cards = (it.cards || []).slice(0, 10).map(cd => ({ id: cd.id, image: render(cd.image || '', c, state), title: render(cd.title || '', c, state), subtitle: render(cd.subtitle || '', c, state), url: cd.url ? render(cd.url, c, state) : '', buttons: (cd.buttons || []).slice(0, 3).map(b => ({ id: b.id, title: b.title, type: b.type || 'flow', url: b.url ? render(b.url, c, state) : '', phone: b.phone || '' })) }));
        const flowBtns = []; cards.forEach(cd => cd.buttons.forEach(b => { if (b.type === 'flow') flowBtns.push(b); }));
        let k = 0; const nums = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
        cards.forEach(cd => cd.buttons.forEach(b => { if (b.type === 'flow') b.n = ++k; }));
        const summary = cards.map(cd => [cd.title && '*' + cd.title + '*', cd.subtitle, cd.url && '🔗 ' + cd.url].concat(cd.buttons.map(b => b.type === 'url' ? `🔗 ${b.title}: ${b.url}` : b.type === 'call' ? `📞 ${b.title}: ${b.phone}` : `${nums[b.n - 1] || b.n + '.'} ${b.title}`)).filter(Boolean).join('\n')).join('\n\n');
        await deliver(state, c, { cards, text: summary, plain: cards.map(cd => cd.title).join(' · '), buttons: flowBtns.map(b => ({ id: b.id, title: b.title, type: 'flow' })) }, adapter);
        if (flowBtns.length) { c.pending = { autId: a.id, nodeId: node.id, type: 'buttons', itemIdx: i, buttons: flowBtns.map(b => ({ id: b.id, title: b.title })), at: now() }; return 'wait'; }
        continue;
      }
      if (it.t === 'text') {
        const flowBtns = (it.buttons || []).filter(b => !b.type || b.type === 'flow');
        const all = it.buttons || [];
        const body = render(it.text, c, state);
        const ig = c.channel === 'instagram';
        const urlTxt = all.filter(b => b.type === 'url' || b.type === 'call').map(b => b.type === 'call' ? `\n📞 ${b.title}: ${b.phone || ''}` : `\n🔗 ${b.title}: ${b.url}`).join('');
        await deliver(state, c, { text: ig ? body + urlTxt : body + buttonsText(all, state.config.settings.buttonsStyle), plain: body, buttons: all.map(b => ({ id: b.id, title: b.title, type: b.type || 'flow', url: b.url, phone: b.phone })) }, adapter);
        if (flowBtns.length) {
          c.pending = { autId: a.id, nodeId: node.id, type: 'buttons', itemIdx: i, buttons: flowBtns.map(b => ({ id: b.id, title: b.title })), at: now() };
          return 'wait';
        }
        continue;
      }
      if (it.t === 'input') {
        const qr = it.quick || [];
        const body = render(it.text, c, state);
        await deliver(state, c, { text: c.channel === 'instagram' ? body : body + buttonsText(qr, state.config.settings.buttonsStyle), plain: body, buttons: qr.map(q => ({ id: q.id, title: q.title, type: 'flow' })) }, adapter);
        c.pending = { autId: a.id, nodeId: node.id, type: 'input', itemIdx: i, format: it.format || 'any', fieldKey: it.fieldKey, retry: it.retry, quick: qr.map(q => ({ id: q.id, title: q.title })), tries: 0, at: now() };
        return 'wait';
      }
      if (['image', 'video', 'audio', 'file'].includes(it.t)) {
        await deliver(state, c, { mediaType: it.t, media: render(it.url, c, state), text: render(it.caption || '', c, state), fileName: it.fileName }, adapter);
      }
    }
    // quick replies do bloco
    const quick = node.data.quick || [];
    if (quick.length) {
      await deliver(state, c, { text: c.channel === 'instagram' ? 'Escolha uma opção:' : buttonsText(quick, state.config.settings.buttonsStyle).trim(), plain: 'Escolha uma opção:', buttons: quick.map(q => ({ id: q.id, title: q.title, type: 'flow' })) }, adapter);
      c.pending = { autId: a.id, nodeId: node.id, type: 'buttons', itemIdx: items.length, buttons: quick.map(q => ({ id: q.id, title: q.title })), at: now() };
      return 'wait';
    }
    return 'done';
  }

  async function runActions(state, c, a, node, adapter) {
    for (const ac of node.data.actions || []) {
      try {
        switch (ac.t) {
          case 'add_tag': if (ac.tag) await addTag(state, c, ac.tag, adapter); break;
          case 'remove_tag': if (ac.tag) removeTag(state, c, ac.tag); break;
          case 'set_field': if (ac.field) await setField(state, c, ac.field, render(ac.value, c, state), adapter); break;
          case 'inc_field': if (ac.field) { const cur = parseFloat((c.fields || {})[ac.field]) || 0; await setField(state, c, ac.field, cur + (parseFloat(ac.value) || 1), adapter); } break;
          case 'clear_field': if (ac.field) { c.fields = c.fields || {}; delete c.fields[ac.field]; } break;
          case 'sub_seq': subSeq(state, c, ac.seq); break;
          case 'unsub_seq': if (c.seqs) delete c.seqs[ac.seq]; break;
          case 'conv_open': c.conv = c.conv || {}; c.conv.status = 'open'; c.conv.unread = (c.conv.unread || 0) + 1; break;
          case 'conv_close': c.conv = c.conv || {}; c.conv.status = 'closed'; break;
          case 'assign': c.conv = c.conv || {}; c.conv.assignee = ac.member || null; c.conv.status = 'open'; break;
          case 'pause_bot': c.pausedUntil = now() + (parseFloat(ac.value) || 30) * 60e3; break;
          case 'notify': {
            const text = render(ac.text || 'Contato {{name}} precisa de atenção', c, state);
            log(state, '🔔 ' + text);
            if (adapter && adapter.notify) await adapter.notify(state, c, text, ac);
            break;
          }
          case 'http': {
            if (!adapter || !adapter.http) break;
            const body = ac.body ? render(ac.body, c, state) : JSON.stringify({ contact: { id: c.id, name: c.name, phone: c.phone, tags: (c.tags || []).map(t => tagName(state, t)), fields: c.fields } });
            const res = await adapter.http({ method: ac.method || 'POST', url: render(ac.url, c, state), body, headers: ac.headers });
            if (ac.saveField && ac.path != null) {
              let v = res; for (const p of String(ac.path).split('.').filter(Boolean)) v = v == null ? v : v[p];
              await setField(state, c, ac.saveField, typeof v === 'object' ? JSON.stringify(v) : v, adapter);
            }
            break;
          }
          case 'conversion': state.runtime.events.push({ at: now(), contactId: c.id, name: ac.name || 'conversão', value: parseFloat(ac.value) || 0 }); break;
          case 'unsubscribe': c.status = 'unsubscribed'; break;
          case 'subscribe': c.status = 'subscribed'; break;
          case 'delete_contact': delete state.runtime.contacts[c.id]; return 'deleted';
        }
      } catch (e) { log(state, 'Erro ação ' + ac.t + ': ' + e.message); }
    }
  }

  async function runNode(state, c, a, nodeId, adapter, depth) {
    if (depth > 60) { log(state, 'Fluxo interrompido (loop) em ' + a.name); return; }
    const node = a.nodes[nodeId];
    if (!node || !state.runtime.contacts[c.id]) return;
    stat(a, node.id);
    switch (node.type) {
      case 'message': {
        const r = await runMessage(state, c, a, node, adapter, depth);
        if (r === 'done') await goNext(state, c, a, node, 'next', adapter, depth);
        return;
      }
      case 'action': {
        const r = await runActions(state, c, a, node, adapter);
        if (r !== 'deleted') await goNext(state, c, a, node, 'next', adapter, depth);
        return;
      }
      case 'condition': {
        if (c.channel === 'instagram' && adapter && adapter.igFollows && JSON.stringify(node.data.rules || []).includes('ig_follows')) { try { c.igFollows = await adapter.igFollows(c); } catch (e) { log(state, 'Erro ao checar se segue: ' + e.message); } }
        const ok = matchFilter(state, c, node.data);
        stat(a, node.id, ok ? 'yes' : 'no');
        return goNext(state, c, a, node, ok ? 'yes' : 'no', adapter, depth);
      }
      case 'random': {
        const vs = node.data.variants || []; const tot = vs.reduce((s, v) => s + (+v.pct || 0), 0) || 1;
        let r = Math.random() * tot, pick = vs[0];
        for (const v of vs) { r -= (+v.pct || 0); if (r <= 0) { pick = v; break; } }
        if (pick) { stat(a, node.id, pick.id); return goNext(state, c, a, node, pick.id, adapter, depth); }
        return;
      }
      case 'delay': {
        const ms = (parseFloat(node.data.value) || 1) * (UNIT[node.data.unit] || UNIT.min);
        const target = node.next && node.next.next;
        if (target) state.runtime.jobs.push({ id: uid('j'), runAt: now() + ms, contactId: c.id, autId: a.id, nodeId: target });
        return;
      }
      case 'goto': return startAutomation(state, c, node.data.autId, adapter, { force: true });
      case 'ai': {
        let out = '';
        try {
          if (!adapter || !adapter.ai) throw new Error('IA indisponível');
          const hist = (c.messages || []).slice(-12).filter(m => m.text).map(m => (m.dir === 'in' ? 'Cliente: ' : 'Loja: ') + m.text).join('\n');
          out = await adapter.ai(state, { system: render(node.data.system || '', c, state), prompt: render(node.data.prompt || '{{last_input}}', c, state), history: hist });
        } catch (e) { log(state, 'Erro IA: ' + e.message); out = node.data.fallback || ''; }
        if (node.data.saveField && out) await setField(state, c, node.data.saveField, out, adapter);
        if (node.data.sendReply !== false && out) await deliver(state, c, { text: out, by: 'ia' }, adapter);
        return goNext(state, c, a, node, 'next', adapter, depth);
      }
      case 'start': return goNext(state, c, a, node, 'next', adapter, depth);
    }
  }

  /* ---------- validação de entrada ---------- */
  function validate(fmt, t) {
    const s = String(t || '').trim();
    switch (fmt) {
      case 'number': { const n = parseFloat(s.replace(/\./g, '').replace(',', '.')); return isNaN(n) ? null : n; }
      case 'email': return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s.toLowerCase() : null;
      case 'phone': { const d = s.replace(/\D/g, ''); return d.length >= 10 ? d : null; }
      case 'date': return /^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(s) || /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
      case 'cpf': { const d = s.replace(/\D/g, ''); return d.length === 11 ? d : null; }
      default: return s || null;
    }
  }
  function matchButton(btns, text) {
    const pm = String(text || '').match(/^zf:b:(.+)$/); if (pm) return btns.find(b => b.id === pm[1]) || null;
    const t = norm(text); const n = parseInt(t, 10);
    if (!isNaN(n) && String(n) === t.replace(/\D/g, '') && btns[n - 1]) return btns[n - 1];
    return btns.find(b => norm(b.title) === t) || btns.find(b => t.length > 2 && norm(b.title).includes(t)) || null;
  }

  /* ---------- gatilhos ---------- */
  function keywordMatch(tr, text) {
    const t = norm(text);
    const words = (tr.words || []).map(norm).filter(Boolean);
    if (!words.length) return false;
    return words.some(w => tr.mode === 'is' ? t === w : tr.mode === 'starts' ? t.startsWith(w) : tr.mode === 'any' ? true : t.includes(w));
  }
  async function fireEvent(state, c, type, val, adapter) {
    for (const a of state.config.automations) {
      if (a.status !== 'live') continue;
      for (const tr of a.triggers || []) {
        if (tr.type === type && (!tr.value || tr.value === val || tr.tag === val || tr.field === val)) {
          await startAutomation(state, c, a.id, adapter);
        }
      }
    }
  }

  function getContact(state, op) {
    const R = state.runtime.contacts;
    let c = op.contactId && R[op.contactId];
    if (!c && op.extId) c = Object.values(R).find(x => x.extId === op.extId && x.channel === op.channel);
    if (!c && op.phone) c = Object.values(R).find(x => x.phone && x.phone === op.phone && x.channel === (op.channel || 'whatsapp'));
    let isNew = false;
    if (!c) {
      isNew = true;
      const id = op.contactId || uid('c');
      c = R[id] = { id, name: op.name || op.username || op.phone || 'Contato', phone: op.phone || '', extId: op.extId, username: op.username, channel: op.channel || 'whatsapp', tags: [], fields: {}, status: 'subscribed', conv: { status: null, unread: 0 }, messages: [], seqs: {}, createdAt: now(), lastSeen: now(), notes: '' };
    }
    if (op.name && (!c.name || c.name === c.phone || c.name === c.username)) c.name = op.name;
    if (op.username) c.username = op.username;
    return { c, isNew };
  }

  async function handleIncoming(state, op, adapter) {
    const { c, isNew } = getContact(state, op);
    const text = op.text || '';
    c.lastSeen = now(); c.igWait = false; c.igComment = null;
    addMsg(c, { dir: 'in', text, media: op.media, mediaType: op.mediaType });
    c.conv = c.conv || {};
    if (state.config.settings.allToInbox && c.conv.status !== 'open') c.conv.status = 'open';
    c.conv.unread = (c.conv.unread || 0) + 1;
    if (c.status === 'unsubscribed' && /^(voltar|start|iniciar|sim)$/i.test(norm(text))) c.status = 'subscribed';
    if (/^(sair|parar|stop|descadastrar)$/.test(norm(text))) { c.status = 'unsubscribed'; await deliver(state, c, { text: 'Pronto, você não receberá mais mensagens automáticas. Envie VOLTAR para reativar.' }, adapter); return c; }
    if (c.pausedUntil && c.pausedUntil > now()) return c; // atendimento humano em andamento

    // 1) resposta pendente (botões / coleta de dados)
    const p = c.pending;
    if (p) {
      const a = findAut(state, p.autId); const node = a && a.nodes[p.nodeId];
      if (node) {
        if (p.type === 'buttons') {
          const b = matchButton(p.buttons, op.payload || text);
          if (b) { c.pending = null; c.lastInput = text; stat(a, node.id, b.id); await goNext(state, c, a, node, b.id, adapter, 0); return c; }
        } else if (p.type === 'input') {
          const qb = (p.quick || []).length ? matchButton(p.quick, op.payload || text) : null;
          if (qb) { c.pending = null; c.lastInput = qb.title; if (p.fieldKey) await setField(state, c, p.fieldKey, qb.title, adapter); stat(a, node.id, qb.id); if (node.next && node.next[qb.id]) { await goNext(state, c, a, node, qb.id, adapter, 0); return c; } }
          else {
            const v = validate(p.format, text);
            if (v == null) {
              p.tries = (p.tries || 0) + 1;
              if (p.tries < 3) { await deliver(state, c, { text: render(p.retry || 'Não entendi, pode enviar novamente?', c, state) }, adapter); return c; }
              c.pending = null; await goNext(state, c, a, node, 'skip', adapter, 0); return c;
            }
            c.pending = null; c.lastInput = text;
            if (p.fieldKey) await setField(state, c, p.fieldKey, v, adapter);
          }
          const r = await runMessage(state, c, a, node, adapter, 0, p.itemIdx + 1);
          if (r === 'done') await goNext(state, c, a, node, 'next', adapter, 0);
          return c;
        }
      }
      c.pending = null;
    }
    c.lastInput = text;

    // 2) link de referência (ref:codigo)
    const refm = text.match(/ref[:=]\s*([\w-]+)/i);
    if (refm) {
      const g = state.config.growth.find(x => norm(x.ref) === norm(refm[1]));
      if (g) { g.clicks = (g.clicks || 0) + 1; c.refs = (c.refs || []).concat(g.ref); if (g.tag) await addTag(state, c, g.tag, adapter); if (g.autId) { await startAutomation(state, c, g.autId, adapter, { force: true }); return c; } }
      const ra = state.config.automations.find(a => (a.status === 'live' || c.channel === 'teste') && (a.triggers || []).some(t => t.type === 'ref' && norm(t.ref) === norm(refm[1])));
      if (ra) { await startAutomation(state, c, ra.id, adapter); return c; }
    }
    // 2b) iniciador de conversa (ice breaker) / anúncio / story
    const ib = String(op.payload || text).match(/^zf:ib:(.+)$/);
    if (ib) { const it = (state.config.iceBreakers || []).find(x => x.id === ib[1]); if (it && it.autId) { c.lastInput = it.question; await startAutomation(state, c, it.autId, adapter, { force: true }); return c; } }
    if (op.adId || op.ref) {
      const ra = state.config.automations.find(a => a.status === 'live' && (a.triggers || []).some(t => (t.type === 'ig_ad' && (!t.adId || String(t.adId).trim() === String(op.adId || ''))) || (t.type === 'ref' && op.ref && norm(t.ref) === norm(op.ref))));
      if (ra) { if (op.adId) c.fields = Object.assign(c.fields || {}, { anuncio: String(op.adId) }); await startAutomation(state, c, ra.id, adapter); return c; }
    }
    if (op.storyMention || op.storyReply) {
      const type = op.storyMention ? 'ig_story_mention' : 'ig_story_reply';
      const plain = String(text).replace(/^\[.*?\]\s*/, '');
      const ra = state.config.automations.find(a => a.status === 'live' && (a.triggers || []).some(t => t.type === type && (!(t.words || []).length || keywordMatch({ mode: t.mode || 'contains', words: t.words }, plain))));
      if (ra) { await startAutomation(state, c, ra.id, adapter); return c; }
    }
    // 3) novo contato -> boas-vindas
    if (isNew) {
      let fired = false;
      for (const a of state.config.automations) if (a.status === 'live' && (a.triggers || []).some(t => t.type === 'new_contact')) { await startAutomation(state, c, a.id, adapter); fired = true; }
      if (!fired && state.config.basics.welcome) { await startAutomation(state, c, state.config.basics.welcome, adapter); fired = true; }
      if (fired) return c;
    }
    // 4) palavras-chave
    for (const a of state.config.automations) {
      if (a.status !== 'live' && c.channel !== 'teste') continue;
      const tr = (a.triggers || []).find(t => t.type === 'keyword' && t.mode !== 'any' && keywordMatch(t, text));
      if (tr) { await startAutomation(state, c, a.id, adapter); return c; }
    }
    // 5) resposta padrão
    const b = state.config.basics;
    if (b.defaultReply) {
      const today = new Date().toDateString();
      if (b.defaultReplyFreq !== 'once_day' || c.lastDefault !== today) { c.lastDefault = today; await startAutomation(state, c, b.defaultReply, adapter); }
    }
    return c;
  }

  /* comentário no Instagram → DM (resposta privada) */
  async function handleComment(state, op, adapter) {
    const { c, isNew } = getContact(state, Object.assign({}, op, { channel: 'instagram' }));
    addMsg(c, { dir: 'in', text: '💬 Comentou no post: ' + (op.text || ''), kind: 'comment' });
    c.lastSeen = now();
    const t = norm(op.text);
    const a = state.config.automations.find(a => (a.status === 'live') && (a.triggers || []).some(tr => tr.type === 'ig_comment'
      && (!tr.mediaId || String(op.mediaId) === String(tr.mediaId).trim())
      && (!(tr.words || []).length || keywordMatch({ mode: tr.mode || 'contains', words: tr.words }, op.text))));
    if (!a) return c;
    const tr = a.triggers.find(x => x.type === 'ig_comment');
    if (tr.publicReplies && adapter && adapter.igPublicReply) {
      const opts = String(tr.publicReplies).split('\n').map(x => x.trim()).filter(Boolean);
      if (opts.length) try { await adapter.igPublicReply(op.commentId, render(opts[Math.floor(Math.random() * opts.length)], c, state)); } catch (e) { log(state, 'Erro resposta pública: ' + e.message); }
    }
    c.igComment = op.commentId; // a 1ª mensagem vai como resposta privada ao comentário
    await startAutomation(state, c, a.id, adapter);
    return c;
  }

  function subSeq(state, c, seqId) {
    const s = state.config.sequences.find(x => x.id === seqId); if (!s) return;
    c.seqs = c.seqs || {};
    if (c.seqs[seqId]) return;
    const st = (s.steps || [])[0];
    c.seqs[seqId] = { step: 0, since: now(), nextAt: st ? now() + (parseFloat(st.value) || 0) * (UNIT[st.unit] || UNIT.d) : null };
  }

  /* ---------- tick: delays, sequências, transmissões agendadas ---------- */
  async function tick(state, adapter) {
    const t = now(); let changed = false;
    const due = state.runtime.jobs.filter(j => j.runAt <= t);
    if (due.length) {
      state.runtime.jobs = state.runtime.jobs.filter(j => j.runAt > t); changed = true;
      for (const j of due) { const c = state.runtime.contacts[j.contactId]; const a = findAut(state, j.autId); if (c && a) await runNode(state, c, a, j.nodeId, adapter, 0); }
    }
    for (const c of Object.values(state.runtime.contacts)) {
      if (c.status === 'unsubscribed') continue;
      for (const [sid, s] of Object.entries(c.seqs || {})) {
        if (!s.nextAt || s.nextAt > t) continue;
        const seq = state.config.sequences.find(x => x.id === sid);
        if (!seq) { delete c.seqs[sid]; continue; }
        const step = seq.steps[s.step]; changed = true;
        if (step && step.active !== false && step.autId) await startAutomation(state, c, step.autId, adapter, { force: true });
        s.step++;
        const nx = seq.steps[s.step];
        s.nextAt = nx ? t + (parseFloat(nx.value) || 0) * (UNIT[nx.unit] || UNIT.d) : null;
        if (!nx) delete c.seqs[sid];
      }
    }
    for (const b of state.config.broadcasts) {
      if (b.status === 'scheduled' && b.scheduledAt && b.scheduledAt <= t) { const pr = sendBroadcast(state, b, adapter); if (adapter && adapter.bgBroadcast) pr.then(() => adapter.onBroadcastDone && adapter.onBroadcastDone()); else await pr; changed = true; }
    }
    return changed;
  }

  async function sendBroadcast(state, b, adapter) {
    b.status = 'sending';
    const list = Object.values(state.runtime.contacts).filter(c => c.status !== 'unsubscribed' && (c.channel !== 'instagram' || now() - (c.lastSeen || 0) < 864e5) && (b.includeTest || c.channel !== 'teste') && matchFilter(state, c, b.filter));
    let n = 0;
    for (const c of list) {
      if (b.text || b.media) {
        if (b.media) await deliver(state, c, { mediaType: b.mediaType || 'image', media: b.media, text: render(b.text, c, state), by: 'transmissão' }, adapter);
        else await deliver(state, c, { text: render(b.text, c, state), by: 'transmissão' }, adapter);
      }
      if (b.autId) await startAutomation(state, c, b.autId, adapter, { force: true });
      n++;
      if (adapter && adapter.sleep && c.channel !== 'teste') await adapter.sleep(b.interval ? b.interval * 1000 : 1500);
    }
    b.sentCount = n; b.sentAt = now(); b.status = 'sent';
    return n;
  }

  /* ---------- operações (usadas pelo painel) ---------- */
  async function applyOp(state, op, adapter) {
    const R = state.runtime.contacts;
    const ids = op.ids || (op.contactId ? [op.contactId] : []);
    const each = async fn => { for (const id of ids) if (R[id]) await fn(R[id]); };
    switch (op.type) {
      case 'incoming': { const c = await handleIncoming(state, op, adapter); return { contactId: c.id }; }
      case 'ig_comment': { const c = await handleComment(state, op, adapter); return { contactId: c.id }; }
      case 'agent_send': await each(async c => {
        await deliver(state, c, { text: op.text, media: op.media, mediaType: op.mediaType, by: op.by || 'agente' }, adapter);
        c.pausedUntil = now() + (state.config.settings.pauseMinutes || 30) * 60e3; c.pending = null;
        c.conv = c.conv || {}; if (!c.conv.status) c.conv.status = 'open';
      }); break;
      case 'resume_bot': await each(c => { c.pausedUntil = null; }); break;
      case 'note': await each(c => addMsg(c, { dir: 'note', text: op.text, by: op.by || 'agente' })); break;
      case 'add_tag': await each(c => addTag(state, c, op.tag, adapter)); break;
      case 'remove_tag': await each(c => removeTag(state, c, op.tag)); break;
      case 'set_field': await each(c => setField(state, c, op.field, op.value, adapter)); break;
      case 'clear_field': await each(c => { delete c.fields[op.field]; }); break;
      case 'delete': await each(c => { delete R[c.id]; }); break;
      case 'conv': await each(c => { c.conv = c.conv || {}; c.conv.status = op.status; if (op.status === 'closed') c.conv.unread = 0; }); break;
      case 'assign': await each(c => { c.conv = c.conv || {}; c.conv.assignee = op.member || null; }); break;
      case 'read': await each(c => { c.conv = c.conv || {}; c.conv.unread = 0; }); break;
      case 'run_automation': await each(c => startAutomation(state, c, op.autId, adapter, { force: true })); break;
      case 'sub_seq': await each(c => subSeq(state, c, op.seq)); break;
      case 'unsub_seq': await each(c => { if (c.seqs) delete c.seqs[op.seq]; }); break;
      case 'status': await each(c => { c.status = op.status; }); break;
      case 'update': await each(c => { Object.assign(c, op.patch || {}); }); break;
      case 'create': { const { c } = getContact(state, { phone: op.phone, name: op.name, channel: op.channel || 'whatsapp' }); return { contactId: c.id }; }
      case 'import': {
        let n = 0;
        for (const r of op.rows || []) {
          if (!r.phone && !r.name) continue;
          const { c } = getContact(state, { phone: String(r.phone || '').replace(/\D/g, ''), name: r.name, channel: 'whatsapp' });
          for (const t of (r.tags || '').split(/[;|]/).map(s => s.trim()).filter(Boolean)) await addTag(state, c, t, null);
          for (const [k, v] of Object.entries(r)) if (!['phone', 'name', 'tags'].includes(k) && v !== '') c.fields[k] = v;
          n++;
        }
        return { imported: n };
      }
      case 'broadcast': { const b = state.config.broadcasts.find(x => x.id === op.id); if (b) return { sent: await sendBroadcast(state, b, adapter) }; break; }
      case 'reset_test': for (const c of Object.values(R)) if (c.channel === 'teste') delete R[c.id]; state.runtime.jobs = state.runtime.jobs.filter(j => R[j.contactId]); break;
      case 'clear_log': state.runtime.log = []; break;
      case 'skip_delays': {
        const set = new Set(ids);
        state.runtime.jobs.forEach(j => { if (set.has(j.contactId)) j.runAt = 0; });
        await each(c => { for (const s of Object.values(c.seqs || {})) if (s.nextAt) s.nextAt = 0; });
        await tick(state, adapter); break;
      }
    }
    return {};
  }

  /* campos de config que o servidor altera sozinho (estatísticas, status de envio, cliques, tags criadas) */
  function mergeServerConfig(target, source) {
    if (!target || !source) return target;
    const sa = {}; (source.automations || []).forEach(a => sa[a.id] = a);
    (target.automations || []).forEach(a => { if (sa[a.id] && sa[a.id].stats) a.stats = sa[a.id].stats; });
    const sb = {}; (source.broadcasts || []).forEach(b => sb[b.id] = b);
    (target.broadcasts || []).forEach(b => { const o = sb[b.id]; if (o && ['sending', 'sent'].includes(o.status)) { b.status = o.status; b.sentCount = o.sentCount; b.sentAt = o.sentAt; } });
    const sg = {}; (source.growth || []).forEach(g => sg[g.id] = g);
    (target.growth || []).forEach(g => { if (sg[g.id]) g.clicks = Math.max(g.clicks || 0, sg[g.id].clicks || 0); });
    const tids = new Set((target.tags || []).map(t => t.id));
    (source.tags || []).forEach(t => { if (!tids.has(t.id) && !(target.deletedTags || []).includes(t.id)) target.tags.push(t); });
    return target;
  }

  const Engine = { mergeServerConfig, newState, applyOp, tick, matchFilter, evalRule, render, uid, norm, validate, sendBroadcast, startAutomation, UNIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine; else root.Engine = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
