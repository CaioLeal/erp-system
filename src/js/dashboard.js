/* ==========================================================================
   DASHBOARD & AGENDA — GRÁFICOS #01FF5F, ODÔMETRO, META DINÂMICA E DIALOGS
   ========================================================================== */

import Chart from 'chart.js/auto';
import { db, saveState, subscribe, formatBRL } from './store.js';
import { openVendaModal, renderVendas } from './vendas.js';
import { esc } from './security.js';
import { animateNumber } from './motion.js';
import { uiPrompt } from './dialogs.js';

let barChart = null;
let lineChart = null;
let selectedVendaId = null;

function toISODate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getWeekDates() {
  const now = new Date();
  const day = (now.getDay() + 6) % 7; // Segunda = 0
  const monday = new Date(now);
  monday.setDate(now.getDate() - day);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return toISODate(d);
  });
}

export function initDashboard(getSelectedDate) {
  const refreshAll = () => {
    renderDashboard();
    if (getSelectedDate) renderAgenda(getSelectedDate());
  };

  subscribe(refreshAll);
  refreshAll();
}

export function renderDashboard() {
  const view = document.getElementById('view-dashboard');
  if (!view) return;

  const hojeISO = toISODate(new Date());
  const mesAtual = hojeISO.slice(0, 7);
  const weekISOs = getWeekDates();

  const vendasAtivas = db.vendas.filter((v) => v.status !== 'cancelado');
  const vendasSemana = vendasAtivas.filter((v) => weekISOs.includes(v.data));
  const entreguesSemana = vendasSemana.filter((v) => v.status === 'entregue').length;

  const vendasMes = vendasAtivas.filter((v) => (v.data || '').startsWith(mesAtual));
  const faturamentoMes = vendasMes.reduce((acc, v) => acc + (Number(v.liquido) || 0), 0);

  const metaMensal = Number(db.metaMensal) || 0;
  let fatStatusClass = 'kpi-meta-abaixo';
  if (Math.abs(faturamentoMes - metaMensal) < 0.01) {
    fatStatusClass = 'kpi-meta-igual';
  } else if (faturamentoMes > metaMensal) {
    fatStatusClass = 'kpi-meta-acima';
  }

  const entradasSemana = vendasSemana.reduce((acc, v) => acc + (Number(v.liquido) || 0), 0);
  const comprasSemana = db.compras
    .filter((c) => weekISOs.includes(c.data))
    .reduce((acc, c) => acc + (Number(c.total) || 0), 0);
  const despesasSemana = db.despesas
    .filter((d) => weekISOs.includes(d.data))
    .reduce((acc, d) => acc + (Number(d.valor) || 0), 0);
  const saidasSemana = comprasSemana + despesasSemana;

  const porCanal = { Direto: 0, iFood: 0, Outros: 0 };
  vendasMes.forEach((v) => {
    if (v.canal === 'Direto') porCanal.Direto++;
    else if (v.canal === 'iFood') porCanal.iFood++;
    else porCanal.Outros++;
  });

  const pedidosHoje = vendasAtivas.filter((v) => (v.dataEntrega || v.dataPrevisaoEntrega || v.data) === hojeISO);
  if (!selectedVendaId || !pedidosHoje.some((p) => p.id === selectedVendaId)) {
    selectedVendaId = pedidosHoje[0]?.id || null;
  }
  const vendaSelecionada = pedidosHoje.find((p) => p.id === selectedVendaId) || null;

  const sub = document.getElementById('greeting-subtitle');
  if (sub) {
    sub.textContent = `Hoje você tem ${pedidosHoje.length} entrega(s)/pedido(s). Faturamento do mês: ${formatBRL(faturamentoMes)}.`;
  }

  const grid = view.querySelector('.dashboard-grid');
  grid.innerHTML = `
    <article class="card">
      <h2 class="card-title">Pedidos na semana</h2>
      <div class="kpi-row">
        <div class="kpi"><strong id="dash-kpi-reg">0</strong><span>REGISTRADOS</span></div>
        <div class="kpi"><strong id="dash-kpi-ent">0</strong><span>ENTREGUES</span></div>
      </div>
      <div class="chart-box"><canvas id="chart-pedidos-semana"></canvas></div>
    </article>

    <article class="card">
      <h2 class="card-title">Faturamento vs. Meta</h2>
      <div class="kpi-row">
        <div class="kpi"><strong id="dash-kpi-fat" class="${fatStatusClass}">R$ 0,00</strong><span>NO MÊS</span></div>
        <div class="kpi">
          <strong class="kpi-editable" id="btn-edit-meta" title="Clique para alterar a meta">${formatBRL(db.metaMensal)}</strong>
          <span>META (CLIQUE P/ EDITAR)</span>
        </div>
      </div>
      <div class="chart-box"><canvas id="chart-faturamento-meta"></canvas></div>
    </article>

    <article class="card">
      <h2 class="card-title">Pedidos por canal (mês)</h2>
      <div class="kpi-row kpi-row-3">
        <div class="kpi"><strong>${porCanal.Direto}</strong><span>DIRETO</span></div>
        <div class="kpi"><strong>${porCanal.iFood}</strong><span>IFOOD</span></div>
        <div class="kpi"><strong>${porCanal.Outros}</strong><span>OUTROS APPS</span></div>
      </div>
    </article>

    <article class="card">
      <h2 class="card-title">Fluxo da semana</h2>
      <div class="kpi-row">
        <div class="kpi"><strong class="text-positive" id="dash-kpi-in">R$ 0,00</strong><span>ENTRADAS</span></div>
        <div class="kpi"><strong class="text-negative" id="dash-kpi-out">R$ 0,00</strong><span>SAÍDAS</span></div>
      </div>
    </article>

    <article class="card">
      <h2 class="card-title">Entregas de hoje</h2>
      ${
        pedidosHoje.length === 0
          ? `<div class="empty-state">Nenhum pedido ou entrega para hoje.</div>`
          : `
        <div class="today-list">
          ${pedidosHoje
            .map(
              (p) => `
            <button type="button" class="today-item ${p.id === selectedVendaId ? 'selected' : ''}" data-pick-venda="${esc(p.id)}">
              <div>
                <strong>${esc(p.numero)} • ${esc(p.clienteNome)}</strong>
                <span>${esc(p.canal)} • ${esc(p.pagamento)}</span>
              </div>
              <strong class="text-positive">${formatBRL(p.liquido)}</strong>
            </button>
          `
            )
            .join('')}
        </div>
      `
      }
    </article>

    <article class="card">
      <h2 class="card-title">Detalhes do pedido</h2>
      ${
        !vendaSelecionada
          ? `<div class="empty-state">Selecione um pedido ao lado para ver detalhes ou alterar o status.</div>`
          : `
        <div class="detail-box">
          <div class="detail-meta">
            <span class="badge">${esc(vendaSelecionada.numero)}</span>
            <span class="badge">${esc(vendaSelecionada.canal)}</span>
            <strong class="text-positive">${formatBRL(vendaSelecionada.liquido)}</strong>
          </div>
          <div>
            <strong>${esc(vendaSelecionada.clienteNome)}</strong>
            <div class="cell-sub">${vendaSelecionada.itens?.length || 0} item(ns) • Pagamento: ${esc(vendaSelecionada.pagamento)}</div>
          </div>
          <div class="form-field">
            <label>Alterar status rápido</label>
            <select id="quick-status-select">
              <option value="aberto" ${vendaSelecionada.status === 'aberto' ? 'selected' : ''}>Em aberto</option>
              <option value="producao" ${vendaSelecionada.status === 'producao' ? 'selected' : ''}>Em produção</option>
              <option value="entregue" ${vendaSelecionada.status === 'entregue' ? 'selected' : ''}>Entregue</option>
              <option value="cancelado" ${vendaSelecionada.status === 'cancelado' ? 'selected' : ''}>Cancelado</option>
            </select>
          </div>
          <div class="detail-actions">
            <button type="button" class="btn-secondary" id="btn-quick-edit">Editar pedido</button>
          </div>
        </div>
      `
      }
    </article>
  `;

  // Odômetro suave nos KPIs principais do dashboard
  animateNumber(grid.querySelector('#dash-kpi-reg'), 0, vendasSemana.length, (v) => String(Math.round(v)), 520);
  animateNumber(grid.querySelector('#dash-kpi-ent'), 0, entreguesSemana, (v) => String(Math.round(v)), 520);
  animateNumber(grid.querySelector('#dash-kpi-fat'), 0, faturamentoMes, formatBRL, 680);
  animateNumber(grid.querySelector('#dash-kpi-in'), 0, entradasSemana, formatBRL, 640);
  animateNumber(grid.querySelector('#dash-kpi-out'), 0, saidasSemana, formatBRL, 640);

  grid.querySelector('#btn-edit-meta')?.addEventListener('click', async () => {
    const nova = await uiPrompt({
      title: 'Meta mensal de faturamento',
      message: 'Informe o valor da nova meta para o mês atual:',
      defaultValue: db.metaMensal,
      money: true,
      confirmText: 'Salvar meta',
    });
    if (nova === null) return;
    const val = parseFloat(nova);
    if (!isNaN(val) && val >= 0) {
      db.metaMensal = val;
      saveState();
    }
  });

  grid.querySelectorAll('[data-pick-venda]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedVendaId = btn.dataset.pickVenda;
      renderDashboard();
    });
  });

  grid.querySelector('#quick-status-select')?.addEventListener('change', (e) => {
    if (!vendaSelecionada) return;
    vendaSelecionada.status = e.target.value;
    saveState();
    renderVendas();
  });

  grid.querySelector('#btn-quick-edit')?.addEventListener('click', () => {
    if (vendaSelecionada) openVendaModal(vendaSelecionada);
  });

  renderCharts(weekISOs, vendasSemana);
}

function renderCharts(weekISOs, vendasSemana) {
  const labels = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
  const counts = weekISOs.map((iso) => vendasSemana.filter((v) => v.data === iso).length);
  const dailyTotals = weekISOs.map((iso) =>
    vendasSemana.filter((v) => v.data === iso).reduce((acc, v) => acc + (Number(v.liquido) || 0), 0)
  );

  let acc = 0;
  const acumulado = dailyTotals.map((v) => (acc += v));
  const metaSemanal = (Number(db.metaMensal) || 0) / 4;
  const metaLinha = labels.map((_, i) => Math.round((metaSemanal / 7) * (i + 1)));

  const barCanvas = document.getElementById('chart-pedidos-semana');
  if (barCanvas) {
    if (barChart) barChart.destroy();
    barChart = new Chart(barCanvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            data: counts,
            backgroundColor: '#01ff5f',
            hoverBackgroundColor: '#0a0c0b',
            borderRadius: 8,
            barThickness: 16,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 700, easing: 'easeOutQuart' },
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: '#3f4743' } },
          y: { beginAtZero: true, ticks: { stepSize: 1, color: '#717b76' }, grid: { color: '#edf1ef' } },
        },
      },
    });
  }

  const lineCanvas = document.getElementById('chart-faturamento-meta');
  if (lineCanvas) {
    if (lineChart) lineChart.destroy();
    lineChart = new Chart(lineCanvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Realizado',
            data: acumulado,
            borderColor: '#0a0c0b',
            backgroundColor: 'rgba(1, 255, 95, 0.16)',
            pointBackgroundColor: '#01ff5f',
            pointBorderColor: '#0a0c0b',
            pointBorderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 6,
            tension: 0.32,
            fill: true,
          },
          {
            label: 'Meta semanal',
            data: metaLinha,
            borderColor: '#9ca8a2',
            borderDash: [5, 5],
            pointRadius: 0,
            fill: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 820, easing: 'easeOutQuart' },
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: '#3f4743' } },
          y: { beginAtZero: true, ticks: { color: '#717b76' }, grid: { color: '#edf1ef' } },
        },
      },
    });
  }
}

export function renderAgenda(dateObj) {
  const list = document.getElementById('agenda-list');
  if (!list) return;

  const iso = toISODate(dateObj);
  const vendasDia = db.vendas.filter(
    (v) => (v.dataEntrega || v.dataPrevisaoEntrega || v.data) === iso && v.status !== 'cancelado'
  );
  const despesasDia = db.despesas.filter((d) => d.data === iso);
  const comprasDia = db.compras.filter(
    (c) => (c.dataEntrega || c.dataPrevisaoEntrega || c.data) === iso && c.status !== 'cancelado'
  );

  const items = [
    ...vendasDia.map((v) => ({
      titulo: `Entrega • ${v.clienteNome}`,
      sub: `${v.numero} (${v.canal}) • ${formatBRL(v.liquido)}`,
      cls: 'text-positive',
    })),
    ...comprasDia.map((c) => ({
      titulo: `Compra • ${c.fornecedorNome}`,
      sub: `${c.descricao} • ${formatBRL(c.total)}`,
      cls: 'text-negative',
    })),
    ...despesasDia.map((d) => ({
      titulo: `Despesa • ${d.descricao}`,
      sub: `${d.categoria} • ${formatBRL(d.valor)}`,
      cls: 'text-negative',
    })),
  ];

  if (items.length === 0) {
    list.innerHTML = `<div class="empty-state compact">Sem entregas ou contas para este dia.</div>`;
    return;
  }

  list.innerHTML = items
    .map(
      (it, idx) => `
    <div class="agenda-card" style="animation-delay: ${idx * 0.045}s;">
      <strong class="${it.cls}">${esc(it.titulo)}</strong>
      <span>${esc(it.sub)}</span>
    </div>
  `
    )
    .join('');
}