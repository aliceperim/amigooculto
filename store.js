// Armazenamento dos grupos no Firestore (plano gratuito Spark), acessado só pelo servidor.
// Cada grupo é um documento em `groups/{id}`:
//   { name, ownerUid, status: 'open' | 'drawn', inviteCode, createdAt, drawnAt,
//     gift: { theme, budget, date }, fields: [{ id, label, type, required }],
//     participants: [{ id, name, email, answers: { [fieldId]: texto }, status, recipientId, sentAt }] }
// Quem organiza é identificado pela conta do Firebase Authentication (ownerUid); participantes, pelo convite.
// Alterações na lista usam transações, para entradas simultâneas não se sobrescreverem.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

export const MAX_PARTICIPANTS = 40;

function loadServiceAccount() {
  const { FIREBASE_SERVICE_ACCOUNT_JSON, FIREBASE_SERVICE_ACCOUNT_FILE } = process.env;
  try {
    // Aceita o JSON colado entre aspas simples ou duplas, como costuma ficar no .env.
    if (FIREBASE_SERVICE_ACCOUNT_JSON) {
      const raw = FIREBASE_SERVICE_ACCOUNT_JSON.trim();
      const quoted = raw.length > 1 && (raw[0] === "'" || raw[0] === '"') && raw.at(-1) === raw[0];
      return JSON.parse(quoted ? raw.slice(1, -1) : raw);
    }
    if (FIREBASE_SERVICE_ACCOUNT_FILE) return JSON.parse(readFileSync(FIREBASE_SERVICE_ACCOUNT_FILE, 'utf8'));
  } catch (error) {
    const source = FIREBASE_SERVICE_ACCOUNT_JSON ? 'FIREBASE_SERVICE_ACCOUNT_JSON' : `o arquivo ${FIREBASE_SERVICE_ACCOUNT_FILE}`;
    console.error(`Erro: não foi possível ler a conta de serviço do Firebase em ${source} (${error.code || 'JSON inválido'}).`);
  }
  return null;
}

const serviceAccount = loadServiceAccount();
const app = serviceAccount ? initializeApp({ credential: cert(serviceAccount) }) : null;
const db = app ? getFirestore(app) : null;
if (!db) console.warn('Aviso: Firebase não configurado (defina FIREBASE_SERVICE_ACCOUNT_JSON); não é possível criar grupos.');

export const storeEnabled = Boolean(db);
const newId = (bytes) => randomBytes(bytes).toString('base64url');
const validId = (id) => typeof id === 'string' && /^[\w-]{1,40}$/.test(id);
const ref = (id) => db.collection('groups').doc(id);

/** Erro de regra de negócio, com mensagem pronta para mostrar. */
export class StoreError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const newFieldId = () => newId(4);

/** Confere o token de login enviado pelo navegador. Devolve o uid ou null. */
export async function verifyLogin(idToken) {
  if (!app || typeof idToken !== 'string' || !idToken) return null;
  try {
    return (await getAuth(app).verifyIdToken(idToken)).uid;
  } catch {
    return null;
  }
}

/** `settings` = { name, gift, fields }, já validados. */
export async function createGroup(settings, ownerUid) {
  const inviteCode = newId(9);
  const doc = ref(newId(12));
  await doc.set({
    ...settings, ownerUid, status: 'open', inviteCode,
    participants: [], createdAt: FieldValue.serverTimestamp(), drawnAt: null,
  });
  return { id: doc.id, inviteCode };
}

/** Grupos de quem organiza, do mais novo para o mais antigo. */
export async function listGroupsByOwner(uid) {
  const snap = await db.collection('groups').where('ownerUid', '==', uid).get();
  return snap.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
}

const checkAdmin = (data, uid) => typeof uid === 'string' && Boolean(uid) && data.ownerUid === uid;

function checkInvite(data, inviteCode) {
  return typeof inviteCode === 'string' && inviteCode.length === data.inviteCode.length &&
    timingSafeEqual(Buffer.from(inviteCode), Buffer.from(data.inviteCode));
}

async function load(id, check) {
  if (!validId(id)) return null;
  const snap = await ref(id).get();
  if (!snap.exists || !check(snap.data())) return null;
  return { id, ...snap.data() };
}

/** Grupo para quem organiza (dono da conta) ou null. */
export const getGroupAsAdmin = (id, uid) => load(id, (data) => checkAdmin(data, uid));
/** Grupo para quem tem o convite ou null. */
export const getGroupByInvite = (id, inviteCode) => load(id, (data) => checkInvite(data, inviteCode));

/** Executa `change(data)` numa transação; `change` devolve os campos a atualizar e um resultado. */
async function mutate(id, authorize, change) {
  if (!validId(id)) throw new StoreError(404, 'Grupo não encontrado.');
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref(id));
    if (!snap.exists || !authorize(snap.data())) throw new StoreError(404, 'Grupo não encontrado ou link inválido.');
    const data = { id, ...snap.data() };
    const { update, result } = change(data);
    if (update) tx.update(ref(id), update);
    return result ?? { ...data, ...update };
  });
}

const auth = ({ uid, inviteCode }) => (data) =>
  (uid !== undefined && checkAdmin(data, uid)) || (inviteCode !== undefined && checkInvite(data, inviteCode));

/** Adiciona alguém ao grupo aberto (pelo convite ou por quem organiza). */
export function addParticipant(id, credentials, { name, email, answers = {} }, checkAnswers = () => answers) {
  return mutate(id, auth(credentials), (group) => {
    if (group.status !== 'open') throw new StoreError(409, 'O sorteio deste grupo já foi feito.');
    if (group.participants.some((p) => p.email.toLowerCase() === email.toLowerCase())) {
      throw new StoreError(409, 'Esse e-mail já está no grupo.');
    }
    if (group.participants.some((p) => p.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'))) {
      throw new StoreError(409, 'Já tem alguém com esse nome no grupo. Use um sobrenome ou apelido.');
    }
    if (group.participants.length >= MAX_PARTICIPANTS) throw new StoreError(409, `O grupo já tem ${MAX_PARTICIPANTS} pessoas.`);
    const participant = { id: newId(6), name, email, answers: checkAnswers(group.fields || []), status: 'joined', recipientId: null, sentAt: null };
    return { update: { participants: [...group.participants, participant] } };
  });
}

/** Muda nome, presente e campos enquanto o grupo está aberto. */
export function updateSettings(id, uid, settings) {
  return mutate(id, auth({ uid }), (group) => {
    if (group.status !== 'open') throw new StoreError(409, 'Não dá para mudar o grupo depois do sorteio.');
    return { update: settings };
  });
}

export function removeParticipant(id, uid, participantId) {
  return mutate(id, auth({ uid }), (group) => {
    if (group.status !== 'open') throw new StoreError(409, 'Não dá para remover pessoas depois do sorteio.');
    return { update: { participants: group.participants.filter((p) => p.id !== participantId) } };
  });
}

/** Sorteia uma única vez: `drawFn(participants)` devolve [{ giver, recipient }]. */
export function drawGroup(id, uid, drawFn) {
  return mutate(id, auth({ uid }), (group) => {
    if (group.status !== 'open') throw new StoreError(409, 'O sorteio deste grupo já foi feito.');
    if (group.participants.length < 3) throw new StoreError(409, 'São precisas pelo menos 3 pessoas para sortear.');
    const recipientOf = new Map(drawFn(group.participants).map(({ giver, recipient }) => [giver.id, recipient.id]));
    const participants = group.participants.map((p) => ({ ...p, recipientId: recipientOf.get(p.id), status: 'pending' }));
    return { update: { participants, status: 'drawn', drawnAt: FieldValue.serverTimestamp() } };
  });
}

/** Atualiza campos de um participante (status do envio, e-mail corrigido...). */
export function updateParticipant(id, uid, participantId, changes) {
  return mutate(id, auth({ uid }), (group) => {
    if (changes.email && group.participants.some((p) => p.id !== participantId && p.email.toLowerCase() === changes.email.toLowerCase())) {
      throw new StoreError(409, 'Esse e-mail já é de outra pessoa do grupo.');
    }
    return { update: { participants: group.participants.map((p) => (p.id === participantId ? { ...p, ...changes } : p)) } };
  });
}
