// Modelo do e-mail enviado a cada participante.
// E-mail não é página web: o CSS vai inline e o layout usa tabelas, para funcionar no Gmail, Outlook e celulares.

const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const C = { page: '#f7f5ef', card: '#ffffff', ink: '#20241f', muted: '#77796f', line: '#e8e5dc', accent: '#596b3c', soft: '#f7f5ef' };
const FONT = "'Helvetica Neue',Helvetica,Arial,sans-serif";

const formatDate = (iso) => {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
};
const multiline = (value) => escapeHtml(value).replace(/\n/g, '<br />');

/**
 * gift: { theme, budget, date }  (todos opcionais)
 * answers: [{ label, value }]    respostas de quem foi sorteado aos campos do grupo
 */
export function renderEmail({ giverName, recipientName, groupName, gift = {}, answers = [] }) {
  const giftLines = [
    gift.theme && ['Presente', gift.theme],
    gift.budget && ['Valor', gift.budget],
    gift.date && ['Troca', formatDate(gift.date)],
  ].filter(Boolean);

  const giver = escapeHtml(giverName);
  const recipient = escapeHtml(recipientName);
  const group = escapeHtml(groupName);

  const subject = `Seu amigo oculto: ${groupName}`;

  const text = [
    `Oi, ${giverName}.`,
    '',
    `O sorteio do amigo oculto "${groupName}" foi feito. Você tirou:`,
    '',
    recipientName,
    '',
    ...(giftLines.length ? ['Sobre o presente:', ...giftLines.map(([label, value]) => `- ${label}: ${value}`), ''] : []),
    ...(answers.length ? [`O que ${recipientName} contou:`, ...answers.map(({ label, value }) => `- ${label}:\n${value}`), ''] : []),
    'Só você recebeu esta mensagem. Guarde segredo até o dia da troca.',
  ].join('\n');

  const section = (title, rows) => `
                <tr>
                  <td class="pad" style="padding:0 40px 24px;">
                    <div style="font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:${C.muted};padding:0 0 8px;border-bottom:1px solid ${C.line};">${title}</div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}
                    </table>
                  </td>
                </tr>`;
  const row = (label, value) => `
                      <tr>
                        <td style="padding:10px 0 0;font-family:${FONT};font-size:14px;line-height:21px;color:${C.ink};">
                          <span style="color:${C.muted};">${escapeHtml(label)}</span><br />${multiline(value)}
                        </td>
                      </tr>`;
  const extraSections = [
    giftLines.length && section('Sobre o presente', giftLines.map(([label, value]) => row(label, value)).join('')),
    answers.length && section(`O que ${recipient} contou`, answers.map(({ label, value }) => row(label, value)).join('')),
  ].filter(Boolean).join('');

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light only" />
  <title>${escapeHtml(subject)}</title>
  <style>
    @media (max-width: 520px) {
      .pad { padding-left: 24px !important; padding-right: 24px !important; }
      .name { font-size: 26px !important; line-height: 32px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:${C.page};">
  <!-- Pré-visualização da caixa de entrada: não revela o nome. -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
    O resultado do sorteio está aqui dentro.&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};">
    <tr>
      <td align="center" style="padding:40px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
          <tr>
            <td style="padding:0 4px 16px;font-family:${FONT};font-size:14px;font-weight:700;color:${C.ink};">
              amigo<span style="color:${C.accent};">oculto</span>
            </td>
          </tr>
          <tr>
            <td style="background:${C.card};border:1px solid ${C.line};border-radius:12px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td class="pad" style="padding:36px 40px 0;font-family:${FONT};font-size:15px;line-height:24px;color:${C.ink};">
                    Oi, ${giver}.<br />
                    <span style="color:${C.muted};">O sorteio de <strong style="color:${C.ink};font-weight:600;">${group}</strong> foi feito. Você tirou:</span>
                  </td>
                </tr>
                <tr>
                  <td class="pad" style="padding:24px 40px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.soft};border-radius:8px;">
                      <tr>
                        <td class="name" style="padding:28px 24px;font-family:${FONT};font-size:30px;line-height:36px;font-weight:700;color:${C.ink};text-align:center;">${recipient}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
${extraSections}
                <tr>
                  <td class="pad" style="padding:0 40px 36px;font-family:${FONT};font-size:14px;line-height:22px;color:${C.muted};">
                    Só você recebeu esta mensagem. Guarde segredo até o dia da troca.
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 4px 0;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};">
              Você recebeu este e-mail porque participa do amigo oculto ${group}.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}
