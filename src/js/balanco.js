/* ==========================================================================
   BALANÇO & PDF — MORPHING FLUIDO, ODÔMETRO NUMÉRICO E RANKINGS ANIMADOS
   ========================================================================== */

import Chart from 'chart.js/auto';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { db, subscribe, formatBRL } from './store.js';
import { esc } from './security.js';
import { isVendaPaga, isCompraPaga, isDespesaPaga } from './contas.js';
import { animateNumber, pulseTopBar } from './motion.js';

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
let pieChartInstance = null;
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

export function initBalanco() {
  renderBalanco(false);
  subscribe(() => {
    const view = document.getElementById('view-balanco');
    if (view?.classList.contains('active')) renderBalanco(true);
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

  const semanas = calcWeeksInPeriod(vendas);
  const mediaSemanalValor = totalEntradas / semanas;
  const mediaSemanalQtd = vendas.length / semanas;
  const ticketMedio = vendas.length > 0 ? totalEntradas / vendas.length : 0;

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

  container.querySelector('#btn-export-pdf')?.addEventListener('click', () => {
    if (latestData) exportBalancoPDF(latestData);
  });
}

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

  // Sincroniza inputs e estado visual das pílulas de período
  const startEl = container.querySelector('#balanco-start');
  const endEl = container.querySelector('#balanco-end');
  if (startEl && startEl.value !== startDate) startEl.value = startDate;
  if (endEl && endEl.value !== endDate) endEl.value = endDate;

  container.querySelectorAll('.balanco-period-pill').forEach((btn) => {
    btn.classList.toggle('active-period', btn.dataset.preset === activePreset);
  });

  // Atualiza os 6 KPIs com odômetro suave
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

  // Top Compradores com barra proporcional animada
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
                <div class="rank-item" style="animation-delay: ${i * 0.05}s;">
                  <span class="rank-bar" style="width:${pct}%; animation-delay: ${0.08 + i * 0.06}s;"></span>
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

  // Top Produtos com barra proporcional animada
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
                <div class="rank-item" style="animation-delay: ${i * 0.05}s;">
                  <span class="rank-bar" style="width:${pct}%; animation-delay: ${0.08 + i * 0.06}s;"></span>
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

  // Gráfico de Rosca com Morphing In-Place (sem destruir/piscar)
  const pieEmpty = container.querySelector('#balanco-pie-empty');
  const pieWrap = container.querySelector('#balanco-pie-wrap');
  const canvas = container.querySelector('#balanco-pie-chart');

  if (data.categoriasOrdenadas.length === 0) {
    if (pieEmpty) pieEmpty.style.display = '';
    if (pieWrap) pieWrap.style.display = 'none';
  } else {
    if (pieEmpty) pieEmpty.style.display = 'none';
    if (pieWrap) pieWrap.style.display = 'flex';

    const labels = data.categoriasOrdenadas.map(([cat]) => cat);
    const values = data.categoriasOrdenadas.map(([, val]) => val);
    const colors = data.categoriasOrdenadas.map((_, i) => PIE_COLORS[i % PIE_COLORS.length]);

    if (pieChartInstance && pieChartInstance.canvas === canvas) {
      pieChartInstance.data.labels = labels;
      pieChartInstance.data.datasets[0].data = values;
      pieChartInstance.data.datasets[0].backgroundColor = colors;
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
            legend: { position: 'bottom', labels: { boxWidth: 9, font: { size: 10.5 }, color: '#0a0c0b' } },
          },
        },
      });
    }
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

  // Faixa superior #01ff5f + cabeçalhos em preto carbono
  doc.setFillColor(1, 255, 95);
  doc.rect(0, 0, 210, 10, 'F');

  doc.setFontSize(17);
  doc.setTextColor(10, 12, 11);
  doc.text(tituloEmpresa, 14, 22);

  let y = 28;
  doc.setFontSize(9.5);
  doc.setTextColor(63, 71, 67);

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
    headStyles: { fillColor: [10, 12, 11], textColor: [1, 255, 95] },
  });

  if (data.topCompradores.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 8,
      head: [['Top Compradores', 'Pedidos', 'Total Comprado']],
      body: data.topCompradores.map((c) => [c.nome, String(c.pedidos), formatBRL(c.valor)]),
      theme: 'striped',
      headStyles: { fillColor: [10, 12, 11], textColor: [255, 255, 255] },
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
      headStyles: { fillColor: [10, 12, 11], textColor: [255, 255, 255] },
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