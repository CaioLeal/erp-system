/* ==========================================================================
   BALANÇO & PDF — REGIME DE CAIXA (SÓ BAIXADOS), TOP COMPRADORES E MÉDIAS
   ========================================================================== */

import Chart from 'chart.js/auto';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { db, subscribe, formatBRL } from './store.js';
import { esc } from './security.js';
import { isVendaPaga, isCompraPaga, isDespesaPaga } from './contas.js';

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

function getFilteredData() {
  const matchPeriod = (dateStr) => {
    if (!dateStr) return !startDate && !endDate;
    if (startDate && dateStr < startDate) return false;
    if (endDate && dateStr > endDate) return false;
    return true;
  };

  // Só entram no Balanço os lançamentos pagos/baixados (pedidos antigos já entram automaticamente)
  const vendas = db.vendas.filter(
    (v) => v.status !== 'cancelado' && isVendaPaga(v) && matchPeriod(v.dataPagamento || v.data)
  );
  const compras = db.compras.filter(
    (c) => c.status !== 'cancelado' && isCompraPaga(c) && matchPeriod(c.dataPagamento || c.data)
  );
  const despesas = db.despesas.filter(
    (d) => isDespesaPaga(d) && matchPeriod(d.dataPagamento || d.data)
  );

  const totalEntradas = vendas.reduce((acc, v) => acc + (Number(v.liquido) || 0), 0);
  const totalTaxasCartao = vendas.reduce((acc, v) => acc + (Number(v.taxaCartao) || 0), 0);
  const totalCompras = compras.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
  const totalDespesas = despesas.reduce((acc, d) => acc + (Number(d.valor) || 0), 0);
  const totalSaidas = totalCompras + totalDespesas;
  const saldoFinal = totalEntradas - totalSaidas;
  const margem = totalEntradas > 0 ? Math.round((saldoFinal / totalEntradas) * 100) : 0;

  // Médias semanais e Ticket Médio
  const semanas = calcWeeksInPeriod(vendas);
  const mediaSemanalValor = totalEntradas / semanas;
  const mediaSemanalQtd = vendas.length / semanas;
  const ticketMedio = vendas.length > 0 ? totalEntradas / vendas.length : 0;

  // Top Compradores (valor e nº de pedidos)
  const clientesMap = {};
  vendas.forEach((v) => {
    const nome = (v.clienteNome || 'Cliente avulso').trim();
    if (!clientesMap[nome]) clientesMap[nome] = { nome, valor: 0, pedidos: 0 };
    clientesMap[nome].valor += Number(v.liquido) || 0;
    clientesMap[nome].pedidos += 1;
  });
  const topCompradores = Object.values(clientesMap)
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 6);

  // Top Produtos Vendidos
  const prodMap = {};
  vendas.forEach((v) => {
    (v.itens || []).forEach((it) => {
      const prodObj = db.produtos.find((p) => p.id === it.produtoId);
      const nome = it.produtoNome || prodObj?.nome || 'Produto';
      if (!prodMap[nome]) prodMap[nome] = { nome, qtd: 0, total: 0 };
      const q = Number(it.qtd) || 0;
      prodMap[nome].qtd += q;
      prodMap[nome].total += q * (Number(it.precoUnit) || 0);
    });
  });
  const topProdutos = Object.values(prodMap)
    .sort((a, b) => b.qtd - a.qtd)
    .slice(0, 6);

  // Gastos por Categoria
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
    porCategoria['Taxas de Cartão'] = totalTaxasCartao;
  }
  const categoriasOrdenadas = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);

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
  };
}

export function renderBalanco() {
  const container = document.getElementById('view-balanco');
  if (!container) return;

  const data = getFilteredData();
  const isAllPeriod = !startDate && !endDate;

  container.innerHTML = `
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
        <button class="btn-secondary" id="btn-balanco-mes">Mês atual</button>
        <button class="btn-secondary" id="btn-balanco-all">${isAllPeriod ? 'Tudo (ativo)' : 'Todo o período'}</button>
      </div>
    </div>

    <!-- Linha de 6 KPIs compactos -->
    <div class="balanco-kpis balanco-kpis-6">
      <div class="balanco-kpi-card">
        <span>Entradas (Líquido)</span>
        <strong class="text-positive">${formatBRL(data.totalEntradas)}</strong>
        <small>${data.vendas.length} pedido(s)</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Saídas Totais</span>
        <strong class="text-negative">${formatBRL(data.totalSaidas)}</strong>
        <small>Compras + Despesas</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Balanço Final</span>
        <strong class="${data.saldoFinal >= 0 ? 'text-positive' : 'text-negative'}">${formatBRL(data.saldoFinal)}</strong>
        <small>Margem: ${data.margem}%</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Média Semanal (R$)</span>
        <strong>${formatBRL(data.mediaSemanalValor)}</strong>
        <small>por semana no período</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Média Semanal (Qtd)</span>
        <strong>${data.mediaSemanalQtd.toFixed(1).replace('.', ',')}</strong>
        <small>pedidos / semana</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Ticket Médio</span>
        <strong>${formatBRL(data.ticketMedio)}</strong>
        <small>por pedido vendido</small>
      </div>
    </div>

    <!-- Bento Grid 3 colunas no desktop -->
    <div class="balanco-bento">
      <article class="card balanco-card-compact">
        <h2 class="card-title">Onde o dinheiro foi gasto</h2>
        ${
          data.categoriasOrdenadas.length === 0
            ? `<div class="empty-state compact">Sem gastos neste período.</div>`
            : `<div class="pie-canvas-wrap compact"><canvas id="balanco-pie-chart"></canvas></div>`
        }
      </article>

      <article class="card balanco-card-compact">
        <h2 class="card-title">Top Compradores</h2>
        ${
          data.topCompradores.length === 0
            ? `<div class="empty-state compact">Sem vendas neste período.</div>`
            : `
          <div class="rank-list">
            ${data.topCompradores
              .map(
                (c, i) => `
              <div class="rank-item">
                <div class="rank-left">
                  <span class="rank-pos">${i + 1}º</span>
                  <div>
                    <strong>${esc(c.nome)}</strong>
                    <small>${c.pedidos} pedido(s)</small>
                  </div>
                </div>
                <strong class="text-positive">${formatBRL(c.valor)}</strong>
              </div>
            `
              )
              .join('')}
          </div>
        `
        }
      </article>

      <article class="card balanco-card-compact">
        <h2 class="card-title">Produtos Mais Vendidos</h2>
        ${
          data.topProdutos.length === 0
            ? `<div class="empty-state compact">Sem produtos vendidos no período.</div>`
            : `
          <div class="rank-list">
            ${data.topProdutos
              .map(
                (p, i) => `
              <div class="rank-item">
                <div class="rank-left">
                  <span class="rank-pos">${i + 1}º</span>
                  <div>
                    <strong>${esc(p.nome)}</strong>
                    <small>${p.qtd} un. vendida(s)</small>
                  </div>
                </div>
                <strong>${formatBRL(p.total)}</strong>
              </div>
            `
              )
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
          legend: { position: 'bottom', labels: { boxWidth: 9, font: { size: 10.5 } } },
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
    ['Entradas (Vendas Líquidas)', `${formatBRL(data.totalEntradas)} (${data.vendas.length} pedidos)`],
    ['Saídas (Compras + Despesas)', formatBRL(data.totalSaidas)],
    ['Balanço Final / Margem', `${formatBRL(data.saldoFinal)} (${data.margem}%)`],
    ['Média Semanal', `${formatBRL(data.mediaSemanalValor)} • ${data.mediaSemanalQtd.toFixed(1).replace('.', ',')} pedidos/sem`],
    ['Ticket Médio', formatBRL(data.ticketMedio)],
  ];
  if (data.totalTaxasCartao > 0) {
    resumoBody.splice(1, 0, ['Taxas de Cartão (Vendas)', formatBRL(data.totalTaxasCartao)]);
  }

  autoTable(doc, {
    startY: y,
    head: [['Resumo Financeiro', 'Resultado']],
    body: resumoBody,
    theme: 'grid',
    headStyles: { fillColor: [79, 70, 229] },
  });

  if (data.topCompradores.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 8,
      head: [['Top Compradores', 'Pedidos', 'Total Comprado']],
      body: data.topCompradores.map((c) => [c.nome, String(c.pedidos), formatBRL(c.valor)]),
      theme: 'striped',
      headStyles: { fillColor: [79, 70, 229] },
    });
  }

  if (data.categoriasOrdenadas.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 8,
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