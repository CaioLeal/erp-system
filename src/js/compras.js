/* ==========================================================================
   PEDIDOS DE COMPRA — PDF, PREVISÃO DE ENTREGA/PAGAMENTO, FINANCEIRO E DIALOGS
   ========================================================================== */

import { db, saveState, uid, formatBRL, getCategorias, addCategoriaOuSub } from './store.js';
import { attachAutocomplete, attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';
import { exportCompraPDF } from './pdf.js';
import { uiConfirm, uiPrompt } from './dialogs.js';
import './datepicker.js';

let searchTerm = '';
let filterPay = 'todos';

const COMPRA_STATUS_MAP = {
  recebido: { label: 'Recebido', cls: 'status-entregue' },
  pendente: { label: 'Aguardando', cls: 'status-aberto' },
  cancelado: { label: 'Cancelado', cls: 'status-cancelado' },
};

const COMPRA_PAY_MAP = {
  pendente: { label: 'A pagar', cls: 'pay-pendente' },
  pago: { label: 'Pago', cls: 'pay-pago' },
};

function getCompraPayStatus(c) {
  if (c.statusPagamento) return c.statusPagamento;
  return c.status === 'pendente' ? 'pendente' : 'pago';
}

function formatDateBR(iso) {
  if (!iso) return '—';
  return iso.split('-').reverse().join('/');
}

export function initCompras() {
  renderCompras();
}

export function renderCompras() {
  const container = document.getElementById('view-compras');
  if (!container) return;

  const filtradas = db.compras.filter((c) => {
    const q = searchTerm.toLowerCase();
    const matchText =
      (c.fornecedorNome || '').toLowerCase().includes(q) ||
      (c.descricao || '').toLowerCase().includes(q) ||
      (c.numero || '').toLowerCase().includes(q) ||
      (c.categoria || '').toLowerCase().includes(q);
    const payStatus = getCompraPayStatus(c);
    const matchPay = filterPay === 'todos' || payStatus === filterPay;
    return matchText && matchPay;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Pedidos de Compra</h1>
        <p class="subtitle">Compras de insumos, previsões de entrega, PDF e lançamentos em A Pagar.</p>
      </div>
      <button class="btn-primary" id="btn-nova-compra">+ Novo pedido de compra</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-compras" placeholder="Buscar por fornecedor, item, nº ou categoria..." value="${esc(searchTerm)}" />
      </div>
      <select class="filter-select" id="filter-compra-pay">
        <option value="todos">Todos pagamentos</option>
        ${Object.entries(COMPRA_PAY_MAP)
          .map(([k, v]) => `<option value="${k}" ${filterPay === k ? 'selected' : ''}>${v.label}</option>`)
          .join('')}
      </select>
    </div>

    ${
      filtradas.length === 0
        ? `<div class="empty-state">Nenhum pedido de compra registrado. Clique em <strong>+ Novo pedido de compra</strong>.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Pedido / Datas</th>
              <th>Fornecedor / Itens</th>
              <th>Categoria</th>
              <th>Total</th>
              <th>Entrega / Financeiro</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtradas
              .map((c) => {
                const st = COMPRA_STATUS_MAP[c.status] || COMPRA_STATUS_MAP.recebido;
                const payKey = getCompraPayStatus(c);
                const pay = COMPRA_PAY_MAP[payKey] || COMPRA_PAY_MAP.pago;
                const prevEnt = c.dataPrevisaoEntrega || c.dataEntrega;
                const showPrev = prevEnt && prevEnt !== c.data;
                return `
                  <tr>
                    <td>
                      <div class="cell-main">${esc(c.numero || formatDateBR(c.data))}</div>
                      ${c.numero ? `<div class="cell-sub">Comp: ${formatDateBR(c.data)}</div>` : ''}
                      ${showPrev ? `<div class="cell-sub delivery-date-tag">${c.dataEntrega ? 'Recebido' : 'Prev. Ent'}: ${formatDateBR(c.dataEntrega || prevEnt)}</div>` : ''}
                    </td>
                    <td>
                      <div class="cell-main">${esc(c.fornecedorNome)}</div>
                      <div class="cell-sub">${esc(c.descricao || '—')}</div>
                    </td>
                    <td><span class="badge">${esc(c.categoria)}</span></td>
                    <td><strong class="text-negative">${formatBRL(c.total)}</strong></td>
                    <td>
                      <div class="status-stack">
                        <span class="status-badge ${st.cls}">${st.label}</span>
                        ${c.status !== 'cancelado' ? `<span class="pay-badge ${pay.cls}">${pay.label}</span>` : ''}
                      </div>
                    </td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-pdf-compra="${esc(c.id)}" title="Exportar PDF">
                          <span class="material-symbols-rounded">picture_as_pdf</span>
                        </button>
                        <button class="icon-btn" data-edit-compra="${esc(c.id)}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-compra="${esc(c.id)}" title="Excluir">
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

  container.querySelector('#filter-compra-pay')?.addEventListener('change', (e) => {
    filterPay = e.target.value;
    renderCompras();
  });

  container.querySelectorAll('[data-pdf-compra]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const compra = db.compras.find((c) => c.id === btn.dataset.pdfCompra);
      if (compra) exportCompraPDF(compra);
    });
  });

  container.querySelectorAll('[data-edit-compra]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const compra = db.compras.find((c) => c.id === btn.dataset.editCompra);
      if (compra) openCompraModal(compra);
    });
  });

  container.querySelectorAll('[data-del-compra]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Excluir pedido de compra',
        message: 'Tem certeza que deseja excluir este pedido de compra?',
        confirmText: 'Excluir',
        danger: true,
      });
      if (!ok) return;
      db.compras = db.compras.filter((c) => c.id !== btn.dataset.delCompra);
      saveState();
      renderCompras();
    });
  });
}

function openCompraModal(compra = null) {
  const hoje = new Date().toISOString().slice(0, 10);
  let descontoTipo = compra?.descontoTipo || 'R$';
  let selectedFornId = compra?.fornecedorId || '';
  const statusInicial = compra?.status || 'pendente';
  const payInicial = compra ? getCompraPayStatus(compra) : 'pendente';

  const dataCompraIni = compra?.data || hoje;
  const dataPrevEntIni = compra ? (compra.dataPrevisaoEntrega || compra.dataEntrega || compra.data || hoje) : hoje;
  const dataEntIni = compra?.dataEntrega || '';
  const dataPrevPagIni = compra ? (compra.dataPrevisaoPagamento || compra.dataPrevisaoEntrega || compra.data || hoje) : hoje;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg">
      <div class="modal-header">
        <h2>${compra ? `Editar compra ${esc(compra.numero || '')}` : 'Novo pedido de compra'}</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-compra">
        <div class="form-grid">
          <div class="form-field full">
            <label>Fornecedor *</label>
            <input name="fornecedorNome" id="compra-forn-input" autocomplete="off" required value="${esc(compra?.fornecedorNome || '')}" placeholder="Digite nome ou nome fantasia..." />
          </div>
          <div class="form-field">
            <label>Data da compra *</label>
            <input name="data" type="date" value="${dataCompraIni}" required />
          </div>
          <div class="form-field">
            <label>Previsão de entrega</label>
            <input name="dataPrevisaoEntrega" type="date" value="${dataPrevEntIni}" />
          </div>
          <div class="form-field">
            <label>Data de entrega efetiva (opcional)</label>
            <input name="dataEntrega" id="compra-data-entrega" type="date" value="${dataEntIni}" />
          </div>
          <div class="form-field">
            <label>Previsão de pagamento</label>
            <input name="dataPrevisaoPagamento" type="date" value="${dataPrevPagIni}" />
          </div>
          <div class="form-field">
            <label>Categoria</label>
            <div class="cat-select-row">
              <select name="categoria" id="compra-categoria"></select>
              <button type="button" class="btn-mini-add" id="btn-compra-add-cat" title="Criar categoria">+ Nova</button>
            </div>
          </div>
          <div class="form-field">
            <label>Forma de pagamento</label>
            <select name="pagamento" id="compra-pagamento">
              ${['PIX', 'Dinheiro', 'Cartão', 'Boleto']
                .map((opt) => `<option value="${opt}" ${(compra?.pagamento || 'PIX') === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field full">
            <label>Descrição dos itens *</label>
            <input name="descricao" required value="${esc(compra?.descricao || '')}" placeholder="Ex: 10kg alho + 50 potes" />
          </div>
          <div class="form-field">
            <label>Status da entrega</label>
            <select name="status" id="compra-status-select">
              ${Object.entries(COMPRA_STATUS_MAP)
                .map(([k, v]) => `<option value="${k}" ${statusInicial === k ? 'selected' : ''}>${v.label}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label>Pagamento (vai p/ A Pagar se pendente)</label>
            <select name="statusPagamento">
              <option value="pendente" ${payInicial === 'pendente' ? 'selected' : ''}>A pagar (lançar em Contas)</option>
              <option value="pago" ${payInicial === 'pago' ? 'selected' : ''}>Já pago (entra no Balanço)</option>
            </select>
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
        </div>

        <div class="order-summary" style="grid-template-columns: 1fr 1fr;">
          <div><span>Desconto</span><strong id="compra-sum-desc">R$ 0,00</strong></div>
          <div><span>Total da compra</span><strong class="text-negative" id="compra-sum-total">R$ 0,00</strong></div>
        </div>

        <div class="modal-footer">
          ${
            compra
              ? `<button type="button" class="btn-secondary" id="btn-modal-compra-pdf" style="margin-right:auto;">
                   <span class="material-symbols-rounded">picture_as_pdf</span>
                   Exportar PDF
                 </button>`
              : ''
          }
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
  backdrop.querySelector('#btn-modal-compra-pdf')?.addEventListener('click', () => exportCompraPDF(compra));

  const fornInput = backdrop.querySelector('#compra-forn-input');
  const catSelect = backdrop.querySelector('#compra-categoria');
  const pagSelect = backdrop.querySelector('#compra-pagamento');
  const brutoInput = backdrop.querySelector('#compra-bruto');
  const descInput = backdrop.querySelector('#compra-desconto');
  const statusSelect = backdrop.querySelector('#compra-status-select');
  const dataEntregaInput = backdrop.querySelector('#compra-data-entrega');

  fornInput.addEventListener('input', () => {
    selectedFornId = '';
  });

  statusSelect.addEventListener('change', () => {
    if (statusSelect.value === 'recebido' && !dataEntregaInput.value) {
      dataEntregaInput.value = hoje;
    }
  });

  function populateCats(selected = '') {
    const cats = getCategorias();
    catSelect.innerHTML = cats
      .map((c) => `<option value="${esc(c.nome)}" ${c.nome === selected ? 'selected' : ''}>${esc(c.nome)}</option>`)
      .join('');
    if (selected && !cats.some((c) => c.nome === selected)) {
      catSelect.innerHTML += `<option value="${esc(selected)}" selected>${esc(selected)}</option>`;
    }
  }
  populateCats(compra?.categoria || getCategorias()[0]?.nome || '');

  backdrop.querySelector('#btn-compra-add-cat')?.addEventListener('click', async () => {
    const nova = await uiPrompt({
      title: 'Nova categoria',
      placeholder: 'Ex: Embalagens, Frete...',
      confirmText: 'Criar',
    });
    if (!nova || !nova.trim()) return;
    addCategoriaOuSub(nova);
    populateCats(nova.trim());
  });

  attachAutocomplete(
    fornInput,
    () =>
      db.fornecedores.map((f) => ({
        id: f.id,
        label: f.apelido ? `${f.nome} (${f.apelido})` : f.nome,
        sub: f.categoria,
        categoria: f.categoria,
        pagamento: f.pagamento,
      })),
    (chosen) => {
      selectedFornId = chosen.id || '';
      if (chosen.categoria) catSelect.value = chosen.categoria;
      if (chosen.pagamento) pagSelect.value = chosen.pagamento;
    }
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

    const isPago = raw.statusPagamento === 'pago';
    const dataPagamento = isPago
      ? (compra?.dataPagamento || raw.dataPrevisaoPagamento || raw.data || hoje)
      : '';

    const payload = {
      fornecedorId: selectedFornId,
      fornecedorNome: raw.fornecedorNome.trim(),
      categoria: raw.categoria,
      pagamento: raw.pagamento,
      data: raw.data,
      dataPrevisaoEntrega: raw.dataPrevisaoEntrega || raw.data,
      dataEntrega: raw.dataEntrega || '',
      dataPrevisaoPagamento: raw.dataPrevisaoPagamento || raw.data,
      dataPagamento,
      descricao: raw.descricao.trim(),
      status: raw.status,
      statusPagamento: raw.statusPagamento,
      descontoTipo,
      descontoValor: t.descontoValor,
      desconto: t.desconto,
      bruto: t.bruto,
      total: t.total,
    };

    if (compra) {
      Object.assign(compra, payload);
    } else {
      const numero = `#C${String(db.compras.length + 1).padStart(4, '0')}`;
      db.compras.unshift({ id: uid('cmp'), numero, createdAt: new Date().toISOString(), ...payload });
    }

    saveState();
    renderCompras();
    close();
  });
}