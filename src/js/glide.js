/* ==========================================================================
   GLIDE — PÍLULA LÍQUIDA 2D (CALENDÁRIO + TODAS AS ABAS) E TRANSIÇÃO SUAVE
   ========================================================================== */

const TAB_BAR_SELECTOR = '.cad-tabs, .prod-tabs, .contas-tabs, .balanco-mode-toggle';
const TAB_BTN_SELECTOR = ':scope > button';

// Guarda a última posição da pílula para containers que recriam o HTML ao trocar
const lastTabRects = new Map();
let lastCalState = null;

/* ==========================================================================
   HELPERS DE POSICIONAMENTO (IMUNE A SCALE DE MODAL)
   ========================================================================== */

function getBtnRect(btn) {
  return {
    x: btn.offsetLeft,
    y: btn.offsetTop,
    w: btn.offsetWidth,
    h: btn.offsetHeight,
  };
}

function applyPillRect(pill, rect, instant = false) {
  if (!pill || !rect || rect.w <= 0 || rect.h <= 0) return;

  if (instant) pill.classList.add('no-transition');
  pill.style.width = `${rect.w}px`;
  pill.style.height = `${rect.h}px`;
  pill.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
  pill.classList.add('visible');

  if (instant) {
    void pill.offsetWidth;
    pill.classList.remove('no-transition');
  }
}

function getPersistKey(bar) {
  if (bar.classList.contains('contas-tabs')) return 'contas-tabs';
  if (bar.classList.contains('balanco-mode-toggle')) return 'balanco-mode';
  if (bar.classList.contains('conta-emp-tabs')) return 'conta-emp-tabs';
  return '';
}

/* ==========================================================================
   1. PÍLULA LÍQUIDA + TRANSIÇÃO DIRECIONAL PARA TODAS AS ABAS
   ========================================================================== */

function animateActivePanel(bar, direction) {
  if (!direction) return;
  const scope = bar.closest('.modal-card, .card, .view-section') || bar.parentElement;
  if (!scope) return;

  const panel = scope.querySelector('.cad-tab-panel.active, .prod-tab-panel.active');
  if (!panel) return;

  const cls = direction === 'next' ? 'tab-slide-next' : 'tab-slide-prev';
  panel.classList.remove('tab-slide-next', 'tab-slide-prev');
  void panel.offsetWidth;
  panel.classList.add(cls);
  panel.addEventListener('animationend', () => panel.classList.remove(cls), { once: true });
}

function enhanceTabBar(bar) {
  if (!bar || bar.dataset.glideReady === '1') return;
  bar.dataset.glideReady = '1';
  bar.classList.add('has-tab-glide');

  const hoverPill = document.createElement('span');
  hoverPill.className = 'tab-glide-hover';
  hoverPill.setAttribute('aria-hidden', 'true');

  const activePill = document.createElement('span');
  activePill.className = 'tab-glide-active';
  activePill.setAttribute('aria-hidden', 'true');

  bar.prepend(hoverPill, activePill);

  const key = getPersistKey(bar);
  const getButtons = () => Array.from(bar.querySelectorAll(TAB_BTN_SELECTOR));
  let currentIdx = getButtons().findIndex((b) => b.classList.contains('active'));

  function syncActive(instant = false) {
    const btns = getButtons();
    const activeBtn = btns.find((b) => b.classList.contains('active'));
    if (!activeBtn || activeBtn.offsetWidth === 0) {
      activePill.classList.remove('visible');
      return;
    }

    const rect = getBtnRect(activeBtn);
    applyPillRect(activePill, rect, instant);
    currentIdx = btns.indexOf(activeBtn);

    if (key) lastTabRects.set(key, { ...rect, idx: currentIdx });
  }

  // Se a barra foi recriada (ex: Contas a Receber/Pagar), anima a partir da aba anterior
  const prevSaved = key ? lastTabRects.get(key) : null;
  if (prevSaved && prevSaved.idx !== currentIdx && currentIdx >= 0) {
    applyPillRect(activePill, prevSaved, true);
    requestAnimationFrame(() => syncActive(false));
  } else {
    syncActive(true);
  }

  // Hover fluido acompanhando o mouse entre as abas
  bar.addEventListener('pointerover', (e) => {
    const btn = e.target.closest('button');
    if (!btn || btn.parentElement !== bar) return;
    if (btn.classList.contains('active')) {
      hoverPill.classList.remove('visible');
      return;
    }
    const isHidden = !hoverPill.classList.contains('visible');
    applyPillRect(hoverPill, getBtnRect(btn), isHidden);
  });

  bar.addEventListener('pointerleave', () => {
    hoverPill.classList.remove('visible');
  });

  // Ao clicar em outra aba: desliza a pílula + desliza o painel na direção certa
  bar.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn || btn.parentElement !== bar) return;

    const btns = getButtons();
    const prevIdx = currentIdx;
    const nextIdx = btns.indexOf(btn);
    if (nextIdx < 0 || nextIdx === prevIdx) return;

    hoverPill.classList.remove('visible');
    const dir = nextIdx > prevIdx ? 'next' : 'prev';

    requestAnimationFrame(() => {
      syncActive(false);
      animateActivePanel(bar, dir);
    });
  });

  // Reposiciona automaticamente ao redimensionar ou quando uma view oculta fica visível
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncActive(true));
    ro.observe(bar);
  }
}

/* ==========================================================================
   2. PÍLULA LÍQUIDA 2D NO CALENDÁRIO LATERAL (#cal-days)
   ========================================================================== */

function setupCalendarGlide() {
  const daysEl = document.getElementById('cal-days');
  if (!daysEl || daysEl.dataset.calGlideReady === '1') return;
  daysEl.dataset.calGlideReady = '1';
  daysEl.classList.add('has-cal-glide');

  function ensureCalPills() {
    let hoverPill = daysEl.querySelector(':scope > .cal-glide-hover');
    let activePill = daysEl.querySelector(':scope > .cal-glide-active');

    if (!hoverPill) {
      hoverPill = document.createElement('span');
      hoverPill.className = 'cal-glide-hover';
      hoverPill.setAttribute('aria-hidden', 'true');
      daysEl.prepend(hoverPill);
    }

    if (!activePill) {
      activePill = document.createElement('span');
      activePill.className = 'cal-glide-active';
      activePill.setAttribute('aria-hidden', 'true');
      daysEl.prepend(activePill);
    }

    return { hoverPill, activePill };
  }

  function syncCalendarPill() {
    const { activePill } = ensureCalPills();
    const selected = daysEl.querySelector('.cal-day.selected');
    const monthText = document.getElementById('cal-month-label')?.textContent?.trim() || '';

    if (!selected || selected.offsetWidth === 0) {
      activePill.classList.remove('visible');
      if (lastCalState && lastCalState.monthText !== monthText) lastCalState = null;
      return;
    }

    const nextRect = getBtnRect(selected);
    const sameMonth = lastCalState && lastCalState.monthText === monthText;
    const moved = sameMonth && (lastCalState.x !== nextRect.x || lastCalState.y !== nextRect.y);

    if (moved) {
      // Inicia no dia anterior e desliza suavemente em 2D até o novo dia clicado
      applyPillRect(activePill, lastCalState, true);
      requestAnimationFrame(() => applyPillRect(activePill, nextRect, false));
    } else {
      applyPillRect(activePill, nextRect, true);
    }

    lastCalState = { ...nextRect, monthText };
  }

  // Hover suave passando entre os dias do calendário
  daysEl.addEventListener('pointerover', (e) => {
    const dayBtn = e.target.closest('.cal-day');
    if (!dayBtn || !daysEl.contains(dayBtn)) return;
    const { hoverPill } = ensureCalPills();
    if (dayBtn.classList.contains('selected')) {
      hoverPill.classList.remove('visible');
      return;
    }
    const isHidden = !hoverPill.classList.contains('visible');
    applyPillRect(hoverPill, getBtnRect(dayBtn), isHidden);
  });

  daysEl.addEventListener('pointerleave', () => {
    daysEl.querySelector(':scope > .cal-glide-hover')?.classList.remove('visible');
  });

  // Observa toda vez que renderCalendar() redesenha os dias
  const mo = new MutationObserver(() => {
    mo.disconnect();
    syncCalendarPill();
    mo.observe(daysEl, { childList: true });
  });

  syncCalendarPill();
  mo.observe(daysEl, { childList: true });

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      const selected = daysEl.querySelector('.cal-day.selected');
      const { activePill } = ensureCalPills();
      if (selected && selected.offsetWidth > 0) {
        const r = getBtnRect(selected);
        applyPillRect(activePill, r, true);
        if (lastCalState) lastCalState = { ...lastCalState, ...r };
      }
    });
    ro.observe(daysEl);
  }
}

/* ==========================================================================
   AUTO-INICIALIZAÇÃO GLOBAL (CAPTURA MODAIS E VIEWS DINÂMICAS)
   ========================================================================== */

function scan(root) {
  if (!root || root.nodeType !== 1) return;
  if (root.matches?.(TAB_BAR_SELECTOR)) enhanceTabBar(root);
  root.querySelectorAll?.(TAB_BAR_SELECTOR).forEach(enhanceTabBar);
  if (root.id === 'cal-days' || root.querySelector?.('#cal-days')) {
    setupCalendarGlide();
  }
}

function startGlide() {
  scan(document.body);
  setupCalendarGlide();

  new MutationObserver((muts) => {
    muts.forEach((m) => m.addedNodes.forEach(scan));
  }).observe(document.body, { childList: true, subtree: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startGlide, { once: true });
} else {
  startGlide();
}