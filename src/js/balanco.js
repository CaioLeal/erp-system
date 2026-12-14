/* ==========================================================================
   BALANÇO & PDF — FILTRO POR INTERVALO DE DATAS, GRÁFICO DE PIZZA E PDF
   ========================================================================== */

import Chart from 'chart.js/auto';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { db, subscribe, formatBRL } from './store.js';

function getCurrentMonthRange() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = String(new Date(y, now.getMonth() + 1, 0).getDate()).padStart(2, '0');
  return { start: `${y}-${m}-01`, end: `${y}-${m}-${lastDay}` };
}

const initialRange = getCurrentMonthRange();
let startDate = initialRange.start;
let endDate = initialRange.end;
let pieChartInstance = null;

// Paleta neutra + terrosa suave para o gráfico de pizza
const PIE_COLORS = ['#4f46e5', '#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

export function initBalanco() {
  renderBalanco();
  subscribe(() => {
    const view = document.getElementById('view-balanco');
    if (view?.classList.contains('active')) renderBalanco();
  });
}

function formatDateBR(iso) {
  if (!iso) return '—';
  return iso.split('-').reverse().join('/');
}

function getFilteredData() {
  const matchPeriod = (dateStr) => {
    if (!dateStr) return !startDate && !endDate;
    if (startDate && dateStr < startDate) return false;
    if (endDate && dateStr > endDate) return false;
    return true;
  };

  const vendas = db.vendas.filter((v) => v.status !== 'cancelado' && matchPeriod(v.data));
  const compras = db.compras.filter((c) => matchPeriod(c.data));
  const despesas = db.despesas.filter((d) => matchPeriod(d.data));

  const totalEntradas = vendas.reduce((acc, v) => acc + (Number(v.liquido) || 0), 0);
  const totalTaxasCartao = vendas.reduce((acc, v) => acc + (Number(v.taxaCartao) || 0), 0);
  const totalCompras = compras.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
  const totalDespesas = despesas.reduce((acc, d) => acc + (Number(d.valor) || 0), 0);
  const totalSaidas = totalCompras + totalDespesas;
  const saldoFinal = totalEntradas - totalSaidas;
  const margem = totalEntradas > 0 ? Math.round((saldoFinal / totalEntradas) * 100) : 0;

  const porCategoria = {};
  compras.forEach((c) => {
    const cat = c.subcategoria ? `${c.categoria || 'Compras'} › ${c.subcategoria}` : (c.categoria || 'Compras');
    porCategoria[cat] = (porCategoria[cat] || 0) + (Number(c.total) || 0);
  });
  despesas.forEach((d) => {
    const cat = d.subcategoria ? `${d.categoria || 'Despesas'} › ${d.subcategoria}` : (d.categoria || 'Despesas');
    porCategoria[cat] = (porCategoria[cat] || 0) + (Number(d.valor) || 0);
  });
  if (totalTaxasCartao > 0) {
    porCategoria['Taxas de Cartão (Vendas)'] = totalTaxasCartao;
  }

  const categoriasOrdenadas = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);

  return { vendas, compras, despesas, totalEntradas, totalTaxasCartao, totalSaidas, saldoFinal, margem, categoriasOrdenadas };
}

export function renderBalanco() {
  const container = document.getElementById('view-balanco');
  if (!container) return;

  const data = getFilteredData();
  const isAllPeriod = !startDate && !endDate;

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
      <div class="toolbar-filters" style="align-items: center;">
        <label style="font-size: 12px; font-weight: 600; color: var(--text-secondary);">De:</label>
        <input type="date" class="filter-select" id="balanco-start" value="${startDate}" />
        <label style="font-size: 12px; font-weight: 600; color: var(--text-secondary);">Até:</label>
        <input type="date" class="filter-select" id="balanco-end" value="${endDate}" />
        <button class="btn-secondary" id="btn-balanco-mes">Mês atual</button>
        <button class="btn-secondary" id="btn-balanco-all">${isAllPeriod ? 'Tudo (ativo)' : 'Todo o período'}</button>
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

  container.querySelector('#balanco-start')?.addEventListener('change', (e) => {
    startDate = e.target.value;
    renderBalanco();
  });

  container.querySelector('#balanco-end')?.addEventListener('change', (e) => {
    endDate = e.target.value;
    renderBalanco();
  });

  container.querySelector('#btn-balanco-mes')?.addEventListener('click', () => {
    const r = getCurrentMonthRange();
    startDate = r.start;
    endDate = r.end;
    renderBalanco();
  });

  container.querySelector('#btn-balanco-all')?.addEventListener('click', () => {
    startDate = '';
    endDate = '';
    renderBalanco();
  });

  container.querySelector('#btn-export-pdf')?.addEventListener('click', () => exportBalancoPDF(data));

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
  const emp = db.empresa || {};
  const tituloEmpresa = emp.nome ? `${emp.nome} — Balanço Financeiro` : 'LERP — Balanço Financeiro';

  let periodoLabel = 'Todo o período';
  if (startDate && endDate) periodoLabel = `${formatDateBR(startDate)} até ${formatDateBR(endDate)}`;
  else if (startDate) periodoLabel = `A partir de ${formatDateBR(startDate)}`;
  else if (endDate) periodoLabel = `Até ${formatDateBR(endDate)}`;

  // Faixa superior moderna em Indigo
  doc.setFillColor(79, 70, 229);
  doc.rect(0, 0, 210, 10, 'F');

  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text(tituloEmpresa, 14, 22);

  let y = 28;
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);

  const infoFiscal = [
    emp.documento ? `CPF/CNPJ: ${emp.documento}` : '',
    emp.ie ? `IE: ${emp.ie}` : '',
    emp.telefone ? `Tel: ${emp.telefone}` : '',
  ].filter(Boolean).join('  |  ');

  if (infoFiscal) {
    doc.text(infoFiscal, 14, y);
    y += 5;
  }

  const infoEnd = [emp.endereco, emp.cep ? `CEP: ${emp.cep}` : ''].filter(Boolean).join(' — ');
  if (infoEnd) {
    doc.text(infoEnd, 14, y);
    y += 5;
  }

  doc.text(`Período: ${periodoLabel}  |  Gerado em: ${new Date().toLocaleDateString('pt-BR')}`, 14, y);
  y += 6;

  const resumoBody = [
    ['Entradas (Vendas Líquidas)', formatBRL(data.totalEntradas)],
    ['Saídas (Compras + Despesas)', formatBRL(data.totalSaidas)],
    ['Balanço Final', formatBRL(data.saldoFinal)],
    ['Margem Líquida', `${data.margem}%`],
  ];
  if (data.totalTaxasCartao > 0) {
    resumoBody.splice(1, 0, ['Taxas de Cartão (descontadas nas vendas)', formatBRL(data.totalTaxasCartao)]);
  }

  autoTable(doc, {
    startY: y,
    head: [['Resumo Financeiro', 'Valor']],
    body: resumoBody,
    theme: 'grid',
    headStyles: { fillColor: [79, 70, 229] },
  });

  if (data.categoriasOrdenadas.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 10,
      head: [['Categoria / Subcategoria', 'Valor', '% das Saídas']],
      body: data.categoriasOrdenadas.map(([cat, val]) => [
        cat,
        formatBRL(val),
        `${data.totalSaidas > 0 ? Math.round((val / data.totalSaidas) * 100) : 0}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [79, 70, 229] },
    });
  }

  if (data.vendas.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 10,
      head: [['Pedido', 'Data', 'Cliente', 'Pgto / Canal', 'Taxa Cartão', 'Líquido']],
      body: data.vendas.map((v) => [
        v.numero,
        formatDateBR(v.data),
        v.clienteNome,
        `${v.pagamento || 'PIX'} (${v.canal})`,
        v.taxaCartao ? formatBRL(v.taxaCartao) : '—',
        formatBRL(v.liquido),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [79, 70, 229] },
    });
  }

  // Rodapé em todas as páginas
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, 284, 196, 284);
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'LERP - Gestão Simples e Inteligente - desenvolvido por Caio Leal | Contato: (11) 96637-2547',
      105,
      290,
      { align: 'center' }
    );
  }

  const fileSuffix = startDate && endDate ? `${startDate}_a_${endDate}` : 'geral';
  doc.save(`balanco-lerp-${fileSuffix}.pdf`);
}