/* ==========================================================================
   BALANÇO & PDF — CONSOLIDADO MENSAL, GRÁFICO DE PIZZA E EXPORTAÇÃO PDF
   ========================================================================== */

import Chart from 'chart.js/auto';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { db, subscribe, formatBRL } from './store.js';

let selectedMonth = new Date().toISOString().slice(0, 7); // YYYY-MM
let pieChartInstance = null;

// Paleta neutra + terrosa suave para o gráfico de pizza
const PIE_COLORS = ['#2c2b28', '#6b675e', '#9c9588', '#4f6d5a', '#a36b4f', '#7c6f64', '#b8b2a6'];

export function initBalanco() {
  renderBalanco();
  subscribe(() => {
    const view = document.getElementById('view-balanco');
    if (view?.classList.contains('active')) renderBalanco();
  });
}

function getFilteredData() {
  const matchPeriod = (dateStr) => !selectedMonth || (dateStr || '').startsWith(selectedMonth);

  const vendas = db.vendas.filter((v) => v.status !== 'cancelado' && matchPeriod(v.data));
  const compras = db.compras.filter((c) => matchPeriod(c.data));
  const despesas = db.despesas.filter((d) => matchPeriod(d.data));

  const totalEntradas = vendas.reduce((acc, v) => acc + (Number(v.liquido) || 0), 0);
  const totalCompras = compras.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
  const totalDespesas = despesas.reduce((acc, d) => acc + (Number(d.valor) || 0), 0);
  const totalSaidas = totalCompras + totalDespesas;
  const saldoFinal = totalEntradas - totalSaidas;
  const margem = totalEntradas > 0 ? Math.round((saldoFinal / totalEntradas) * 100) : 0;

  // Agrupamento de saídas por categoria (Compras + Despesas)
  const porCategoria = {};
  compras.forEach((c) => {
    const cat = c.categoria || 'Compras';
    porCategoria[cat] = (porCategoria[cat] || 0) + (Number(c.total) || 0);
  });
  despesas.forEach((d) => {
    const cat = d.categoria || 'Despesas';
    porCategoria[cat] = (porCategoria[cat] || 0) + (Number(d.valor) || 0);
  });

  const categoriasOrdenadas = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);

  return { vendas, compras, despesas, totalEntradas, totalSaidas, saldoFinal, margem, categoriasOrdenadas };
}

export function renderBalanco() {
  const container = document.getElementById('view-balanco');
  if (!container) return;

  const data = getFilteredData();

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Balanço & PDF</h1>
        <p class="subtitle">Visão geral de entradas, gastos por categoria e resultado final.</p>
      </div>
      <button class="btn-primary" id="btn-export-pdf">
        <span class="material-symbols-rounded">picture_as_pdf</span>
        Exportar PDF
      </button>
    </header>

    <div class="section-toolbar">
      <div class="toolbar-filters">
        <input type="month" class="filter-select" id="balanco-month" value="${selectedMonth}" />
        <button class="btn-secondary" id="btn-balanco-all">${selectedMonth ? 'Ver todo o período' : 'Filtrar por mês atual'}</button>
      </div>
    </div>

    <div class="balanco-kpis">
      <div class="balanco-kpi-card">
        <span>Entradas (Líquido)</span>
        <strong class="text-positive">${formatBRL(data.totalEntradas)}</strong>
      </div>
      <div class="balanco-kpi-card">
        <span>Saídas (Compras + Despesas)</span>
        <strong class="text-negative">${formatBRL(data.totalSaidas)}</strong>
      </div>
      <div class="balanco-kpi-card">
        <span>Balanço Final</span>
        <strong class="${data.saldoFinal >= 0 ? 'text-positive' : 'text-negative'}">${formatBRL(data.saldoFinal)}</strong>
      </div>
      <div class="balanco-kpi-card">
        <span>Margem Líquida</span>
        <strong>${data.margem}%</strong>
      </div>
    </div>

    <div class="balanco-grid">
      <article class="card">
        <h2 class="card-title">Onde o dinheiro foi gasto</h2>
        ${
          data.categoriasOrdenadas.length === 0
            ? `<div class="empty-state">Sem gastos registrados neste período.</div>`
            : `<div class="pie-canvas-wrap"><canvas id="balanco-pie-chart"></canvas></div>`
        }
      </article>

      <article class="card">
        <h2 class="card-title">Detalhamento por categoria</h2>
        ${
          data.categoriasOrdenadas.length === 0
            ? `<div class="empty-state">Lance compras ou despesas para ver o detalhamento.</div>`
            : `
          <div class="cat-breakdown-list">
            ${data.categoriasOrdenadas
              .map(([cat, val], idx) => {
                const pct = data.totalSaidas > 0 ? Math.round((val / data.totalSaidas) * 100) : 0;
                const color = PIE_COLORS[idx % PIE_COLORS.length];
                return `
                  <div class="cat-breakdown-item">
                    <div class="cat-breakdown-left">
                      <span class="cat-dot" style="background:${color}"></span>
                      <span>${cat}</span>
                    </div>
                    <div class="cat-breakdown-right">
                      <strong>${formatBRL(val)}</strong>
                      <span>${pct}% das saídas</span>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        }
      </article>
    </div>
  `;

  container.querySelector('#balanco-month')?.addEventListener('change', (e) => {
    selectedMonth = e.target.value;
    renderBalanco();
  });

  container.querySelector('#btn-balanco-all')?.addEventListener('click', () => {
    selectedMonth = selectedMonth ? '' : new Date().toISOString().slice(0, 7);
    renderBalanco();
  });

  container.querySelector('#btn-export-pdf')?.addEventListener('click', () => exportBalancoPDF(data));

  // Renderiza gráfico de pizza
  const canvas = container.querySelector('#balanco-pie-chart');
  if (canvas && data.categoriasOrdenadas.length > 0) {
    if (pieChartInstance) pieChartInstance.destroy();
    pieChartInstance = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: data.categoriasOrdenadas.map(([cat]) => cat),
        datasets: [
          {
            data: data.categoriasOrdenadas.map(([, val]) => val),
            backgroundColor: data.categoriasOrdenadas.map((_, i) => PIE_COLORS[i % PIE_COLORS.length]),
            borderWidth: 2,
            borderColor: '#ffffff',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '58%',
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
        },
      },
    });
  }
}

function exportBalancoPDF(data) {
  const doc = new jsPDF();
  const periodoLabel = selectedMonth ? selectedMonth.split('-').reverse().join('/') : 'Todo o período';

  doc.setFontSize(18);
  doc.text('Alho Nobre — Balanço Financeiro', 14, 20);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Período: ${periodoLabel}  |  Gerado em: ${new Date().toLocaleDateString('pt-BR')}`, 14, 27);

  autoTable(doc, {
    startY: 34,
    head: [['Resumo', 'Valor']],
    body: [
      ['Entradas (Vendas Líquidas)', formatBRL(data.totalEntradas)],
      ['Saídas (Compras + Despesas)', formatBRL(data.totalSaidas)],
      ['Balanço Final', formatBRL(data.saldoFinal)],
      ['Margem Líquida', `${data.margem}%`],
    ],
    theme: 'grid',
    headStyles: { fillColor: [44, 43, 40] },
  });

  if (data.categoriasOrdenadas.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 10,
      head: [['Categoria de Gasto', 'Valor', '% das Saídas']],
      body: data.categoriasOrdenadas.map(([cat, val]) => [
        cat,
        formatBRL(val),
        `${data.totalSaidas > 0 ? Math.round((val / data.totalSaidas) * 100) : 0}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [44, 43, 40] },
    });
  }

  if (data.vendas.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 10,
      head: [['Pedido', 'Data', 'Cliente', 'Canal', 'Líquido']],
      body: data.vendas.map((v) => [
        v.numero,
        v.data ? v.data.split('-').reverse().join('/') : '—',
        v.clienteNome,
        v.canal,
        formatBRL(v.liquido),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [44, 43, 40] },
    });
  }

  doc.save(`balanco-alho-nobre-${selectedMonth || 'geral'}.pdf`);
}