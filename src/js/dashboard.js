/* ==========================================================================
   DASHBOARD & AGENDA — KPIS, GRÁFICOS SEMANAIS E DETALHE RÁPIDO
   ========================================================================== */

import Chart from 'chart.js/auto';
import { db, saveState, subscribe, formatBRL } from './store.js';
import { openVendaModal, renderVendas } from './vendas.js';
import { esc } from './security.js';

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

  const pedidosHoje = vendasAtivas.filter((v) => v.data === hojeISO);
  if (!selectedVendaId || !pedidosHoje.some((p) => p.id === selectedVendaId)) {
    selectedVendaId = pedidosHoje[0]?.id || null;
  }
  const vendaSelecionada = pedidosHoje.find((p) => p.id === selectedVendaId) || null;

  // Subtítulo do topo
  const sub = document.getElementById('greeting-subtitle');
  if (sub) {
    sub.textContent = `Hoje você tem ${pedidosHoje.length} pedido(s) registrado(s). Faturamento do mês: ${formatBRL(faturamentoMes)}.`;
  }

  // Atualiza os cards do grid
  const grid = view.querySelector('.dashboard-grid');
  grid.innerHTML = `
    <article class="card">
      <h2 class="card-title">Pedidos na semana</h2>
      <div class="kpi-row">
        <div class="kpi"><strong>${vendasSemana.length}</strong><span>REGISTRADOS</span></div>
        <div class="kpi"><strong>${entreguesSemana}</strong><span>ENTREGUES</span></div>
      </div>
      <div class="chart-box"><canvas id="chart-pedidos-semana"></canvas></div>
    </article>

    <article class="card">
      <h2 class="card-title">Faturamento vs. Meta</h2>
      <div class="kpi-row">
        <div class="kpi"><strong>${formatBRL(faturamentoMes)}</strong><span>NO MÊS</span></div>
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
        <div class="kpi"><strong class="text-positive">${formatBRL(entradasSemana)}</strong><span>ENTRADAS</span></div>
        <div class="kpi"><strong class="text-negative">${formatBRL(saidasSemana)}</strong><span>SAÍDAS</span></div>
      </div>
    </article>

    <article class="card">
      <h2 class="card-title">Pedidos de hoje</h2>
      ${
        pedidosHoje.length === 0
          ? `<div class="empty-state">Nenhum pedido registrado para hoje.</div>`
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

  // Editar meta mensal
  grid.querySelector('#btn-edit-meta')?.addEventListener('click', () => {
    const nova = prompt('Nova meta mensal de faturamento (R$):', String(db.metaMensal));
    if (nova === null) return;
    const val = parseFloat(nova.replace(',', '.'));
    if (!isNaN(val) && val >= 0) {
      db.metaMensal = val;
      saveState();
    }
  });

  // Selecionar pedido de hoje
  grid.querySelectorAll('[data-pick-venda]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedVendaId = btn.dataset.pickVenda;
      renderDashboard();
    });
  });

  // Troca rápida de status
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

  // Acumulado da semana vs meta proporcional semanal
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
        datasets: [{ data: counts, backgroundColor: '#4f46e5', borderRadius: 6, barThickness: 14 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, ticks: { stepSize: 1 }, grid: { color: '#e6ecf5' } },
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
          { label: 'Realizado', data: acumulado, borderColor: '#4f46e5', backgroundColor: '#4f46e5', tension: 0.25, pointRadius: 3 },
          { label: 'Meta semanal', data: metaLinha, borderColor: '#94a3b8', borderDash: [5, 5], pointRadius: 0, fill: false },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, grid: { color: '#e6ecf5' } },
        },
      },
    });
  }
}

export function renderAgenda(dateObj) {
  const list = document.getElementById('agenda-list');
  if (!list) return;

  const iso = toISODate(dateObj);
  const vendasDia = db.vendas.filter((v) => v.data === iso && v.status !== 'cancelado');
  const despesasDia = db.despesas.filter((d) => d.data === iso);
  const comprasDia = db.compras.filter((c) => c.data === iso);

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
      (it) => `
    <div class="agenda-card">
      <strong class="${it.cls}">${esc(it.titulo)}</strong>
      <span>${esc(it.sub)}</span>
    </div>
  `
    )
    .join('');
}