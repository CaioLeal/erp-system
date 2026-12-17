/* ==========================================================================
   CONTAS A RECEBER & PAGAR — BAIXA POR PARCELA ESTILO BLING
   ========================================================================== */

import { db, saveState, subscribe, formatBRL } from './store.js';
import { esc } from './security.js';
import { renderVendas } from './vendas.js';
import { renderCompras } from './compras.js';
import { renderDespesas } from './despesas.js';
import { uiConfirm } from './dialogs.js';
import { hasParcelas, syncPedidoComParcelas, todayISO } from './parcelas.js';

/* ==========================================================================
   ESTADO & HELPERS DE STATUS
   ========================================================================== */

let activeTab = 'receber'; // 'receber' | 'pagar' | 'baixados'
let searchTerm = '';

function formatDateBR(iso) {
  if (!iso) return '—';
  return iso.split('-').reverse().join('/');
}

export function isVendaPaga(v) {
  if (v.status === 'cancelado') return false;
  if (hasParcelas(v)) return v.parcelas.every((p) => p.status === 'pago');
  if (!v.statusPagamento) return true;
  return v.statusPagamento === 'pago';
}

export function isCompraPaga(c) {
  if (c.status === 'cancelado') return false;
  if (hasParcelas(c)) return c.parcelas.every((p) => p.status === 'pago');
  if (!c.statusPagamento) return c.status !== 'pendente';
  return c.statusPagamento === 'pago';
}

export function isDespesaPaga(d) {
  return d.status !== 'pendente';
}

/* ==========================================================================
   INICIALIZAÇÃO
   ========================================================================== */

export function initContas() {
  renderContas();
  subscribe(() => {
    const view = document.getElementById('view-contas');
    if (view?.classList.contains('active')) renderContas();
  });
}

/* ==========================================================================
   DESDOBRAMENTO DE LANÇAMENTOS (PARCELA A PARCELA OU PAGAMENTO ÚNICO)
   ========================================================================== */

function getAllLancamentos() {
  const receber = [];
  const pagar = [];
  const baixados = [];

  db.vendas.forEach((v) => {
    if (v.status === 'cancelado') return;

    if (hasParcelas(v)) {
      const totalN = v.parcelas.length;
      v.parcelas.forEach((p, idx) => {
        const pago = p.status === 'pago';
        const parcLabel = totalN > 1 ? ` • Parcela ${p.numero || idx + 1}/${totalN}` : '';
        const item = {
          origem: 'venda',
          id: v.id,
          parcelaId: p.id,
          tipo: 'entrada',
          titulo: `${v.numero || 'Pedido'} • ${v.clienteNome || 'Cliente avulso'}${parcLabel}`,
          sub: [v.canal || 'Direto', p.pagamento || v.pagamento || 'PIX', p.obs || ''].filter(Boolean).join(' • '),
          previsao: p.vencimento || v.data || '',
          dataBaixa: p.dataPagamento || p.vencimento || v.data || '',
          valor: Number(p.valor) || 0,
          pago,
        };
        if (pago) baixados.push(item);
        else receber.push(item);
      });
      return;
    }

    const pago = isVendaPaga(v);
    const item = {
      origem: 'venda',
      id: v.id,
      parcelaId: '',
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

    if (hasParcelas(c)) {
      const totalN = c.parcelas.length;
      c.parcelas.forEach((p, idx) => {
        const pago = p.status === 'pago';
        const parcLabel = totalN > 1 ? ` • Parcela ${p.numero || idx + 1}/${totalN}` : '';
        const item = {
          origem: 'compra',
          id: c.id,
          parcelaId: p.id,
          tipo: 'saida',
          titulo: `Compra ${c.numero || ''} • ${c.fornecedorNome || 'Fornecedor'}${parcLabel}`.trim(),
          sub: [c.categoria || 'Compras', p.pagamento || c.pagamento || 'PIX', p.obs || c.descricao || '—']
            .filter(Boolean)
            .join(' • '),
          previsao: p.vencimento || c.data || '',
          dataBaixa: p.dataPagamento || p.vencimento || c.data || '',
          valor: Number(p.valor) || 0,
          pago,
        };
        if (pago) baixados.push(item);
        else pagar.push(item);
      });
      return;
    }

    const pago = isCompraPaga(c);
    const item = {
      origem: 'compra',
      id: c.id,
      parcelaId: '',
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
      parcelaId: '',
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

/* ==========================================================================
   RENDERIZAÇÃO PRINCIPAL
   ========================================================================== */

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
        <p class="subtitle">Dê baixa nas parcelas e pagamentos confirmados para que entrem no Balanço do mês correspondente.</p>
      </div>
    </header>

    <div class="contas-kpis">
      <div class="balanco-kpi-card">
        <span>A Receber (Vendas)</span>
        <strong class="text-positive">${formatBRL(totalReceber)}</strong>
        <small>${receber.length} lançamento(s) em aberto</small>
      </div>
      <div class="balanco-kpi-card">
        <span>A Pagar (Compras + Despesas)</span>
        <strong class="text-negative">${formatBRL(totalPagar)}</strong>
        <small>${pagar.length} lançamento(s) em aberto</small>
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
        <input type="text" id="search-contas" placeholder="Buscar cliente, fornecedor, parcela ou pedido..." value="${esc(searchTerm)}" />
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
              <th>${activeTab === 'baixados' ? 'Data da Baixa' : 'Vencimento'}</th>
              <th>Descrição / Parcela</th>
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
                      ${item.pago && item.previsao && item.previsao !== item.dataBaixa ? `<div class="cell-sub">Venc: ${formatDateBR(item.previsao)}</div>` : ''}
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
                          ? `<button class="btn-baixa" data-baixa-origem="${esc(item.origem)}" data-baixa-id="${esc(item.id)}" data-baixa-prc="${esc(item.parcelaId || '')}">
                               <span class="material-symbols-rounded">check_circle</span>
                               Dar baixa
                             </button>`
                          : `<button class="btn-secondary" style="padding:6px 11px; font-size:12px;" data-estornar-origem="${esc(item.origem)}" data-estornar-id="${esc(item.id)}" data-estornar-prc="${esc(item.parcelaId || '')}">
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
    btn.addEventListener('click', () =>
      openBaixaModal(btn.dataset.baixaOrigem, btn.dataset.baixaId, btn.dataset.baixaPrc || '')
    );
  });

  container.querySelectorAll('[data-estornar-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Estornar lançamento',
        message: 'Voltar este pagamento/parcela para pendente? Ele sairá do Balanço até receber baixa novamente.',
        confirmText: 'Estornar',
        danger: true,
      });
      if (!ok) return;
      estornarConta(btn.dataset.estornarOrigem, btn.dataset.estornarId, btn.dataset.estornarPrc || '');
    });
  });
}

/* ==========================================================================
   BAIXA & ESTORNO (INDIVIDUAL POR PARCELA OU PEDIDO INTEIRO)
   ========================================================================== */

function openBaixaModal(origem, id, parcelaId = '') {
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
        if (parcelaId && hasParcelas(v)) {
          const p = v.parcelas.find((x) => x.id === parcelaId);
          if (p) {
            p.status = 'pago';
            p.dataPagamento = dataPagamento;
          }
          syncPedidoComParcelas(v);
        } else {
          v.statusPagamento = 'pago';
          v.dataPagamento = dataPagamento;
        }
      }
      renderVendas();
    } else if (origem === 'compra') {
      const c = db.compras.find((x) => x.id === id);
      if (c) {
        if (parcelaId && hasParcelas(c)) {
          const p = c.parcelas.find((x) => x.id === parcelaId);
          if (p) {
            p.status = 'pago';
            p.dataPagamento = dataPagamento;
          }
          syncPedidoComParcelas(c);
        } else {
          c.statusPagamento = 'pago';
          c.dataPagamento = dataPagamento;
        }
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

function estornarConta(origem, id, parcelaId = '') {
  if (origem === 'venda') {
    const v = db.vendas.find((x) => x.id === id);
    if (v) {
      if (parcelaId && hasParcelas(v)) {
        const p = v.parcelas.find((x) => x.id === parcelaId);
        if (p) {
          p.status = 'pendente';
          p.dataPagamento = '';
        }
        syncPedidoComParcelas(v);
      } else {
        v.statusPagamento = 'pendente';
        v.dataPagamento = '';
      }
    }
    renderVendas();
  } else if (origem === 'compra') {
    const c = db.compras.find((x) => x.id === id);
    if (c) {
      if (parcelaId && hasParcelas(c)) {
        const p = c.parcelas.find((x) => x.id === parcelaId);
        if (p) {
          p.status = 'pendente';
          p.dataPagamento = '';
        }
        syncPedidoComParcelas(c);
      } else {
        c.statusPagamento = 'pendente';
        c.dataPagamento = '';
      }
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