import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { randomInt } from 'node:crypto';
import { renderEmail } from './email-template.js';
import {
  StoreError, addParticipant, createGroup, drawGroup, getGroupAsAdmin, getGroupByInvite, newFieldId,
  listGroupsByOwner, removeParticipant, storeEnabled, updateParticipant, updateSettings, verifyLogin,
} from './store.js';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = join(import.meta.dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};
// Arquivos de texto onde %SITE_URL% vira o endereço público (tags de compartilhamento, sitemap, robots).
const TEMPLATED = new Set(['.html', '.txt', '.xml', '.webmanifest']);
const siteUrl = (req) => (process.env.SITE_URL ||
  `${String(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers.host}`).replace(/\/$/, '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const { BREVO_API_KEY, MAIL_FROM_EMAIL, MAIL_FROM_NAME = 'Amigo Oculto' } = process.env;

// Configuração web do Firebase (apiKey, authDomain, projectId...). É pública: só identifica o projeto.
// Aceita JSON ou o objeto copiado do console do Firebase ({ apiKey: "...", authDomain: "...", }).
const FIREBASE_WEB_CONFIG = (() => {
  const raw = process.env.FIREBASE_WEB_CONFIG?.trim().replace(/^const\s+\w+\s*=\s*/, '').replace(/;$/, '');
  if (!raw) return null;
  try {
    const json = raw.replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":').replace(/'/g, '"').replace(/,\s*}/g, '}');
    const config = JSON.parse(json);
    if (!config.apiKey || !config.authDomain) throw new Error('incompleta');
    return config;
  } catch {
    console.warn('Aviso: FIREBASE_WEB_CONFIG inválida (precisa ter apiKey e authDomain).');
    return null;
  }
})();
if (!FIREBASE_WEB_CONFIG) console.warn('Aviso: defina FIREBASE_WEB_CONFIG no .env para o login funcionar.');
if (!BREVO_API_KEY || !MAIL_FROM_EMAIL) console.warn('Aviso: defina BREVO_API_KEY e MAIL_FROM_EMAIL no .env; o envio de e-mails vai falhar.');

// Limites simples em memória para o servidor não virar um disparador de spam.
const WINDOW_MS = 60 * 60 * 1000;
const hits = new Map();
function allow(key, max) {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  return true;
}

// No Render o servidor fica atrás de um proxy: o IP real vem no X-Forwarded-For.
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;

const text = (value, max) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '').slice(0, max + 1);

function readPerson(body) {
  const name = text(body?.name, 60);
  const email = text(body?.email, 254);
  if (!name || name.length > 60) throw new StoreError(400, 'Informe um nome de até 60 caracteres.');
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new StoreError(400, 'Informe um e-mail válido.');
  return { name, email };
}

const MAX_FIELDS = 8;

// Nome do grupo, regras do presente e campos que cada participante preenche.
function readSettings(body, previousFields = []) {
  const name = text(body?.name, 50);
  if (!name || name.length > 50) throw new StoreError(400, 'Dê um nome de até 50 caracteres ao grupo.');
  const gift = {
    theme: text(body?.gift?.theme, 200).slice(0, 200),
    budget: text(body?.gift?.budget, 40).slice(0, 40),
    date: /^\d{4}-\d{2}-\d{2}$/.test(body?.gift?.date || '') ? body.gift.date : '',
  };
  const list = Array.isArray(body?.fields) ? body.fields : [];
  if (list.length > MAX_FIELDS) throw new StoreError(400, `Use no máximo ${MAX_FIELDS} campos.`);
  const known = new Set(previousFields.map((f) => f.id));
  const fields = list.map((f) => ({
    // Mantém o id de campos já existentes para não perder respostas.
    id: known.has(f?.id) ? f.id : newFieldId(),
    label: text(f?.label, 60).slice(0, 60),
    type: f?.type === 'long' ? 'long' : 'short',
    required: Boolean(f?.required),
  })).filter((f) => f.label);
  return { name, gift, fields };
}

function readAnswers(fields, raw) {
  const answers = {};
  for (const field of fields) {
    // Texto longo mantém as quebras de linha (ex.: uma lista de livros).
    const rawValue = typeof raw?.[field.id] === 'string' ? raw[field.id] : '';
    const value = field.type === 'long'
      ? rawValue.split(/\r?\n/).map((line) => line.trim().replace(/\s+/g, ' ')).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000)
      : text(rawValue, 300).slice(0, 300);
    if (field.required && !value) throw new StoreError(400, `Preencha o campo "${field.label}".`);
    if (value) answers[field.id] = value;
  }
  return answers;
}

function draw(participants) {
  const shuffled = [...participants];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  // Ciclo único: ninguém tira a si mesmo.
  return shuffled.map((giver, index) => ({ giver, recipient: shuffled[(index + 1) % shuffled.length] }));
}

class SendError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Envia pela API transacional da Brevo: https://developers.brevo.com/reference/send-transac-email
async function sendResult({ giver, recipient }, group) {
  const answers = (group.fields || [])
    .map((field) => ({ label: field.label, value: recipient.answers?.[field.id] }))
    .filter(({ value }) => value);
  const { subject, html, text } = renderEmail({
    giverName: giver.name, recipientName: recipient.name, groupName: group.name, gift: group.gift || {}, answers,
  });
  const payload = {
    sender: { name: MAIL_FROM_NAME, email: MAIL_FROM_EMAIL },
    // A Brevo troca remetentes Gmail/Hotmail por um endereço brevosend.com; isso garante que respostas voltem para o e-mail real.
    replyTo: { name: MAIL_FROM_NAME, email: MAIL_FROM_EMAIL },
    to: [{ name: giver.name, email: giver.email }],
    subject,
    htmlContent: html,
    textContent: text,
  };
  for (let attempt = 1; ; attempt += 1) {
    let error;
    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) return;
      error = new SendError(response.status, await response.text());
    } catch (cause) {
      error = new SendError(0, cause.message);
    }
    // Erros 4xx (chave inválida, remetente não verificado, e-mail recusado) não melhoram com nova tentativa.
    const retryable = error.status === 0 || error.status === 429 || error.status >= 500;
    if (!retryable || attempt >= 3) throw error;
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
  }
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 20_000) throw new Error('too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw.trim() ? JSON.parse(raw) : {};
}

const emailConfigured = () => Boolean(BREVO_API_KEY && MAIL_FROM_EMAIL);

// O que quem organiza vê: nomes, e-mails e status — nunca os pares.
const adminView = (group) => ({
  id: group.id,
  name: group.name,
  status: group.status,
  inviteCode: group.inviteCode,
  gift: group.gift || {},
  fields: group.fields || [],
  participants: group.participants.map(({ id, name, email, status, answers }) => ({ id, name, email, status, answers: answers || {} })),
});
// O que quem tem o convite vê: só o nome do grupo e os primeiros nomes de quem já entrou.
const inviteView = (group) => ({
  name: group.name,
  status: group.status,
  gift: group.gift || {},
  fields: (group.fields || []).map(({ id, label, type, required }) => ({ id, label, type, required })),
  participants: group.participants.map(({ name }) => name),
});

async function sendAndRecord(group, uid, giver) {
  const recipient = group.participants.find((p) => p.id === giver.recipientId);
  let sent = false;
  try {
    await sendResult({ giver, recipient }, group);
    sent = true;
  } catch (error) {
    console.error(`Falha ao enviar para ${giver.email} (HTTP ${error.status}):`, error.message);
    if (error.status === 401 || error.status === 403) throw new StoreError(502, 'A Brevo recusou a chave de API. Nenhum e-mail foi enviado.');
  }
  return updateParticipant(group.id, uid, giver.id, { email: giver.email, status: sent ? 'sent' : 'failed', sentAt: sent ? new Date() : null });
}

// Rotas de quem organiza exigem login (req.uid vem do token do Firebase Authentication).
const requireLogin = (req) => {
  if (!req.uid) throw new StoreError(401, 'Entre na sua conta para continuar.');
  return req.uid;
};

async function loadOwned(req, id) {
  const group = await getGroupAsAdmin(id, requireLogin(req));
  if (!group) throw new StoreError(404, 'Grupo não encontrado nesta conta.');
  return group;
}

// POST /api/grupos { name, gift, fields }
async function handleCreate(req, body) {
  const uid = requireLogin(req);
  if (!allow(`create:${uid}`, 10)) throw new StoreError(429, 'Muitos grupos criados em pouco tempo. Tente mais tarde.');
  return [201, await createGroup(readSettings(body), uid)];
}

// GET /api/meus-grupos
async function handleMyGroups(req) {
  const groups = await listGroupsByOwner(requireLogin(req));
  return [200, groups.map((g) => ({
    id: g.id, name: g.name, status: g.status, gift: g.gift || {},
    participants: g.participants.length, createdAt: g.createdAt?.toDate?.().toISOString() ?? null,
  }))];
}

// PUT /api/grupos/:id { name, gift, fields }
async function handleSettings(req, id, body) {
  const current = await loadOwned(req, id);
  return [200, adminView(await updateSettings(id, req.uid, readSettings(body, current.fields)))];
}

// GET /api/grupos/:id
async function handleAdminGet(req, id) {
  return [200, adminView(await loadOwned(req, id))];
}

// POST /api/grupos/:id/participantes { name, email, answers }  (dono logado ou x-invite-code)
async function handleJoin(req, id, body) {
  if (!allow(`join:${clientIp(req)}`, 30)) throw new StoreError(429, 'Muitas tentativas. Tente mais tarde.');
  const inviteCode = req.headers['x-invite-code'];
  const credentials = inviteCode ? { inviteCode } : { uid: requireLogin(req) };
  const group = await addParticipant(id, credentials, readPerson(body), (fields) => readAnswers(fields, body?.answers));
  return [201, inviteCode ? inviteView(group) : adminView(group)];
}

// DELETE /api/grupos/:id/participantes/:pid
async function handleRemove(req, id, participantId) {
  return [200, adminView(await removeParticipant(id, requireLogin(req), participantId))];
}

// POST /api/grupos/:id/sortear
async function handleDraw(req, id) {
  const uid = requireLogin(req);
  if (!emailConfigured()) throw new StoreError(502, 'O serviço de e-mail não está configurado.');
  let group = await drawGroup(id, uid, draw);
  for (const giver of group.participants) group = await sendAndRecord(group, uid, giver);
  return [200, adminView(group)];
}

// POST /api/grupos/:id/reenviar { participantId, email? }
async function handleResend(req, id, body) {
  const group = await loadOwned(req, id);
  if (group.status !== 'drawn') throw new StoreError(409, 'O sorteio ainda não foi feito.');
  const giver = group.participants.find((p) => p.id === body?.participantId);
  if (!giver) throw new StoreError(404, 'Participante não encontrado.');
  const email = body.email ? readPerson({ name: giver.name, email: body.email }).email : giver.email;
  if (!allow(`resend:${id}`, 20)) throw new StoreError(429, 'Muitos reenvios neste grupo. Tente mais tarde.');
  if (!emailConfigured()) throw new StoreError(502, 'O serviço de e-mail não está configurado.');
  if (group.participants.some((p) => p.id !== giver.id && p.email.toLowerCase() === email.toLowerCase())) {
    throw new StoreError(409, 'Esse e-mail já é de outra pessoa do grupo.');
  }
  const updated = await sendAndRecord(group, req.uid, { ...giver, email });
  const view = adminView(updated);
  if (updated.participants.find((p) => p.id === giver.id).status !== 'sent') {
    throw Object.assign(new StoreError(502, 'Não foi possível enviar. Confira o e-mail e tente de novo.'), { view });
  }
  return [200, view];
}

// GET /api/config — configuração pública do Firebase para o login no navegador.
function handleConfig() {
  if (!FIREBASE_WEB_CONFIG) throw new StoreError(503, 'O login não está configurado.');
  return [200, FIREBASE_WEB_CONFIG];
}

// GET /api/convites/:id  (x-invite-code)
async function handleInviteGet(req, id) {
  const group = await getGroupByInvite(id, req.headers['x-invite-code']);
  if (!group) throw new StoreError(404, 'Convite inválido.');
  return [200, inviteView(group)];
}

// Endereços limpos: /convite/:id/:codigo, /grupo/:id e /meus-grupos.
const PAGES = [
  [/^\/convite\/[\w-]+\/[\w-]+\/?$/, 'entrar.html'],
  [/^\/grupo\/[\w-]+\/?$/, 'grupo.html'],
  [/^\/meus-grupos\/?$/, 'meus-grupos.html'],
];

async function serveStatic(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/meus-grupos.html') {
    res.writeHead(301, { Location: '/meus-grupos' });
    return res.end();
  }
  const page = path === '/' ? 'index.html' : PAGES.find(([pattern]) => pattern.test(path))?.[1];
  const file = normalize(join(PUBLIC_DIR, page || path));
  if (!file.startsWith(PUBLIC_DIR) || !TYPES[extname(file)]) return json(res, 404, { error: 'Não encontrado.' });
  try {
    const ext = extname(file);
    let content = await readFile(file);
    if (TEMPLATED.has(ext)) content = content.toString('utf8').replaceAll('%SITE_URL%', siteUrl(req));
    res.writeHead(200, {
      'Content-Type': TYPES[ext],
      // Páginas sempre atualizadas; imagens, CSS e JS podem ficar 1 hora no cache do navegador.
      'Cache-Control': TEMPLATED.has(ext) ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(content);
  } catch {
    json(res, 404, { error: 'Não encontrado.' });
  }
}

const ROUTES = [
  ['GET', /^\/api\/config$/, () => handleConfig()],
  ['GET', /^\/api\/meus-grupos$/, (req) => handleMyGroups(req)],
  ['POST', /^\/api\/grupos$/, (req, m, body) => handleCreate(req, body)],
  ['GET', /^\/api\/grupos\/([\w-]+)$/, (req, m) => handleAdminGet(req, m[1])],
  ['PUT', /^\/api\/grupos\/([\w-]+)$/, (req, m, body) => handleSettings(req, m[1], body)],
  ['POST', /^\/api\/grupos\/([\w-]+)\/participantes$/, (req, m, body) => handleJoin(req, m[1], body)],
  ['DELETE', /^\/api\/grupos\/([\w-]+)\/participantes\/([\w-]+)$/, (req, m) => handleRemove(req, m[1], m[2])],
  ['POST', /^\/api\/grupos\/([\w-]+)\/sortear$/, (req, m) => handleDraw(req, m[1])],
  ['POST', /^\/api\/grupos\/([\w-]+)\/reenviar$/, (req, m, body) => handleResend(req, m[1], body)],
  ['GET', /^\/api\/convites\/([\w-]+)$/, (req, m) => handleInviteGet(req, m[1])],
];

async function route(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname;
  // Usado por monitores (ex.: UptimeRobot) para manter o serviço acordado; não toca no banco.
  if (path === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end('ok');
  }
  if (!path.startsWith('/api/')) {
    if (req.method === 'GET') return serveStatic(req, res);
    return json(res, 405, { error: 'Método não permitido.' });
  }
  for (const [method, pattern, handler] of ROUTES) {
    const match = path.match(pattern);
    if (!match || req.method !== method) continue;
    if (!storeEnabled) return json(res, 503, { error: 'O banco de dados não está configurado.' });
    try {
      const bearer = String(req.headers.authorization || '').match(/^Bearer (.+)$/)?.[1];
      req.uid = bearer ? await verifyLogin(bearer) : null;
      if (bearer && !req.uid) throw new StoreError(401, 'Sua sessão expirou. Entre de novo.');
      const body = ['POST', 'PUT'].includes(req.method) ? await readJson(req).catch(() => { throw new StoreError(400, 'Requisição inválida.'); }) : null;
      const [status, data] = await handler(req, match, body);
      return json(res, status, data);
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      return json(res, error.status, { error: error.message, ...error.view });
    }
  }
  json(res, 404, { error: 'Não encontrado.' });
}

createServer((req, res) => {
  route(req, res).catch((error) => {
    console.error('Erro inesperado:', error);
    if (!res.headersSent) json(res, 500, { error: 'Erro inesperado. Tente de novo.' });
  });
}).listen(PORT, () => console.log(`AmigoOculto em http://localhost:${PORT}`));

// Um erro inesperado em segundo plano não deve derrubar o servidor inteiro.
process.on('unhandledRejection', (error) => console.error('Erro não tratado:', error));
