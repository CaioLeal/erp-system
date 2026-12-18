/* ==========================================================================
   PEDIDOS DE VENDA — PARCELAS ESTILO BLING, VENDEDORES, COMISSÃO, PDF E NF
   ========================================================================== */

import { db, saveState, uid, formatBRL } from './store.js';
import { attachAutocomplete, attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';
import { exportVendaPDF } from './pdf.js';
import { uiConfirm } from './dialogs.js';
import { hasParcelas, resumirParcelas, syncPedidoComParcelas, mountParcelasWidget, todayISO } from './parcelas.js';
import { openNotaFromPedido } from './notas.js';
import './datepicker.js';

/* ==========================================================================
   ESTADO DOS FILTROS & MAPAS DE STATUS
   ========================================================================== */

let searchTerm = '';
let filterCanal = 'todos';
let filterStatus = 'todos';
let filterPagamento = 'todos';

const STATUS_MAP = {
  aberto: { label: 'Em aberto', cls: 'status-aberto' },
  producao: { label: 'Em produção', cls: 'status-producao' },
  entregue: { label: 'Entregue', cls: 'status-entregue' },
  cancelado: { label: 'Cancelado', cls: 'status-cancelado' },
};

const PAY_STATUS_MAP = {
  pendente: { label: 'A receber', cls: 'pay-pendente' },
  parcial: { label: 'Parcial', cls: 'pay-parcial' },
  pago: { label: 'Recebido', cls: 'pay-pago' },
};

const FORMAS_PAGAMENTO = ['PIX', 'Dinheiro', 'Cartão', 'Boleto', 'Repasse App'];

function getVendaPayStatus(v) {
  if (hasParcelas(v)) return resumirParcelas(v.parcelas).statusPagamento;
  if (v.statusPagamento) return v.statusPagamento;
  return v.status === 'cancelado' ? 'pendente' : 'pago';
}

function formatDateBR(iso) {
  if (!iso) return '—';
  return iso.split('-').reverse().join('/');
}

/* ==========================================================================
   INICIALIZAÇÃO & RENDERIZAÇÃO PRINCIPAL
   ========================================================================== */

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
      (v.vendedorNome || '').toLowerCase().includes(q) ||
      (v.numero || '').toLowerCase().includes(q);
    const matchCanal = filterCanal === 'todos' || v.canal === filterCanal;
    const matchStatus = filterStatus === 'todos' || v.status === filterStatus;
    const payStatus = getVendaPayStatus(v);
    const matchPay = filterPagamento === 'todos' || payStatus === filterPagamento;
    return matchText && matchCanal && matchStatus && matchPay;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Pedidos de Venda</h1>
        <p class="subtitle">Encomendas, parcelamento, previsões de entrega, vendedores, PDF e lançamentos em A Receber.</p>
      </div>
      <button class="btn-primary" id="btn-nova-venda">+ Novo pedido</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-vendas" placeholder="Buscar por cliente, vendedor ou nº do pedido..." value="${esc(searchTerm)}" />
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
        <select class="filter-select" id="filter-pay">
          <option value="todos">Todos pagamentos</option>
          ${Object.entries(PAY_STATUS_MAP)
            .map(([k, v]) => `<option value="${k}" ${filterPagamento === k ? 'selected' : ''}>${v.label}</option>`)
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
              <th>Pedido / Datas</th>
              <th>Cliente / Vendedor</th>
              <th>Canal</th>
              <th>Bruto / Líquido</th>
              <th>Entrega / Financeiro</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtradas
              .map((v) => {
                const st = STATUS_MAP[v.status] || STATUS_MAP.aberto;
                const payKey = getVendaPayStatus(v);
                const pay = PAY_STATUS_MAP[payKey] || PAY_STATUS_MAP.pago;
                const prevEnt = v.dataPrevisaoEntrega || v.dataEntrega;
                const showPrev = prevEnt && prevEnt !== v.data;
                const prcInfo = hasParcelas(v) ? resumirParcelas(v.parcelas) : null;
                const payLabel = prcInfo && prcInfo.total > 1
                  ? `${pay.label} (${prcInfo.pagas}/${prcInfo.total})`
                  : pay.label;

                return `
                  <tr>
                    <td>
                      <div class="cell-main">${esc(v.numero)}</div>
                      <div class="cell-sub">Ped: ${formatDateBR(v.data)}</div>
                      ${showPrev ? `<div class="cell-sub delivery-date-tag">${v.dataEntrega ? 'Entregue' : 'Prev. Ent'}: ${formatDateBR(v.dataEntrega || prevEnt)}</div>` : ''}
                    </td>
                    <td>
                      <div class="cell-main">${esc(v.clienteNome || 'Cliente avulso')}</div>
                      <div class="cell-sub">
                        ${v.itens?.length || 0} item(ns) • ${esc(v.pagamento || 'PIX')}
                        ${prcInfo && prcInfo.total > 1 ? ` (${prcInfo.total}x)` : ''}
                        ${v.vendedorNome ? ` • Vend: <strong>${esc(v.vendedorNome)}</strong>` : ''}
                      </div>
                    </td>
                    <td><span class="badge">${esc(v.canal)}</span></td>
                    <td>
                      <div class="cell-main text-positive">${formatBRL(v.liquido)}</div>
                      <div class="cell-sub">
                        Bruto: ${formatBRL(v.bruto)}
                        ${Number(v.comissao) > 0 ? ` • Com: ${formatBRL(v.comissao)}` : ''}
                      </div>
                    </td>
                    <td>
                      <div class="status-stack">
                        <span class="status-badge ${st.cls}">${st.label}</span>
                        ${v.status !== 'cancelado' ? `<span class="pay-badge ${pay.cls}">${payLabel}</span>` : ''}
                      </div>
                    </td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-pdf-venda="${esc(v.id)}" title="Exportar PDF">
                          <span class="material-symbols-rounded">picture_as_pdf</span>
                        </button>
                        <button class="icon-btn" data-nf-venda="${esc(v.id)}" title="Gerar Nota Fiscal">
                          <span class="material-symbols-rounded">description</span>
                        </button>
                        <button class="icon-btn" data-copy-venda="${esc(v.id)}" title="Duplicar pedido">
                          <span class="material-symbols-rounded">content_copy</span>
                        </button>
                        <button class="icon-btn" data-edit-venda="${esc(v.id)}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-venda="${esc(v.id)}" title="Excluir">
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

  container.querySelector('#filter-pay')?.addEventListener('change', (e) => {
    filterPagamento = e.target.value;
    renderVendas();
  });

  container.querySelectorAll('[data-pdf-venda]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const venda = db.vendas.find((v) => v.id === btn.dataset.pdfVenda);
      if (venda) exportVendaPDF(venda);
    });
  });

  container.querySelectorAll('[data-nf-venda]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const venda = db.vendas.find((v) => v.id === btn.dataset.nfVenda);
      if (venda) openNotaFromPedido('venda', venda);
    });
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
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Excluir pedido de venda',
        message: 'Tem certeza que deseja excluir este pedido?',
        confirmText: 'Excluir',
        danger: true,
      });
      if (!ok) return;
      db.vendas = db.vendas.filter((v) => v.id !== btn.dataset.delVenda);
      saveState();
      renderVendas();
    });
  });
}

/* ==========================================================================
   HELPERS DE ITEM DE PRODUTO
   ========================================================================== */

function getProdutosAtivos() {
  const ativos = (db.produtos || []).filter((p) => p.ativo !== false);
  return ativos.length > 0 ? ativos : (db.produtos || []);
}

function buildItemFromProd(prod, canal = 'Direto') {
  return {
    produtoId: prod?.id || '',
    produtoNome: prod?.nome || '',
    sku: prod?.sku || '',
    unidade: prod?.unidade || 'UN',
    qtd: 1,
    precoUnit: canal === 'Direto' ? Number(prod?.precoDireto) || 0 : Number(prod?.precoApp || prod?.precoDireto) || 0,
    custoUnit: Number(prod?.custo) || 0,
  };
}

/* ==========================================================================
   MODAL DE PEDIDO DE VENDA (2 ABAS: DADOS & ITENS | PAGAMENTO & PARCELAS)
   ========================================================================== */

export function openVendaModal(venda = null, isCopy = false) {
  const hoje = todayISO();
  const isEdit = Boolean(venda && !isCopy);
  const prodsAtivos = getProdutosAtivos();

  const itens = venda?.itens?.length
    ? structuredClone(venda.itens).map((it) => {
        const prodAtual = db.produtos.find((p) => p.id === it.produtoId);
        if (isCopy && prodAtual) {
          return {
            ...it,
            produtoNome: prodAtual.nome,
            sku: prodAtual.sku || '',
            unidade: prodAtual.unidade || 'UN',
            custoUnit: Number(prodAtual.custo) || 0,
          };
        }
        return {
          ...it,
          produtoNome: it.produtoNome || prodAtual?.nome || 'Produto',
          sku: it.sku || prodAtual?.sku || '',
          unidade: it.unidade || prodAtual?.unidade || 'UN',
          custoUnit: it.custoUnit !== undefined ? Number(it.custoUnit) : Number(prodAtual?.custo) || 0,
        };
      })
    : [buildItemFromProd(prodsAtivos[0], 'Direto')];

  let descontoTipo = venda?.descontoTipo || 'R$';
  let taxaTipo = venda?.taxaTipo || 'R$';
  let taxaCartaoTipo = venda?.taxaCartaoTipo || '%';
  let comissaoTipo = venda?.comissaoTipo || '%';
  let selectedClienteId = venda?.clienteId || '';
  let selectedVendedorId = venda?.vendedorId || '';

  const statusInicial = isEdit && venda?.status ? venda.status : 'aberto';
  const payInicial = isEdit && venda ? getVendaPayStatus(venda) : 'pendente';

  const dataPedidoIni = isEdit && venda?.data ? venda.data : hoje;
  const dataPrevEntregaIni = isEdit && venda ? (venda.dataPrevisaoEntrega || venda.dataEntrega || venda.data || hoje) : hoje;
  const dataEntregaIni = isEdit && venda?.dataEntrega ? venda.dataEntrega : '';
  const dataPrevPagIni = isEdit && venda ? (venda.dataPrevisaoPagamento || venda.dataPrevisaoEntrega || venda.data || hoje) : hoje;
  const temVendedorIni = Boolean(venda?.vendedorNome);
  const parcelasIni = isEdit && hasParcelas(venda) ? venda.parcelas : [];

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg cad-modal-card">
      <div class="modal-header">
        <div>
          <h2>${isEdit ? `Editar ${esc(venda.numero)}` : 'Novo pedido de venda'}</h2>
          <p class="cad-modal-sub">Configure itens, comissões e divida o recebimento em quantas parcelas precisar.</p>
        </div>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="cad-tabs order-tabs" role="tablist">
        <button type="button" class="cad-tab active" data-vnd-tab="dados">
          <span class="material-symbols-rounded">shopping_bag</span>
          <span>Dados & Itens</span>
        </button>
        <button type="button" class="cad-tab" data-vnd-tab="parcelas">
          <span class="material-symbols-rounded">calendar_month</span>
          <span>Pagamento & Parcelas</span>
          <span class="order-tab-count" id="vnd-tab-prc-badge">${parcelasIni.length > 0 ? `${parcelasIni.length}x` : '1x'}</span>
        </button>
      </div>

      <form id="form-venda">
        <!-- ABA 1: DADOS & ITENS -->
        <div class="cad-tab-panel active" data-vnd-panel="dados">
          <div class="form-grid">
            <div class="form-field">
              <label>Cliente *</label>
              <input name="clienteNome" id="venda-cliente-input" autocomplete="off" value="${esc(venda?.clienteNome || '')}" placeholder="Digite nome ou apelido..." required />
            </div>
            <div class="form-field">
              <label>Vendedor (opcional)</label>
              <input name="vendedorNome" id="venda-vendedor-input" autocomplete="off" value="${esc(venda?.vendedorNome || '')}" placeholder="Deixe vazio se venda própria..." />
            </div>

            <div class="form-field full" id="field-comissao" style="${temVendedorIni ? '' : 'display:none;'}">
              <label>Comissão do vendedor (% sobre o líquido ou valor fixo R$)</label>
              <div class="input-toggle-group">
                <input id="venda-comissao" type="text" value="${venda?.comissaoValor ?? 0}" />
                <div class="unit-toggle" id="toggle-comissao">
                  <button type="button" data-unit="%" class="${comissaoTipo === '%' ? 'active' : ''}">%</button>
                  <button type="button" data-unit="R$" class="${comissaoTipo === 'R$' ? 'active' : ''}">R$</button>
                </div>
              </div>
            </div>

            <div class="form-field">
              <label>Data do pedido *</label>
              <input name="data" type="date" value="${dataPedidoIni}" required />
            </div>
            <div class="form-field">
              <label>Previsão de entrega</label>
              <input name="dataPrevisaoEntrega" type="date" value="${dataPrevEntregaIni}" />
            </div>

            <div class="form-field">
              <label>Data de entrega efetiva (opcional)</label>
              <input name="dataEntrega" id="venda-data-entrega" type="date" value="${dataEntregaIni}" />
            </div>
            <div class="form-field">
              <label>Status do pedido</label>
              <select name="status" id="venda-status-select">
                ${Object.entries(STATUS_MAP)
                  .map(([k, v]) => `<option value="${k}" ${statusInicial === k ? 'selected' : ''}>${v.label}</option>`)
                  .join('')}
              </select>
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
              <label>Desconto</label>
              <div class="input-toggle-group">
                <input id="venda-desconto" type="text" value="${venda?.descontoValor ?? 0}" />
                <div class="unit-toggle" id="toggle-desconto">
                  <button type="button" data-unit="R$" class="${descontoTipo === 'R$' ? 'active' : ''}">R$</button>
                  <button type="button" data-unit="%" class="${descontoTipo === '%' ? 'active' : ''}">%</button>
                </div>
              </div>
            </div>

            <div class="form-field full">
              <label>Taxa do canal</label>
              <div class="input-toggle-group">
                <input id="venda-taxa" type="text" value="${venda?.taxaValor ?? venda?.taxa ?? 0}" />
                <div class="unit-toggle" id="toggle-taxa">
                  <button type="button" data-unit="R$" class="${taxaTipo === 'R$' ? 'active' : ''}">R$</button>
                  <button type="button" data-unit="%" class="${taxaTipo === '%' ? 'active' : ''}">%</button>
                </div>
              </div>
            </div>
          </div>

          <div class="order-items-box">
            <div class="order-items-header">
              <strong>Itens do pedido</strong>
              <button type="button" class="btn-secondary" id="btn-add-item">+ Adicionar item</button>
            </div>
            <div id="venda-itens-list"></div>
          </div>
        </div>

        <!-- ABA 2: PAGAMENTO & PARCELAS -->
        <div class="cad-tab-panel" data-vnd-panel="parcelas">
          <div class="form-grid" style="margin-bottom: 14px;">
            <div class="form-field">
              <label>Forma de pagamento padrão</label>
              <select name="pagamento" id="venda-pagamento">
                ${FORMAS_PAGAMENTO
                  .map((opt) => `<option value="${opt}" ${(venda?.pagamento || 'PIX') === opt ? 'selected' : ''}>${opt}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-field" id="venda-pay-single-wrap">
              <label>Pagamento (se não usar parcelas)</label>
              <select name="statusPagamento" id="venda-status-pag">
                <option value="pendente" ${payInicial !== 'pago' ? 'selected' : ''}>A receber (lançar em Contas)</option>
                <option value="pago" ${payInicial === 'pago' ? 'selected' : ''}>Já recebido (entra no Balanço)</option>
              </select>
            </div>

            <div class="form-field full" id="venda-prev-pag-wrap">
              <label>Previsão de pagamento (à vista)</label>
              <input name="dataPrevisaoPagamento" id="venda-prev-pag" type="date" value="${dataPrevPagIni}" />
            </div>

            <div class="form-field full" id="field-taxa-cartao" style="${venda?.pagamento === 'Cartão' ? '' : 'display:none;'}">
              <label>Taxa do cartão (maquininha)</label>
              <div class="input-toggle-group">
                <input id="venda-taxa-cartao" type="text" value="${venda?.taxaCartaoValor ?? 0}" />
                <div class="unit-toggle" id="toggle-taxa-cartao">
                  <button type="button" data-unit="R$" class="${taxaCartaoTipo === 'R$' ? 'active' : ''}">R$</button>
                  <button type="button" data-unit="%" class="${taxaCartaoTipo === '%' ? 'active' : ''}">%</button>
                </div>
              </div>
            </div>
          </div>

          <div id="venda-parcelas-mount"></div>
        </div>

        <div class="order-summary">
          <div>
            <span>Subtotal</span>
            <strong id="sum-bruto">R$ 0,00</strong>
            <small id="sum-prc-label" style="display:block; font-size:11px; color:var(--text-muted); margin-top:2px;"></small>
          </div>
          <div>
            <span>Desconto + Taxas</span>
            <strong class="text-negative" id="sum-deducoes">R$ 0,00</strong>
            <small id="sum-comissao" style="display:block; font-size:11px; color:var(--text-secondary); margin-top:2px;"></small>
          </div>
          <div>
            <span>Líquido recebido</span>
            <strong class="text-positive" id="sum-liquido">R$ 0,00</strong>
            <small id="sum-lucro" style="display:block; font-size:11px; color:var(--text-muted); margin-top:2px;"></small>
          </div>
        </div>

        <div class="modal-footer">
          ${
            isEdit
              ? `<button type="button" class="btn-secondary" id="btn-modal-pdf" style="margin-right:auto;">
                   <span class="material-symbols-rounded">picture_as_pdf</span>
                   Exportar PDF
                 </button>`
              : ''
          }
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
  backdrop.querySelector('#btn-modal-pdf')?.addEventListener('click', () => exportVendaPDF(venda));

  /* ---------- Navegação entre abas ---------- */
  const tabs = backdrop.querySelectorAll('[data-vnd-tab]');
  const panels = backdrop.querySelectorAll('[data-vnd-panel]');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.vndTab;
      tabs.forEach((t) => t.classList.toggle('active', t === tab));
      panels.forEach((p) => p.classList.toggle('active', p.dataset.vndPanel === target));
    });
  });

  const canalSelect = backdrop.querySelector('#venda-canal');
  const clienteInput = backdrop.querySelector('#venda-cliente-input');
  const vendedorInput = backdrop.querySelector('#venda-vendedor-input');
  const fieldComissao = backdrop.querySelector('#field-comissao');
  const comissaoInput = backdrop.querySelector('#venda-comissao');
  const descontoInput = backdrop.querySelector('#venda-desconto');
  const taxaInput = backdrop.querySelector('#venda-taxa');
  const pagamentoSelect = backdrop.querySelector('#venda-pagamento');
  const fieldTaxaCartao = backdrop.querySelector('#field-taxa-cartao');
  const taxaCartaoInput = backdrop.querySelector('#venda-taxa-cartao');
  const statusSelect = backdrop.querySelector('#venda-status-select');
  const dataEntregaInput = backdrop.querySelector('#venda-data-entrega');
  const dataPrevPagInput = backdrop.querySelector('#venda-prev-pag');
  const singlePayWrap = backdrop.querySelector('#venda-pay-single-wrap');
  const prevPagWrap = backdrop.querySelector('#venda-prev-pag-wrap');
  const tabBadge = backdrop.querySelector('#vnd-tab-prc-badge');
  const sumPrcEl = backdrop.querySelector('#sum-prc-label');
  const itensListEl = backdrop.querySelector('#venda-itens-list');

  let prcWidget = null;

  const syncComissaoVisibility = () => {
    const hasVend = vendedorInput.value.trim().length > 0;
    fieldComissao.style.display = hasVend ? '' : 'none';
    if (!hasVend) {
      selectedVendedorId = '';
      comissaoInput.value = comissaoTipo === 'R$' ? formatBRL(0) : '0%';
    }
    updateSummary();
  };

  vendedorInput.addEventListener('input', () => {
    selectedVendedorId = '';
    syncComissaoVisibility();
  });

  clienteInput.addEventListener('input', () => {
    selectedClienteId = '';
  });

  statusSelect.addEventListener('change', () => {
    if (statusSelect.value === 'entregue' && !dataEntregaInput.value) {
      dataEntregaInput.value = hoje;
    }
  });

  pagamentoSelect.addEventListener('change', () => {
    const isCartao = pagamentoSelect.value === 'Cartão';
    fieldTaxaCartao.style.display = isCartao ? '' : 'none';
    if (!isCartao) taxaCartaoInput.value = '0';
    updateSummary();
  });

  /* ---------- Autocomplete de Clientes (com canal, pagamento e vendedor padrão) ---------- */
  attachAutocomplete(
    clienteInput,
    () =>
      db.clientes
        .filter((c) => c.ativo !== false)
        .map((c) => ({
          id: c.id,
          label: c.apelido ? `${c.nome} (${c.apelido})` : c.nome,
          sub: `${c.canal || 'Direto'} • ${c.telefone || ''}`,
          canal: c.canal,
          pagamentoPadrao: c.pagamentoPadrao || '',
          vendedorPadraoId: c.vendedorPadraoId || '',
        })),
    (chosen) => {
      selectedClienteId = chosen.id || '';
      if (chosen.canal) canalSelect.value = chosen.canal;
      if (chosen.pagamentoPadrao && FORMAS_PAGAMENTO.includes(chosen.pagamentoPadrao)) {
        pagamentoSelect.value = chosen.pagamentoPadrao;
        pagamentoSelect.dispatchEvent(new Event('change'));
      }
      if (chosen.vendedorPadraoId && !vendedorInput.value.trim()) {
        const vend = (db.vendedores || []).find((v) => v.id === chosen.vendedorPadraoId && v.ativo !== false);
        if (vend) {
          selectedVendedorId = vend.id;
          vendedorInput.value = vend.apelido ? `${vend.nome} (${vend.apelido})` : vend.nome;
          comissaoTipo = vend.comissaoTipo || '%';
          const wrap = backdrop.querySelector('#toggle-comissao');
          wrap?.querySelectorAll('button').forEach((b) => {
            b.classList.toggle('active', b.dataset.unit === comissaoTipo);
          });
          const valCom = Number(vend.comissaoValor) || 0;
          comissaoInput.value = comissaoTipo === 'R$' ? formatBRL(valCom) : `${valCom}%`;
          fieldComissao.style.display = '';
          updateSummary();
        }
      }
    }
  );

  /* ---------- Autocomplete de Vendedores ---------- */
  attachAutocomplete(
    vendedorInput,
    () =>
      (Array.isArray(db.vendedores) ? db.vendedores : [])
        .filter((v) => v.ativo !== false)
        .map((v) => ({
          id: v.id,
          label: v.apelido ? `${v.nome} (${v.apelido})` : v.nome,
          sub:
            Number(v.comissaoValor) > 0
              ? `Comissão padrão: ${v.comissaoTipo === 'R$' ? formatBRL(v.comissaoValor) : `${v.comissaoValor}%`}`
              : (v.telefone || 'Sem comissão padrão'),
          comissaoTipo: v.comissaoTipo || '%',
          comissaoValor: Number(v.comissaoValor) || 0,
        })),
    (chosen) => {
      selectedVendedorId = chosen.id || '';
      comissaoTipo = chosen.comissaoTipo || '%';
      const wrap = backdrop.querySelector('#toggle-comissao');
      wrap?.querySelectorAll('button').forEach((b) => {
        b.classList.toggle('active', b.dataset.unit === comissaoTipo);
      });
      comissaoInput.value = comissaoTipo === 'R$' ? formatBRL(chosen.comissaoValor) : `${chosen.comissaoValor}%`;
      fieldComissao.style.display = '';
      updateSummary();
    }
  );

  function calcTotals() {
    const bruto = itens.reduce((acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0), 0);
    const custoTotal = itens.reduce((acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.custoUnit) || 0), 0);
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

    const hasVend = vendedorInput.value.trim().length > 0;
    const comissaoVal = hasVend ? parseMoney(comissaoInput.value) : 0;
    const comissao = hasVend
      ? (comissaoTipo === '%' ? (liquido * comissaoVal) / 100 : comissaoVal)
      : 0;

    const lucroEstimado = liquido - custoTotal - comissao;
    return {
      bruto,
      custoTotal,
      lucroEstimado,
      desconto,
      descontoValor: descVal,
      taxa,
      taxaValor: taxaVal,
      taxaCartao,
      taxaCartaoValor: taxaCartaoVal,
      comissao,
      comissaoValor: comissaoVal,
      liquido,
    };
  }

  function updateSummary() {
    const t = calcTotals();
    backdrop.querySelector('#sum-bruto').textContent = formatBRL(t.bruto);
    backdrop.querySelector('#sum-deducoes').textContent = formatBRL(t.desconto + t.taxa + t.taxaCartao);
    backdrop.querySelector('#sum-liquido').textContent = formatBRL(t.liquido);

    const comEl = backdrop.querySelector('#sum-comissao');
    if (comEl) {
      comEl.textContent = t.comissao > 0 ? `Comissão vendedor: ${formatBRL(t.comissao)}` : '';
    }

    const lucroEl = backdrop.querySelector('#sum-lucro');
    if (lucroEl) {
      lucroEl.textContent =
        t.custoTotal > 0 || t.comissao > 0
          ? `Custo: ${formatBRL(t.custoTotal)} • Lucro: ${formatBRL(t.lucroEstimado)}`
          : '';
    }

    prcWidget?.refreshDiff();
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
  setupToggle('#toggle-comissao', comissaoInput, () => comissaoTipo, (v) => { comissaoTipo = v; });

  function renderItens() {
    const ativos = getProdutosAtivos();
    itensListEl.innerHTML = itens
      .map((it, idx) => {
        const existsInAtivos = ativos.some((p) => p.id === it.produtoId);
        return `
          <div class="order-item-row" data-idx="${idx}">
            <select class="item-prod">
              ${
                !existsInAtivos && it.produtoId
                  ? `<option value="${esc(it.produtoId)}" selected>${esc(it.produtoNome || 'Produto arquivado')} (inativo)</option>`
                  : ''
              }
              ${ativos
                .map((p) => `<option value="${esc(p.id)}" ${p.id === it.produtoId ? 'selected' : ''}>${esc(p.nome)}</option>`)
                .join('')}
            </select>
            <input class="item-qtd" type="number" min="1" value="${it.qtd}" placeholder="Qtd" />
            <input class="item-preco" type="text" value="${it.precoUnit}" placeholder="R$ 0,00" />
            <button type="button" class="icon-btn btn-danger-ghost item-remove" title="Remover">
              <span class="material-symbols-rounded">close</span>
            </button>
          </div>
        `;
      })
      .join('');

    itensListEl.querySelectorAll('.order-item-row').forEach((row) => {
      const idx = Number(row.dataset.idx);
      row.querySelector('.item-prod').addEventListener('change', (e) => {
        const prod = db.produtos.find((p) => p.id === e.target.value);
        itens[idx].produtoId = e.target.value;
        if (prod) {
          itens[idx].produtoNome = prod.nome;
          itens[idx].sku = prod.sku || '';
          itens[idx].unidade = prod.unidade || 'UN';
          itens[idx].custoUnit = Number(prod.custo) || 0;
          itens[idx].precoUnit =
            canalSelect.value === 'Direto'
              ? Number(prod.precoDireto) || 0
              : Number(prod.precoApp || prod.precoDireto) || 0;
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
    itens.push(buildItemFromProd(getProdutosAtivos()[0], canalSelect.value));
    renderItens();
  });

  /* ---------- Widget de Parcelas ---------- */
  prcWidget = mountParcelasWidget(backdrop.querySelector('#venda-parcelas-mount'), {
    parcelasIniciais: parcelasIni,
    getTotal: () => calcTotals().liquido,
    getPagamentoPadrao: () => pagamentoSelect.value || 'PIX',
    getDataBase: () => dataPrevPagInput.value || hoje,
    formasPagamento: FORMAS_PAGAMENTO,
    onChange: (list) => {
      const n = list.length;
      if (tabBadge) tabBadge.textContent = n > 0 ? `${n}x` : '1x';
      if (sumPrcEl) sumPrcEl.textContent = n > 1 ? `Parcelado em ${n}x` : 'À vista';
      const usingPrc = n > 0;
      if (singlePayWrap) singlePayWrap.style.display = usingPrc ? 'none' : '';
      if (prevPagWrap) prevPagWrap.style.display = usingPrc ? 'none' : '';
    },
  });

  renderItens();

  backdrop.querySelector('#form-venda').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const t = calcTotals();
    const parcelasList = prcWidget.getParcelas();

    const isPago = raw.statusPagamento === 'pago';
    const dataPagamento = isPago
      ? (isEdit && venda.dataPagamento ? venda.dataPagamento : (raw.dataPrevisaoPagamento || raw.data || hoje))
      : '';

    const vendNome = (raw.vendedorNome || '').trim();

    const payload = {
      clienteId: selectedClienteId,
      clienteNome: raw.clienteNome.trim(),
      vendedorId: vendNome ? selectedVendedorId : '',
      vendedorNome: vendNome,
      comissaoTipo: vendNome ? comissaoTipo : '%',
      comissaoValor: vendNome ? t.comissaoValor : 0,
      comissao: vendNome ? t.comissao : 0,
      data: raw.data,
      dataPrevisaoEntrega: raw.dataPrevisaoEntrega || raw.data,
      dataEntrega: raw.dataEntrega || '',
      dataPrevisaoPagamento: raw.dataPrevisaoPagamento || raw.dataPrevisaoEntrega || raw.data,
      dataPagamento,
      canal: raw.canal,
      pagamento: raw.pagamento,
      status: raw.status,
      statusPagamento: raw.statusPagamento,
      descontoTipo,
      descontoValor: t.descontoValor,
      desconto: t.desconto,
      taxaTipo,
      taxaValor: t.taxaValor,
      taxa: t.taxa,
      taxaCartaoTipo,
      taxaCartaoValor: t.taxaCartaoValor,
      taxaCartao: t.taxaCartao,
      bruto: t.bruto,
      liquido: t.liquido,
      custoTotal: t.custoTotal,
      lucroEstimado: t.lucroEstimado,
      itens: structuredClone(itens),
      parcelas: parcelasList.length > 0 ? parcelasList : [],
    };

    if (payload.parcelas.length > 0) {
      syncPedidoComParcelas(payload);
    }

    if (isEdit) {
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