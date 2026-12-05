import { $, api, escapeHtml, giftSummary, requireUser, signOut } from './shared.js';

const body = $('#page-body');
const status = $('#status');

const statusLabel = (group) => (group.status === 'drawn'
  ? '<span class="chip chip-done">Sorteado</span>'
  : `<span class="chip">Aberto · ${group.participants} ${group.participants === 1 ? 'pessoa' : 'pessoas'}</span>`);

function renderAccount(user) {
  $('#account').innerHTML = `<span class="account-email">${escapeHtml(user.email || '')}</span> <button class="link-button" type="button" id="sign-out">Sair</button>`;
  $('#sign-out').addEventListener('click', async () => { await signOut(); location.reload(); });
}

function renderGroups(groups) {
  $('#new-group').hidden = false;
  if (!groups.length) {
    body.innerHTML = '<p class="intro">Você ainda não criou nenhum grupo.</p><a class="button button-dark" href="/#criar">Criar meu primeiro grupo <span>↗</span></a>';
    return;
  }
  const open = groups.filter((g) => g.status !== 'drawn');
  const drawn = groups.filter((g) => g.status === 'drawn');
  const list = (items) => `<ul class="group-list">${items.map((g) => `
    <li>
      <a class="group-card" href="/grupo.html#${encodeURIComponent(g.id)}">
        <span class="group-card-main"><strong>${escapeHtml(g.name)}</strong><span class="group-card-gift">${giftSummary(g.gift) || 'Sem regras de presente'}</span></span>
        ${statusLabel(g)}
      </a>
    </li>`).join('')}</ul>`;
  body.innerHTML = `
    ${open.length ? `<h3 class="section-title">Em andamento <span>${open.length}</span></h3>${list(open)}` : ''}
    ${drawn.length ? `<h3 class="section-title">Sorteados <span>${drawn.length}</span></h3>${list(drawn)}` : ''}`;
}

requireUser(body, async (user) => {
  renderAccount(user);
  body.innerHTML = '<p class="intro">Carregando…</p>';
  try {
    renderGroups(await api('/api/meus-grupos', { auth: true }));
  } catch (error) {
    body.innerHTML = '';
    status.textContent = error.message;
  }
}, { intro: 'Entre na sua conta para ver e gerenciar os grupos que você criou.' });
