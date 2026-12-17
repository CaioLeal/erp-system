/* ==========================================================================
   CONTAS A RECEBER & PAGAR — BAIXA FINANCEIRA ESTILO BLING
   ========================================================================== */

import { db, saveState, subscribe, formatBRL } from './store.js';
import { esc } from './security.js';
import { renderVendas } from './vendas.js';
import { renderCompras } from './compras.js';
import { renderDespesas } from './despesas.js';
import { uiConfirm } from './dialogs.js';

let activeTab = 'receber'; // 'receber' | 'pagar' | 'baixados'
let searchTerm = '';

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateBR(iso) {
  if (!iso) return '—';
  return iso.split('-').reverse().join('/');
}

export function isVendaPaga(v) {
  if (v.status === 'cancelado') return false;
  // Pedidos antigos (sem statusPagamento) continuam contando como pagos
  if (!v.statusPagamento) return true;
  return v.statusPagamento === 'pago';
}

export function isCompraPaga(c) {
  if (c.status === 'cancelado') return false;
  if (!c.statusPagamento) return c.status !== 'pendente';
  return c.statusPagamento === 'pago';
}

export function isDespesaPaga(d) {
  return d.status !== 'pendente';
}

export function initContas() {
  renderContas();
  subscribe(() => {
    const view = document.getElementById('view-contas');
    if (view?.classList.contains('active')) renderContas();
  });
}

function getAllLancamentos() {
  const receber = [];
  const pagar = [];
  const baixados = [];

  db.vendas.forEach((v) => {
    if (v.status === 'cancelado') return;
    const pago = isVendaPaga(v);
    const item = {
      origem: 'venda',
      id: v.id,
      tipo: 'entrada',
      titulo: `${v.numero || 'Pedido'} • ${v.clienteNome || 'Cliente avulso'}`,
      sub: `${v.canal || 'Direto'} • ${v.pagamento || 'PIX'}`,
      previsao: v.dataPrevisaoPagamento || v.dataPrevisaoEntrega || v.dataEntrega || v.data || '',
      dataBaixa: v.dataPagamento || v.data || '',
      valor: Number(v.liquido) || 0,
      pago,
    };
    if (pago) baixados.push(item);
    else receber.push(item);
  });

  db.compras.forEach((c) => {
    if (c.status === 'cancelado') return;
    const pago = isCompraPaga(c);
    const item = {
      origem: 'compra',
      id: c.id,
      tipo: 'saida',
      titulo: `Compra • ${c.fornecedorNome || 'Fornecedor'}`,
      sub: `${c.categoria || 'Compras'} • ${c.descricao || '—'}`,
      previsao: c.dataPrevisaoPagamento || c.dataPrevisaoEntrega || c.dataEntrega || c.data || '',
      dataBaixa: c.dataPagamento || c.data || '',
      valor: Number(c.total) || 0,
      pago,
    };
    if (pago) baixados.push(item);
    else pagar.push(item);
  });

  db.despesas.forEach((d) => {
    const pago = isDespesaPaga(d);
    const item = {
      origem: 'despesa',
      id: d.id,
      tipo: 'saida',
      titulo: `Despesa • ${d.descricao || 'Sem descrição'}`,
      sub: d.subcategoria ? `${d.categoria} › ${d.subcategoria}` : (d.categoria || 'Despesas'),
      previsao: d.data || '',
      dataBaixa: d.dataPagamento || d.data || '',
      valor: Number(d.valor) || 0,
      pago,
    };
    if (pago) baixados.push(item);
    else pagar.push(item);
  });

  receber.sort((a, b) => (a.previsao || '').localeCompare(b.previsao || ''));
  pagar.sort((a, b) => (a.previsao || '').localeCompare(b.previsao || ''));
  baixados.sort((a, b) => (b.dataBaixa || '').localeCompare(a.dataBaixa || ''));

  return { receber, pagar, baixados };
}

export function renderContas() {
  const container = document.getElementById('view-contas');
  if (!container) return;

  const hoje = todayISO();
  const { receber, pagar, baixados } = getAllLancamentos();

  const totalReceber = receber.reduce((acc, i) => acc + i.valor, 0);
  const totalPagar = pagar.reduce((acc, i) => acc + i.valor, 0);
  const atrasados = [...receber, ...pagar].filter((i) => i.previsao && i.previsao < hoje);
  const totalAtrasados = atrasados.reduce((acc, i) => acc + i.valor, 0);

  const listaBase = activeTab === 'receber' ? receber : activeTab === 'pagar' ? pagar : baixados;
  const q = searchTerm.toLowerCase();
  const lista = listaBase.filter(
    (i) => i.titulo.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q)
  );

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Contas a Receber & Pagar</h1>
        <p class="subtitle">Dê baixa nos pagamentos confirmados para que eles entrem no Balanço.</p>
      </div>
    </header>

    <div class="contas-kpis">
      <div class="balanco-kpi-card">
        <span>A Receber (Vendas)</span>
        <strong class="text-positive">${formatBRL(totalReceber)}</strong>
        <small>${receber.length} conta(s) em aberto</small>
      </div>
      <div class="balanco-kpi-card">
        <span>A Pagar (Compras + Despesas)</span>
        <strong class="text-negative">${formatBRL(totalPagar)}</strong>
        <small>${pagar.length} conta(s) em aberto</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Em Atraso</span>
        <strong style="color: var(--warning);">${formatBRL(totalAtrasados)}</strong>
        <small>${atrasados.length} vencida(s)</small>
      </div>
    </div>

    <div class="section-toolbar">
      <div class="contas-tabs">
        <button class="contas-tab ${activeTab === 'receber' ? 'active' : ''}" data-tab="receber">
          A Receber (${receber.length})
        </button>
        <button class="contas-tab ${activeTab === 'pagar' ? 'active' : ''}" data-tab="pagar">
          A Pagar (${pagar.length})
        </button>
        <button class="contas-tab ${activeTab === 'baixados' ? 'active' : ''}" data-tab="baixados">
          Baixados (${baixados.length})
        </button>
      </div>
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-contas" placeholder="Buscar cliente, fornecedor ou pedido..." value="${esc(searchTerm)}" />
      </div>
    </div>

    ${
      lista.length === 0
        ? `<div class="empty-state">Nenhuma conta encontrada nesta aba.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>${activeTab === 'baixados' ? 'Data da Baixa' : 'Previsão de Pagamento'}</th>
              <th>Descrição / Origem</th>
              <th>Valor</th>
              <th>Situação</th>
              <th style="text-align:right">Ação</th>
            </tr>
          </thead>
          <tbody>
            ${lista
              .map((item) => {
                const isLate = !item.pago && item.previsao && item.previsao < hoje;
                const isToday = !item.pago && item.previsao === hoje;
                let badgeHtml = `<span class="pay-badge pay-pago">Baixado</span>`;
                if (!item.pago) {
                  if (isLate) badgeHtml = `<span class="pay-badge pay-pendente">Atrasado</span>`;
                  else if (isToday) badgeHtml = `<span class="pay-badge pay-parcial">Vence hoje</span>`;
                  else badgeHtml = `<span class="badge">Previsto</span>`;
                }

                return `
                  <tr>
                    <td>
                      <div class="cell-main">${formatDateBR(item.pago ? item.dataBaixa : item.previsao)}</div>
                      ${item.pago && item.previsao && item.previsao !== item.dataBaixa ? `<div class="cell-sub">Prev: ${formatDateBR(item.previsao)}</div>` : ''}
                    </td>
                    <td>
                      <div class="cell-main">${esc(item.titulo)}</div>
                      <div class="cell-sub">${esc(item.sub)}</div>
                    </td>
                    <td>
                      <strong class="${item.tipo === 'entrada' ? 'text-positive' : 'text-negative'}">
                        ${item.tipo === 'entrada' ? '+' : '-'} ${formatBRL(item.valor)}
                      </strong>
                    </td>
                    <td>${badgeHtml}</td>
                    <td style="text-align:right">
                      ${
                        !item.pago
                          ? `<button class="btn-baixa" data-baixa-origem="${esc(item.origem)}" data-baixa-id="${esc(item.id)}">
                               <span class="material-symbols-rounded">check_circle</span>
                               Dar baixa
                             </button>`
                          : `<button class="btn-secondary" style="padding:6px 11px; font-size:12px;" data-estornar-origem="${esc(item.origem)}" data-estornar-id="${esc(item.id)}">
                               Estornar
                             </button>`
                      }
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `
    }
  `;

  container.querySelectorAll('.contas-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      renderContas();
    });
  });

  const searchInput = container.querySelector('#search-contas');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderContas();
    const el = document.getElementById('search-contas');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelectorAll('[data-baixa-id]').forEach((btn) => {
    btn.addEventListener('click', () => openBaixaModal(btn.dataset.baixaOrigem, btn.dataset.baixaId));
  });

  container.querySelectorAll('[data-estornar-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Estornar lançamento',
        message: 'Voltar esta conta para pendente? Ela sairá do Balanço até receber baixa novamente.',
        confirmText: 'Estornar',
        danger: true,
      });
      if (!ok) return;
      estornarConta(btn.dataset.estornarOrigem, btn.dataset.estornarId);
    });
  });
}

function openBaixaModal(origem, id) {
  const hoje = todayISO();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card" style="max-width: 420px;">
      <div class="modal-header">
        <h2>Confirmar baixa</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-baixa">
        <div class="form-field">
          <label>Data em que o pagamento foi ${origem === 'venda' ? 'recebido' : 'efetuado'} *</label>
          <input name="dataPagamento" type="date" value="${hoje}" required />
        </div>
        <p class="subtitle" style="margin-top: 10px; font-size: 12px;">
          Após dar baixa, este valor entra automaticamente no Balanço na data informada acima.
        </p>
        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Cancelar</button>
          <button type="submit" class="btn-primary">Confirmar baixa</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-baixa').addEventListener('submit', (e) => {
    e.preventDefault();
    const { dataPagamento } = Object.fromEntries(new FormData(e.target));

    if (origem === 'venda') {
      const v = db.vendas.find((x) => x.id === id);
      if (v) {
        v.statusPagamento = 'pago';
        v.dataPagamento = dataPagamento;
      }
      renderVendas();
    } else if (origem === 'compra') {
      const c = db.compras.find((x) => x.id === id);
      if (c) {
        c.statusPagamento = 'pago';
        c.dataPagamento = dataPagamento;
      }
      renderCompras();
    } else if (origem === 'despesa') {
      const d = db.despesas.find((x) => x.id === id);
      if (d) {
        d.status = 'pago';
        d.dataPagamento = dataPagamento;
      }
      renderDespesas();
    }

    saveState();
    renderContas();
    close();
  });
}

function estornarConta(origem, id) {
  if (origem === 'venda') {
    const v = db.vendas.find((x) => x.id === id);
    if (v) {
      v.statusPagamento = 'pendente';
      v.dataPagamento = '';
    }
    renderVendas();
  } else if (origem === 'compra') {
    const c = db.compras.find((x) => x.id === id);
    if (c) {
      c.statusPagamento = 'pendente';
      c.dataPagamento = '';
    }
    renderCompras();
  } else if (origem === 'despesa') {
    const d = db.despesas.find((x) => x.id === id);
    if (d) {
      d.status = 'pendente';
      d.dataPagamento = '';
    }
    renderDespesas();
  }

  saveState();
  renderContas();
}