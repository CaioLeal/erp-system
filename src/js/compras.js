/* ==========================================================================
   PEDIDOS DE COMPRA — INSUMOS, ALHO, POTES E FORNECEDORES
   ========================================================================== */

import { db, saveState, uid, formatBRL } from './store.js';
import { attachAutocomplete, attachMoneyMask, parseMoney } from './masks.js';

let searchTerm = '';

export function initCompras() {
  renderCompras();
}

export function renderCompras() {
  const container = document.getElementById('view-compras');
  if (!container) return;

  const filtradas = db.compras.filter((c) => {
    const q = searchTerm.toLowerCase();
    return (
      (c.fornecedorNome || '').toLowerCase().includes(q) ||
      (c.descricao || '').toLowerCase().includes(q) ||
      (c.categoria || '').toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Pedidos de Compra</h1>
        <p class="subtitle">Compras de alho, potes, tampas, rótulos e insumos com fornecedores.</p>
      </div>
      <button class="btn-primary" id="btn-nova-compra">+ Novo pedido de compra</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-compras" placeholder="Buscar por fornecedor, item ou categoria..." value="${searchTerm}" />
      </div>
    </div>

    ${
      filtradas.length === 0
        ? `<div class="empty-state">Nenhum pedido de compra registrado. Clique em <strong>+ Novo pedido de compra</strong>.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Data</th>
              <th>Fornecedor / Itens</th>
              <th>Categoria</th>
              <th>Total</th>
              <th>Status</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtradas
              .map((c) => {
                const dataFmt = c.data ? c.data.split('-').reverse().join('/') : '—';
                const cls = c.status === 'recebido' ? 'status-entregue' : 'status-aberto';
                const label = c.status === 'recebido' ? 'Recebido' : 'Pendente';
                return `
                  <tr>
                    <td>${dataFmt}</td>
                    <td>
                      <div class="cell-main">${c.fornecedorNome}</div>
                      <div class="cell-sub">${c.descricao || '—'}</div>
                    </td>
                    <td><span class="badge">${c.categoria}</span></td>
                    <td><strong class="text-negative">${formatBRL(c.total)}</strong></td>
                    <td><span class="status-badge ${cls}">${label}</span></td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-edit-compra="${c.id}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-compra="${c.id}" title="Excluir">
                          <span class="material-symbols-rounded">delete</span>
                        </button>
                      </div>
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

  container.querySelector('#btn-nova-compra')?.addEventListener('click', () => openCompraModal());

  const searchInput = container.querySelector('#search-compras');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderCompras();
    const el = document.getElementById('search-compras');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelectorAll('[data-edit-compra]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const compra = db.compras.find((c) => c.id === btn.dataset.editCompra);
      if (compra) openCompraModal(compra);
    });
  });

  container.querySelectorAll('[data-del-compra]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!confirm('Excluir este pedido de compra?')) return;
      db.compras = db.compras.filter((c) => c.id !== btn.dataset.delCompra);
      saveState();
      renderCompras();
    });
  });
}

function openCompraModal(compra = null) {
  const hoje = new Date().toISOString().slice(0, 10);
  let descontoTipo = compra?.descontoTipo || 'R$';

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <h2>${compra ? 'Editar pedido de compra' : 'Novo pedido de compra'}</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-compra">
        <div class="form-grid">
          <div class="form-field full">
            <label>Fornecedor *</label>
            <input name="fornecedorNome" id="compra-forn-input" autocomplete="off" required value="${compra?.fornecedorNome || ''}" placeholder="Digite para buscar fornecedor..." />
          </div>
          <div class="form-field">
            <label>Categoria</label>
            <select name="categoria" id="compra-categoria">
              ${['Matéria-prima (Alho)', 'Potes & Embalagens', 'Rótulos & Adesivos', 'Óleo / Temperos', 'Outros']
                .map((opt) => `<option value="${opt}" ${compra?.categoria === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label>Data da compra</label>
            <input name="data" type="date" value="${compra?.data || hoje}" required />
          </div>
          <div class="form-field full">
            <label>Descrição dos itens *</label>
            <input name="descricao" required value="${compra?.descricao || ''}" placeholder="Ex: 10kg alho descascado + 50 potes 240ml" />
          </div>
          <div class="form-field">
            <label>Valor bruto</label>
            <input id="compra-bruto" type="text" value="${compra?.bruto ?? 0}" />
          </div>
          <div class="form-field">
            <label>Desconto</label>
            <div class="input-toggle-group">
              <input id="compra-desconto" type="text" value="${compra?.descontoValor ?? 0}" />
              <div class="unit-toggle" id="toggle-compra-desc">
                <button type="button" data-unit="R$" class="${descontoTipo === 'R$' ? 'active' : ''}">R$</button>
                <button type="button" data-unit="%" class="${descontoTipo === '%' ? 'active' : ''}">%</button>
              </div>
            </div>
          </div>
          <div class="form-field full">
            <label>Status</label>
            <select name="status">
              <option value="recebido" ${(compra?.status || 'recebido') === 'recebido' ? 'selected' : ''}>Recebido / Pago</option>
              <option value="pendente" ${compra?.status === 'pendente' ? 'selected' : ''}>Pendente</option>
            </select>
          </div>
        </div>

        <div class="order-summary" style="grid-template-columns: 1fr 1fr;">
          <div><span>Desconto</span><strong id="compra-sum-desc">R$ 0,00</strong></div>
          <div><span>Total da compra</span><strong class="text-negative" id="compra-sum-total">R$ 0,00</strong></div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Cancelar</button>
          <button type="submit" class="btn-primary">Salvar compra</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  const fornInput = backdrop.querySelector('#compra-forn-input');
  const catSelect = backdrop.querySelector('#compra-categoria');
  const brutoInput = backdrop.querySelector('#compra-bruto');
  const descInput = backdrop.querySelector('#compra-desconto');

  attachAutocomplete(
    fornInput,
    () => db.fornecedores.map((f) => ({ label: f.nome, sub: f.categoria, categoria: f.categoria })),
    (chosen) => { if (chosen.categoria) catSelect.value = chosen.categoria; }
  );

  function calc() {
    const bruto = parseMoney(brutoInput.value);
    const dVal = parseMoney(descInput.value);
    const desconto = descontoTipo === '%' ? (bruto * dVal) / 100 : dVal;
    const total = Math.max(0, bruto - desconto);
    backdrop.querySelector('#compra-sum-desc').textContent = formatBRL(desconto);
    backdrop.querySelector('#compra-sum-total').textContent = formatBRL(total);
    return { bruto, desconto, descontoValor: dVal, total };
  }

  attachMoneyMask(brutoInput, calc);

  const formatDesc = () => {
    const val = parseMoney(descInput.value);
    descInput.value = descontoTipo === 'R$' ? formatBRL(val) : `${val}%`;
  };
  formatDesc();
  descInput.addEventListener('focus', () => {
    const val = parseMoney(descInput.value);
    descInput.value = val ? String(val).replace('.', ',') : '';
    descInput.select();
  });
  descInput.addEventListener('input', calc);
  descInput.addEventListener('blur', () => { formatDesc(); calc(); });

  backdrop.querySelectorAll('#toggle-compra-desc button').forEach((btn) => {
    btn.addEventListener('click', () => {
      descontoTipo = btn.dataset.unit;
      backdrop.querySelectorAll('#toggle-compra-desc button').forEach((b) => b.classList.toggle('active', b === btn));
      formatDesc();
      calc();
    });
  });

  calc();

  backdrop.querySelector('#form-compra').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const t = calc();

    const payload = {
      fornecedorNome: raw.fornecedorNome.trim(),
      categoria: raw.categoria,
      data: raw.data,
      descricao: raw.descricao.trim(),
      status: raw.status,
      descontoTipo,
      descontoValor: t.descontoValor,
      desconto: t.desconto,
      bruto: t.bruto,
      total: t.total,
    };

    if (compra) {
      Object.assign(compra, payload);
    } else {
      db.compras.unshift({ id: uid('cmp'), createdAt: new Date().toISOString(), ...payload });
    }

    saveState();
    renderCompras();
    close();
  });
}