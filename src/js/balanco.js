/* ==========================================================================
   BALANÇO & PDF — MORPHING FLUIDO, ODÔMETRO, RANKINGS E EVOLUÇÃO FINANCEIRA
   ========================================================================== */

import Chart from 'chart.js/auto';
import { db, subscribe, formatBRL } from './store.js';
import { esc } from './security.js';
import { isVendaPaga, isCompraPaga, isDespesaPaga } from './contas.js';
import { animateNumber, pulseTopBar } from './motion.js';
import { exportBalancoPDF } from './pdf.js';
import { hasParcelas } from './parcelas.js';

/* ==========================================================================
   ESTADO & UTILITÁRIOS DE DATA
   ========================================================================== */

function toISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getCurrentMonthRange() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = String(new Date(y, now.getMonth() + 1, 0).getDate()).padStart(2, '0');
  return { start: `${y}-${m}-01`, end: `${y}-${m}-${lastDay}` };
}

function getLastDaysRange(days) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (days - 1));
  return { start: toISO(start), end: toISO(end) };
}

const initialRange = getCurrentMonthRange();
let startDate = initialRange.start;
let endDate = initialRange.end;
let activePreset = 'mes'; // '7d' | '30d' | 'mes' | 'all' | 'custom'
let flowMode = 'periodo'; // 'periodo' | 'acumulado'
let pieChartInstance = null;
let flowChartInstance = null;
let latestData = null;

// Guarda valores anteriores para rolar suavemente no odômetro
let prevVals = {
  entradas: 0,
  saidas: 0,
  saldo: 0,
  margem: 0,
  mediaValor: 0,
  mediaQtd: 0,
  ticket: 0,
};

const PIE_COLORS = ['#01ff5f', '#0a0c0b', '#10b981', '#22c55e', '#475569', '#0ea5e9', '#f59e0b'];
const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/* ==========================================================================
   INICIALIZAÇÃO
   ========================================================================== */

export function initBalanco() {
  renderBalanco(false);
  subscribe(() => {
    const view = document.getElementById('view-balanco');
    if (view?.classList.contains('active')) renderBalanco(true);
  });
}

/* ==========================================================================
   FILTRAGEM, CÁLCULOS E SÉRIE TEMPORAL (LUCROS VS. GASTOS)
   ========================================================================== */

function calcWeeksInPeriod(vendas) {
  let d1 = startDate ? new Date(`${startDate}T00:00:00`) : null;
  let d2 = endDate ? new Date(`${endDate}T00:00:00`) : null;

  if (!d1 || !d2) {
    const dates = vendas.map((v) => v.dataPagamento || v.data).filter(Boolean).sort();
    if (dates.length >= 2) {
      d1 = d1 || new Date(`${dates[0]}T00:00:00`);
      d2 = d2 || new Date(`${dates[dates.length - 1]}T00:00:00`);
    } else {
      return 1;
    }
  }
  const diffDays = Math.max(1, Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1);
  return Math.max(1, diffDays / 7);
}

function buildTimeSeries(entradasEventos, gastosEventos) {
  const allDates = [
    ...entradasEventos.map((e) => e.data),
    ...gastosEventos.map((e) => e.data),
  ]
    .filter(Boolean)
    .sort();

  const rangeStartISO = startDate || allDates[0];
  const rangeEndISO = endDate || allDates[allDates.length - 1];

  if (!rangeStartISO || !rangeEndISO || rangeStartISO > rangeEndISO) {
    return { labels: [], lucros: [], gastos: [], granularityLabel: '' };
  }

  const dStart = new Date(`${rangeStartISO}T00:00:00`);
  const dEnd = new Date(`${rangeEndISO}T00:00:00`);
  const diffDays = Math.max(1, Math.round((dEnd - dStart) / (1000 * 60 * 60 * 24)) + 1);

  const buckets = new Map();
  let keyForDate;
  let granularityLabel;

  if (diffDays <= 35) {
    granularityLabel = 'Visão diária';
    keyForDate = (iso) => iso;
    const cur = new Date(dStart);
    while (cur <= dEnd) {
      const iso = toISO(cur);
      const [, m, day] = iso.split('-');
      buckets.set(iso, { label: `${day}/${m}`, entradas: 0, gastos: 0 });
      cur.setDate(cur.getDate() + 1);
    }
  } else if (diffDays <= 150) {
    granularityLabel = 'Visão semanal';
    const getMondayISO = (iso) => {
      const d = new Date(`${iso}T00:00:00`);
      const offset = (d.getDay() + 6) % 7;
      d.setDate(d.getDate() - offset);
      return toISO(d);
    };
    keyForDate = getMondayISO;

    const firstMon = new Date(`${getMondayISO(rangeStartISO)}T00:00:00`);
    const cur = new Date(firstMon);
    while (cur <= dEnd) {
      const iso = toISO(cur);
      const [, m, day] = iso.split('-');
      buckets.set(iso, { label: `Sem ${day}/${m}`, entradas: 0, gastos: 0 });
      cur.setDate(cur.getDate() + 7);
    }
  } else {
    granularityLabel = 'Visão mensal';
    keyForDate = (iso) => iso.slice(0, 7);
    const cur = new Date(dStart.getFullYear(), dStart.getMonth(), 1);
    const endMonth = new Date(dEnd.getFullYear(), dEnd.getMonth(), 1);
    while (cur <= endMonth) {
      const ym = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`;
      const label = `${MONTH_SHORT[cur.getMonth()]}/${String(cur.getFullYear()).slice(2)}`;
      buckets.set(ym, { label, entradas: 0, gastos: 0 });
      cur.setMonth(cur.getMonth() + 1);
    }
  }

  entradasEventos.forEach((ev) => {
    if (!ev.data) return;
    const b = buckets.get(keyForDate(ev.data));
    if (b) b.entradas += ev.valor;
  });

  gastosEventos.forEach((ev) => {
    if (!ev.data) return;
    const b = buckets.get(keyForDate(ev.data));
    if (b) b.gastos += ev.valor;
  });

  const labels = [];
  const lucros = [];
  const gastos = [];
  let accLucro = 0;
  let accGasto = 0;

  buckets.forEach((b) => {
    const lucroDia = b.entradas - b.gastos;
    labels.push(b.label);
    if (flowMode === 'acumulado') {
      accLucro += lucroDia;
      accGasto += b.gastos;
      lucros.push(Number(accLucro.toFixed(2)));
      gastos.push(Number(accGasto.toFixed(2)));
    } else {
      lucros.push(Number(lucroDia.toFixed(2)));
      gastos.push(Number(b.gastos.toFixed(2)));
    }
  });

  return { labels, lucros, gastos, granularityLabel };
}

function getFilteredData() {
  const matchPeriod = (dateStr) => {
    if (!dateStr) return !startDate && !endDate;
    if (startDate && dateStr < startDate) return false;
    if (endDate && dateStr > endDate) return false;
    return true;
  };

  const vendas = [];
  const compras = [];
  const entradasEventos = [];
  const gastosEventos = [];
  const clientesMap = {};
  const prodMap = {};
  const porCategoria = {};

  let totalEntradas = 0;
  let totalTaxasCartao = 0;
  let totalCompras = 0;

  db.vendas.forEach((v) => {
    if (v.status === 'cancelado') return;

    let valorNoPeriodo = 0;
    if (hasParcelas(v)) {
      v.parcelas.forEach((p) => {
        const dt = p.dataPagamento || p.vencimento || v.data;
        if (p.status === 'pago' && matchPeriod(dt)) {
          const val = Number(p.valor) || 0;
          valorNoPeriodo += val;
          entradasEventos.push({ data: dt, valor: val });
        }
      });
    } else if (isVendaPaga(v) && matchPeriod(v.dataPagamento || v.data)) {
      valorNoPeriodo = Number(v.liquido) || 0;
      entradasEventos.push({ data: v.dataPagamento || v.data, valor: valorNoPeriodo });
    }

    if (valorNoPeriodo <= 0) return;

    vendas.push(v);
    totalEntradas += valorNoPeriodo;

    const liqTotal = Number(v.liquido) || valorNoPeriodo;
    const ratio = liqTotal > 0 ? Math.min(1, valorNoPeriodo / liqTotal) : 1;
    totalTaxasCartao += (Number(v.taxaCartao) || 0) * ratio;

    const nomeCli = (v.clienteNome || 'Cliente avulso').trim();
    if (!clientesMap[nomeCli]) clientesMap[nomeCli] = { nome: nomeCli, valor: 0, pedidos: 0 };
    clientesMap[nomeCli].valor += valorNoPeriodo;
    clientesMap[nomeCli].pedidos += 1;

    (v.itens || []).forEach((it) => {
      const prodObj = db.produtos.find((p) => p.id === it.produtoId);
      const nomeProd = it.produtoNome || prodObj?.nome || 'Produto';
      if (!prodMap[nomeProd]) prodMap[nomeProd] = { nome: nomeProd, qtd: 0, total: 0 };
      const q = Number(it.qtd) || 0;
      prodMap[nomeProd].qtd += q;
      prodMap[nomeProd].total += q * (Number(it.precoUnit) || 0) * ratio;
    });
  });

  db.compras.forEach((c) => {
    if (c.status === 'cancelado') return;

    let valorNoPeriodo = 0;
    if (hasParcelas(c)) {
      c.parcelas.forEach((p) => {
        const dt = p.dataPagamento || p.vencimento || c.data;
        if (p.status === 'pago' && matchPeriod(dt)) {
          const val = Number(p.valor) || 0;
          valorNoPeriodo += val;
          gastosEventos.push({ data: dt, valor: val });
        }
      });
    } else if (isCompraPaga(c) && matchPeriod(c.dataPagamento || c.data)) {
      valorNoPeriodo = Number(c.total) || 0;
      gastosEventos.push({ data: c.dataPagamento || c.data, valor: valorNoPeriodo });
    }

    if (valorNoPeriodo <= 0) return;

    compras.push(c);
    totalCompras += valorNoPeriodo;
    const cat = c.subcategoria ? `${c.categoria || 'Compras'} › ${c.subcategoria}` : (c.categoria || 'Compras');
    porCategoria[cat] = (porCategoria[cat] || 0) + valorNoPeriodo;
  });

  const despesas = db.despesas.filter(
    (d) => isDespesaPaga(d) && matchPeriod(d.dataPagamento || d.data)
  );
  const totalDespesas = despesas.reduce((acc, d) => {
    const val = Number(d.valor) || 0;
    gastosEventos.push({ data: d.dataPagamento || d.data, valor: val });
    const cat = d.subcategoria ? `${d.categoria || 'Despesas'} › ${d.subcategoria}` : (d.categoria || 'Despesas');
    porCategoria[cat] = (porCategoria[cat] || 0) + val;
    return acc + val;
  }, 0);

  if (totalTaxasCartao > 0) {
    porCategoria['Taxas de Cartão'] = totalTaxasCartao;
  }

  const totalSaidas = totalCompras + totalDespesas;
  const saldoFinal = totalEntradas - totalSaidas;
  const margem = totalEntradas > 0 ? Math.round((saldoFinal / totalEntradas) * 100) : 0;

  const semanas = calcWeeksInPeriod(vendas);
  const mediaSemanalValor = totalEntradas / semanas;
  const mediaSemanalQtd = vendas.length / semanas;
  const ticketMedio = vendas.length > 0 ? totalEntradas / vendas.length : 0;

  const topCompradores = Object.values(clientesMap)
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 6);

  const topProdutos = Object.values(prodMap)
    .sort((a, b) => b.qtd - a.qtd)
    .slice(0, 6);

  const categoriasOrdenadas = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);
  const timeSeries = buildTimeSeries(entradasEventos, gastosEventos);

  return {
    vendas,
    compras,
    despesas,
    totalEntradas,
    totalTaxasCartao,
    totalSaidas,
    saldoFinal,
    margem,
    mediaSemanalValor,
    mediaSemanalQtd,
    ticketMedio,
    topCompradores,
    topProdutos,
    categoriasOrdenadas,
    timeSeries,
  };
}

/* ==========================================================================
   ESTRUTURA BASE (SHELL) DO BALANÇO
   ========================================================================== */

function mountBalancoShell(container) {
  container.innerHTML = `
    <div id="balanco-root">
      <header class="page-header balanco-header-compact">
        <div>
          <h1>Balanço & PDF</h1>
          <p class="subtitle">Visão geral financeira (somente valores baixados/recebidos), médias e rankings.</p>
        </div>
        <button class="btn-primary" id="btn-export-pdf">
          <span class="material-symbols-rounded">picture_as_pdf</span>
          Exportar PDF
        </button>
      </header>

      <div class="section-toolbar balanco-toolbar-compact">
        <div class="toolbar-filters" style="align-items: center;">
          <label style="font-size: 12px; font-weight: 600; color: var(--text-secondary);">De:</label>
          <input type="date" class="filter-select" id="balanco-start" value="${startDate}" />
          <label style="font-size: 12px; font-weight: 600; color: var(--text-secondary);">Até:</label>
          <input type="date" class="filter-select" id="balanco-end" value="${endDate}" />
          <button class="btn-secondary balanco-period-pill" data-preset="7d">7 dias</button>
          <button class="btn-secondary balanco-period-pill" data-preset="30d">30 dias</button>
          <button class="btn-secondary balanco-period-pill" data-preset="mes">Mês atual</button>
          <button class="btn-secondary balanco-period-pill" data-preset="all">Todo o período</button>
        </div>
      </div>

      <!-- 6 KPIs compactos com odômetro -->
      <div class="balanco-kpis balanco-kpis-6">
        <div class="balanco-kpi-card" id="kpi-card-entradas">
          <span>Entradas (Líquido)</span>
          <strong class="text-positive" id="bal-val-entradas">R$ 0,00</strong>
          <small id="bal-sub-entradas">0 pedido(s)</small>
        </div>
        <div class="balanco-kpi-card" id="kpi-card-saidas">
          <span>Saídas Totais</span>
          <strong class="text-negative" id="bal-val-saidas">R$ 0,00</strong>
          <small>Compras + Despesas</small>
        </div>
        <div class="balanco-kpi-card" id="kpi-card-saldo">
          <span>Balanço Final</span>
          <strong id="bal-val-saldo">R$ 0,00</strong>
          <small id="bal-sub-margem">Margem: 0%</small>
        </div>
        <div class="balanco-kpi-card" id="kpi-card-media-val">
          <span>Média Semanal (R$)</span>
          <strong id="bal-val-media-val">R$ 0,00</strong>
          <small>por semana no período</small>
        </div>
        <div class="balanco-kpi-card" id="kpi-card-media-qtd">
          <span>Média Semanal (Qtd)</span>
          <strong id="bal-val-media-qtd">0,0</strong>
          <small>pedidos / semana</small>
        </div>
        <div class="balanco-kpi-card" id="kpi-card-ticket">
          <span>Ticket Médio</span>
          <strong id="bal-val-ticket">R$ 0,00</strong>
          <small>por pedido vendido</small>
        </div>
      </div>

      <!-- Bento Grid 3 colunas -->
      <div class="balanco-bento">
        <article class="card balanco-card-compact">
          <h2 class="card-title">Onde o dinheiro foi gasto</h2>
          <div class="empty-state compact" id="balanco-pie-empty" style="display:none;">Sem gastos neste período.</div>
          <div class="pie-canvas-wrap compact" id="balanco-pie-wrap">
            <canvas id="balanco-pie-chart"></canvas>
          </div>
        </article>

        <article class="card balanco-card-compact">
          <h2 class="card-title">Top Compradores</h2>
          <div class="morph-container" id="balanco-top-compradores"></div>
        </article>

        <article class="card balanco-card-compact">
          <h2 class="card-title">Produtos Mais Vendidos</h2>
          <div class="morph-container" id="balanco-top-produtos"></div>
        </article>
      </div>

      <!-- Gráfico de Linha: Lucros vs. Gastos no Período (abaixo de tudo) -->
      <article class="card balanco-flow-card">
        <div class="balanco-flow-header">
          <div>
            <h2 class="card-title">Lucros vs. Gastos no período</h2>
            <p class="balanco-flow-sub" id="balanco-flow-sub">Evolução financeira no intervalo selecionado</p>
          </div>

          <div class="balanco-flow-controls">
            <div class="balanco-flow-legend">
              <span class="flow-legend-item">
                <i class="flow-dot flow-dot-lucro"></i>
                Lucro
              </span>
              <span class="flow-legend-item">
                <i class="flow-dot flow-dot-gasto"></i>
                Gastos
              </span>
            </div>

            <div class="balanco-mode-toggle" id="balanco-flow-mode">
              <button type="button" data-mode="periodo" class="active">No período</button>
              <button type="button" data-mode="acumulado">Acumulado</button>
            </div>
          </div>
        </div>

        <div class="empty-state compact" id="balanco-flow-empty" style="display:none;">
          Sem movimentações baixadas neste período para gerar o gráfico.
        </div>
        <div class="flow-canvas-wrap" id="balanco-flow-wrap">
          <canvas id="balanco-flow-chart"></canvas>
        </div>
      </article>
    </div>
  `;

  const applyPeriodChange = () => {
    pulseTopBar();
    renderBalanco(true);
  };

  container.querySelector('#balanco-start')?.addEventListener('change', (e) => {
    startDate = e.target.value;
    activePreset = 'custom';
    applyPeriodChange();
  });

  container.querySelector('#balanco-end')?.addEventListener('change', (e) => {
    endDate = e.target.value;
    activePreset = 'custom';
    applyPeriodChange();
  });

  container.querySelectorAll('.balanco-period-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      activePreset = p;
      if (p === '7d') {
        const r = getLastDaysRange(7);
        startDate = r.start;
        endDate = r.end;
      } else if (p === '30d') {
        const r = getLastDaysRange(30);
        startDate = r.start;
        endDate = r.end;
      } else if (p === 'mes') {
        const r = getCurrentMonthRange();
        startDate = r.start;
        endDate = r.end;
      } else {
        startDate = '';
        endDate = '';
      }
      applyPeriodChange();
    });
  });

  container.querySelectorAll('#balanco-flow-mode button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      if (mode === flowMode) return;
      flowMode = mode;
      container.querySelectorAll('#balanco-flow-mode button').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      pulseTopBar();
      renderBalanco(true);
    });
  });

  container.querySelector('#btn-export-pdf')?.addEventListener('click', () => {
    if (latestData) exportBalancoPDF(latestData, { startDate, endDate });
  });
}

/* ==========================================================================
   HELPERS DE ANIMAÇÃO (MORPH & FLASH)
   ========================================================================== */

function morphSwap(el, html, animate) {
  if (!el) return;
  if (!animate) {
    el.innerHTML = html;
    return;
  }
  el.classList.add('morph-out');
  setTimeout(() => {
    el.innerHTML = html;
    requestAnimationFrame(() => el.classList.remove('morph-out'));
  }, 150);
}

function flashKpiCard(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('kpi-flash');
  void el.offsetWidth;
  el.classList.add('kpi-flash');
}

/* ==========================================================================
   RENDERIZAÇÃO PRINCIPAL & GRÁFICOS
   ========================================================================== */

export function renderBalanco(animateTransition = true) {
  const container = document.getElementById('view-balanco');
  if (!container) return;

  const isFirstMount = !container.querySelector('#balanco-root');
  if (isFirstMount) {
    mountBalancoShell(container);
    prevVals = { entradas: 0, saidas: 0, saldo: 0, margem: 0, mediaValor: 0, mediaQtd: 0, ticket: 0 };
  }

  const data = getFilteredData();
  latestData = data;

  const startEl = container.querySelector('#balanco-start');
  const endEl = container.querySelector('#balanco-end');
  if (startEl && startEl.value !== startDate) startEl.value = startDate;
  if (endEl && endEl.value !== endDate) endEl.value = endDate;

  container.querySelectorAll('.balanco-period-pill').forEach((btn) => {
    btn.classList.toggle('active-period', btn.dataset.preset === activePreset);
  });

  const saldoEl = container.querySelector('#bal-val-saldo');
  if (saldoEl) {
    saldoEl.className = data.saldoFinal >= 0 ? 'text-positive' : 'text-negative';
  }

  animateNumber(container.querySelector('#bal-val-entradas'), prevVals.entradas, data.totalEntradas, formatBRL, 640);
  animateNumber(container.querySelector('#bal-val-saidas'), prevVals.saidas, data.totalSaidas, formatBRL, 640);
  animateNumber(container.querySelector('#bal-val-saldo'), prevVals.saldo, data.saldoFinal, formatBRL, 700);
  animateNumber(container.querySelector('#bal-val-media-val'), prevVals.mediaValor, data.mediaSemanalValor, formatBRL, 640);
  animateNumber(
    container.querySelector('#bal-val-media-qtd'),
    prevVals.mediaQtd,
    data.mediaSemanalQtd,
    (v) => v.toFixed(1).replace('.', ','),
    600
  );
  animateNumber(container.querySelector('#bal-val-ticket'), prevVals.ticket, data.ticketMedio, formatBRL, 640);
  animateNumber(
    container.querySelector('#bal-sub-margem'),
    prevVals.margem,
    data.margem,
    (v) => `Margem: ${Math.round(v)}%`,
    600
  );

  const subEnt = container.querySelector('#bal-sub-entradas');
  if (subEnt) subEnt.textContent = `${data.vendas.length} pedido(s)`;

  if (animateTransition && !isFirstMount) {
    if (prevVals.entradas !== data.totalEntradas) flashKpiCard('kpi-card-entradas');
    if (prevVals.saidas !== data.totalSaidas) flashKpiCard('kpi-card-saidas');
    if (prevVals.saldo !== data.saldoFinal) flashKpiCard('kpi-card-saldo');
    if (prevVals.mediaValor !== data.mediaSemanalValor) flashKpiCard('kpi-card-media-val');
    if (prevVals.mediaQtd !== data.mediaSemanalQtd) flashKpiCard('kpi-card-media-qtd');
    if (prevVals.ticket !== data.ticketMedio) flashKpiCard('kpi-card-ticket');
  }

  prevVals = {
    entradas: data.totalEntradas,
    saidas: data.totalSaidas,
    saldo: data.saldoFinal,
    margem: data.margem,
    mediaValor: data.mediaSemanalValor,
    mediaQtd: data.mediaSemanalQtd,
    ticket: data.ticketMedio,
  };

  /* ---------- Rankings com barras animadas ---------- */
  const maxClienteVal = data.topCompradores[0]?.valor || 1;
  const compradoresHtml =
    data.topCompradores.length === 0
      ? `<div class="empty-state compact">Sem vendas neste período.</div>`
      : `
        <div class="rank-list">
          ${data.topCompradores
            .map((c, i) => {
              const pct = Math.max(8, Math.round((c.valor / maxClienteVal) * 100));
              return `
                <div class="rank-item" style="animation-delay: ${i * .05}s;">
                  <span class="rank-bar" style="width:${pct}%; animation-delay: ${.08 + i * .06}s;"></span>
                  <div class="rank-left">
                    <span class="rank-pos">${i + 1}º</span>
                    <div>
                      <strong>${esc(c.nome)}</strong>
                      <small>${c.pedidos} pedido(s)</small>
                    </div>
                  </div>
                  <strong class="text-positive">${formatBRL(c.valor)}</strong>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  const maxProdQtd = data.topProdutos[0]?.qtd || 1;
  const produtosHtml =
    data.topProdutos.length === 0
      ? `<div class="empty-state compact">Sem produtos vendidos no período.</div>`
      : `
        <div class="rank-list">
          ${data.topProdutos
            .map((p, i) => {
              const pct = Math.max(8, Math.round((p.qtd / maxProdQtd) * 100));
              return `
                <div class="rank-item" style="animation-delay: ${i * .05}s;">
                  <span class="rank-bar" style="width:${pct}%; animation-delay: ${.08 + i * .06}s;"></span>
                  <div class="rank-left">
                    <span class="rank-pos">${i + 1}º</span>
                    <div>
                      <strong>${esc(p.nome)}</strong>
                      <small>${p.qtd} un. vendida(s)</small>
                    </div>
                  </div>
                  <strong>${formatBRL(p.total)}</strong>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  morphSwap(container.querySelector('#balanco-top-compradores'), compradoresHtml, animateTransition && !isFirstMount);
  morphSwap(container.querySelector('#balanco-top-produtos'), produtosHtml, animateTransition && !isFirstMount);

  // Evita calcular dimensões de canvas enquanto a aba Balanço estiver oculta
  if (container.offsetParent === null) return;

  renderPieChart(container, data);
  renderFlowChart(container, data);
}

/* ==========================================================================
   GRÁFICO 1 — ROSCA (ONDE O DINHEIRO FOI GASTO)
   ========================================================================== */

function renderPieChart(container, data) {
  const pieEmpty = container.querySelector('#balanco-pie-empty');
  const pieWrap = container.querySelector('#balanco-pie-wrap');
  const canvas = container.querySelector('#balanco-pie-chart');

  if (data.categoriasOrdenadas.length === 0) {
    if (pieEmpty) pieEmpty.style.display = '';
    if (pieWrap) pieWrap.style.display = 'none';
    return;
  }

  if (pieEmpty) pieEmpty.style.display = 'none';
  if (pieWrap) pieWrap.style.display = 'block';

  const labels = data.categoriasOrdenadas.map(([cat]) => cat);
  const values = data.categoriasOrdenadas.map(([, val]) => val);
  const colors = data.categoriasOrdenadas.map((_, i) => PIE_COLORS[i % PIE_COLORS.length]);

  if (pieChartInstance && pieChartInstance.canvas === canvas) {
    pieChartInstance.data.labels = labels;
    pieChartInstance.data.datasets[0].data = values;
    pieChartInstance.data.datasets[0].backgroundColor = colors;
    pieChartInstance.resize();
    pieChartInstance.update();
  } else if (canvas) {
    if (pieChartInstance) pieChartInstance.destroy();
    pieChartInstance = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels,
        datasets: [
          {
            data: values,
            backgroundColor: colors,
            borderWidth: 2,
            borderColor: '#ffffff',
            hoverOffset: 8,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '60%',
        animation: {
          duration: 720,
          easing: 'easeOutQuart',
          animateRotate: true,
          animateScale: true,
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              usePointStyle: true,
              pointStyle: 'circle',
              boxWidth: 8,
              boxHeight: 8,
              padding: 10,
              font: { size: 11.5, family: 'Inter, sans-serif', weight: '600' },
              color: '#0a0c0b',
            },
          },
        },
      },
    });
  }
}

/* ==========================================================================
   GRÁFICO 2 — LINHA ESTILO DASHBOARD (LUCROS VS. GASTOS NO PERÍODO)
   ========================================================================== */

function renderFlowChart(container, data) {
  const flowEmpty = container.querySelector('#balanco-flow-empty');
  const flowWrap = container.querySelector('#balanco-flow-wrap');
  const flowSub = container.querySelector('#balanco-flow-sub');
  const canvas = container.querySelector('#balanco-flow-chart');

  const ts = data.timeSeries;
  const hasMov = data.vendas.length > 0 || data.compras.length > 0 || data.despesas.length > 0;

  if (flowSub) {
    flowSub.textContent = ts.granularityLabel
      ? `${ts.granularityLabel} • ${flowMode === 'acumulado' ? 'curva acumulada' : 'resultado por intervalo'}`
      : 'Evolução financeira no intervalo selecionado';
  }

  if (!hasMov || ts.labels.length === 0) {
    if (flowEmpty) flowEmpty.style.display = '';
    if (flowWrap) flowWrap.style.display = 'none';
    return;
  }

  if (flowEmpty) flowEmpty.style.display = 'none';
  if (flowWrap) flowWrap.style.display = 'block';

  const showPoints = ts.labels.length <= 24;
  const pointRadius = showPoints ? 4 : 2;

  if (flowChartInstance && flowChartInstance.canvas === canvas) {
    flowChartInstance.data.labels = ts.labels;
    flowChartInstance.data.datasets[0].data = ts.lucros;
    flowChartInstance.data.datasets[0].pointRadius = pointRadius;
    flowChartInstance.data.datasets[1].data = ts.gastos;
    flowChartInstance.data.datasets[1].pointRadius = pointRadius;
    flowChartInstance.resize();
    flowChartInstance.update();
    return;
  }

  if (!canvas) return;
  if (flowChartInstance) flowChartInstance.destroy();

  flowChartInstance = new Chart(canvas, {
    type: 'line',
    data: {
      labels: ts.labels,
      datasets: [
        {
          label: 'Lucro',
          data: ts.lucros,
          borderColor: '#0a0c0b',
          backgroundColor: 'rgba(1, 255, 95, .16)',
          pointBackgroundColor: '#01ff5f',
          pointBorderColor: '#0a0c0b',
          pointBorderWidth: 2,
          pointRadius,
          pointHoverRadius: 6,
          tension: .32,
          fill: true,
        },
        {
          label: 'Gastos',
          data: ts.gastos,
          borderColor: '#dc2626',
          backgroundColor: 'rgba(220, 38, 38, .08)',
          pointBackgroundColor: '#dc2626',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
          pointRadius,
          pointHoverRadius: 6,
          borderDash: [5, 4],
          tension: .32,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      animation: {
        duration: 820,
        easing: 'easeOutQuart',
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0a0c0b',
          titleColor: '#01ff5f',
          bodyColor: '#ffffff',
          padding: 11,
          cornerRadius: 12,
          displayColors: true,
          callbacks: {
            label: (ctx) => ` ${ctx.dataset.label}: ${formatBRL(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: '#3f4743', maxRotation: 0, autoSkip: true, maxTicksLimit: 10 },
        },
        y: {
          grid: { color: '#edf1ef' },
          ticks: {
            color: '#717b76',
            callback: (val) => `R$ ${Number(val).toLocaleString('pt-BR')}`,
          },
        },
      },
    },
  });
}