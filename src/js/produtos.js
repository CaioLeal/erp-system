/* ==========================================================================
   PRODUTOS & SERVIÇOS — CADASTRO ESTILO BLING (SKU, MARGEM, NF-E E NFS-E)
   ========================================================================== */

import { db, saveState, uid, formatBRL, getCategorias } from './store.js';
import { attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';
import { uiConfirm } from './dialogs.js';

/* ==========================================================================
   ESTADO DOS FILTROS & MAPAS DE OPÇÕES FISCAIS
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

const UNIDADES = ['UN', 'PT', 'KG', 'G', 'L', 'ML', 'PCT', 'CX', 'FD', 'HR', 'SV'];

const ORIGENS_FISCAL = [
  '0 - Nacional',
  '1 - Estrangeira (Importação direta)',
  '2 - Estrangeira (Mercado interno)',
  '3 - Nacional (> 40% conteúdo importado)',
  '5 - Nacional (<= 40% conteúdo importado)',
];

const CSOSN_OPCOES = [
  '102 - Tributada pelo Simples Nacional (sem permissão de crédito)',
  '101 - Tributada pelo Simples Nacional (com permissão de crédito)',
  '103 - Isenção do ICMS no Simples Nacional',
  '300 - Imune',
  '400 - Não tributada pelo Simples Nacional',
  '500 - ICMS cobrado anteriormente por substituição tributária (ST)',
  '900 - Outros (Simples Nacional)',
  '00 - Tributada integralmente (Regime Normal)',
  '40 - Isenta (Regime Normal)',
  '60 - ICMS cobrado anteriormente por ST (Regime Normal)',
];

const CODIGOS_SERVICO_SUGESTAO = [
  '04.16 - Psicologia / Terapia',
  '01.03 - Desenvolvimento / Processamento Web',
  '01.07 - Suporte técnico em informática',
  '17.01 - Assessoria ou consultoria',
  '14.01 - Manutenção e reparos',
  '08.02 - Instrução, treinamento e cursos',
];

/* ==========================================================================
   HELPERS DE NORMALIZAÇÃO & CÁLCULOS
   ========================================================================== */

function isAtivo(p) {
  return p.ativo !== false;
}

function isServico(p) {
  return p.tipo === 'servico';
}

function getEstoqueState(p) {
  if (isServico(p)) return 'ok';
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

function gerarSkuSugerido(nome = '', tipo = 'produto') {
  const fallback = tipo === 'servico' ? 'SRV' : 'PRD';
  const prefix = (nome || fallback)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 3)
    .padEnd(3, 'X');
  const num = String((db.produtos?.length || 0) + 1).padStart(4, '0');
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
  const totalServicos = todos.filter(isServico).length;
  const totalAlertas = todos.filter((p) => {
    const st = getEstoqueState(p);
    return isAtivo(p) && (st === 'zerado' || st === 'baixo');
  }).length;
  const valorEstoqueCusto = todos.reduce(
    (acc, p) => acc + (isServico(p) ? 0 : Math.max(0, Number(p.estoque) || 0) * (Number(p.custo) || 0)),
    0
  );

  const filtrados = todos.filter((p) => {
    const q = searchTerm.toLowerCase();
    const matchText =
      (p.nome || '').toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      (p.ean || '').toLowerCase().includes(q) ||
      (p.ncm || '').toLowerCase().includes(q) ||
      (p.codigoServico || '').toLowerCase().includes(q) ||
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
        <h1>Produtos & Serviços</h1>
        <p class="subtitle">Catálogo completo com SKU, margem automática, estoque e tributação pronta para NF-e, NFC-e e NFS-e.</p>
      </div>
      <button class="btn-primary" id="btn-novo-produto">+ Novo item</button>
    </header>

    <!-- KPIs rápidos do catálogo -->
    <div class="prod-kpis">
      <div class="balanco-kpi-card">
        <span>Total Cadastrado</span>
        <strong>${todos.length}</strong>
        <small>${totalAtivos} ativo(s)${totalServicos > 0 ? ` • ${totalServicos} serviço(s)` : ''}</small>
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
        <input type="text" id="search-produtos" placeholder="Buscar por nome, SKU, NCM, cód. serviço, marca ou categoria..." value="${esc(searchTerm)}" />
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
        ? `<div class="empty-state">Nenhum produto ou serviço encontrado. Clique em <strong>+ Novo item</strong> para cadastrar.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Item / SKU / Fiscal</th>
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
                const serv = isServico(p);
                const estSt = getEstoqueState(p);
                const un = p.unidade || (serv ? 'SV' : 'UN');
                const cond = CONDICAO_MAP[p.condicao || 'novo'] || 'Novo';
                const margemDir = calcMargem(p.precoDireto, p.custo);
                const fiscalTag = serv
                  ? (p.codigoServico ? `ISS ${p.aliquotaIss || 0}% • ${p.codigoServico}` : '')
                  : (p.ncm ? `NCM ${p.ncm}` : '');

                const subMeta = [
                  p.marca,
                  p.categoria,
                  p.peso,
                  fiscalTag,
                  !serv && p.condicao && p.condicao !== 'novo' ? cond : '',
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
                        ${p.tipo && p.tipo !== 'produto' ? `<span class="cad-type-pill">${esc(TIPO_MAP[p.tipo] || p.tipo)}</span>` : ''}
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
                      <div class="cell-sub">${serv ? 'Valor padrão' : `App: ${formatBRL(p.precoApp)}`}</div>
                    </td>
                    <td>
                      ${
                        serv
                          ? `<span class="badge">Serviço</span>`
                          : `<span class="${estBadgeCls}">${Number(p.estoque) || 0} ${esc(un.toLowerCase())}</span>
                             ${Number(p.estoqueMinimo) > 0 ? `<div class="cell-sub">Mín: ${Number(p.estoqueMinimo)}</div>` : ''}`
                      }
                    </td>
                    <td>
                      <div class="status-stack">
                        <span class="status-badge ${ativo ? 'status-entregue' : 'status-cancelado'}">
                          ${ativo ? 'Ativo' : 'Inativo'}
                        </span>
                        <span class="prod-cond-pill">${serv ? 'NFS-e' : esc(cond)}</span>
                      </div>
                    </td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-copy-prod="${esc(p.id)}" title="Duplicar item">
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
        title: 'Excluir item',
        message: 'Tem certeza que deseja excluir este item do catálogo? Os pedidos antigos não serão afetados.',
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
   MODAL DE PRODUTO / SERVIÇO COM 4 ABAS (GERAL / PREÇOS / ESTOQUE / FISCAL)
   ========================================================================== */

function openProdutoModal(prod = null, isCopy = false) {
  const isEdit = Boolean(prod && !isCopy);
  const ativoIni = prod ? isAtivo(prod) : true;
  const tipoIni = prod?.tipo || 'produto';
  const condIni = prod?.condicao || 'novo';
  const unIni = prod?.unidade || 'UN';
  const csosnIni = prod?.csosn || CSOSN_OPCOES[0];
  const issRetidoIni = prod?.issRetido === true;
  const skuIni = isCopy ? '' : (prod?.sku || '');
  const nomeIni = isCopy && prod?.nome ? `${prod.nome} (Cópia)` : (prod?.nome || '');
  const cats = getCategorias();

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg prod-modal-card">
      <div class="modal-header">
        <div>
          <h2>${isEdit ? 'Editar produto / serviço' : 'Novo produto / serviço'}</h2>
          <p class="prod-modal-sub">Organize SKU, preços com margem automática, estoque e tributação (NF-e / NFC-e / NFS-e).</p>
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
          <span>Fiscal & NF</span>
        </button>
      </div>

      <form id="form-produto">
        <!-- ABA 1: DADOS GERAIS -->
        <div class="prod-tab-panel active" data-prod-panel="geral">
          <div class="form-grid">
            <div class="form-field full">
              <label>Nome do produto ou serviço *</label>
              <input name="nome" id="prod-nome" required value="${esc(nomeIni)}" placeholder="Ex: Alho Nobre 250g ou Sessão de Psicologia" />
            </div>

            <div class="form-field">
              <label>Tipo do item</label>
              <select name="tipo" id="prod-tipo">
                ${Object.entries(TIPO_MAP)
                  .map(([k, v]) => `<option value="${k}" ${tipoIni === k ? 'selected' : ''}>${v}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-field">
              <label>Situação</label>
              <select name="ativo">
                <option value="true" ${ativoIni ? 'selected' : ''}>Ativo (disponível para venda)</option>
                <option value="false" ${!ativoIni ? 'selected' : ''}>Inativo (oculto)</option>
              </select>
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
              <label>Condição</label>
              <select name="condicao">
                ${Object.entries(CONDICAO_MAP)
                  .map(([k, v]) => `<option value="${k}" ${condIni === k ? 'selected' : ''}>${v}</option>`)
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
              <input name="categoria" list="prod-cat-datalist" value="${esc(prod?.categoria || '')}" placeholder="Ex: Temperos, Potes, Consultas..." />
              <datalist id="prod-cat-datalist">
                ${cats.map((c) => `<option value="${esc(c.nome)}"></option>`).join('')}
              </datalist>
            </div>

            <div class="form-field full">
              <label>Descrição / Observações internas</label>
              <textarea name="obs" rows="2" placeholder="Detalhes da embalagem, validade média, escopo do serviço...">${esc(prod?.obs || '')}</textarea>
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
          <div class="fiscal-mode-banner" id="prod-est-servico-hint" style="${tipoIni === 'servico' ? '' : 'display:none;'}">
            <span class="material-symbols-rounded">info</span>
            <span>Itens do tipo <strong>Serviço</strong> não precisam de controle de estoque físico.</span>
          </div>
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

        <!-- ABA 4: FISCAL & NF (ADAPTA PARA PRODUTO OU SERVIÇO) -->
        <div class="prod-tab-panel" data-prod-panel="fiscal">
          <div class="fiscal-mode-banner" id="prod-fiscal-banner">
            <span class="material-symbols-rounded">receipt_long</span>
            <span id="prod-fiscal-banner-text"></span>
          </div>

          <!-- BLOCO A: MERCADORIA (NF-E / NFC-E) -->
          <div id="prod-fiscal-mercadoria" style="${tipoIni === 'servico' ? 'display:none;' : ''}">
            <div class="form-grid">
              <div class="form-field">
                <label>NCM (8 dígitos)</label>
                <input name="ncm" value="${esc(prod?.ncm || '')}" placeholder="Ex: 2005.99.00" maxlength="14" />
              </div>
              <div class="form-field">
                <label>CEST (se sujeito a ST)</label>
                <input name="cest" value="${esc(prod?.cest || '')}" placeholder="Ex: 17.001.00" maxlength="12" />
              </div>

              <div class="form-field full">
                <label>CSOSN / CST (Tributação ICMS)</label>
                <select name="csosn">
                  ${CSOSN_OPCOES.map(
                    (o) => `<option value="${esc(o)}" ${csosnIni === o ? 'selected' : ''}>${esc(o)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="form-field">
                <label>CFOP específico (opcional)</label>
                <input name="cfop" value="${esc(prod?.cfop || '')}" placeholder="Vazio usa o padrão da empresa" maxlength="4" />
              </div>
              <div class="form-field">
                <label>Origem da mercadoria</label>
                <select name="origem">
                  ${ORIGENS_FISCAL.map(
                    (o) => `<option value="${esc(o)}" ${(prod?.origem || ORIGENS_FISCAL[0]) === o ? 'selected' : ''}>${esc(o)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="form-field">
                <label>Peso Líquido (kg)</label>
                <input name="pesoLiquido" type="number" min="0" step=".001" value="${prod?.pesoLiquido ?? ''}" placeholder="Ex: 0.250" />
              </div>
              <div class="form-field">
                <label>Peso Bruto (kg)</label>
                <input name="pesoBruto" type="number" min="0" step=".001" value="${prod?.pesoBruto ?? ''}" placeholder="Ex: 0.380" />
              </div>

              <div class="form-field full">
                <label>Dimensões da embalagem (cm) — Largura × Altura × Profundidade</label>
                <div class="prod-dim-row">
                  <input name="largura" type="number" min="0" step=".1" value="${prod?.largura ?? ''}" placeholder="Larg." />
                  <input name="altura" type="number" min="0" step=".1" value="${prod?.altura ?? ''}" placeholder="Alt." />
                  <input name="profundidade" type="number" min="0" step=".1" value="${prod?.profundidade ?? ''}" placeholder="Prof." />
                </div>
              </div>
            </div>
          </div>

          <!-- BLOCO B: SERVIÇO (NFS-E PADRÃO NACIONAL) -->
          <div id="prod-fiscal-servico" style="${tipoIni === 'servico' ? '' : 'display:none;'}">
            <div class="form-grid">
              <div class="form-field full">
                <label>Código de Tributação Nacional / Item LC 116</label>
                <input name="codigoServico" list="prod-serv-datalist" value="${esc(prod?.codigoServico || '')}" placeholder="Ex: 04.16 (Psicologia), 01.03 (Web)..." />
                <datalist id="prod-serv-datalist">
                  ${CODIGOS_SERVICO_SUGESTAO.map((s) => `<option value="${esc(s)}"></option>`).join('')}
                </datalist>
              </div>

              <div class="form-field">
                <label>Alíquota ISS (%)</label>
                <input name="aliquotaIss" type="number" min="0" max="5" step=".01" value="${prod?.aliquotaIss ?? ''}" placeholder="Ex: 2.00" />
              </div>
              <div class="form-field">
                <label>ISS Retido na fonte?</label>
                <select name="issRetido">
                  <option value="false" ${!issRetidoIni ? 'selected' : ''}>Não (padrão)</option>
                  <option value="true" ${issRetidoIni ? 'selected' : ''}>Sim (retido pelo tomador)</option>
                </select>
              </div>

              <div class="form-field full">
                <label>CNAE específico do serviço (opcional)</label>
                <input name="cnaeServico" value="${esc(prod?.cnaeServico || '')}" placeholder="Vazio usa o CNAE principal da empresa" />
              </div>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Cancelar</button>
          <button type="submit" class="btn-primary">Salvar item</button>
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

  /* ---------- Alternância Produto/Kit <-> Serviço na aba Fiscal ---------- */
  const tipoSelect = backdrop.querySelector('#prod-tipo');
  const mercBlock = backdrop.querySelector('#prod-fiscal-mercadoria');
  const servBlock = backdrop.querySelector('#prod-fiscal-servico');
  const estHint = backdrop.querySelector('#prod-est-servico-hint');
  const bannerText = backdrop.querySelector('#prod-fiscal-banner-text');

  function syncFiscalMode() {
    const isServ = tipoSelect.value === 'servico';
    if (mercBlock) mercBlock.style.display = isServ ? 'none' : '';
    if (servBlock) servBlock.style.display = isServ ? '' : 'none';
    if (estHint) estHint.style.display = isServ ? '' : 'none';
    if (bannerText) {
      bannerText.innerHTML = isServ
        ? 'Modo <strong>Serviço (NFS-e)</strong>: preencha o código de tributação e a alíquota de ISS.'
        : 'Modo <strong>Produto (NF-e / NFC-e)</strong>: preencha NCM, CSOSN/CST e Origem para emissão fiscal.';
    }
  }
  tipoSelect?.addEventListener('change', syncFiscalMode);
  syncFiscalMode();

  /* ---------- Gerador rápido de SKU ---------- */
  backdrop.querySelector('#btn-gerar-sku')?.addEventListener('click', () => {
    const nome = backdrop.querySelector('#prod-nome')?.value || '';
    const skuInput = backdrop.querySelector('#prod-sku');
    if (skuInput) {
      skuInput.value = gerarSkuSugerido(nome, tipoSelect?.value || 'produto');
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
      csosn: raw.csosn || CSOSN_OPCOES[0],
      cfop: (raw.cfop || '').replace(/\D/g, '').slice(0, 4),
      origem: raw.origem || ORIGENS_FISCAL[0],
      codigoServico: (raw.codigoServico || '').trim(),
      aliquotaIss: raw.aliquotaIss !== '' ? Number(raw.aliquotaIss) : '',
      issRetido: raw.issRetido === 'true',
      cnaeServico: (raw.cnaeServico || '').trim(),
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