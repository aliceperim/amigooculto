import { $, api, bindSettingsForm, readSettingsForm, requireUser, settingsFormHtml } from './shared.js';

const modal = $('#modal');
const content = $('#modal-content');
const status = $('#status');

function showModal() {
  status.textContent = '';
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  content.innerHTML = '<h2 id="modal-title">Seu grupo, suas regras.</h2><div id="auth-area"><p class="intro">Carregando…</p></div>';
  // Quem organiza precisa de conta, para depois encontrar os grupos em "Meus grupos".
  requireUser($('#auth-area'), renderCreate, { intro: 'Primeiro, entre ou crie sua conta. Assim você encontra seus grupos depois em "Meus grupos".' });
}

function closeModal() {
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
}

function renderCreate() {
  content.innerHTML = `<h2 id="modal-title">Seu grupo, suas regras.</h2>
    <p class="intro">Defina o presente e o que cada pessoa conta sobre si. Depois é só mandar o convite e sortear quando todo mundo entrar.</p>
    <form id="create-form">${settingsFormHtml()}
      <button class="button button-dark" type="submit">Criar grupo <span>↗</span></button>
    </form>`;
  const form = $('#create-form');
  bindSettingsForm(form);
  form.addEventListener('submit', createGroup);
}

async function createGroup(event) {
  event.preventDefault();
  const submit = event.submitter;
  submit.disabled = true;
  status.textContent = '';
  try {
    const group = await api('/api/grupos', { method: 'POST', body: readSettingsForm(event.target), auth: true });
    location.href = `/grupo/${encodeURIComponent(group.id)}`;
  } catch (error) {
    status.textContent = error.message;
    submit.disabled = false;
  }
}

document.querySelectorAll('[data-open]').forEach((button) => button.addEventListener('click', showModal));
$('#close-modal').addEventListener('click', closeModal);
modal.addEventListener('click', (event) => { if (event.target === modal) closeModal(); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeModal(); });
// Link "Criar novo grupo" de outras páginas abre o formulário direto.
if (location.hash === '#criar') { history.replaceState(null, '', '/'); showModal(); }
