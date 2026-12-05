// Movimento e interação da página inicial. Tudo respeita "reduzir movimento" do sistema.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (selector) => document.querySelector(selector);

document.documentElement.classList.add('js');

// ---------- Elementos aparecem ao rolar ----------
const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    entry.target.classList.add('is-visible');
    observer.unobserve(entry.target);
  }
}, { threshold: 0.15 });
document.querySelectorAll('.reveal-scroll').forEach((el, index) => {
  el.style.setProperty('--d', index % 3);
  observer.observe(el);
});

// ---------- Presentes: leve efeito 3D seguindo o ponteiro ----------
const art = $('.hero-art');
if (art && !reduceMotion && matchMedia('(pointer: fine)').matches) {
  art.addEventListener('pointermove', (event) => {
    const box = art.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    art.style.setProperty('--tilt-x', `${(-y * 10).toFixed(2)}deg`);
    art.style.setProperty('--tilt-y', `${(x * 12).toFixed(2)}deg`);
    art.style.setProperty('--shift-x', `${(x * 14).toFixed(1)}px`);
    art.style.setProperty('--shift-y', `${(y * 10).toFixed(1)}px`);
  });
  art.addEventListener('pointerleave', () => {
    for (const prop of ['--tilt-x', '--tilt-y', '--shift-x', '--shift-y']) art.style.removeProperty(prop);
  });
}

// ---------- Presentes: chacoalham e soltam confete ----------
const COLORS = ['#eb744f', '#738450', '#e9ac76', '#d4b879', '#20241f', '#f4c99b'];

function confetti(x, y, amount = 26) {
  if (reduceMotion) return;
  const layer = document.createElement('div');
  layer.className = 'confetti-layer';
  for (let i = 0; i < amount; i += 1) {
    const piece = document.createElement('i');
    const angle = Math.random() * Math.PI * 2;
    const distance = 60 + Math.random() * 110;
    piece.style.cssText = `left:${x}px;top:${y}px;background:${COLORS[i % COLORS.length]};` +
      `--dx:${Math.cos(angle) * distance}px;--dy:${Math.sin(angle) * distance - 50}px;` +
      `--r:${Math.random() * 720 - 360}deg;animation-delay:${Math.random() * 60}ms`;
    if (i % 3 === 0) piece.style.borderRadius = '50%';
    layer.append(piece);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 1300);
}

document.querySelectorAll('.gift').forEach((gift) => {
  gift.addEventListener('click', () => {
    gift.classList.remove('is-shaking');
    void gift.offsetWidth; // reinicia a animação se clicar de novo
    gift.classList.add('is-shaking');
    const box = gift.getBoundingClientRect();
    confetti(box.left + box.width / 2, box.top + box.height / 3);
  });
  gift.addEventListener('animationend', () => gift.classList.remove('is-shaking'));
});

// ---------- Sorteio de mentirinha ----------
const names = ['Ana', 'Bruno', 'Caio', 'Duda'];
const chips = $('#demo-chips');
const cards = $('#demo-cards');
const drawButton = $('#demo-draw');
const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function renderChips() {
  chips.innerHTML = names.map((name, index) =>
    `<span class="chip demo-chip">${escapeHtml(name)}<button type="button" data-index="${index}" aria-label="Tirar ${escapeHtml(name)}">×</button></span>`).join('');
  drawButton.disabled = names.length < 3;
  drawButton.title = names.length < 3 ? 'Coloque pelo menos 3 nomes' : '';
}

function shuffleCycle(list) {
  const shuffled = [...list];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  // Ciclo único: cada um tira o próximo, ninguém tira a si mesmo.
  return shuffled.map((giver, index) => [giver, shuffled[(index + 1) % shuffled.length]]);
}

function renderCards() {
  const pairs = shuffleCycle(names).sort(([a], [b]) => names.indexOf(a) - names.indexOf(b));
  cards.innerHTML = pairs.map(([giver, recipient], index) => `
    <button class="demo-card" type="button" style="--d:${index}" aria-label="Carta de ${escapeHtml(giver)}. Toque para ver quem tirou.">
      <span class="demo-card-inner">
        <span class="demo-card-face demo-card-front"><small>carta de</small><strong>${escapeHtml(giver)}</strong><em>toque para ver</em></span>
        <span class="demo-card-face demo-card-back" aria-hidden="true"><small>${escapeHtml(giver)} tirou</small><strong>${escapeHtml(recipient)}</strong><em>🤫 segredo</em></span>
      </span>
    </button>`).join('');
}

$('#demo-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('#demo-name');
  const name = input.value.trim().replace(/\s+/g, ' ');
  if (name && names.length < 8 && !names.some((n) => n.toLowerCase() === name.toLowerCase())) {
    names.push(name);
    renderChips();
  }
  input.value = '';
  input.focus();
});

chips.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-index]');
  if (!button) return;
  names.splice(Number(button.dataset.index), 1);
  renderChips();
});

drawButton.addEventListener('click', () => {
  renderCards();
  const box = drawButton.getBoundingClientRect();
  confetti(box.left + box.width / 2, box.top, 18);
});

cards.addEventListener('click', (event) => {
  const card = event.target.closest('.demo-card');
  if (!card) return;
  const flipped = card.classList.toggle('is-flipped');
  // Leitores de tela só leem o lado que está virado para cima.
  card.querySelector('.demo-card-front').setAttribute('aria-hidden', String(flipped));
  card.querySelector('.demo-card-back').setAttribute('aria-hidden', String(!flipped));
  if (flipped) {
    const box = card.getBoundingClientRect();
    confetti(box.left + box.width / 2, box.top + box.height / 2, 14);
  }
});

renderChips();

// ---------- Indicar o site pelo WhatsApp ----------
const shareSite = $('#share-site');
if (shareSite) {
  const text = `🎁 Bora fazer amigo oculto? Dá pra organizar tudo por aqui, de graça: cada um recebe por e-mail quem tirou.\n${location.origin}`;
  shareSite.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
}
