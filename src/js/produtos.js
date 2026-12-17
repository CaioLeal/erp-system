/* ==========================================================================
   PRODUTOS — CADASTRO COMPLETO ESTILO BLING (SKU, ABAS, MARGEM E ESTOQUE)
   ========================================================================== */

import { db, saveState, uid, formatBRL, getCategorias } from './store.js';
import { attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';
import { uiConfirm } from './dialogs.js';

/* ==========================================================================
   ESTADO DOS FILTROS & MAPAS DE OPÇÕES
   ========================================================================== */

let searchTerm = '';
let filterStatus = 'todos';   // 'todos' | 'ativo' | 'inativo'
let filterCondicao = 'todas'; // 'todas' | 'novo' | 'usado'
let filterEstoque = 'todos';  // 'todos' | 'baixo' | 'zerado'

const TIPO_MAP = {
  produto: 'Produto',
  kit: 'Kit / Combo',
  servico: 'Serviço',
};

const CONDICAO_MAP = {
  novo: 'Novo',
  usado: 'Usado',
  nao_especificado: 'Não especificado',
};

const UNIDADES = ['UN', 'PT', 'KG', 'G', 'L', 'ML', 'PCT', 'CX', 'FD'];

const ORIGENS_FISCAL = [
  '0 - Nacional',
  '1 - Estrangeira (Importação direta)',
  '2 - Estrangeira (Mercado interno)',
  '3 - Nacional (> 40% conteúdo importado)',
  '5 - Nacional (<= 40% conteúdo importado)',
];

/* ==========================================================================
   HELPERS DE NORMALIZAÇÃO & CÁLCULOS
   ========================================================================== */

function isAtivo(p) {
  return p.ativo !== false;
}

function getEstoqueState(p) {
  const est = Number(p.estoque) || 0;
  const min = Number(p.estoqueMinimo) || 0;
  if (est <= 0) return 'zerado';
  if (min > 0 && est <= min) return 'baixo';
  return 'ok';
}

function calcMargem(preco, custo) {
  const p = Number(preco) || 0;
  const c = Number(custo) || 0;
  const lucro = p - c;
  const pct = p > 0 ? (lucro / p) * 100 : 0;
  return { lucro, pct };
}

function gerarSkuSugerido(nome = '') {
  const prefix = (nome || 'PRD')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 3)
    .padEnd(3, 'X');
  const num = String(db.produtos.length + 1).padStart(4, '0');
  return `${prefix}-${num}`;
}

/* ==========================================================================
   INICIALIZAÇÃO & RENDERIZAÇÃO PRINCIPAL
   ========================================================================== */

export function initProdutos() {
  renderProdutos();
}

export function renderProdutos() {
  const container = document.getElementById('view-produtos');
  if (!container) return;

  const todos = db.produtos || [];
  const totalAtivos = todos.filter(isAtivo).length;
  const totalAlertas = todos.filter((p) => {
    const st = getEstoqueState(p);
    return isAtivo(p) && (st === 'zerado' || st === 'baixo');
  }).length;
  const valorEstoqueCusto = todos.reduce(
    (acc, p) => acc + Math.max(0, Number(p.estoque) || 0) * (Number(p.custo) || 0),
    0
  );

  const filtrados = todos.filter((p) => {
    const q = searchTerm.toLowerCase();
    const matchText =
      (p.nome || '').toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      (p.ean || '').toLowerCase().includes(q) ||
      (p.marca || '').toLowerCase().includes(q) ||
      (p.categoria || '').toLowerCase().includes(q) ||
      (p.peso || '').toLowerCase().includes(q);

    const ativo = isAtivo(p);
    const matchStatus =
      filterStatus === 'todos' ||
      (filterStatus === 'ativo' && ativo) ||
      (filterStatus === 'inativo' && !ativo);

    const cond = p.condicao || 'novo';
    const matchCond = filterCondicao === 'todas' || cond === filterCondicao;

    const estSt = getEstoqueState(p);
    const matchEst =
      filterEstoque === 'todos' ||
      (filterEstoque === 'zerado' && estSt === 'zerado') ||
      (filterEstoque === 'baixo' && (estSt === 'baixo' || estSt === 'zerado'));

    return matchText && matchStatus && matchCond && matchEst;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Produtos</h1>
        <p class="subtitle">Catálogo completo com SKU, condição, situação, margem automática e controle de estoque.</p>
      </div>
      <button class="btn-primary" id="btn-novo-produto">+ Novo produto</button>
    </header>

    <!-- KPIs rápidos do catálogo -->
    <div class="prod-kpis">
      <div class="balanco-kpi-card">
        <span>Total de Produtos</span>
        <strong>${todos.length}</strong>
        <small>${totalAtivos} ativo(s) no catálogo</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Inativos</span>
        <strong>${todos.length - totalAtivos}</strong>
        <small>ocultos para novas vendas</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Alerta de Estoque</span>
        <strong class="${totalAlertas > 0 ? 'text-negative' : 'text-positive'}">${totalAlertas}</strong>
        <small>zerados ou no mínimo</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Valor em Estoque</span>
        <strong>${formatBRL(valorEstoqueCusto)}</strong>
        <small>calculado pelo custo</small>
      </div>
    </div>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-produtos" placeholder="Buscar por nome, SKU, código de barras, marca ou categoria..." value="${esc(searchTerm)}" />
      </div>
      <div class="toolbar-filters">
        <select class="filter-select" id="filter-prod-status">
          <option value="todos" ${filterStatus === 'todos' ? 'selected' : ''}>Todas situações</option>
          <option value="ativo" ${filterStatus === 'ativo' ? 'selected' : ''}>Somente ativos</option>
          <option value="inativo" ${filterStatus === 'inativo' ? 'selected' : ''}>Somente inativos</option>
        </select>
        <select class="filter-select" id="filter-prod-cond">
          <option value="todas" ${filterCondicao === 'todas' ? 'selected' : ''}>Todas condições</option>
          <option value="novo" ${filterCondicao === 'novo' ? 'selected' : ''}>Novo</option>
          <option value="usado" ${filterCondicao === 'usado' ? 'selected' : ''}>Usado</option>
        </select>
        <select class="filter-select" id="filter-prod-est">
          <option value="todos" ${filterEstoque === 'todos' ? 'selected' : ''}>Todo estoque</option>
          <option value="baixo" ${filterEstoque === 'baixo' ? 'selected' : ''}>Estoque baixo / zerado</option>
          <option value="zerado" ${filterEstoque === 'zerado' ? 'selected' : ''}>Somente zerados</option>
        </select>
      </div>
    </div>

    ${
      filtrados.length === 0
        ? `<div class="empty-state">Nenhum produto encontrado. Clique em <strong>+ Novo produto</strong> para cadastrar.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Produto / SKU</th>
              <th>Custo / Margem</th>
              <th>Preços (Direto / App)</th>
              <th>Estoque</th>
              <th>Situação</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtrados
              .map((p) => {
                const ativo = isAtivo(p);
                const estSt = getEstoqueState(p);
                const un = p.unidade || 'UN';
                const cond = CONDICAO_MAP[p.condicao || 'novo'] || 'Novo';
                const margemDir = calcMargem(p.precoDireto, p.custo);
                const subMeta = [
                  p.marca,
                  p.categoria,
                  p.peso,
                  p.condicao && p.condicao !== 'novo' ? cond : '',
                ]
                  .filter(Boolean)
                  .join(' • ');

                let estBadgeCls = 'badge';
                if (estSt === 'zerado') estBadgeCls = 'pay-badge pay-pendente';
                else if (estSt === 'baixo') estBadgeCls = 'pay-badge pay-parcial';

                return `
                  <tr class="${ativo ? '' : 'prod-row-inactive'}">
                    <td>
                      <div class="cell-main prod-name-cell">
                        <span>${esc(p.nome)}</span>
                        ${p.sku ? `<span class="sku-tag">${esc(p.sku)}</span>` : ''}
                      </div>
                      ${subMeta ? `<div class="cell-sub">${esc(subMeta)}</div>` : ''}
                    </td>
                    <td>
                      <div class="cell-main">${formatBRL(p.custo)}</div>
                      ${
                        Number(p.precoDireto) > 0
                          ? `<div class="cell-sub ${margemDir.lucro >= 0 ? 'text-positive' : 'text-negative'}">Margem: ${Math.round(margemDir.pct)}%</div>`
                          : ''
                      }
                    </td>
                    <td>
                      <div class="cell-main text-positive">${formatBRL(p.precoDireto)}</div>
                      <div class="cell-sub">App: ${formatBRL(p.precoApp)}</div>
                    </td>
                    <td>
                      <span class="${estBadgeCls}">${Number(p.estoque) || 0} ${esc(un.toLowerCase())}</span>
                      ${Number(p.estoqueMinimo) > 0 ? `<div class="cell-sub">Mín: ${Number(p.estoqueMinimo)}</div>` : ''}
                    </td>
                    <td>
                      <div class="status-stack">
                        <span class="status-badge ${ativo ? 'status-entregue' : 'status-cancelado'}">
                          ${ativo ? 'Ativo' : 'Inativo'}
                        </span>
                        <span class="prod-cond-pill">${esc(cond)}</span>
                      </div>
                    </td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-copy-prod="${esc(p.id)}" title="Duplicar produto">
                          <span class="material-symbols-rounded">content_copy</span>
                        </button>
                        <button class="icon-btn" data-edit-prod="${esc(p.id)}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-prod="${esc(p.id)}" title="Excluir">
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

  container.querySelector('#btn-novo-produto')?.addEventListener('click', () => openProdutoModal());

  const searchInput = container.querySelector('#search-produtos');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderProdutos();
    const el = document.getElementById('search-produtos');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelector('#filter-prod-status')?.addEventListener('change', (e) => {
    filterStatus = e.target.value;
    renderProdutos();
  });

  container.querySelector('#filter-prod-cond')?.addEventListener('change', (e) => {
    filterCondicao = e.target.value;
    renderProdutos();
  });

  container.querySelector('#filter-prod-est')?.addEventListener('change', (e) => {
    filterEstoque = e.target.value;
    renderProdutos();
  });

  container.querySelectorAll('[data-copy-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prod = db.produtos.find((p) => p.id === btn.dataset.copyProd);
      if (prod) openProdutoModal(prod, true);
    });
  });

  container.querySelectorAll('[data-edit-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prod = db.produtos.find((p) => p.id === btn.dataset.editProd);
      if (prod) openProdutoModal(prod, false);
    });
  });

  container.querySelectorAll('[data-del-prod]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Excluir produto',
        message: 'Tem certeza que deseja excluir este produto do catálogo? Os pedidos antigos não serão afetados.',
        confirmText: 'Excluir',
        danger: true,
      });
      if (!ok) return;
      db.produtos = db.produtos.filter((p) => p.id !== btn.dataset.delProd);
      saveState();
      renderProdutos();
    });
  });
}

/* ==========================================================================
   MODAL DE PRODUTO COM ABAS (GERAL / PREÇOS / ESTOQUE / FISCAL)
   ========================================================================== */

function openProdutoModal(prod = null, isCopy = false) {
  const isEdit = Boolean(prod && !isCopy);
  const ativoIni = prod ? isAtivo(prod) : true;
  const tipoIni = prod?.tipo || 'produto';
  const condIni = prod?.condicao || 'novo';
  const unIni = prod?.unidade || 'UN';
  const skuIni = isCopy ? '' : (prod?.sku || '');
  const nomeIni = isCopy && prod?.nome ? `${prod.nome} (Cópia)` : (prod?.nome || '');
  const cats = getCategorias();

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg prod-modal-card">
      <div class="modal-header">
        <div>
          <h2>${isEdit ? 'Editar produto' : 'Novo produto'}</h2>
          <p class="prod-modal-sub">Organize SKU, preços com margem automática, estoque e dados fiscais.</p>
        </div>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>

      <!-- Abas do cadastro estilo Bling -->
      <div class="prod-tabs" role="tablist">
        <button type="button" class="prod-tab active" data-prod-tab="geral">
          <span class="material-symbols-rounded">inventory_2</span>
          <span>Dados Gerais</span>
        </button>
        <button type="button" class="prod-tab" data-prod-tab="precos">
          <span class="material-symbols-rounded">payments</span>
          <span>Preços & Margem</span>
        </button>
        <button type="button" class="prod-tab" data-prod-tab="estoque">
          <span class="material-symbols-rounded">warehouse</span>
          <span>Estoque</span>
        </button>
        <button type="button" class="prod-tab" data-prod-tab="fiscal">
          <span class="material-symbols-rounded">description</span>
          <span>Fiscal & Dimensões</span>
        </button>
      </div>

      <form id="form-produto">
        <!-- ABA 1: DADOS GERAIS -->
        <div class="prod-tab-panel active" data-prod-panel="geral">
          <div class="form-grid">
            <div class="form-field full">
              <label>Nome do produto *</label>
              <input name="nome" id="prod-nome" required value="${esc(nomeIni)}" placeholder="Ex: Alho Nobre 250g (Pote 240ml)" />
            </div>

            <div class="form-field">
              <label>Código (SKU)</label>
              <div class="cat-select-row">
                <input name="sku" id="prod-sku" value="${esc(skuIni)}" placeholder="Ex: ALH-0001" style="text-transform:uppercase;" />
                <button type="button" class="btn-mini-add" id="btn-gerar-sku" title="Gerar SKU automático">Gerar</button>
              </div>
            </div>
            <div class="form-field">
              <label>Código de barras (EAN / GTIN)</label>
              <input name="ean" value="${esc(isCopy ? '' : (prod?.ean || ''))}" placeholder="Opcional (ex: 789...)" />
            </div>

            <div class="form-field">
              <label>Situação</label>
              <select name="ativo">
                <option value="true" ${ativoIni ? 'selected' : ''}>Ativo (disponível para venda)</option>
                <option value="false" ${!ativoIni ? 'selected' : ''}>Inativo (oculto)</option>
              </select>
            </div>
            <div class="form-field">
              <label>Condição</label>
              <select name="condicao">
                ${Object.entries(CONDICAO_MAP)
                  .map(([k, v]) => `<option value="${k}" ${condIni === k ? 'selected' : ''}>${v}</option>`)
                  .join('')}
              </select>
            </div>

            <div class="form-field">
              <label>Tipo do item</label>
              <select name="tipo">
                ${Object.entries(TIPO_MAP)
                  .map(([k, v]) => `<option value="${k}" ${tipoIni === k ? 'selected' : ''}>${v}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-field">
              <label>Unidade de medida</label>
              <select name="unidade">
                ${UNIDADES.map((u) => `<option value="${u}" ${unIni === u ? 'selected' : ''}>${u}</option>`).join('')}
              </select>
            </div>

            <div class="form-field">
              <label>Marca / Fabricante</label>
              <input name="marca" value="${esc(prod?.marca || '')}" placeholder="Ex: Alho Nobre, Própria..." />
            </div>
            <div class="form-field">
              <label>Categoria</label>
              <input name="categoria" list="prod-cat-datalist" value="${esc(prod?.categoria || '')}" placeholder="Ex: Temperos, Potes, Kits..." />
              <datalist id="prod-cat-datalist">
                ${cats.map((c) => `<option value="${esc(c.nome)}"></option>`).join('')}
              </datalist>
            </div>

            <div class="form-field full">
              <label>Descrição / Observações internas</label>
              <textarea name="obs" rows="2" placeholder="Detalhes da embalagem, validade média, composição...">${esc(prod?.obs || '')}</textarea>
            </div>
          </div>
        </div>

        <!-- ABA 2: PREÇOS & MARGEM -->
        <div class="prod-tab-panel" data-prod-panel="precos">
          <div class="form-grid">
            <div class="form-field">
              <label>Preço de Custo (R$)</label>
              <input name="custo" id="prod-custo" type="text" value="${prod?.custo ?? 0}" />
            </div>
            <div class="form-field">
              <label>Preço Direto / Balcão (R$)</label>
              <input name="precoDireto" id="prod-direto" type="text" value="${prod?.precoDireto ?? 0}" />
            </div>
            <div class="form-field full">
              <label>Preço Apps / Delivery — iFood, Keeta, 99Food (R$)</label>
              <input name="precoApp" id="prod-app" type="text" value="${prod?.precoApp ?? 0}" />
            </div>
          </div>

          <!-- Painel ao vivo de lucratividade -->
          <div class="prod-margin-grid">
            <div class="prod-margin-card">
              <span>Lucro Direto</span>
              <strong id="prev-lucro-dir">R$ 0,00</strong>
              <small id="prev-margem-dir">Margem: 0%</small>
            </div>
            <div class="prod-margin-card">
              <span>Lucro Apps / Delivery</span>
              <strong id="prev-lucro-app">R$ 0,00</strong>
              <small id="prev-margem-app">Margem: 0%</small>
            </div>
          </div>
        </div>

        <!-- ABA 3: ESTOQUE -->
        <div class="prod-tab-panel" data-prod-panel="estoque">
          <div class="form-grid">
            <div class="form-field">
              <label>Estoque atual</label>
              <input name="estoque" type="number" min="0" step="1" value="${Number(prod?.estoque) || 0}" />
            </div>
            <div class="form-field">
              <label>Peso / Tamanho (exibição rápida)</label>
              <input name="peso" value="${esc(prod?.peso || '')}" placeholder="Ex: 250g, 500g, 1kg..." />
            </div>
            <div class="form-field">
              <label>Estoque mínimo (gera alerta)</label>
              <input name="estoqueMinimo" type="number" min="0" step="1" value="${Number(prod?.estoqueMinimo) || 0}" />
            </div>
            <div class="form-field">
              <label>Estoque máximo (opcional)</label>
              <input name="estoqueMaximo" type="number" min="0" step="1" value="${Number(prod?.estoqueMaximo) || 0}" />
            </div>
            <div class="form-field full">
              <label>Localização no estoque (opcional)</label>
              <input name="localizacao" value="${esc(prod?.localizacao || '')}" placeholder="Ex: Prateleira A2, Geladeira 1..." />
            </div>
          </div>
        </div>

        <!-- ABA 4: FISCAL & DIMENSÕES -->
        <div class="prod-tab-panel" data-prod-panel="fiscal">
          <div class="form-grid">
            <div class="form-field">
              <label>NCM (opcional)</label>
              <input name="ncm" value="${esc(prod?.ncm || '')}" placeholder="Ex: 2005.99.00" maxlength="14" />
            </div>
            <div class="form-field">
              <label>CEST (opcional)</label>
              <input name="cest" value="${esc(prod?.cest || '')}" placeholder="Ex: 17.001.00" maxlength="12" />
            </div>
            <div class="form-field full">
              <label>Origem da mercadoria</label>
              <select name="origem">
                ${ORIGENS_FISCAL.map(
                  (o) => `<option value="${esc(o)}" ${(prod?.origem || ORIGENS_FISCAL[0]) === o ? 'selected' : ''}>${esc(o)}</option>`
                ).join('')}
              </select>
            </div>
            <div class="form-field">
              <label>Peso Líquido (kg)</label>
              <input name="pesoLiquido" type="number" min="0" step="0.001" value="${prod?.pesoLiquido ?? ''}" placeholder="Ex: 0.250" />
            </div>
            <div class="form-field">
              <label>Peso Bruto (kg)</label>
              <input name="pesoBruto" type="number" min="0" step="0.001" value="${prod?.pesoBruto ?? ''}" placeholder="Ex: 0.380" />
            </div>
            <div class="form-field full">
              <label>Dimensões da embalagem (cm) — Largura × Altura × Profundidade</label>
              <div class="prod-dim-row">
                <input name="largura" type="number" min="0" step="0.1" value="${prod?.largura ?? ''}" placeholder="Larg." />
                <input name="altura" type="number" min="0" step="0.1" value="${prod?.altura ?? ''}" placeholder="Alt." />
                <input name="profundidade" type="number" min="0" step="0.1" value="${prod?.profundidade ?? ''}" placeholder="Prof." />
              </div>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Cancelar</button>
          <button type="submit" class="btn-primary">Salvar produto</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);

  /* ---------- Navegação entre abas do modal ---------- */
  const tabs = backdrop.querySelectorAll('.prod-tab');
  const panels = backdrop.querySelectorAll('.prod-tab-panel');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.prodTab;
      tabs.forEach((t) => t.classList.toggle('active', t === tab));
      panels.forEach((p) => p.classList.toggle('active', p.dataset.prodPanel === target));
    });
  });

  /* ---------- Gerador rápido de SKU ---------- */
  backdrop.querySelector('#btn-gerar-sku')?.addEventListener('click', () => {
    const nome = backdrop.querySelector('#prod-nome')?.value || '';
    const skuInput = backdrop.querySelector('#prod-sku');
    if (skuInput) {
      skuInput.value = gerarSkuSugerido(nome);
      skuInput.focus();
    }
  });

  /* ---------- Máscaras de dinheiro & cálculo ao vivo de margem ---------- */
  const custoInput = backdrop.querySelector('#prod-custo');
  const diretoInput = backdrop.querySelector('#prod-direto');
  const appInput = backdrop.querySelector('#prod-app');

  function updateMarginPreview() {
    const custo = parseMoney(custoInput.value);
    const direto = parseMoney(diretoInput.value);
    const app = parseMoney(appInput.value);

    const mDir = calcMargem(direto, custo);
    const mApp = calcMargem(app, custo);

    const elLucroDir = backdrop.querySelector('#prev-lucro-dir');
    const elMargemDir = backdrop.querySelector('#prev-margem-dir');
    const elLucroApp = backdrop.querySelector('#prev-lucro-app');
    const elMargemApp = backdrop.querySelector('#prev-margem-app');

    if (elLucroDir) {
      elLucroDir.textContent = formatBRL(mDir.lucro);
      elLucroDir.className = mDir.lucro >= 0 ? 'text-positive' : 'text-negative';
    }
    if (elMargemDir) elMargemDir.textContent = `Margem: ${mDir.pct.toFixed(1).replace('.', ',')}%`;

    if (elLucroApp) {
      elLucroApp.textContent = formatBRL(mApp.lucro);
      elLucroApp.className = mApp.lucro >= 0 ? 'text-positive' : 'text-negative';
    }
    if (elMargemApp) elMargemApp.textContent = `Margem: ${mApp.pct.toFixed(1).replace('.', ',')}%`;
  }

  attachMoneyMask(custoInput, updateMarginPreview);
  attachMoneyMask(diretoInput, updateMarginPreview);
  attachMoneyMask(appInput, updateMarginPreview);
  updateMarginPreview();

  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-produto').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));

    const payload = {
      nome: raw.nome.trim(),
      sku: (raw.sku || '').trim().toUpperCase(),
      ean: (raw.ean || '').trim(),
      ativo: raw.ativo === 'true',
      condicao: raw.condicao || 'novo',
      tipo: raw.tipo || 'produto',
      unidade: raw.unidade || 'UN',
      marca: (raw.marca || '').trim(),
      categoria: (raw.categoria || '').trim(),
      peso: (raw.peso || '').trim(),
      estoque: Number(raw.estoque) || 0,
      estoqueMinimo: Number(raw.estoqueMinimo) || 0,
      estoqueMaximo: Number(raw.estoqueMaximo) || 0,
      localizacao: (raw.localizacao || '').trim(),
      custo: parseMoney(raw.custo),
      precoDireto: parseMoney(raw.precoDireto),
      precoApp: parseMoney(raw.precoApp),
      ncm: (raw.ncm || '').trim(),
      cest: (raw.cest || '').trim(),
      origem: raw.origem || ORIGENS_FISCAL[0],
      pesoLiquido: raw.pesoLiquido !== '' ? Number(raw.pesoLiquido) : '',
      pesoBruto: raw.pesoBruto !== '' ? Number(raw.pesoBruto) : '',
      largura: raw.largura !== '' ? Number(raw.largura) : '',
      altura: raw.altura !== '' ? Number(raw.altura) : '',
      profundidade: raw.profundidade !== '' ? Number(raw.profundidade) : '',
      obs: (raw.obs || '').trim(),
    };

    if (isEdit) {
      Object.assign(prod, payload);
    } else {
      db.produtos.unshift({ id: uid('prod'), createdAt: new Date().toISOString(), ...payload });
    }

    saveState();
    renderProdutos();
    close();
  });
}