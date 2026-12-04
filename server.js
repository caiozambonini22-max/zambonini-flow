/* Zambonini Flow — servidor (Node 18+, sem dependências)
   node server.js   → abre http://localhost:3000
   Variáveis opcionais: PORT=3000  PANEL_USER=caio  PANEL_PASSWORD=suasenha  WEBHOOK_TOKEN=algo */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Engine = require('./engine.js');

const PORT = process.env.PORT || 3000;
const DIR = __dirname;
const DATA = process.env.DATA_FILE || path.join(DIR, 'data.json');
const USER = process.env.PANEL_USER || 'caio';
let PASS = process.env.PANEL_PASSWORD || '';
try { if (!PASS) PASS = fs.readFileSync(path.join(DIR, 'senha.txt'), 'utf8').trim(); } catch (e) { }
const STORIES_CONFIG = process.env.STORIES_CONFIG || 'C:\\StoriesManager\\config.json';
/* token do Instagram: o do painel, ou o mesmo do postador de stories (lido na hora, então trocar lá vale aqui) */
function igCreds() {
  const st = S.config.settings;
  if (st.igToken) return { token: st.igToken, userId: st.igUserId, source: 'painel' };
  try { const c = JSON.parse(fs.readFileSync(st.igTokenFile || STORIES_CONFIG, 'utf8')); if (c.access_token) return { token: c.access_token, userId: c.ig_user_id || st.igUserId, source: 'postador de stories' }; } catch (e) { }
  return { token: '', userId: st.igUserId, source: 'nenhum' };
}
const WTOKEN = process.env.WEBHOOK_TOKEN || '';

let S;
try { S = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch (e) { S = Engine.newState(); }
const def = Engine.newState();
for (const k of Object.keys(def.config)) if (S.config[k] == null) S.config[k] = def.config[k];
for (const k of Object.keys(def.config.settings)) if (S.config.settings[k] == null) S.config.settings[k] = def.config.settings[k];
for (const k of Object.keys(def.runtime)) if (S.runtime[k] == null) S.runtime[k] = def.runtime[k];

let saveT = null;
function save() { clearTimeout(saveT); saveT = setTimeout(() => { fs.writeFileSync(DATA + '.tmp', JSON.stringify(S)); fs.renameSync(DATA + '.tmp', DATA); }, 500); }

/* fila: uma operação por vez no estado */
let queue = Promise.resolve();
const run = fn => (queue = queue.then(fn, fn).catch(e => { console.error(e); }));

/* ---------- Evolution API ---------- */
const sentIds = new Set();
async function evo(pathname, body, method = 'POST') {
  const st = S.config.settings;
  if (!st.evoUrl || !st.evoKey || !st.evoInstance) throw new Error('Evolution API não configurada');
  const url = st.evoUrl.replace(/\/$/, '') + pathname.replace('{i}', encodeURIComponent(st.evoInstance));
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', apikey: st.evoKey }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = t; }
  if (!r.ok) throw new Error('Evolution ' + r.status + ': ' + (typeof j === 'string' ? j : JSON.stringify(j)).slice(0, 200));
  return j;
}
/* ---------- Instagram (API oficial da Meta) ---------- */
const igMids = new Set();
let IGCACHE = { at: 0, data: null };
async function ig(pathname, body, method = 'POST') {
  const st = S.config.settings; const cr = igCreds();
  if (!cr.token) throw new Error('Instagram sem token (nem no painel, nem no postador de stories)');
  const v = st.igApiVersion || 'v25.0';
  const url = `${process.env.IG_BASE || 'https://graph.instagram.com'}/${v}${pathname}${pathname.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(cr.token)}`;
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error('Instagram: ' + (j.error ? j.error.message : r.status));
  return j;
}
function igBtn(b) {
  if (b.type === 'url') return { type: 'web_url', url: b.url || 'https://', title: String(b.title).slice(0, 20) };
  if (b.type === 'call') return { type: 'web_url', url: 'https://wa.me/' + String(b.phone || '').replace(/\D/g, ''), title: String(b.title).slice(0, 20) };
  return { type: 'postback', title: String(b.title).slice(0, 20), payload: 'zf:b:' + b.id };
}
async function igSend(c, m) {
  if (c.igWait) throw new Error('aguardando o cliente responder (regra do Instagram)');
  const recipient = c.igComment ? { comment_id: c.igComment } : { id: c.extId };
  const all = m.buttons || [];
  const flowBtns = all.filter(b => !b.type || b.type === 'flow').slice(0, 13);
  let message;
  if (m.cards && m.cards.length) {
    message = { attachment: { type: 'template', payload: { template_type: 'generic', elements: m.cards.slice(0, 10).map(cd => {
      const el = { title: String(cd.title || ' ').slice(0, 80) };
      if (cd.subtitle) el.subtitle = String(cd.subtitle).slice(0, 80);
      if (cd.image) el.image_url = cd.image;
      if (cd.url) el.default_action = { type: 'web_url', url: cd.url };
      if (cd.buttons && cd.buttons.length) el.buttons = cd.buttons.slice(0, 3).map(igBtn);
      return el;
    }) } } };
  } else if (m.media) {
    const type = { image: 'image', video: 'video', audio: 'audio', file: 'file' }[m.mediaType] || 'image';
    message = { attachment: { type, payload: { url: m.media } } };
  } else if (all.some(b => b.type === 'url' || b.type === 'call') && all.length <= 3 && m.plain) {
    // botões de verdade (igual ManyChat): texto + até 3 botões
    message = { attachment: { type: 'template', payload: { template_type: 'button', text: String(m.plain).slice(0, 640), buttons: all.map(igBtn) } } };
  } else {
    message = { text: String(m.text || '').slice(0, 990) };
    if (flowBtns.length) message.quick_replies = flowBtns.map(b => ({ content_type: 'text', title: String(b.title).slice(0, 20), payload: b.id ? 'zf:b:' + b.id : String(b.title).slice(0, 900) }));
  }
  const j = await ig('/me/messages', { recipient, message });
  if (j.message_id) { igMids.add(j.message_id); if (igMids.size > 5000) igMids.delete(igMids.values().next().value); }
  if (c.igComment) { c.igComment = null; c.igWait = true; } // resposta privada: só 1 mensagem até o cliente responder
  if (m.media && m.text && !m.cards) await igSend(c, { text: m.text });
}

const remember = j => { const id = j && j.key && j.key.id; if (id) { sentIds.add(id); if (sentIds.size > 5000) sentIds.delete(sentIds.values().next().value); } };

const Adapter = {
  bgBroadcast: true,
  onBroadcastDone: () => save(),
  sleep: ms => new Promise(r => setTimeout(r, ms)),
  async igPublicReply(commentId, text) { await ig(`/${commentId}/replies`, { message: text }); },
  async typing(c, ms) {
    if (c.channel === 'instagram') { if (!c.igWait && !c.igComment) await ig('/me/messages', { recipient: { id: c.extId }, sender_action: 'typing_on' }); return; }
    const number = c.jid || c.phone; if (!number) return;
    await evo('/chat/sendPresence/{i}', { number, presence: 'composing', delay: Math.min(ms, 20000) });
  },
  async igFollows(c) { const j = await ig(`/${c.extId}?fields=is_user_follow_business`, null, 'GET'); return !!j.is_user_follow_business; },
  async deliver(c, m) {
    if (c.channel === 'instagram') return igSend(c, m);
    const number = c.jid || c.phone;
    if (!number) throw new Error('contato sem número');
    if (m.cards && m.cards.length) {
      const nums = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
      for (const cd of m.cards) {
        const cap = [cd.title && '*' + cd.title + '*', cd.subtitle, cd.url && '🔗 ' + cd.url].concat((cd.buttons || []).map(b => b.type === 'url' ? `🔗 ${b.title}: ${b.url}` : b.type === 'call' ? `📞 ${b.title}: ${b.phone}` : `${nums[b.n - 1] || b.n + '.'} ${b.title}`)).filter(Boolean).join('\n');
        if (cd.image) remember(await evo('/message/sendMedia/{i}', { number, mediatype: 'image', media: cd.image, caption: cap }));
        else remember(await evo('/message/sendText/{i}', { number, text: cap, delay: 600 }));
      }
      return;
    }
    if (m.media) {
      const mt = m.mediaType === 'file' ? 'document' : m.mediaType;
      if (mt === 'audio') remember(await evo('/message/sendWhatsAppAudio/{i}', { number, audio: m.media }));
      else remember(await evo('/message/sendMedia/{i}', { number, mediatype: mt, media: m.media, caption: m.text || '', fileName: m.fileName || undefined }));
    } else if (m.text) {
      remember(await evo('/message/sendText/{i}', { number, text: m.text, delay: 800 }));
    }
  },
  async ai(state, { system, prompt, history }) {
    const st = state.config.settings;
    if (!st.anthropicKey) throw new Error('sem chave da IA');
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': st.anthropicKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: st.aiModel || 'claude-sonnet-5-5', max_tokens: 700, system: system || 'Você é atendente da loja. Responda curto, em português do Brasil.', messages: [{ role: 'user', content: (history ? 'Conversa até agora:\n' + history + '\n\n' : '') + 'Tarefa: ' + prompt }] })
    });
    const j = await r.json(); if (!r.ok) throw new Error(j.error ? j.error.message : r.status);
    return (j.content || []).map(x => x.text || '').join('').trim();
  },
  async http({ method, url, body, headers }) {
    const r = await fetch(url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: method === 'GET' ? undefined : body });
    const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
  },
  async notify(state, c, text) {
    const st = state.config.settings;
    if (st.adminPhone) try { remember(await evo('/message/sendText/{i}', { number: st.adminPhone, text: '🔔 ' + text + '\n' + (c.name || '') + ' · ' + (c.phone || '') })); } catch (e) { }
    if (st.notifyWebhook) try { await fetch(st.notifyWebhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, contact: { id: c.id, name: c.name, phone: c.phone } }) }); } catch (e) { }
  }
};

/* ---------- webhook da Evolution ---------- */
function parseUpsert(d) {
  const key = d.key || {}; const m = d.message || {};
  let jid = key.remoteJid || '';
  if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter')) return null;
  let phone = jid.split('@')[0];
  if (jid.endsWith('@lid')) { const alt = key.senderPn || key.remoteJidAlt || d.senderPn || ''; if (alt) phone = String(alt).split('@')[0]; }
  const inner = m.ephemeralMessage ? m.ephemeralMessage.message : m.viewOnceMessageV2 ? m.viewOnceMessageV2.message : m;
  let text = inner.conversation || (inner.extendedTextMessage && inner.extendedTextMessage.text) || (inner.buttonsResponseMessage && inner.buttonsResponseMessage.selectedDisplayText) || (inner.listResponseMessage && inner.listResponseMessage.title) || (inner.templateButtonReplyMessage && inner.templateButtonReplyMessage.selectedDisplayText) || '';
  let mediaType = null;
  for (const [k, t] of [['imageMessage', 'image'], ['videoMessage', 'video'], ['audioMessage', 'audio'], ['documentMessage', 'file'], ['stickerMessage', 'image']]) if (inner[k]) { mediaType = t; text = text || inner[k].caption || ''; }
  if (!text && !mediaType && !inner.reactionMessage) return null;
  if (inner.reactionMessage) return null;
  return { jid, phone, name: d.pushName || '', text: text || (mediaType ? '[' + mediaType + ']' : ''), mediaType, fromMe: !!key.fromMe, id: key.id };
}
async function onEvolution(body) {
  const ev = String(body.event || '').toLowerCase().replace(/_/g, '.');
  if (ev && ev !== 'messages.upsert') return;
  const list = Array.isArray(body.data) ? body.data : body.data && body.data.messages ? body.data.messages : [body.data];
  for (const d of list) {
    if (!d) continue;
    const p = parseUpsert(d); if (!p) continue;
    await run(async () => {
      if (p.fromMe) {
        if (sentIds.has(p.id)) return; // enviada pelo próprio bot
        // você respondeu pelo celular: registra e pausa o bot para esse contato
        const c = Object.values(S.runtime.contacts).find(x => x.jid === p.jid || x.phone === p.phone);
        if (c) { c.messages.push({ id: Engine.uid('m'), at: Date.now(), dir: 'out', text: p.text, by: 'celular' }); c.conv = c.conv || {}; c.conv.lastAt = Date.now(); c.conv.lastText = p.text; c.pausedUntil = Date.now() + (S.config.settings.pauseMinutes || 30) * 60e3; c.pending = null; save(); }
        return;
      }
      const r = await Engine.applyOp(S, { type: 'incoming', phone: p.phone, name: p.name, text: p.text, mediaType: p.mediaType, channel: 'whatsapp' }, Adapter);
      const c = S.runtime.contacts[r.contactId]; if (c && !c.jid) c.jid = p.jid;
      save();
    });
  }
}

async function igProfile(id) { try { return await ig(`/${id}?fields=name,username`, null, 'GET'); } catch (e) { return {}; } }
async function onInstagram(body) {
  if (body.object !== 'instagram') return;
  const st = S.config.settings;
  for (const entry of body.entry || []) {
    const ownId = String(entry.id || igCreds().userId || '');
    for (const ev of entry.messaging || []) {
      const msg = ev.message || {}; const sid = ev.sender && ev.sender.id; const rid = ev.recipient && ev.recipient.id;
      if (msg.is_echo || sid === ownId) {
        if (igMids.has(msg.mid)) continue; // enviada pelo bot
        // você respondeu pelo app do Instagram: pausa o bot pra esse contato
        await run(() => { const c = Object.values(S.runtime.contacts).find(x => x.channel === 'instagram' && x.extId === rid); if (c && msg.text) { c.messages.push({ id: Engine.uid('m'), at: Date.now(), dir: 'out', text: msg.text, by: 'app Instagram' }); c.conv = c.conv || {}; c.conv.lastAt = Date.now(); c.conv.lastText = msg.text; c.pausedUntil = Date.now() + (st.pauseMinutes || 30) * 60e3; c.pending = null; save(); } });
        continue;
      }
      if (msg.is_deleted || ev.read || ev.reaction) continue;
      const payload = (msg.quick_reply && msg.quick_reply.payload) || (ev.postback && ev.postback.payload) || '';
      let text = msg.text || (ev.postback && ev.postback.title) || '';
      if (!text && payload && !/^zf:/.test(payload)) text = payload;
      if (!text && payload) { const ib = (S.config.iceBreakers || []).find(x => 'zf:ib:' + x.id === payload); text = ib ? ib.question : payload; }
      const referral = ev.referral || msg.referral || (ev.postback && ev.postback.referral) || null;
      const storyReply = !!(msg.reply_to && msg.reply_to.story);
      const storyMention = (msg.attachments || []).some(x => x.type === 'story_mention');
      if (!text && referral) text = '[veio por ' + (referral.ad_id ? 'anúncio' : 'link') + ']';
      let mediaType = null, media = null;
      const at = (msg.attachments || [])[0];
      if (at) { mediaType = { image: 'image', video: 'video', audio: 'audio', file: 'file', ig_reel: 'video', share: 'image', story_mention: 'image' }[at.type] || null; media = at.payload && at.payload.url; if (!text) text = at.type === 'story_mention' ? '[mencionou você no story]' : '[' + at.type + ']'; }
      if (msg.reply_to && msg.reply_to.story && !text) text = '[respondeu seu story]';
      if (!text && !media) continue;
      const known = Object.values(S.runtime.contacts).find(x => x.channel === 'instagram' && x.extId === sid);
      const prof = known ? {} : await igProfile(sid);
      await run(async () => { await Engine.applyOp(S, { type: 'incoming', channel: 'instagram', extId: sid, name: prof.name || (prof.username ? '@' + prof.username : ''), username: prof.username, text, media, mediaType, payload, storyReply, storyMention, adId: referral && referral.ad_id, ref: referral && referral.ref }, Adapter); save(); });
    }
    for (const ch of entry.changes || []) {
      if (ch.field !== 'comments' && ch.field !== 'live_comments') continue;
      const v = ch.value || {}; const from = v.from || {};
      if (!v.id || !from.id || String(from.id) === ownId) continue;
      await run(async () => { await Engine.applyOp(S, { type: 'ig_comment', channel: 'instagram', extId: String(from.id), username: from.username, name: from.username ? '@' + from.username : '', text: v.text || '', commentId: v.id, mediaId: v.media && v.media.id }, Adapter); save(); });
    }
  }
}

/* ---------- http ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const PUBLIC = new Set(['index.html', 'engine.js', 'app.js', 'builder.js']);
function readBody(req) { return new Promise((res, rej) => { let b = ''; req.on('data', c => { b += c; if (b.length > 20e6) req.destroy(); }); req.on('end', () => res(b)); req.on('error', rej); }); }
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
function authed(req) {
  if (!PASS) return true;
  const k = req.headers['x-zf-key'];
  if (k && k.length === PASS.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(PASS))) return true;
  const h = req.headers.authorization || ''; if (!h.startsWith('Basic ')) return false;
  const [u, p] = Buffer.from(h.slice(6), 'base64').toString().split(':');
  return u === USER && p === PASS;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/webhook/evolution' || p.startsWith('/webhook/evolution/')) {
      if (WTOKEN && url.searchParams.get('token') !== WTOKEN) return json(res, 403, { ok: false });
      const body = JSON.parse((await readBody(req)) || '{}');
      json(res, 200, { ok: true });
      onEvolution(body).catch(e => console.error('webhook', e));
      return;
    }
    if (p === '/privacidade' || p === '/termos') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Política de Privacidade — Zambonini Imports</title></head><body style="font:16px/1.6 system-ui;max-width:720px;margin:40px auto;padding:0 16px"><h1>Política de Privacidade e Termos — Zambonini Imports</h1><p>Este sistema é usado exclusivamente pela Zambonini Imports (Ribeirão Preto/SP) para responder mensagens e comentários recebidos nas suas próprias contas de Instagram e WhatsApp.</p><h2>Dados coletados</h2><p>Nome, nome de usuário, identificador da conta e o conteúdo das mensagens/comentários enviados à loja, além de dados que o próprio cliente informar na conversa (ex.: e-mail, cidade).</p><h2>Uso</h2><p>Os dados são usados apenas para atendimento, envio de informações solicitadas e acompanhamento de pedidos. Não vendemos nem compartilhamos dados com terceiros.</p><h2>Exclusão de dados</h2><p>Para pedir a exclusão dos seus dados, envie "EXCLUIR MEUS DADOS" no direct ou WhatsApp da loja, ou escreva para caiohzambonini@gmail.com. A exclusão é feita em até 7 dias.</p><p>Atualizado em ${new Date().toLocaleDateString('pt-BR')}.</p></body></html>`);
    }
    if (p === '/webhook/instagram') {
      if (req.method === 'GET') {
        const ok = url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === (S.config.settings.igVerifyToken || '');
        res.writeHead(ok ? 200 : 403, { 'Content-Type': 'text/plain' }); return res.end(ok ? url.searchParams.get('hub.challenge') : 'token inválido');
      }
      const raw = await readBody(req);
      const secret = S.config.settings.igAppSecret;
      if (secret) {
        const sig = String(req.headers['x-hub-signature-256'] || '');
        const exp = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
        if (sig.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(exp))) return json(res, 403, { ok: false });
      }
      json(res, 200, { ok: true });
      onInstagram(JSON.parse(raw || '{}')).catch(e => console.error('instagram', e));
      return;
    }
    { const f0 = p === '/' ? 'index.html' : p.slice(1); if (PUBLIC.has(f0)) { res.writeHead(200, { 'Content-Type': MIME[path.extname(f0)] || 'text/plain', 'Cache-Control': 'no-cache' }); return fs.createReadStream(path.join(DIR, f0)).pipe(res); } }
    if (!authed(req)) return json(res, 401, { error: 'login' });
    if (p === '/api/state' && req.method === 'GET') return json(res, 200, S);
    if (p === '/api/state' && req.method === 'PUT') { const d = JSON.parse(await readBody(req)); await run(() => { S = d; save(); }); return json(res, 200, { ok: true }); }
    if (p === '/api/config' && req.method === 'PUT') {
      const cfg = JSON.parse(await readBody(req));
      await run(() => { Engine.mergeServerConfig(cfg, S.config); S.config = cfg; save(); });
      return json(res, 200, { ok: true });
    }
    if (p === '/api/op' && req.method === 'POST') {
      const o = JSON.parse(await readBody(req)); let result;
      // transmissões rodam em segundo plano (podem demorar)
      if (o.type === 'broadcast') { const b = S.config.broadcasts.find(x => x.id === o.id); if (b) { b.status = 'sending'; Engine.applyOp(S, o, Adapter).then(save).catch(e => console.error(e)); } return json(res, 200, { state: S, result: {} }); }
      await run(async () => { result = await Engine.applyOp(S, o, Adapter); save(); });
      return json(res, 200, { state: S, result });
    }
    if (p === '/api/ig/test') {
      try {
        const j = await ig('/me?fields=user_id,username,name', null, 'GET');
        if (j.user_id && !S.config.settings.igUserId) { S.config.settings.igUserId = String(j.user_id); save(); }
        let dm = 'ok', cm = 'ok';
        try { await ig('/me/conversations?platform=instagram&limit=1', null, 'GET'); } catch (e) { dm = 'SEM permissão de mensagens — gere um token novo'; }
        try { await ig('/me/media?limit=1&fields=id,comments_count', null, 'GET'); } catch (e) { cm = 'erro: ' + e.message; }
        return json(res, 200, { ok: true, state: `@${j.username} · token do ${igCreds().source} · direct: ${dm} · posts: ${cm}` });
      } catch (e) { return json(res, 200, { ok: false, error: e.message + ' (token do ' + igCreds().source + ')' }); }
    }
    if (p === '/api/ig/insights') {
      const force = url.searchParams.get('force') === '1';
      if (!force && IGCACHE.data && Date.now() - IGCACHE.at < 10 * 60e3) return json(res, 200, IGCACHE.data);
      const days = Math.min(90, parseInt(url.searchParams.get('days') || '30', 10) || 30);
      const until = Math.floor(Date.now() / 1000), since = until - days * 86400;
      const out = { at: Date.now(), days, errors: [] };
      const tryIg = async (k, fn) => { try { out[k] = await fn(); } catch (e) { out.errors.push(k + ': ' + e.message); } };
      await tryIg('profile', () => ig('/me?fields=user_id,username,name,profile_picture_url,followers_count,follows_count,media_count', null, 'GET'));
      await tryIg('totals', async () => {
        const j = await ig(`/me/insights?metric=reach,views,profile_views,accounts_engaged,total_interactions,website_clicks,follows_and_unfollows&period=day&metric_type=total_value&since=${since}&until=${until}`, null, 'GET');
        const o = {}; (j.data || []).forEach(m => { o[m.name] = m.total_value ? m.total_value.value : null; if (m.name === 'follows_and_unfollows' && m.total_value && m.total_value.breakdowns) { const r = (m.total_value.breakdowns[0] || {}).results || []; r.forEach(x => { o[(x.dimension_values || [])[0] === 'FOLLOWER' ? 'follows' : 'unfollows'] = x.value; }); } }); return o;
      });
      await tryIg('reachDaily', async () => {
        const s30 = until - Math.min(days, 30) * 86400;
        const j = await ig(`/me/insights?metric=reach&period=day&since=${s30}&until=${until}`, null, 'GET');
        return ((j.data || [])[0] || {}).values || [];
      });
      await tryIg('followersDaily', async () => {
        const s30 = until - Math.min(days, 30) * 86400;
        const j = await ig(`/me/insights?metric=follower_count&period=day&since=${s30}&until=${until}`, null, 'GET');
        return ((j.data || [])[0] || {}).values || [];
      });
      await tryIg('media', async () => {
        const j = await ig('/me/media?fields=id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count&limit=12', null, 'GET');
        const list = j.data || [];
        await Promise.all(list.map(async m => {
          try {
            const mt = m.media_type === 'VIDEO' || m.media_product_type === 'REELS' ? 'reach,views,saved,shares,total_interactions' : 'reach,views,saved,shares,total_interactions';
            const r = await ig(`/${m.id}/insights?metric=${mt}`, null, 'GET');
            m.insights = {}; (r.data || []).forEach(x => { m.insights[x.name] = (x.values && x.values[0] && x.values[0].value) ?? (x.total_value && x.total_value.value); });
          } catch (e) { m.insights = null; }
        }));
        return list;
      });
      const cs = Object.values(S.runtime.contacts).filter(c => c.channel === 'instagram');
      const day0 = new Date(); day0.setHours(0, 0, 0, 0);
      out.flow = {
        contatos: cs.length,
        novosHoje: cs.filter(c => c.createdAt >= day0.getTime()).length,
        dmsHoje: cs.reduce((n, c) => n + (c.messages || []).filter(m => m.dir === 'in' && m.kind !== 'comment' && m.at >= day0.getTime()).length, 0),
        comentariosHoje: cs.reduce((n, c) => n + (c.messages || []).filter(m => m.kind === 'comment' && m.at >= day0.getTime()).length, 0),
        respondidosBot: cs.reduce((n, c) => n + (c.messages || []).filter(m => m.dir === 'out' && m.by === 'bot' && m.at >= day0.getTime()).length, 0),
        automacoesIg: S.config.automations.filter(a => a.status === 'live' && (a.triggers || []).some(t => t.type === 'ig_comment')).length
      };
      IGCACHE = { at: Date.now(), data: out };
      return json(res, 200, out);
    }
    if (p === '/api/info') return json(res, 200, { publicUrl: PUBLIC_URL, igSource: igCreds().source });
    if (p === '/api/ig/subscribe') { try { try { await ig('/me/subscribed_apps?subscribed_fields=messages,messaging_postbacks,messaging_referral,comments,live_comments', null, 'POST'); } catch (e1) { await ig('/me/subscribed_apps?subscribed_fields=messages,messaging_postbacks,comments', null, 'POST'); } return json(res, 200, { ok: true }); } catch (e) { return json(res, 200, { ok: false, error: e.message }); } }
    if (p === '/api/ig/icebreakers') {
      const list = (S.config.iceBreakers || []).filter(x => x.question && x.autId).slice(0, 4);
      try {
        if (!list.length) await ig('/me/messenger_profile?platform=instagram&fields=' + encodeURIComponent('["ice_breakers"]'), null, 'DELETE');
        else await ig('/me/messenger_profile', { platform: 'instagram', ice_breakers: [{ locale: 'default', call_to_actions: list.map(x => ({ question: String(x.question).slice(0, 80), payload: 'zf:ib:' + x.id })) }] });
        return json(res, 200, { ok: true, n: list.length });
      } catch (e) { return json(res, 200, { ok: false, error: e.message }); }
    }
    if (p === '/api/evo/test') { try { const j = await evo('/instance/connectionState/{i}', null, 'GET'); return json(res, 200, { ok: true, state: (j.instance && j.instance.state) || JSON.stringify(j) }); } catch (e) { return json(res, 200, { ok: false, error: e.message }); } }
    if (p === '/api/evo/webhook') {
      const { url: hook } = JSON.parse(await readBody(req) || '{}');
      const full = hook + (WTOKEN ? '?token=' + WTOKEN : '');
      try { await evo('/webhook/set/{i}', { webhook: { enabled: true, url: full, byEvents: false, base64: false, events: ['MESSAGES_UPSERT'] } }); return json(res, 200, { ok: true }); }
      catch (e) { try { await evo('/webhook/set/{i}', { enabled: true, url: full, webhook_by_events: false, events: ['MESSAGES_UPSERT'] }); return json(res, 200, { ok: true }); } catch (e2) { return json(res, 200, { ok: false, error: e2.message }); } }
    }
    let f = p === '/' ? 'index.html' : p.slice(1);
    if (PUBLIC.has(f)) { res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'text/plain', 'Cache-Control': 'no-cache' }); return fs.createReadStream(path.join(DIR, f)).pipe(res); }
    res.writeHead(404); res.end('404');
  } catch (e) { console.error(e); json(res, 500, { error: e.message }); }
}).listen(PORT, () => console.log(`\n  Zambonini Flow rodando em http://localhost:${PORT}\n  Webhook da Evolution: http://SEU-ENDERECO:${PORT}/webhook/evolution${WTOKEN ? '?token=' + WTOKEN : ''}\n  Webhook do Instagram: https://SEU-ENDERECO/webhook/instagram\n`));

/* túnel https gratuito (Cloudflare) se o cloudflared.exe estiver na pasta */
let PUBLIC_URL = process.env.PUBLIC_URL || '';
const cfBin = ['cloudflared.exe', 'cloudflared'].map(f => path.join(DIR, f)).find(f => fs.existsSync(f));
if (cfBin && !PUBLIC_URL && process.env.NO_TUNNEL !== '1') {
  const cf = require('child_process').spawn(cfBin, ['tunnel', '--no-autoupdate', '--url', 'http://localhost:' + PORT]);
  const grab = d => { const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/); if (m && m[0] !== PUBLIC_URL) { PUBLIC_URL = m[0]; console.log('\n  🌐 ENDEREÇO PÚBLICO: ' + PUBLIC_URL + '\n  Webhook Instagram: ' + PUBLIC_URL + '/webhook/instagram\n  Webhook Evolution: ' + PUBLIC_URL + '/webhook/evolution\n  Privacidade: ' + PUBLIC_URL + '/privacidade\n'); try { fs.writeFileSync(path.join(DIR, 'ENDERECO-PUBLICO.txt'), PUBLIC_URL); } catch (e) { } } };
  cf.stdout.on('data', grab); cf.stderr.on('data', grab);
  process.on('exit', () => cf.kill());
}

/* delays, sequências e transmissões agendadas */
setInterval(() => run(async () => { if (await Engine.tick(S, Adapter)) save(); }), 5000);
process.on('SIGINT', () => { clearTimeout(saveT); fs.writeFileSync(DATA, JSON.stringify(S)); process.exit(0); });
