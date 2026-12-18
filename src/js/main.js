/* ==========================================================================
   MAIN — NAVEGAÇÃO, CALENDÁRIO, ABAS BOLHA E INICIALIZAÇÃO DOS MÓDULOS
   ========================================================================== */

import { exportBackupJSON } from './store.js';
import { initClientes } from './clientes.js';
import { initFornecedores } from './fornecedores.js';
import { initVendedores, renderVendedores } from './vendedores.js';
import { initProdutos } from './produtos.js';
import { initVendas } from './vendas.js';
import { initCompras } from './compras.js';
import { initContas, renderContas } from './contas.js';
import { initDespesas } from './despesas.js';
import { initBalanco, renderBalanco } from './balanco.js';
import { initDashboard, renderDashboard, renderAgenda } from './dashboard.js';
import { initAuth } from './auth.js';
import { initConta, renderConta } from './conta.js';
import { initMotion, refreshSidebarIndicator, pulseTopBar } from './motion.js';
import './selectpicker.js';
import { initNotas, renderNotas } from './notas.js';
import './glide.js';

// Inicia o motor de animações (já funciona também na tela de login)
initMotion();

// Saudação dinâmica por horário
function setGreeting() {
  const hour = new Date().getHours();
  const title = document.getElementById('greeting-title');
  if (!title) return;
  if (hour < 12) title.textContent = 'Bom dia!';
  else if (hour < 18) title.textContent = 'Boa tarde!';
  else title.textContent = 'Boa noite!';
}

// Navegação entre seções
const navItems = document.querySelectorAll('.nav-item[data-section]');
const sections = document.querySelectorAll('.view-section');

function switchSection(sectionId) {
  navItems.forEach((btn) => btn.classList.toggle('active', btn.dataset.section === sectionId));
  sections.forEach((sec) => sec.classList.toggle('active', sec.id === `view-${sectionId}`));
  refreshSidebarIndicator(false);
  pulseTopBar();

  if (sectionId === 'balanco') renderBalanco(true);
  if (sectionId === 'contas') renderContas();
  if (sectionId === 'vendedores') renderVendedores();
  closeDrawers();
  if (sectionId === 'dashboard') renderDashboard();
  if (sectionId === 'conta') renderConta();
  if (sectionId === 'notas') renderNotas();
}

navItems.forEach((btn) => {
  btn.addEventListener('click', () => switchSection(btn.dataset.section));
});

// Controle de drawers (Mobile / Tablet)
const sidebar = document.getElementById('sidebar');
const rightPanel = document.getElementById('right-panel');
const overlay = document.getElementById('drawer-overlay');

function closeDrawers() {
  sidebar.classList.remove('open');
  rightPanel.classList.remove('open');
  overlay.classList.remove('active');
}

document.getElementById('btn-open-menu')?.addEventListener('click', () => {
  sidebar.classList.add('open');
  overlay.classList.add('active');
  setTimeout(() => refreshSidebarIndicator(true), 60);
});

document.getElementById('btn-close-menu')?.addEventListener('click', closeDrawers);

const openAgenda = () => {
  rightPanel.classList.add('open');
  overlay.classList.add('active');
};

document.getElementById('btn-open-agenda')?.addEventListener('click', openAgenda);
document.getElementById('btn-toggle-agenda-tablet')?.addEventListener('click', openAgenda);
document.getElementById('btn-close-agenda')?.addEventListener('click', closeDrawers);
overlay?.addEventListener('click', closeDrawers);

// Mini calendário interativo com deslize direcional
let currentDate = new Date();
let selectedDate = new Date();

function renderCalendar(direction = '') {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const label = document.getElementById('cal-month-label');
  const daysEl = document.getElementById('cal-days');

  label.textContent = currentDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  daysEl.classList.remove('cal-slide-next', 'cal-slide-prev');
  daysEl.innerHTML = '';

  const firstDay = new Date(year, month, 1);
  const startOffset = (firstDay.getDay() + 6) % 7; // Segunda = 0
  const totalDays = new Date(year, month + 1, 0).getDate();
  const today = new Date();

  for (let i = 0; i < startOffset; i++) {
    daysEl.appendChild(document.createElement('span'));
  }

  for (let d = 1; d <= totalDays; d++) {
    const btn = document.createElement('button');
    btn.className = 'cal-day';
    btn.textContent = d;

    const isToday = d === today.getDate() && month === today.getMonth() && year === today.getFullYear();
    const isSelected = d === selectedDate.getDate() && month === selectedDate.getMonth() && year === selectedDate.getFullYear();

    if (isToday) btn.classList.add('today');
    if (isSelected) btn.classList.add('selected');

    btn.addEventListener('click', () => {
      selectedDate = new Date(year, month, d);
      renderCalendar();
      updateAgendaHeader();
      renderAgenda(selectedDate);
    });

    daysEl.appendChild(btn);
  }

  if (direction === 'next' || direction === 'prev') {
    void daysEl.offsetWidth;
    daysEl.classList.add(direction === 'next' ? 'cal-slide-next' : 'cal-slide-prev');
  }
}

function updateAgendaHeader() {
  const title = document.getElementById('agenda-date-title');
  const formatted = selectedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', weekday: 'long' });
  title.textContent = formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

document.getElementById('cal-prev')?.addEventListener('click', () => {
  currentDate.setMonth(currentDate.getMonth() - 1);
  renderCalendar('prev');
});

document.getElementById('cal-next')?.addEventListener('click', () => {
  currentDate.setMonth(currentDate.getMonth() + 1);
  renderCalendar('next');
});

setGreeting();
renderCalendar();
updateAgendaHeader();

document.getElementById('btn-export-backup')?.addEventListener('click', exportBackupJSON);

initAuth(() => {
  initClientes();
  initFornecedores();
  initVendedores();
  initProdutos();
  initVendas();
  initCompras();
  initContas();
  initDespesas();
  initBalanco();
  initDashboard(() => selectedDate);
  initConta();
  initNotas();
  requestAnimationFrame(() => refreshSidebarIndicator(true));
});

document.querySelector('[data-jump="vendas"]')?.addEventListener('click', () => {
  switchSection('vendas');
});

// ==========================================================================
// RECOLHER / ABRIR ABAS LATERAIS NO DESKTOP COM ANIMAÇÃO BOLHA
// ==========================================================================
const appShell = document.getElementById('app-shell');
const btnCollapseLeft = document.getElementById('btn-collapse-left');
const btnCollapseRight = document.getElementById('btn-collapse-right');
const btnReopenLeft = document.getElementById('btn-reopen-left');
const btnReopenRight = document.getElementById('btn-reopen-right');

function collapseSide(side) {
  const btn = side === 'left' ? btnCollapseLeft : btnCollapseRight;
  const nudgeCls = side === 'left' ? 'nudge-left' : 'nudge-right';
  const cls = side === 'left' ? 'left-collapsed' : 'right-collapsed';
  const reopenBtn = side === 'left' ? btnReopenLeft : btnReopenRight;

  btn?.classList.add(nudgeCls);
  setTimeout(() => {
    appShell.classList.add(cls);
    reopenBtn?.classList.add('visible');
    localStorage.setItem(`lerp_${cls}`, '1');
    setTimeout(() => btn?.classList.remove(nudgeCls), 200);
  }, 130);
}

function reopenSide(side) {
  const cls = side === 'left' ? 'left-collapsed' : 'right-collapsed';
  const reopenBtn = side === 'left' ? btnReopenLeft : btnReopenRight;

  appShell.classList.remove(cls);
  reopenBtn?.classList.remove('visible');
  localStorage.removeItem(`lerp_${cls}`);
  if (side === 'left') setTimeout(() => refreshSidebarIndicator(true), 220);
}

btnCollapseLeft?.addEventListener('click', () => collapseSide('left'));
btnCollapseRight?.addEventListener('click', () => collapseSide('right'));
btnReopenLeft?.addEventListener('click', () => reopenSide('left'));
btnReopenRight?.addEventListener('click', () => reopenSide('right'));

if (window.innerWidth > 780 && localStorage.getItem('lerp_left-collapsed')) {
  appShell?.classList.add('left-collapsed');
  btnReopenLeft?.classList.add('visible');
}
if (window.innerWidth > 1120 && localStorage.getItem('lerp_right-collapsed')) {
  appShell?.classList.add('right-collapsed');
  btnReopenRight?.classList.add('visible');
}