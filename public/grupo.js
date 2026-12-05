import {
  $, api, bindSettingsForm, copyText, escapeHtml, giftSummary, personFormHtml, readPersonForm, readSettingsForm,
  requireUser, settingsFormHtml,
} from './shared.js';

// Endereço: /grupo/:id (links antigos /grupo.html#id continuam funcionando).
const groupId = decodeURIComponent(location.pathname.match(/^\/grupo\/([\w-]+)/)?.[1] || location.hash.slice(1).split('.')[0]);
if (groupId && !location.pathname.startsWith('/grupo/')) history.replaceState(null, '', `/grupo/${encodeURIComponent(groupId)}`);
const body = $('#group-body');
const status = $('#status');
const LABELS = { joined: 'Inscrito', pending: 'Na fila', sent: 'Enviado ✓', failed: 'Falhou' };
let group = null;

const request = (path = '', options = {}) => api(`/api/grupos/${encodeURIComponent(groupId)}${path}`, { ...options, auth: true });

function answersHtml(participant) {
  const rows = group.fields
    .filter((field) => participant.answers[field.id])
    .map((field) => `<div class="answer"><span>${escapeHtml(field.label)}</span>${escapeHtml(participant.answers[field.id]).replace(/\n/g, '<br />')}</div>`);
  return rows.length ? `<details class="answers"><summary>Respostas</summary>${rows.join('')}</details>` : '';
}

const whatsappLink = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

function inviteMessage(link) {
  const gift = [group.gift?.theme, group.gift?.budget, group.gift?.date && `troca em ${group.gift.date.split('-').reverse().join('/')}`]
    .filter(Boolean).join(' · ');
  const lines = [`🎁 Você foi convidado para o amigo oculto *${group.name}*!`];
  if (gift) lines.push(gift);
  lines.push('', `Entre por aqui: ${link}`, 'Quando o sorteio for feito, você recebe por e-mail quem tirou.');
  return lines.join('\n');
}

function linkBox(id, label, value, hint) {
  return `<label class="field-label" for="${id}">${label}</label>
    <div class="group-link"><input class="field" id="${id}" readonly value="${escapeHtml(value)}" /><button class="button button-light" type="button" data-copy="${id}">Copiar</button></div>
    <div class="field-hint">${hint}</div>`;
}

function renderOpen() {
  const inviteLink = `${location.origin}/convite/${encodeURIComponent(groupId)}/${encodeURIComponent(group.inviteCode)}`;
  const count = group.participants.length;
  body.innerHTML = `
    ${linkBox('invite-link', 'Link de convite', inviteLink, 'Mande para o grupo. Cada pessoa entra com nome, e-mail e as respostas.')}
    <a class="button whatsapp-button" href="${whatsappLink(inviteMessage(inviteLink))}" target="_blank" rel="noopener"><svg class="wa-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91C21.96 6.45 17.5 2 12.04 2zm5.8 14.13c-.24.68-1.42 1.3-1.95 1.34-.5.05-.97.23-3.27-.68-2.77-1.09-4.52-3.92-4.66-4.1-.13-.18-1.11-1.48-1.11-2.82 0-1.34.7-2 .95-2.27.25-.27.54-.34.72-.34h.52c.17 0 .39-.06.61.47.24.55.79 1.89.86 2.03.07.14.11.29.02.47-.09.18-.14.29-.27.45-.14.16-.29.35-.41.47-.14.13-.28.28-.12.55.16.27.71 1.17 1.52 1.9 1.05.93 1.93 1.22 2.2 1.36.27.14.43.11.59-.07.16-.18.68-.79.86-1.06.18-.27.36-.23.61-.14.25.09 1.59.75 1.86.89.27.14.45.2.52.32.07.11.07.66-.17 1.33z"/></svg> Enviar convite pelo WhatsApp</a>
    <h3 class="section-title">Participantes <span>${count}</span></h3>
    ${count ? `<ul class="code-list participant-list">${group.participants.map((p) => `
      <li data-id="${p.id}">
        <div class="participant-row">
          <span><strong>${escapeHtml(p.name)}</strong><br /><span class="participant-email">${escapeHtml(p.email)}</span></span>
          <button class="icon-button" type="button" data-remove aria-label="Remover ${escapeHtml(p.name)}">×</button>
        </div>${answersHtml(p)}
      </li>`).join('')}</ul>` : '<p class="field-hint">Ninguém entrou ainda. Mande o link de convite!</p>'}
    <button class="button button-dark" type="button" id="draw"${count < 3 ? ' disabled' : ''}>Sortear e enviar e-mails <span>↗</span></button>
    <div class="field-hint">${count < 3 ? 'São precisas pelo menos 3 pessoas.' : 'Depois do sorteio ninguém mais entra e cada pessoa recebe o próprio resultado por e-mail.'}</div>
    <details class="panel-section"><summary>Adicionar alguém manualmente</summary>
      <form id="add-form">${personFormHtml(group.fields, 'Adicionar')}</form>
    </details>
    <details class="panel-section"><summary>Editar grupo</summary>
      <form id="settings-form">${settingsFormHtml(group)}<button class="button button-dark" type="submit">Salvar</button></form>
    </details>`;
  // No formulário manual, o texto "Seu nome" vira "Nome".
  body.querySelector('label[for=person-name]').textContent = 'Nome';
  body.querySelector('label[for=person-email]').textContent = 'E-mail';
  bindSettingsForm($('#settings-form'), group);
}

function renderDrawn() {
  const failed = group.participants.filter((p) => p.status === 'failed').length;
  body.innerHTML = `
    <p class="intro">Sorteio feito! Cada pessoa recebeu só o próprio resultado. ${failed ? `<strong>${failed} e-mail(s) falharam</strong>: corrija o endereço e reenvie.` : 'Se alguém não recebeu, confira o spam ou reenvie abaixo.'} Você não vê quem tirou quem.</p>
    <ul class="code-list participant-list">${group.participants.map((p) => `
      <li data-id="${p.id}">
        <div class="participant-row">
          <span><strong>${escapeHtml(p.name)}</strong></span>
          <span class="participant-status is-${p.status}">${LABELS[p.status] || p.status}</span>
        </div>
        <form class="resend-form">
          <input class="field" type="email" name="email" value="${escapeHtml(p.email)}" aria-label="E-mail de ${escapeHtml(p.name)}" required />
          <button class="button button-light" type="submit">Reenviar</button>
        </form>
      </li>`).join('')}</ul>`;
}

function render(data) {
  group = data;
  $('#group-title').textContent = group.name;
  $('#gift-summary').innerHTML = giftSummary(group.gift);
  document.title = `${group.name} — AmigoOculto`;
  if (group.status === 'open') renderOpen(); else renderDrawn();
}

async function run(button, action, success = '') {
  if (button) button.disabled = true;
  status.textContent = '';
  try {
    render(await action());
    status.textContent = success;
  } catch (error) {
    if (error.data?.participants) render(error.data);
    status.textContent = error.message;
  } finally {
    if (button?.isConnected) button.disabled = false;
  }
}

body.addEventListener('click', (event) => {
  const copy = event.target.closest('[data-copy]');
  if (copy) copyText($(`#${copy.dataset.copy}`), copy);

  const remove = event.target.closest('[data-remove]');
  if (remove) {
    const item = remove.closest('li');
    const name = item.querySelector('strong').textContent;
    if (confirm(`Remover ${name} do grupo?`)) run(remove, () => request(`/participantes/${item.dataset.id}`, { method: 'DELETE' }), `${name} saiu do grupo.`);
  }

  const draw = event.target.closest('#draw');
  if (draw && confirm(`Sortear agora entre ${group.participants.length} pessoas? Depois disso ninguém mais entra no grupo.`)) {
    draw.innerHTML = 'Sorteando e enviando…';
    run(draw, () => request('/sortear', { method: 'POST' }));
  }
});

body.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.id === 'add-form') {
    run(event.submitter, () => request('/participantes', { method: 'POST', body: readPersonForm(form) }), 'Pessoa adicionada.');
  } else if (form.id === 'settings-form') {
    run(event.submitter, () => request('', { method: 'PUT', body: readSettingsForm(form) }), 'Grupo atualizado.');
  } else if (form.classList.contains('resend-form')) {
    const item = form.closest('li');
    const name = item.querySelector('strong').textContent;
    run(event.submitter, () => request('/reenviar', { method: 'POST', body: { participantId: item.dataset.id, email: form.email.value } }), `Resultado reenviado para ${name}.`);
  }
});

if (!groupId) {
  location.replace('/meus-grupos');
} else {
  requireUser(body, () => {
    body.innerHTML = '<p class="intro">Carregando…</p>';
    request().then(render).catch((error) => {
      $('#group-title').textContent = 'Grupo não encontrado';
      body.innerHTML = '<p class="intro"><a href="/meus-grupos">Ver meus grupos</a></p>';
      status.textContent = error.message;
    });
  }, { intro: 'Entre na conta que criou este grupo para administrá-lo.' });
}
