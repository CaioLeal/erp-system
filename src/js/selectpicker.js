/* ==========================================================================
   SELECTPICKER — DROPDOWN PREMIUM QUE SUBSTITUI <select> AUTOMATICAMENTE
   Uso: basta importar este arquivo (import './selectpicker.js') no main.js.
   Todo <select> que entrar no DOM vira um menu arredondado e animado,
   mantendo o <select> original sincronizado para FormData, .value e change.
   Para excluir um select específico: <select data-native>
   ========================================================================== */

/* ==========================================================================
   CONSTANTES & HELPERS
   ========================================================================== */

const nativeVal = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
const nativeIdx = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');

const SEARCH_THRESHOLD = 8; // Exibe busca interna quando houver 8+ opções

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function norm(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/* ==========================================================================
   ESTADO GLOBAL (UM ÚNICO POPUP REAPROVEITADO POR TODOS OS SELECTS)
   ========================================================================== */

let pop = null;
let active = null;    // contexto do select aberto
let cursorIdx = -1;   // índice destacado pelo teclado
let searchQuery = '';
let leaveTimer = null;

/* ==========================================================================
   MONTAGEM DO POPUP
   ========================================================================== */

function ensurePop() {
  if (pop) return;
  pop = document.createElement('div');
  pop.className = 'sp-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'listbox');
  pop.innerHTML = `
    <div class="sp-search-wrap" hidden>
      <span class="material-symbols-rounded">search</span>
      <input type="text" class="sp-search-input" placeholder="Filtrar opções..." autocomplete="off" />
    </div>
    <div class="sp-list"></div>
  `;
  document.body.appendChild(pop);

  const searchInput = pop.querySelector('.sp-search-input');
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    cursorIdx = 0;
    renderOptions(false);
  });

  // Mantém o clique limpo sem disparar blur prematuro no botão
  pop.addEventListener('mousedown', (e) => {
    if (e.target !== searchInput) e.preventDefault();
  });

  pop.addEventListener('click', (e) => {
    const optBtn = e.target.closest('.sp-option');
    if (!optBtn || !active || optBtn.disabled) return;
    pickIndex(Number(optBtn.dataset.idx));
  });
}

/* ==========================================================================
   RENDERIZAÇÃO DAS OPÇÕES
   ========================================================================== */

function getFilteredOptions() {
  if (!active) return [];
  const opts = Array.from(active.select.options).map((o, idx) => ({
    idx,
    value: o.value,
    label: o.textContent || '',
    disabled: o.disabled,
    selected: idx === active.select.selectedIndex,
  }));

  const q = norm(searchQuery).trim();
  if (!q) return opts;
  return opts.filter((o) => norm(o.label).includes(q));
}

function renderOptions(animateItems = false) {
  if (!pop || !active) return;
  const listEl = pop.querySelector('.sp-list');
  const items = getFilteredOptions();

  if (items.length === 0) {
    listEl.innerHTML = `<div class="sp-empty">Nenhuma opção encontrada.</div>`;
    return;
  }

  listEl.innerHTML = items
    .map((it, pos) => {
      const cls = ['sp-option'];
      if (it.selected) cls.push('sp-selected');
      if (pos === cursorIdx) cls.push('sp-cursor');
      if (animateItems) cls.push('sp-in');
      const delay = animateItems ? `style="--i:${Math.min(pos, 14)}"` : '';
      return `
        <button type="button" class="${cls.join(' ')}" data-idx="${it.idx}" data-pos="${pos}" ${delay} ${it.disabled ? 'disabled' : ''}>
          <span class="sp-opt-label">${escHtml(it.label)}</span>
          ${it.selected ? '<span class="material-symbols-rounded sp-check">check</span>' : ''}
        </button>
      `;
    })
    .join('');
}

function scrollSelectedIntoView() {
  if (!pop) return;
  const sel = pop.querySelector('.sp-option.sp-selected') || pop.querySelector('.sp-option.sp-cursor');
  sel?.scrollIntoView({ block: 'nearest' });
}

/* ==========================================================================
   POSICIONAMENTO (FIXED NO BODY + FLIP AUTOMÁTICO PARA CIMA/BAIXO)
   ========================================================================== */

function position() {
  if (!pop || !active) return;
  const r = active.btn.getBoundingClientRect();
  const desiredW = Math.min(Math.max(r.width, 200), Math.min(360, window.innerWidth - 16));
  pop.style.width = `${Math.round(desiredW)}px`;

  const pw = pop.offsetWidth;
  const ph = pop.offsetHeight;
  let top = r.bottom + 8;
  let place = 'bottom';

  if (top + ph > window.innerHeight - 10 && r.top - ph - 8 > 10) {
    top = r.top - ph - 8;
    place = 'top';
  }

  const left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
  pop.style.top = `${Math.max(8, Math.round(top))}px`;
  pop.style.left = `${Math.round(left)}px`;
  pop.dataset.place = place;
}

/* ==========================================================================
   ABRIR / FECHAR / SELECIONAR
   ========================================================================== */

function open(ctx) {
  if (ctx.select.disabled) return;
  if (active === ctx && pop && !pop.hidden && !pop.classList.contains('sp-leaving')) {
    close();
    return;
  }

  ensurePop();
  clearTimeout(leaveTimer);

  document.querySelectorAll('.sp-wrap.sp-active').forEach((w) => {
    w.classList.remove('sp-active');
    w.querySelector('.sp-btn')?.setAttribute('aria-expanded', 'false');
  });

  active = ctx;
  ctx.wrap.classList.add('sp-active');
  ctx.btn.setAttribute('aria-expanded', 'true');

  searchQuery = '';
  const searchWrap = pop.querySelector('.sp-search-wrap');
  const searchInput = pop.querySelector('.sp-search-input');
  const showSearch = ctx.select.options.length >= SEARCH_THRESHOLD;
  searchWrap.hidden = !showSearch;
  searchInput.value = '';

  cursorIdx = Math.max(0, ctx.select.selectedIndex);
  renderOptions(true);

  pop.hidden = false;
  pop.classList.remove('sp-leaving', 'sp-open');
  position();
  void pop.offsetWidth;
  pop.classList.add('sp-open');
  scrollSelectedIntoView();

  if (showSearch && window.innerWidth > 680) {
    setTimeout(() => searchInput.focus({ preventScroll: true }), 40);
  }
}

function close() {
  if (!active || !pop) return;
  active.wrap.classList.remove('sp-active');
  active.btn.setAttribute('aria-expanded', 'false');
  active = null;
  pop.classList.add('sp-leaving');
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => {
    pop.hidden = true;
    pop.classList.remove('sp-leaving', 'sp-open');
  }, 150);
}

function closeNow() {
  if (!pop) return;
  if (active) {
    active.wrap.classList.remove('sp-active');
    active.btn.setAttribute('aria-expanded', 'false');
    active = null;
  }
  pop.hidden = true;
  pop.classList.remove('sp-leaving', 'sp-open');
}

function pickIndex(idx) {
  if (!active) return;
  const ctx = active;
  const prevIdx = nativeIdx.get.call(ctx.select);
  nativeIdx.set.call(ctx.select, idx);
  syncButton(ctx);
  if (idx !== prevIdx) {
    ctx.select.dispatchEvent(new Event('input', { bubbles: true }));
    ctx.select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  close();
  ctx.btn.focus({ preventScroll: true });
}

/* ==========================================================================
   SINCRONIZAÇÃO DO BOTÃO VISÍVEL COM O <select> ORIGINAL
   ========================================================================== */

function syncButton(ctx) {
  const { select, btn, labelEl } = ctx;
  const opt = select.options[select.selectedIndex];
  labelEl.textContent = opt ? opt.textContent : 'Selecionar...';
  btn.disabled = select.disabled;

  // Espelha classes de estado (ex: filtros de toolbar e status de parcelas)
  ctx.wrap.classList.toggle('sp-filter', select.classList.contains('filter-select'));
  btn.classList.toggle('is-pago', select.classList.contains('is-pago'));
  btn.classList.toggle('is-pendente', select.classList.contains('is-pendente'));

  if (active === ctx) {
    renderOptions(false);
    position();
  }
}

/* ==========================================================================
   NAVEGAÇÃO POR TECLADO & CLIQUE FORA
   ========================================================================== */

function moveCursor(delta) {
  const items = getFilteredOptions();
  if (items.length === 0) return;

  let next = cursorIdx;
  for (let tries = 0; tries < items.length; tries++) {
    next = (next + delta + items.length) % items.length;
    if (!items[next].disabled) break;
  }
  cursorIdx = next;

  pop.querySelectorAll('.sp-option').forEach((el) => {
    const isCur = Number(el.dataset.pos) === cursorIdx;
    el.classList.toggle('sp-cursor', isCur);
    if (isCur) el.scrollIntoView({ block: 'nearest' });
  });
}

function onKeydown(e) {
  if (!active || !pop || pop.hidden) return;

  if (e.key === 'Escape') {
    e.stopPropagation();
    const btn = active.btn;
    close();
    btn.focus({ preventScroll: true });
    return;
  }
  if (e.key === 'Tab') {
    close();
    return;
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    moveCursor(1);
    return;
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    moveCursor(-1);
    return;
  }
  if (e.key === 'Enter') {
    const items = getFilteredOptions();
    const target = items[cursorIdx];
    if (target && !target.disabled) {
      e.preventDefault();
      pickIndex(target.idx);
    }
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
   ENHANCE — TRANSFORMA UM <select> EM MENU CUSTOMIZADO
   ========================================================================== */

function enhance(select) {
  if (select.dataset.sp || select.hasAttribute('data-native') || select.multiple) return;
  select.dataset.sp = '1';

  const wrap = document.createElement('div');
  wrap.className = 'sp-wrap';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sp-btn';
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = `
    <span class="sp-label"></span>
    <span class="material-symbols-rounded sp-arrow">expand_more</span>
  `;

  const ctx = {
    select,
    wrap,
    btn,
    labelEl: btn.querySelector('.sp-label'),
  };

  // Mantém o select no DOM (invisível) para FormData e eventos continuarem intactos
  select.classList.add('sp-native-hidden');
  select.tabIndex = -1;

  // Intercepta alterações programáticas de .value e .selectedIndex
  Object.defineProperty(select, 'value', {
    configurable: true,
    get() { return nativeVal.get.call(this); },
    set(v) {
      nativeVal.set.call(this, v);
      syncButton(ctx);
    },
  });

  Object.defineProperty(select, 'selectedIndex', {
    configurable: true,
    get() { return nativeIdx.get.call(this); },
    set(i) {
      nativeIdx.set.call(this, i);
      syncButton(ctx);
    },
  });

  select.parentNode.insertBefore(wrap, select);
  wrap.append(select, btn);
  syncButton(ctx);

  // Observa mudanças nas <option> (ex: categorias carregadas via JS) e classes/disabled
  const innerObserver = new MutationObserver(() => syncButton(ctx));
  innerObserver.observe(select, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'disabled'],
  });

  select.addEventListener('change', () => syncButton(ctx));

  btn.addEventListener('click', () => open(ctx));
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === ' ') {
      e.preventDefault();
      if (active !== ctx) open(ctx);
    }
  });
}

/* ==========================================================================
   AUTO-INICIALIZAÇÃO (OBSERVA O DOM — FUNCIONA COM MODAIS CRIADOS VIA JS)
   ========================================================================== */

function scan(root) {
  if (root.nodeType !== 1) return;
  if (root.matches?.('select')) enhance(root);
  root.querySelectorAll?.('select').forEach(enhance);
}

export function initSelectPickers(root = document.body) {
  scan(root);
}

function start() {
  scan(document.body);

  new MutationObserver((muts) => {
    muts.forEach((m) => m.addedNodes.forEach(scan));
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