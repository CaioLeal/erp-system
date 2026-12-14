/* ==========================================================================
   PEDIDOS DE VENDA — AUTOCOMPLETE, MOEDA BRL, TOGGLE R$ / % E DUPLICAR
   ========================================================================== */

import { db, saveState, uid, formatBRL } from './store.js';
import { attachAutocomplete, attachMoneyMask, parseMoney } from './masks.js';

let searchTerm = '';
let filterCanal = 'todos';
let filterStatus = 'todos';

const STATUS_MAP = {
  aberto: { label: 'Em aberto', cls: 'status-aberto' },
  producao: { label: 'Em produção', cls: 'status-producao' },
  entregue: { label: 'Entregue', cls: 'status-entregue' },
  cancelado: { label: 'Cancelado', cls: 'status-cancelado' },
};

export function initVendas() {
  renderVendas();
  document.getElementById('btn-quick-venda')?.addEventListener('click', () => openVendaModal());
}

export function renderVendas() {
  const container = document.getElementById('view-vendas');
  if (!container) return;

  const filtradas = db.vendas.filter((v) => {
    const q = searchTerm.toLowerCase();
    const matchText =
      (v.clienteNome || '').toLowerCase().includes(q) ||
      (v.numero || '').toLowerCase().includes(q);
    const matchCanal = filterCanal === 'todos' || v.canal === filterCanal;
    const matchStatus = filterStatus === 'todos' || v.status === filterStatus;
    return matchText && matchCanal && matchStatus;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Pedidos de Venda</h1>
        <p class="subtitle">Controle de pedidos, descontos, taxas de apps e status de entrega.</p>
      </div>
      <button class="btn-primary" id="btn-nova-venda">+ Novo pedido</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-vendas" placeholder="Buscar por cliente ou nº do pedido..." value="${searchTerm}" />
      </div>
      <div class="toolbar-filters">
        <select class="filter-select" id="filter-canal">
          <option value="todos">Todos os canais</option>
          ${['Direto', 'iFood', 'Keeta', '99Food']
            .map((c) => `<option value="${c}" ${filterCanal === c ? 'selected' : ''}>${c}</option>`)
            .join('')}
        </select>
        <select class="filter-select" id="filter-status">
          <option value="todos">Todos os status</option>
          ${Object.entries(STATUS_MAP)
            .map(([k, v]) => `<option value="${k}" ${filterStatus === k ? 'selected' : ''}>${v.label}</option>`)
            .join('')}
        </select>
      </div>
    </div>

    ${
      filtradas.length === 0
        ? `<div class="empty-state">Nenhum pedido de venda encontrado. Clique em <strong>+ Novo pedido</strong>.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Pedido / Data</th>
              <th>Cliente</th>
              <th>Canal</th>
              <th>Bruto / Líquido</th>
              <th>Status</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtradas
              .map((v) => {
                const st = STATUS_MAP[v.status] || STATUS_MAP.aberto;
                const dataFmt = v.data ? v.data.split('-').reverse().join('/') : '—';
                return `
                  <tr>
                    <td>
                      <div class="cell-main">${v.numero}</div>
                      <div class="cell-sub">${dataFmt}</div>
                    </td>
                    <td>
                      <div class="cell-main">${v.clienteNome || 'Cliente avulso'}</div>
                      <div class="cell-sub">${v.itens?.length || 0} item(ns) • ${v.pagamento || 'PIX'}</div>
                    </td>
                    <td><span class="badge">${v.canal}</span></td>
                    <td>
                      <div class="cell-main text-positive">${formatBRL(v.liquido)}</div>
                      <div class="cell-sub">Bruto: ${formatBRL(v.bruto)}</div>
                    </td>
                    <td><span class="status-badge ${st.cls}">${st.label}</span></td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-copy-venda="${v.id}" title="Duplicar pedido">
                          <span class="material-symbols-rounded">content_copy</span>
                        </button>
                        <button class="icon-btn" data-edit-venda="${v.id}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-venda="${v.id}" title="Excluir">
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

  container.querySelector('#btn-nova-venda')?.addEventListener('click', () => openVendaModal());

  const searchInput = container.querySelector('#search-vendas');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderVendas();
    const el = document.getElementById('search-vendas');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelector('#filter-canal')?.addEventListener('change', (e) => {
    filterCanal = e.target.value;
    renderVendas();
  });

  container.querySelector('#filter-status')?.addEventListener('change', (e) => {
    filterStatus = e.target.value;
    renderVendas();
  });

  container.querySelectorAll('[data-copy-venda]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const venda = db.vendas.find((v) => v.id === btn.dataset.copyVenda);
      if (venda) openVendaModal(venda, true);
    });
  });

  container.querySelectorAll('[data-edit-venda]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const venda = db.vendas.find((v) => v.id === btn.dataset.editVenda);
      if (venda) openVendaModal(venda, false);
    });
  });

  container.querySelectorAll('[data-del-venda]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!confirm('Excluir este pedido de venda?')) return;
      db.vendas = db.vendas.filter((v) => v.id !== btn.dataset.delVenda);
      saveState();
      renderVendas();
    });
  });
}

export function openVendaModal(venda = null, isCopy = false) {
  const hoje = new Date().toISOString().slice(0, 10);
  const itens = venda?.itens?.length
    ? structuredClone(venda.itens)
    : [{ produtoId: db.produtos[0]?.id || '', qtd: 1, precoUnit: db.produtos[0]?.precoDireto || 0 }];

  let descontoTipo = venda?.descontoTipo || 'R$';
  let taxaTipo = venda?.taxaTipo || 'R$';
  let taxaCartaoTipo = venda?.taxaCartaoTipo || '%';
  const statusInicial = !isCopy && venda?.status ? venda.status : 'aberto';

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg">
      <div class="modal-header">
        <h2>${venda && !isCopy ? `Editar ${venda.numero}` : 'Novo pedido de venda'}</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-venda">
        <div class="form-grid">
          <div class="form-field">
            <label>Cliente *</label>
            <input name="clienteNome" id="venda-cliente-input" autocomplete="off" value="${venda?.clienteNome || ''}" placeholder="Digite para buscar cliente..." required />
          </div>
          <div class="form-field">
            <label>Data do pedido / entrega</label>
            <input name="data" type="date" value="${!isCopy && venda?.data ? venda.data : hoje}" required />
          </div>
          <div class="form-field">
            <label>Canal de venda</label>
            <select name="canal" id="venda-canal">
              ${['Direto', 'iFood', 'Keeta', '99Food']
                .map((opt) => `<option value="${opt}" ${venda?.canal === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label>Pagamento</label>
            <select name="pagamento">
              ${['PIX', 'Dinheiro', 'Cartão', 'Repasse App']
                .map((opt) => `<option value="${opt}" ${venda?.pagamento === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>

          <div class="form-field">
            <label>Desconto</label>
            <div class="input-toggle-group">
              <input id="venda-desconto" type="text" value="${venda?.descontoValor ?? 0}" />
              <div class="unit-toggle" id="toggle-desconto">
                <button type="button" data-unit="R$" class="${descontoTipo === 'R$' ? 'active' : ''}">R$</button>
                <button type="button" data-unit="%" class="${descontoTipo === '%' ? 'active' : ''}">%</button>
              </div>
            </div>
          </div>

          <div class="form-field">
            <label>Taxa do canal</label>
            <div class="input-toggle-group">
              <input id="venda-taxa" type="text" value="${venda?.taxaValor ?? venda?.taxa ?? 0}" />
              <div class="unit-toggle" id="toggle-taxa">
                <button type="button" data-unit="R$" class="${taxaTipo === 'R$' ? 'active' : ''}">R$</button>
                <button type="button" data-unit="%" class="${taxaTipo === '%' ? 'active' : ''}">%</button>
              </div>
            </div>
          </div>

          <div class="form-field" id="field-taxa-cartao" style="${venda?.pagamento === 'Cartão' ? '' : 'display:none;'}">
            <label>Taxa do cartão</label>
            <div class="input-toggle-group">
              <input id="venda-taxa-cartao" type="text" value="${venda?.taxaCartaoValor ?? 0}" />
              <div class="unit-toggle" id="toggle-taxa-cartao">
                <button type="button" data-unit="R$" class="${taxaCartaoTipo === 'R$' ? 'active' : ''}">R$</button>
                <button type="button" data-unit="%" class="${taxaCartaoTipo === '%' ? 'active' : ''}">%</button>
              </div>
            </div>
          </div>

          <div class="form-field full">
            <label>Status</label>
            <select name="status">
              ${Object.entries(STATUS_MAP)
                .map(([k, v]) => `<option value="${k}" ${statusInicial === k ? 'selected' : ''}>${v.label}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <div class="order-items-box">
          <div class="order-items-header">
            <strong>Itens do pedido</strong>
            <button type="button" class="btn-secondary" id="btn-add-item">+ Adicionar item</button>
          </div>
          <div id="venda-itens-list"></div>
        </div>

        <div class="order-summary">
          <div><span>Subtotal</span><strong id="sum-bruto">R$ 0,00</strong></div>
          <div><span>Desconto + Taxa</span><strong class="text-negative" id="sum-deducoes">R$ 0,00</strong></div>
          <div><span>Líquido recebido</span><strong class="text-positive" id="sum-liquido">R$ 0,00</strong></div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Cancelar</button>
          <button type="submit" class="btn-primary">Salvar pedido</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  const canalSelect = backdrop.querySelector('#venda-canal');
  const clienteInput = backdrop.querySelector('#venda-cliente-input');
  const descontoInput = backdrop.querySelector('#venda-desconto');
  const taxaInput = backdrop.querySelector('#venda-taxa');
  const pagamentoSelect = backdrop.querySelector('select[name="pagamento"]');
  const fieldTaxaCartao = backdrop.querySelector('#field-taxa-cartao');
  const taxaCartaoInput = backdrop.querySelector('#venda-taxa-cartao');

  pagamentoSelect.addEventListener('change', () => {
    const isCartao = pagamentoSelect.value === 'Cartão';
    fieldTaxaCartao.style.display = isCartao ? '' : 'none';
    if (!isCartao) taxaCartaoInput.value = '0';
    updateSummary();
  });
  const itensListEl = backdrop.querySelector('#venda-itens-list');

  // Autocomplete de clientes (preenche o canal automaticamente ao escolher)
  attachAutocomplete(
    clienteInput,
    () => db.clientes.map((c) => ({ label: c.nome, sub: `${c.canal || 'Direto'} • ${c.telefone || ''}`, canal: c.canal })),
    (chosen) => { if (chosen.canal) canalSelect.value = chosen.canal; }
  );

  function calcTotals() {
  const bruto = itens.reduce((acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0), 0);
  const descVal = parseMoney(descontoInput.value);
  const desconto = descontoTipo === '%' ? (bruto * descVal) / 100 : descVal;
  const baseAposDesc = Math.max(0, bruto - desconto);
  const taxaVal = parseMoney(taxaInput.value);
  const taxa = taxaTipo === '%' ? (baseAposDesc * taxaVal) / 100 : taxaVal;
  const isCartao = pagamentoSelect.value === 'Cartão';
  const taxaCartaoVal = isCartao ? parseMoney(taxaCartaoInput.value) : 0;
  const taxaCartao = isCartao
    ? (taxaCartaoTipo === '%' ? (baseAposDesc * taxaCartaoVal) / 100 : taxaCartaoVal)
    : 0;
  const liquido = Math.max(0, baseAposDesc - taxa - taxaCartao);
  return { bruto, desconto, descontoValor: descVal, taxa, taxaValor: taxaVal, taxaCartao, taxaCartaoValor: taxaCartaoVal, liquido };
}

function updateSummary() {
  const t = calcTotals();
  backdrop.querySelector('#sum-bruto').textContent = formatBRL(t.bruto);
  backdrop.querySelector('#sum-deducoes').textContent = formatBRL(t.desconto + t.taxa + t.taxaCartao);
  backdrop.querySelector('#sum-liquido').textContent = formatBRL(t.liquido);
}

  function setupToggle(toggleId, inputEl, getType, setType) {
    const wrap = backdrop.querySelector(toggleId);
    const formatCurrent = () => {
      const val = parseMoney(inputEl.value);
      inputEl.value = getType() === 'R$' ? formatBRL(val) : `${val}%`;
    };
    formatCurrent();

    inputEl.addEventListener('focus', () => {
      const val = parseMoney(inputEl.value);
      inputEl.value = val ? String(val).replace('.', ',') : '';
      inputEl.select();
    });
    inputEl.addEventListener('input', updateSummary);
    inputEl.addEventListener('blur', () => { formatCurrent(); updateSummary(); });

    wrap.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        setType(btn.dataset.unit);
        wrap.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
        formatCurrent();
        updateSummary();
      });
    });
  }

  setupToggle('#toggle-desconto', descontoInput, () => descontoTipo, (v) => { descontoTipo = v; });
  setupToggle('#toggle-taxa', taxaInput, () => taxaTipo, (v) => { taxaTipo = v; });
  setupToggle('#toggle-taxa-cartao', taxaCartaoInput, () => taxaCartaoTipo, (v) => { taxaCartaoTipo = v; });

  function renderItens() {
    itensListEl.innerHTML = itens
      .map(
        (it, idx) => `
      <div class="order-item-row" data-idx="${idx}">
        <select class="item-prod">
          ${db.produtos
            .map((p) => `<option value="${p.id}" ${p.id === it.produtoId ? 'selected' : ''}>${p.nome}</option>`)
            .join('')}
        </select>
        <input class="item-qtd" type="number" min="1" value="${it.qtd}" placeholder="Qtd" />
        <input class="item-preco" type="text" value="${it.precoUnit}" placeholder="R$ 0,00" />
        <button type="button" class="icon-btn btn-danger-ghost item-remove" title="Remover">
          <span class="material-symbols-rounded">close</span>
        </button>
      </div>
    `
      )
      .join('');

    itensListEl.querySelectorAll('.order-item-row').forEach((row) => {
      const idx = Number(row.dataset.idx);
      row.querySelector('.item-prod').addEventListener('change', (e) => {
        const prod = db.produtos.find((p) => p.id === e.target.value);
        itens[idx].produtoId = e.target.value;
        if (prod) {
          itens[idx].precoUnit = canalSelect.value === 'Direto' ? prod.precoDireto : prod.precoApp || prod.precoDireto;
        }
        renderItens();
      });
      row.querySelector('.item-qtd').addEventListener('input', (e) => {
        itens[idx].qtd = Number(e.target.value) || 1;
        updateSummary();
      });
      attachMoneyMask(row.querySelector('.item-preco'), (num) => {
        itens[idx].precoUnit = num;
        updateSummary();
      });
      row.querySelector('.item-remove').addEventListener('click', () => {
        if (itens.length === 1) return;
        itens.splice(idx, 1);
        renderItens();
      });
    });

    updateSummary();
  }

  backdrop.querySelector('#btn-add-item').addEventListener('click', () => {
    const first = db.produtos[0];
    itens.push({
      produtoId: first?.id || '',
      qtd: 1,
      precoUnit: canalSelect.value === 'Direto' ? first?.precoDireto || 0 : first?.precoApp || first?.precoDireto || 0,
    });
    renderItens();
  });

  renderItens();

  backdrop.querySelector('#form-venda').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const t = calcTotals();

    const payload = {
      clienteNome: raw.clienteNome.trim(),
      data: raw.data,
      canal: raw.canal,
      pagamento: raw.pagamento,
      status: raw.status,
      descontoTipo,
      descontoValor: t.descontoValor,
      desconto: t.desconto,
      taxaTipo,
      taxaValor: t.taxaValor,
      taxa: t.taxa,
      bruto: t.bruto,
      liquido: t.liquido,
      itens: structuredClone(itens),
      taxaCartaoTipo,
      taxaCartaoValor: t.taxaCartaoValor,
      taxaCartao: t.taxaCartao
    };

    if (venda && !isCopy) {
      Object.assign(venda, payload);
    } else {
      const numero = `#${String(db.vendas.length + 1).padStart(4, '0')}`;
      db.vendas.unshift({ id: uid('vnd'), numero, createdAt: new Date().toISOString(), ...payload });
    }

    saveState();
    renderVendas();
    close();
  });
}