/* ==========================================================================
   MOTION ENGINE — FÍSICA ELÁSTICA, SPOTLIGHT 120FPS, MAGNETISMO E ODÔMETRO
   ========================================================================== */

let motionInitialized = false;
let activePillEl = null;
let hoverPillEl = null;
let navContainerEl = null;
let topBarEl = null;
let topBarTimer = null;

const isFinePointer = () => window.matchMedia('(pointer: fine)').matches;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initMotion() {
  if (motionInitialized) return;
  motionInitialized = true;

  setupTopLaserBar();
  setupLiquidSidebar();
  setupClickRipples();

  if (isFinePointer() && !prefersReducedMotion()) {
    setupCardSpotlight();
    setupMagneticButtons();
  }
}

/* ---------- 1. Laser Bar #01ff5f no topo da tela ---------- */
function setupTopLaserBar() {
  if (document.getElementById('lerp-top-laser')) return;
  topBarEl = document.createElement('div');
  topBarEl.id = 'lerp-top-laser';
  topBarEl.className = 'lerp-top-laser';
  document.body.appendChild(topBarEl);
}

export function pulseTopBar() {
  if (!topBarEl || prefersReducedMotion()) return;
  clearTimeout(topBarTimer);
  topBarEl.classList.remove('running');
  void topBarEl.offsetWidth;
  topBarEl.classList.add('running');
  topBarTimer = setTimeout(() => topBarEl.classList.remove('running'), 650);
}

/* ---------- 2. Pílula Líquida na Sidebar (Hover + Ativo Voador) ---------- */
function setupLiquidSidebar() {
  navContainerEl = document.querySelector('.sidebar-nav');
  if (!navContainerEl) return;

  navContainerEl.classList.add('has-glide');

  hoverPillEl = document.createElement('div');
  hoverPillEl.className = 'nav-glide-hover';
  hoverPillEl.setAttribute('aria-hidden', 'true');

  activePillEl = document.createElement('div');
  activePillEl.className = 'nav-glide-active';
  activePillEl.setAttribute('aria-hidden', 'true');

  navContainerEl.prepend(hoverPillEl, activePillEl);

  navContainerEl.addEventListener('pointerover', (e) => {
    const item = e.target.closest('.nav-item');
    if (!item || !navContainerEl.contains(item)) return;
    movePillTo(hoverPillEl, item, true);
  });

  navContainerEl.addEventListener('pointerleave', () => {
    hoverPillEl?.classList.remove('visible');
  });

  window.addEventListener('resize', () => refreshSidebarIndicator(true));
  document.fonts?.ready.then(() => refreshSidebarIndicator(true));
  requestAnimationFrame(() => refreshSidebarIndicator(true));
}

function movePillTo(pillEl, targetBtn, show = true, instant = false) {
  if (!pillEl || !targetBtn || !navContainerEl) return;
  const navRect = navContainerEl.getBoundingClientRect();
  const btnRect = targetBtn.getBoundingClientRect();
  if (btnRect.height === 0) return;

  const y = btnRect.top - navRect.top;
  const h = btnRect.height;

  if (instant) pillEl.classList.add('no-transition');
  pillEl.style.transform = `translate3d(0, ${y}px, 0)`;
  pillEl.style.height = `${h}px`;
  if (show) pillEl.classList.add('visible');
  if (instant) {
    void pillEl.offsetWidth;
    pillEl.classList.remove('no-transition');
  }
}

export function refreshSidebarIndicator(instant = false) {
  if (!navContainerEl || !activePillEl) return;
  const activeBtn = navContainerEl.querySelector('.nav-item.active');
  if (!activeBtn) return;
  movePillTo(activePillEl, activeBtn, true, instant);
}

/* ---------- 3. Spotlight de Vidro 120fps nos Cards ---------- */
function setupCardSpotlight() {
  const SELECTOR = '.card, .balanco-kpi-card, .calendar-widget, .auth-shell, .cat-manager-card';
  let currentCard = null;
  let rafId = null;
  let lastX = 0;
  let lastY = 0;

  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest(SELECTOR);
    if (!card) {
      currentCard = null;
      return;
    }
    currentCard = card;
    lastX = e.clientX;
    lastY = e.clientY;

    if (!rafId) {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (!currentCard) return;
        const rect = currentCard.getBoundingClientRect();
        currentCard.style.setProperty('--mx', `${lastX - rect.left}px`);
        currentCard.style.setProperty('--my', `${lastY - rect.top}px`);
      });
    }
  }, { passive: true });
}

/* ---------- 4. Atração Magnética em Botões e Bolhas ---------- */
function setupMagneticButtons() {
  const SELECTOR = '.btn-primary, .bubble-toggle-btn, .bubble-reopen, .brand-mark, .cal-nav-btn, .btn-baixa';
  let activeEl = null;

  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest(SELECTOR);
    if (activeEl && activeEl !== el) {
      activeEl.style.setProperty('--mag-x', '0px');
      activeEl.style.setProperty('--mag-y', '0px');
      activeEl = null;
    }
    if (!el) return;

    activeEl = el;
    const rect = el.getBoundingClientRect();
    const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const strength = el.classList.contains('btn-primary') ? 3.5 : 4.5;

    el.style.setProperty('--mag-x', `${(relX * strength).toFixed(2)}px`);
    el.style.setProperty('--mag-y', `${(relY * strength).toFixed(2)}px`);
  }, { passive: true });

  document.addEventListener('pointerout', (e) => {
    if (!activeEl) return;
    if (!e.relatedTarget || !activeEl.contains(e.relatedTarget)) {
      activeEl.style.setProperty('--mag-x', '0px');
      activeEl.style.setProperty('--mag-y', '0px');
      activeEl = null;
    }
  });
}

/* ---------- 5. Onda Tátil (Ripple) no Ponto Exato do Clique ---------- */
function setupClickRipples() {
  const SELECTOR = '.btn-primary, .btn-secondary, .nav-item, .cal-day, .contas-tab, .btn-baixa, .today-item';

  document.addEventListener('pointerdown', (e) => {
    if (prefersReducedMotion()) return;
    const target = e.target.closest(SELECTOR);
    if (!target || target.disabled) return;

    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 1.4;
    const ripple = document.createElement('span');
    ripple.className = 'motion-ripple';
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
    ripple.style.top = `${e.clientY - rect.top - size / 2}px`;

    target.appendChild(ripple);
    setTimeout(() => ripple.remove(), 520);
  }, { passive: true });
}

/* ---------- 6. Odômetro Numérico Suave (60–120fps) ---------- */
const activeNumberAnims = new WeakMap();

export function animateNumber(el, from, to, formatter, duration = 620) {
  if (!el) return;
  const startVal = Number.isFinite(from) ? from : 0;
  const endVal = Number.isFinite(to) ? to : 0;

  if (prefersReducedMotion() || Math.abs(endVal - startVal) < 0.001) {
    el.textContent = formatter(endVal);
    return;
  }

  const prevId = activeNumberAnims.get(el);
  if (prevId) cancelAnimationFrame(prevId);

  const startTime = performance.now();
  const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

  function tick(now) {
    const progress = Math.min(1, (now - startTime) / duration);
    const current = startVal + (endVal - startVal) * easeOutExpo(progress);
    el.textContent = formatter(progress >= 1 ? endVal : current);

    if (progress < 1) {
      activeNumberAnims.set(el, requestAnimationFrame(tick));
    } else {
      activeNumberAnims.delete(el);
    }
  }

  activeNumberAnims.set(el, requestAnimationFrame(tick));
}