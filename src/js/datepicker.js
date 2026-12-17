/* ==========================================================================
   DATEPICKER — CALENDÁRIO PREMIUM QUE SUBSTITUI <input type="date"> AUTOMATICAMENTE
   Uso: basta importar este arquivo (import './datepicker.js'). Todo input
   type="date" que entrar no DOM vira um campo com máscara + calendário.
   O valor continua em ISO (AAAA-MM-DD) no input original (agora hidden),
   então FormData, .value e os payloads atuais não mudam.
   Para excluir um input: <input type="date" data-native>
   ========================================================================== */

/* ==========================================================================
   CONSTANTES E HELPERS DE DATA
   ========================================================================== */
const WEEK_START = 1; // 0 = domingo, 1 = segunda (igual ao calendário lateral)
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const WEEKDAYS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];

const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

const pad = (n) => String(n).padStart(2, '0');
const dateToISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

function parseISO(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  // Garante que 31/02 etc. não "viram" outra data
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function parseBR(txt) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(txt);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return parseISO(iso) ? iso : null;
}

function maskBR(v) {
  const d = v.replace(/\D/g, '').slice(0, 8);
  if (d.length > 4) return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
  if (d.length > 2) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return d;
}

/* ==========================================================================
   ESTADO GLOBAL (UM ÚNICO POPUP REAPROVEITADO POR TODOS OS CAMPOS)
   ========================================================================== */
let pop = null;
let active = null;   // contexto do campo aberto
let view = 'days';   // days | months | years
let viewY = 0;
let viewM = 0;
let cursor = '';     // dia destacado pelo teclado
let kbd = false;     // true quando o usuário navegou com setas
let leaveTimer = null;

const isBlocked = (iso, ctx = active) =>
  Boolean(ctx && ((ctx.min && iso < ctx.min) || (ctx.max && iso > ctx.max)));

const yearStart = () => viewY - (viewY % 12);

/* ==========================================================================
   MONTAGEM DO POPUP
   ========================================================================== */
function ensurePop() {
  if (pop) return;
  pop = document.createElement('div');
  pop.className = 'dp-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Selecionar data');
  pop.innerHTML = `
    <div class="dp-head">
      <button type="button" class="dp-nav" data-act="prev" aria-label="Anterior">
        <span class="material-symbols-rounded">chevron_left</span>
      </button>
      <button type="button" class="dp-title" data-act="title">
        <span class="dp-title-text"></span>
        <span class="material-symbols-rounded">expand_more</span>
      </button>
      <button type="button" class="dp-nav" data-act="next" aria-label="Próximo">
        <span class="material-symbols-rounded">chevron_right</span>
      </button>
    </div>
    <div class="dp-body"></div>
    <div class="dp-foot">
      <button type="button" class="dp-link dp-link-clear" data-act="clear">Limpar</button>
      <button type="button" class="dp-link dp-link-today" data-act="today">Hoje</button>
    </div>
  `;
  document.body.appendChild(pop);

  // Mantém o foco no campo de texto ao clicar no calendário
  pop.addEventListener('mousedown', (e) => e.preventDefault());
  pop.addEventListener('click', onPopClick);
}

/* ==========================================================================
   RENDERIZAÇÃO DAS VISUALIZAÇÕES (DIAS, MESES, ANOS)
   ========================================================================== */
function daysHTML() {
  const sel = active.input.value;
  const today = dateToISO(new Date());
  const offset = (new Date(viewY, viewM, 1).getDay() - WEEK_START + 7) % 7;
  const labels = WEEKDAYS.slice(WEEK_START).concat(WEEKDAYS.slice(0, WEEK_START));

  let h = `<div class="dp-weekdays">${labels.map((l) => `<span>${l}</span>`).join('')}</div><div class="dp-grid">`;
  for (let i = 0; i < 42; i++) {
    const d = new Date(viewY, viewM, 1 - offset + i);
    const iso = dateToISO(d);
    const cls = ['dp-day'];
    if (d.getMonth() !== viewM) cls.push('dp-out');
    if (iso === today) cls.push('dp-today');
    if (iso === sel) cls.push('dp-selected');
    if (iso === cursor) cls.push('dp-cursor');
    h += `<button type="button" class="${cls.join(' ')}" data-iso="${iso}" style="--i:${i}" tabindex="-1" ${isBlocked(iso) ? 'disabled' : ''}>${d.getDate()}</button>`;
  }
  return `${h}</div>`;
}

function monthsHTML() {
  const sel = parseISO(active.input.value);
  const now = new Date();
  return `<div class="dp-grid-3">${MONTHS_SHORT.map((m, i) => {
    const cls = ['dp-cell'];
    if (sel && sel.getFullYear() === viewY && sel.getMonth() === i) cls.push('dp-selected');
    if (now.getFullYear() === viewY && now.getMonth() === i) cls.push('dp-today');
    return `<button type="button" class="${cls.join(' ')}" data-m="${i}" tabindex="-1">${m}</button>`;
  }).join('')}</div>`;
}

function yearsHTML(start) {
  const sel = parseISO(active.input.value);
  const nowY = new Date().getFullYear();
  let h = '<div class="dp-grid-3">';
  for (let y = start; y < start + 12; y++) {
    const cls = ['dp-cell'];
    if (sel && sel.getFullYear() === y) cls.push('dp-selected');
    if (y === nowY) cls.push('dp-today');
    h += `<button type="button" class="${cls.join(' ')}" data-y="${y}" tabindex="-1">${y}</button>`;
  }
  return `${h}</div>`;
}

function render(anim = '') {
  if (!pop || !active) return;
  const title = pop.querySelector('.dp-title-text');
  let html;

  if (view === 'days') {
    title.textContent = `${MONTHS[viewM]} ${viewY}`;
    html = daysHTML();
  } else if (view === 'months') {
    title.textContent = String(viewY);
    html = monthsHTML();
  } else {
    const s = yearStart();
    title.textContent = `${s} – ${s + 11}`;
    html = yearsHTML(s);
  }

  pop.querySelector('.dp-title').classList.toggle('dp-up', view !== 'days');
  pop.querySelector('.dp-body').innerHTML = `<div class="dp-view ${anim ? `dp-in-${anim}` : ''}">${html}</div>`;
}

/* ==========================================================================
   POSICIONAMENTO (FIXED NO BODY, FLIP PARA CIMA SE NÃO HOUVER ESPAÇO)
   ========================================================================== */
function position() {
  if (!pop || !active) return;
  const r = active.wrap.getBoundingClientRect();
  const pw = pop.offsetWidth;
  const ph = pop.offsetHeight;
  let top = r.bottom + 8;
  let place = 'bottom';

  if (top + ph > window.innerHeight - 8 && r.top - ph - 8 > 8) {
    top = r.top - ph - 8;
    place = 'top';
  }

  const left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
  pop.style.top = `${Math.max(8, top)}px`;
  pop.style.left = `${left}px`;
  pop.dataset.place = place;
}

/* ==========================================================================
   ABRIR / FECHAR
   ========================================================================== */
function open(ctx) {
  if (active === ctx && pop && !pop.hidden && !pop.classList.contains('dp-leaving')) return;
  ensurePop();
  clearTimeout(leaveTimer);

  document.querySelectorAll('.dp-wrap.dp-active').forEach((w) => w.classList.remove('dp-active'));
  active = ctx;
  ctx.wrap.classList.add('dp-active');

  const base = parseISO(ctx.input.value) || new Date();
  viewY = base.getFullYear();
  viewM = base.getMonth();
  view = 'days';
  cursor = ctx.input.value;
  kbd = false;

  render('open');
  pop.hidden = false;
  pop.classList.remove('dp-leaving', 'dp-open');
  position();
  void pop.offsetWidth; // reinicia a animação de entrada
  pop.classList.add('dp-open');
}

function close() {
  if (!active || !pop) return;
  active.wrap.classList.remove('dp-active');
  active = null;
  pop.classList.add('dp-leaving');
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => {
    pop.hidden = true;
    pop.classList.remove('dp-leaving', 'dp-open');
  }, 150);
}

function closeNow() {
  if (!pop) return;
  active?.wrap.classList.remove('dp-active');
  active = null;
  pop.hidden = true;
  pop.classList.remove('dp-leaving', 'dp-open');
}

/* ==========================================================================
   VALOR: SINCRONIZA TEXTO VISÍVEL <-> INPUT HIDDEN (ISO)
   ========================================================================== */
function emit(ctx) {
  ctx.input.dispatchEvent(new Event('input', { bubbles: true }));
  ctx.input.dispatchEvent(new Event('change', { bubbles: true }));
}

function syncText(ctx) {
  ctx.text.value = fmtBR(nativeValue.get.call(ctx.input));
  ctx.text.setCustomValidity('');
  ctx.text.classList.remove('dp-invalid');
  if (active === ctx) render();
}

function pick(iso) {
  if (!active) return;
  if (iso && isBlocked(iso)) return;
  const ctx = active;
  nativeValue.set.call(ctx.input, iso);
  syncText(ctx);
  emit(ctx);
  close();
}

/* ==========================================================================
   NAVEGAÇÃO (SETAS, TÍTULO, MESES, ANOS)
   ========================================================================== */
function shiftView(n) {
  if (view === 'days') {
    const d = new Date(viewY, viewM + n, 1);
    viewY = d.getFullYear();
    viewM = d.getMonth();
  } else if (view === 'months') {
    viewY += n;
  } else {
    viewY += n * 12;
  }
  render(n > 0 ? 'next' : 'prev');
}

function onPopClick(e) {
  const b = e.target.closest('button');
  if (!b || !active || b.disabled) return;

  if (b.dataset.iso) return pick(b.dataset.iso);

  if (b.dataset.m !== undefined) {
    viewM = Number(b.dataset.m);
    view = 'days';
    return render('zoom');
  }

  if (b.dataset.y !== undefined) {
    viewY = Number(b.dataset.y);
    view = 'months';
    return render('zoom');
  }

  switch (b.dataset.act) {
    case 'prev': return shiftView(-1);
    case 'next': return shiftView(1);
    case 'title':
      view = view === 'days' ? 'months' : view === 'months' ? 'years' : 'days';
      return render('zoom');
    case 'today': {
      const t = dateToISO(new Date());
      return isBlocked(t) ? undefined : pick(t);
    }
    case 'clear': return pick('');
    default:
  }
}

function moveCursor(days) {
  const base = parseISO(cursor) || parseISO(active.input.value) || new Date();
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  const changed = next.getMonth() !== viewM || next.getFullYear() !== viewY;
  const forward = next.getFullYear() * 12 + next.getMonth() > viewY * 12 + viewM;
  cursor = dateToISO(next);
  viewY = next.getFullYear();
  viewM = next.getMonth();
  kbd = true;
  render(changed ? (forward ? 'next' : 'prev') : '');
}

function moveMonths(n) {
  const base = parseISO(cursor) || parseISO(active.input.value) || new Date();
  const first = new Date(base.getFullYear(), base.getMonth() + n, 1);
  const maxDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const next = new Date(first.getFullYear(), first.getMonth(), Math.min(base.getDate(), maxDay));
  cursor = dateToISO(next);
  viewY = next.getFullYear();
  viewM = next.getMonth();
  kbd = true;
  render(n > 0 ? 'next' : 'prev');
}

/* ==========================================================================
   LISTENERS GLOBAIS (TECLADO, CLIQUE FORA, SCROLL/RESIZE)
   ========================================================================== */
function onKeydown(e) {
  if (!active || !pop || pop.hidden) return;

  if (e.key === 'Escape') {
    e.stopPropagation();
    return close();
  }
  if (e.key === 'Tab') return close();
  if (view !== 'days') return;

  const inText = e.target === active.text;
  const arrows = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

  // Esquerda/direita no campo de texto continuam movendo o cursor de digitação
  if (e.key in arrows && !(inText && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) {
    e.preventDefault();
    return moveCursor(arrows[e.key]);
  }
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    e.preventDefault();
    return moveMonths(e.key === 'PageUp' ? -1 : 1);
  }
  if (e.key === 'Enter' && kbd && cursor) {
    e.preventDefault();
    pick(cursor);
  }
}

function onOutsidePointer(e) {
  if (!active || !pop) return;
  if (pop.contains(e.target) || active.wrap.contains(e.target)) return;
  close();
}

function onReflow(e) {
  if (!active || (pop && e.target instanceof Node && pop.contains(e.target))) return;
  position();
}

/* ==========================================================================
   ENHANCE — TRANSFORMA UM INPUT DATE EM CAMPO COM MÁSCARA + CALENDÁRIO
   ========================================================================== */
function enhance(input) {
  if (input.dataset.dp || input.hasAttribute('data-native')) return;
  input.dataset.dp = '1';

  const ctx = {
    input,
    min: input.min || '',
    max: input.max || '',
    wrap: document.createElement('div'),
    text: document.createElement('input'),
  };

  const { wrap, text } = ctx;
  wrap.className = 'dp-wrap';

  text.type = 'text';
  text.className = `dp-input ${input.className}`.trim();
  text.placeholder = 'dd/mm/aaaa';
  text.inputMode = 'numeric';
  text.autocomplete = 'off';
  text.maxLength = 10;
  text.required = input.required;
  text.disabled = input.disabled;
  if (input.getAttribute('aria-label')) text.setAttribute('aria-label', input.getAttribute('aria-label'));

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dp-trigger';
  btn.tabIndex = -1;
  btn.disabled = input.disabled;
  btn.setAttribute('aria-label', 'Abrir calendário');
  btn.innerHTML = '<span class="material-symbols-rounded">calendar_month</span>';

  // O input original vira hidden: mantém id, name e valor ISO
  const iso0 = input.value;
  input.required = false;
  input.type = 'hidden';
  nativeValue.set.call(input, iso0);

  // Qualquer `input.value = '...'` externo atualiza o texto visível
  Object.defineProperty(input, 'value', {
    configurable: true,
    get() { return nativeValue.get.call(this); },
    set(v) { nativeValue.set.call(this, v); syncText(ctx); },
  });

  input.parentNode.insertBefore(wrap, input);
  wrap.append(input, text, btn);
  text.value = fmtBR(iso0);

  /* ---------- Digitação com máscara ---------- */
  const setInvalid = (msg) => text.setCustomValidity(msg);

  text.addEventListener('input', () => {
    text.value = maskBR(text.value);
    text.classList.remove('dp-invalid');
    kbd = false;
    const masked = text.value;

    if (!masked) {
      text.setCustomValidity('');
      nativeValue.set.call(input, '');
      emit(ctx);
      if (active === ctx) { cursor = ''; render(); }
      return;
    }
    if (masked.length < 10) return setInvalid('Data incompleta');

    const iso = parseBR(masked);
    if (!iso || isBlocked(iso, ctx)) return setInvalid('Data inválida');

    text.setCustomValidity('');
    nativeValue.set.call(input, iso);
    emit(ctx);
    if (active === ctx) {
      const d = parseISO(iso);
      viewY = d.getFullYear();
      viewM = d.getMonth();
      cursor = iso;
      render();
    }
  });

  text.addEventListener('blur', () => {
    if (text.value && !text.validity.valid) text.classList.add('dp-invalid');
  });

  text.addEventListener('focus', () => open(ctx));
  text.addEventListener('click', () => open(ctx));

  btn.addEventListener('mousedown', (e) => e.preventDefault());
  btn.addEventListener('click', () => (active === ctx ? close() : open(ctx)));
}

/* ==========================================================================
   AUTO-INICIALIZAÇÃO (OBSERVA O DOM — FUNCIONA COM MODAIS CRIADOS VIA JS)
   ========================================================================== */
function scan(root) {
  if (root.nodeType !== 1) return;
  if (root.matches?.('input[type="date"]')) enhance(root);
  root.querySelectorAll?.('input[type="date"]').forEach(enhance);
}

export function initDatePickers(root = document.body) {
  scan(root);
}

function start() {
  scan(document.body);

  new MutationObserver((muts) => {
    muts.forEach((m) => m.addedNodes.forEach(scan));
    // Se o modal foi fechado com o calendário aberto, fecha junto
    if (active && !active.wrap.isConnected) closeNow();
  }).observe(document.body, { childList: true, subtree: true });

  document.addEventListener('keydown', onKeydown, true);
  document.addEventListener('pointerdown', onOutsidePointer, true);
  window.addEventListener('scroll', onReflow, true);
  window.addEventListener('resize', onReflow);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}