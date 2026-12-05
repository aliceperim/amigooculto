// Funções usadas pela página inicial, pela administração do grupo e pelo convite.

export const $ = (selector, root = document) => root.querySelector(selector);

export const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

/** Chamada à API. Com `auth: true`, envia o token de login de quem organiza. */
export async function api(path, { method = 'GET', body, headers = {}, auth = false } = {}) {
  if (auth) {
    const user = await currentUser();
    if (user) headers = { ...headers, Authorization: `Bearer ${await user.getIdToken()}` };
  }
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'Algo deu errado. Tente de novo.'), { data, status: response.status });
  return data;
}

// ---------- Login de quem organiza (Firebase Authentication) ----------

const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/13.4.0';
let authReady = null;

/** Carrega o Firebase Auth só nas páginas que precisam, com a configuração vinda do servidor. */
function loadAuth() {
  authReady ??= (async () => {
    const [config, appSdk, authSdk] = await Promise.all([
      api('/api/config'),
      import(`${FIREBASE_SDK}/firebase-app.js`),
      import(`${FIREBASE_SDK}/firebase-auth.js`),
    ]);
    const auth = authSdk.getAuth(appSdk.initializeApp(config));
    auth.languageCode = 'pt';
    await auth.authStateReady();
    return { auth, sdk: authSdk };
  })();
  return authReady;
}

export async function currentUser() {
  return (await loadAuth()).auth.currentUser;
}

export async function signOut() {
  const { auth, sdk } = await loadAuth();
  await sdk.signOut(auth);
}

const AUTH_ERRORS = {
  'auth/invalid-credential': 'E-mail ou senha incorretos.',
  'auth/wrong-password': 'E-mail ou senha incorretos.',
  'auth/user-not-found': 'E-mail ou senha incorretos.',
  'auth/email-already-in-use': 'Já existe uma conta com esse e-mail. Use "Entrar".',
  'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
  'auth/invalid-email': 'E-mail inválido.',
  'auth/too-many-requests': 'Muitas tentativas. Espere um pouco e tente de novo.',
  'auth/popup-closed-by-user': 'O login com Google foi cancelado.',
  'auth/network-request-failed': 'Sem conexão. Confira a internet e tente de novo.',
  'auth/operation-not-allowed': 'Esse tipo de login não está ativado no Firebase.',
};
const authMessage = (error) => AUTH_ERRORS[error?.code] || 'Não foi possível entrar. Tente de novo.';

/**
 * Mostra o formulário de entrar/criar conta dentro de `root`.
 * Chama `onSignedIn(user)` quando a pessoa entrar.
 */
export function renderAuth(root, onSignedIn, { intro = 'Para criar e acompanhar seus grupos, entre na sua conta.' } = {}) {
  let mode = 'signin';
  const draw = () => {
    const signup = mode === 'signup';
    root.innerHTML = `
      <p class="intro">${intro}</p>
      <button class="button button-light google-button" type="button" data-google>Continuar com Google</button>
      <div class="separator-text"><span>ou com e-mail</span></div>
      <form class="auth-form">
        <label class="field-label" for="auth-email">E-mail</label>
        <input class="field" id="auth-email" name="email" type="email" autocomplete="email" required />
        <label class="field-label" for="auth-password">Senha</label>
        <input class="field" id="auth-password" name="password" type="password" minlength="6" autocomplete="${signup ? 'new-password' : 'current-password'}" required />
        ${signup ? '<div class="field-hint">Pelo menos 6 caracteres.</div>' : ''}
        <button class="button button-dark" type="submit">${signup ? 'Criar conta' : 'Entrar'} <span>↗</span></button>
      </form>
      <div class="auth-links">
        <button class="link-button" type="button" data-toggle>${signup ? 'Já tenho conta' : 'Criar uma conta'}</button>
        ${signup ? '' : '<button class="link-button" type="button" data-reset>Esqueci minha senha</button>'}
      </div>
      <div class="status auth-status" role="status" aria-live="polite"></div>`;
  };
  const say = (text) => { $('.auth-status', root).textContent = text; };

  root.onclick = async (event) => {
    const { auth, sdk } = await loadAuth();
    if (event.target.closest('[data-toggle]')) { mode = mode === 'signin' ? 'signup' : 'signin'; draw(); return; }
    if (event.target.closest('[data-reset]')) {
      const email = $('#auth-email', root).value.trim();
      if (!email) { say('Digite seu e-mail acima e clique de novo em "Esqueci minha senha".'); return; }
      try {
        await sdk.sendPasswordResetEmail(auth, email);
        say('Se existir uma conta com esse e-mail, enviamos um link para criar uma nova senha.');
      } catch (error) { say(authMessage(error)); }
      return;
    }
    if (event.target.closest('[data-google]')) {
      try {
        const { user } = await sdk.signInWithPopup(auth, new sdk.GoogleAuthProvider());
        onSignedIn(user);
      } catch (error) { say(authMessage(error)); }
    }
  };
  root.onsubmit = async (event) => {
    event.preventDefault();
    const { auth, sdk } = await loadAuth();
    const form = event.target;
    const button = event.submitter;
    button.disabled = true;
    say('');
    try {
      const signIn = mode === 'signup' ? sdk.createUserWithEmailAndPassword : sdk.signInWithEmailAndPassword;
      const { user } = await signIn(auth, form.email.value.trim(), form.password.value);
      onSignedIn(user);
    } catch (error) {
      say(authMessage(error));
      button.disabled = false;
    }
  };
  draw();
}

/** Garante login antes de mostrar uma página de quem organiza. */
export async function requireUser(root, onReady, options) {
  let user = null;
  try {
    user = await currentUser();
  } catch {
    root.innerHTML = '<p class="intro">Não foi possível carregar o login. Recarregue a página.</p>';
    return;
  }
  if (user) onReady(user); else renderAuth(root, onReady, options);
}

export const formatDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

/** Resumo do presente: "Livro + mimo · Até R$ 80 · Troca em 20/12/2026". */
export function giftSummary(gift = {}) {
  return [gift.theme, gift.budget, gift.date && `Troca em ${formatDate(gift.date)}`].filter(Boolean).map(escapeHtml).join(' · ');
}

/** Campos do grupo (nome, presente e perguntas) — usados para criar e para editar. */
export function settingsFormHtml(group = {}) {
  const gift = group.gift || {};
  return `
    <label class="field-label" for="group-name">Nome do grupo</label>
    <input class="field" id="group-name" maxlength="50" placeholder="Ex.: Clube do livro" value="${escapeHtml(group.name)}" required />
    <label class="field-label" for="gift-theme">Presente</label>
    <input class="field" id="gift-theme" maxlength="200" placeholder="Ex.: Livro + mimo" value="${escapeHtml(gift.theme)}" />
    <div class="field-pair">
      <div><label class="field-label" for="gift-budget">Valor</label>
      <input class="field" id="gift-budget" maxlength="40" placeholder="Ex.: Até R$ 80" value="${escapeHtml(gift.budget)}" /></div>
      <div><label class="field-label" for="gift-date">Data da troca</label>
      <input class="field" id="gift-date" type="text" inputmode="numeric" autocomplete="off" maxlength="10" placeholder="dd/mm/aaaa" value="${escapeHtml(formatDate(gift.date))}" /></div>
    </div>
    <div class="field-label">O que cada participante preenche</div>
    <div class="field-hint">Além do nome e do e-mail. As respostas vão no e-mail de quem tirar a pessoa.</div>
    <div id="fields-list" class="fields-list"></div>
    <button class="button button-light button-small" type="button" id="add-field">+ Adicionar pergunta</button>`;
}

function fieldRowHtml(field = {}) {
  return `
    <div class="field-row" data-id="${escapeHtml(field.id || '')}">
      <input class="field" name="label" maxlength="60" placeholder="Ex.: 3 livros que quero ganhar" value="${escapeHtml(field.label)}" aria-label="Pergunta" />
      <select class="field" name="type" aria-label="Tipo de resposta">
        <option value="short"${field.type === 'long' ? '' : ' selected'}>Curta</option>
        <option value="long"${field.type === 'long' ? ' selected' : ''}>Longa (lista)</option>
      </select>
      <label class="check"><input type="checkbox" name="required"${field.required ? ' checked' : ''} /> Obrigatório</label>
      <button class="icon-button" type="button" data-remove-field aria-label="Remover pergunta">×</button>
    </div>`;
}

/** Liga os botões de adicionar/remover perguntas dentro de `root`. */
export function bindSettingsForm(root, group = {}) {
  const list = $('#fields-list', root);
  const addButton = $('#add-field', root);
  const sync = () => { addButton.hidden = list.children.length >= 8; };
  list.innerHTML = (group.fields || []).map(fieldRowHtml).join('');
  addButton.addEventListener('click', () => {
    list.insertAdjacentHTML('beforeend', fieldRowHtml());
    list.lastElementChild.querySelector('input').focus();
    sync();
  });
  list.addEventListener('click', (event) => {
    if (event.target.matches('[data-remove-field]')) { event.target.closest('.field-row').remove(); sync(); }
  });
  sync();
  // Máscara dd/mm/aaaa: o seletor de data nativo segue o idioma do navegador, não o padrão brasileiro.
  $('#gift-date', root).addEventListener('input', (event) => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, 8);
    event.target.value = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
  });
}

/** "31/12/2026" -> "2026-12-31". Vazio -> "". Data inexistente -> erro. */
export function parseBrDate(value) {
  const text = value.trim();
  if (!text) return '';
  const match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const [day, month, year] = match ? match.slice(1).map(Number) : [];
  const date = match && new Date(Date.UTC(year, month - 1, day));
  if (!date || date.getUTCDate() !== day || date.getUTCMonth() !== month - 1) {
    throw new Error('Data da troca inválida. Use o formato dd/mm/aaaa, por exemplo 20/12/2026.');
  }
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function readSettingsForm(root) {
  return {
    name: $('#group-name', root).value,
    gift: { theme: $('#gift-theme', root).value, budget: $('#gift-budget', root).value, date: parseBrDate($('#gift-date', root).value) },
    fields: [...root.querySelectorAll('.field-row')].map((row) => ({
      id: row.dataset.id || undefined,
      label: row.querySelector('[name=label]').value,
      type: row.querySelector('[name=type]').value,
      required: row.querySelector('[name=required]').checked,
    })).filter((field) => field.label.trim()),
  };
}

/** Formulário de entrada de um participante (nome, e-mail e as perguntas do grupo). */
export function personFormHtml(fields = [], submitLabel = 'Entrar no grupo') {
  return `
    <label class="field-label" for="person-name">Seu nome</label>
    <input class="field" id="person-name" name="name" maxlength="60" autocomplete="name" required />
    <label class="field-label" for="person-email">Seu e-mail</label>
    <input class="field" id="person-email" name="email" type="email" maxlength="254" autocomplete="email" required />
    ${fields.map((field) => `
      <label class="field-label" for="answer-${field.id}">${escapeHtml(field.label)}${field.required ? '' : ' <span class="optional">(opcional)</span>'}</label>
      ${field.type === 'long'
        ? `<textarea class="textarea" id="answer-${field.id}" data-answer="${field.id}" maxlength="1000"${field.required ? ' required' : ''}></textarea>`
        : `<input class="field" id="answer-${field.id}" data-answer="${field.id}" maxlength="300"${field.required ? ' required' : ''} />`}`).join('')}
    <button class="button button-dark" type="submit">${submitLabel} <span>↗</span></button>`;
}

export function readPersonForm(form) {
  return {
    name: form.elements.name.value,
    email: form.elements.email.value,
    answers: Object.fromEntries([...form.querySelectorAll('[data-answer]')].map((input) => [input.dataset.answer, input.value])),
  };
}

export async function copyText(input, button) {
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select(); // sem permissão de área de transferência: deixa selecionado para copiar à mão
    return;
  }
  const original = button.textContent;
  button.textContent = 'Copiado ✓';
  setTimeout(() => { button.textContent = original; }, 2000);
}
