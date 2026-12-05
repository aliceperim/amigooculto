import { $, api, escapeHtml, giftSummary, personFormHtml, readPersonForm } from './shared.js';

// Endereço: /convite/:id/:codigo (links antigos /entrar.html#id.codigo continuam funcionando).
const [groupId, inviteCode] = (location.pathname.match(/^\/convite\/([\w-]+)\/([\w-]+)/)?.slice(1) || location.hash.slice(1).split('.'))
  .map((part) => decodeURIComponent(part || ''));
if (groupId && inviteCode && !location.pathname.startsWith('/convite/')) {
  history.replaceState(null, '', `/convite/${encodeURIComponent(groupId)}/${encodeURIComponent(inviteCode)}`);
}
const body = $('#group-body');
const status = $('#status');

const request = (options = {}) => api(
  options.method === 'POST' ? `/api/grupos/${encodeURIComponent(groupId)}/participantes` : `/api/convites/${encodeURIComponent(groupId)}`,
  { ...options, headers: { 'x-invite-code': inviteCode } },
);

const whoJoined = (names) => (names.length
  ? `<p class="field-hint">Já ${names.length === 1 ? 'entrou' : 'entraram'}: ${names.map(escapeHtml).join(', ')}.</p>`
  : '<p class="field-hint">Você é a primeira pessoa!</p>');

function render(group) {
  $('#group-title').textContent = group.name;
  $('#gift-summary').innerHTML = giftSummary(group.gift);
  document.title = `${group.name} — AmigoOculto`;
  if (group.status !== 'open') {
    body.innerHTML = '<p class="intro">O sorteio deste grupo já foi feito, então não dá mais para entrar. Fale com quem organizou.</p>';
    return;
  }
  body.innerHTML = `
    <p class="intro">Entre no amigo oculto. Quando o sorteio for feito, você recebe por e-mail quem tirou — e só você fica sabendo.</p>
    ${whoJoined(group.participants)}
    <form id="join-form">${personFormHtml(group.fields)}</form>`;
}

body.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  status.textContent = '';
  try {
    const group = await request({ method: 'POST', body: readPersonForm(event.target) });
    body.innerHTML = `
      <p class="intro"><strong>Pronto, você está no grupo!</strong> Quando o sorteio for feito, o resultado chega no seu e-mail. Confira também a caixa de spam.</p>
      ${whoJoined(group.participants)}`;
  } catch (error) {
    status.textContent = error.message;
    button.disabled = false;
  }
});

if (!groupId || !inviteCode) {
  $('#group-title').textContent = 'Convite inválido';
  status.textContent = 'Peça o link completo para quem organizou.';
} else {
  request().then(render).catch((error) => {
    $('#group-title').textContent = 'Convite inválido';
    status.textContent = error.message;
  });
}
