/* ==========================================================================
   FORNECEDORES — CADASTRO ESTILO BLING (ABAS, FISCAL, PIX, PRAZO E CEP)
   ========================================================================== */

import { db, saveState, uid, formatBRL, getCategorias, addCategoriaOuSub } from './store.js';
import { attachPhoneMask, attachCepLookup, attachCpfCnpjMask, attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';
import { uiConfirm, uiPrompt } from './dialogs.js';

/* ==========================================================================
   ESTADO DOS FILTROS & MAPAS DE OPÇÕES
   ========================================================================== */

let searchTerm = '';
let filterStatus = 'todos'; // 'todos' | 'ativo' | 'inativo'
let filterCat = 'todas';

const CONTRIBUINTE_MAP = {
  contribuinte: '1 - Contribuinte ICMS',
  isento: '2 - Contribuinte Isento',
  nao_contribuinte: '9 - Não Contribuinte',
};

const REGIMES = [
  'Simples Nacional',
  'MEI',
  'Lucro Presumido',
  'Lucro Real',
  'Produtor Rural / PF',
];

const PAGAMENTOS = ['PIX', 'Dinheiro', 'Cartão', 'Boleto', 'Transferência'];

/* ==========================================================================
   HELPERS DE NORMALIZAÇÃO & FORMATAÇÃO
   ========================================================================== */

function isAtivo(f) {
  return f.ativo !== false;
}

function getTipoPessoa(f) {
  if (f.tipoPessoa) return f.tipoPessoa;
  const digits = (f.documento || '').replace(/\D/g, '');
  return digits.length === 11 ? 'PF' : 'PJ';
}

function gerarCodigoFornecedor() {
  const num = String((db.fornecedores?.length || 0) + 1).padStart(4, '0');
  return `FOR-${num}`;
}

function getWhatsAppUrl(phone) {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  const full = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${full}`;
}

function formatEnderecoForn(f) {
  if (!f.logradouro && !f.bairro && !f.cidade) return '';
  const ruaNum = [f.logradouro, f.numero ? `nº ${f.numero}` : ''].filter(Boolean).join(', ');
  const rest = [f.bairro, f.cidade && f.uf ? `${f.cidade}/${f.uf}` : f.cidade].filter(Boolean).join(' • ');
  return [ruaNum, rest].filter(Boolean).join(' — ');
}

/* ==========================================================================
   INICIALIZAÇÃO & RENDERIZAÇÃO PRINCIPAL
   ========================================================================== */

export function initFornecedores() {
  renderFornecedores();
}

export function renderFornecedores() {
  const container = document.getElementById('view-fornecedores');
  if (!container) return;

  const todos = db.fornecedores || [];
  const totalAtivos = todos.filter(isAtivo).length;
  const catsAtendidas = new Set(todos.map((f) => f.categoria).filter(Boolean)).size;
  const totalComPix = todos.filter((f) => (f.chavePix || '').trim().length > 0).length;
  const categorias = getCategorias();

  const filtrados = todos.filter((f) => {
    const q = searchTerm.toLowerCase();
    const qDigits = searchTerm.replace(/\D/g, '');
    const docDigits = (f.documento || '').replace(/\D/g, '');
    const matchText =
      (f.nome || '').toLowerCase().includes(q) ||
      (f.apelido || '').toLowerCase().includes(q) ||
      (f.codigo || '').toLowerCase().includes(q) ||
      (f.representante || '').toLowerCase().includes(q) ||
      (f.documento || '').toLowerCase().includes(q) ||
      (qDigits && docDigits.includes(qDigits)) ||
      (f.ie || '').toLowerCase().includes(q) ||
      (f.categoria || '').toLowerCase().includes(q) ||
      (f.contato || '').toLowerCase().includes(q) ||
      (f.email || '').toLowerCase().includes(q) ||
      (f.bairro || '').toLowerCase().includes(q) ||
      (f.cidade || '').toLowerCase().includes(q);

    const ativo = isAtivo(f);
    const matchStatus =
      filterStatus === 'todos' ||
      (filterStatus === 'ativo' && ativo) ||
      (filterStatus === 'inativo' && !ativo);

    const matchCat = filterCat === 'todas' || (f.categoria || '') === filterCat;

    return matchText && matchStatus && matchCat;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Fornecedores</h1>
        <p class="subtitle">Fornecedores de alho, potes, tampas, rótulos e insumos com dados fiscais e PIX.</p>
      </div>
      <button class="btn-primary" id="btn-novo-fornecedor">+ Novo fornecedor</button>
    </header>

    <!-- KPIs rápidos de fornecedores -->
    <div class="cad-kpis">
      <div class="balanco-kpi-card">
        <span>Total de Fornecedores</span>
        <strong>${todos.length}</strong>
        <small>${totalAtivos} ativo(s) no cadastro</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Inativos</span>
        <strong>${todos.length - totalAtivos}</strong>
        <small>parceiros pausados</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Categorias Atendidas</span>
        <strong>${catsAtendidas}</strong>
        <small>linhas de insumos</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Com Chave PIX</span>
        <strong class="text-positive">${totalComPix}</strong>
        <small>prontos para repasse</small>
      </div>
    </div>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-fornecedores" placeholder="Buscar por nome, código, representante, CPF/CNPJ ou cidade..." value="${esc(searchTerm)}" />
      </div>
      <div class="toolbar-filters">
        <select class="filter-select" id="filter-forn-status">
          <option value="todos" ${filterStatus === 'todos' ? 'selected' : ''}>Todas situações</option>
          <option value="ativo" ${filterStatus === 'ativo' ? 'selected' : ''}>Somente ativos</option>
          <option value="inativo" ${filterStatus === 'inativo' ? 'selected' : ''}>Somente inativos</option>
        </select>
        <select class="filter-select" id="filter-forn-cat">
          <option value="todas" ${filterCat === 'todas' ? 'selected' : ''}>Todas categorias</option>
          ${categorias.map((c) => `<option value="${esc(c.nome)}" ${filterCat === c.nome ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}
        </select>
      </div>
    </div>

    ${
      filtrados.length === 0
        ? `<div class="empty-state">Nenhum fornecedor encontrado. Clique em <strong>+ Novo fornecedor</strong>.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Fornecedor / Documento</th>
              <th>Categoria / Situação</th>
              <th>Contato / Representante</th>
              <th>Condições</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtrados
              .map((f) => {
                const ativo = isAtivo(f);
                const tipo = getTipoPessoa(f);
                const end = formatEnderecoForn(f);
                const waUrl = getWhatsAppUrl(f.contato);
                const docInfo = [
                  f.documento ? f.documento : '',
                  f.ie ? `IE: ${f.ie}` : '',
                ]
                  .filter(Boolean)
                  .join(' • ');
                const condSub = [
                  Number(f.prazoEntregaDias) > 0 ? `Prazo: ${f.prazoEntregaDias}d` : '',
                  Number(f.pedidoMinimo) > 0 ? `Mín: ${formatBRL(f.pedidoMinimo)}` : '',
                  f.chavePix ? 'PIX cadastrado' : '',
                ]
                  .filter(Boolean)
                  .join(' • ');

                return `
                  <tr class="${ativo ? '' : 'cad-row-inactive'}">
                    <td>
                      <div class="cell-main cad-name-cell">
                        <span>${esc(f.nome)}</span>
                        ${f.codigo ? `<span class="cad-code-tag">${esc(f.codigo)}</span>` : ''}
                        <span class="cad-type-pill">${tipo}</span>
                        ${f.apelido ? `<span class="alias-tag">${esc(f.apelido)}</span>` : ''}
                      </div>
                      ${docInfo ? `<div class="cell-sub">${esc(docInfo)}</div>` : ''}
                      ${end ? `<div class="cell-sub">${esc(end)}</div>` : ''}
                      ${f.obs ? `<div class="cell-sub">${esc(f.obs)}</div>` : ''}
                    </td>
                    <td>
                      <div class="status-stack">
                        <span class="badge">${esc(f.categoria || 'Insumos')}</span>
                        <span class="status-badge ${ativo ? 'status-entregue' : 'status-cancelado'}">
                          ${ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div class="cell-main" style="font-weight:500;">${esc(f.contato || '—')}</div>
                      ${f.representante ? `<div class="cell-sub">Rep: ${esc(f.representante)}</div>` : ''}
                      ${f.email ? `<div class="cell-sub">${esc(f.email)}</div>` : ''}
                    </td>
                    <td>
                      <div class="cell-main" style="font-weight:500;">${esc(f.pagamento || 'PIX')}</div>
                      ${condSub ? `<div class="cell-sub">${esc(condSub)}</div>` : ''}
                    </td>
                    <td>
                      <div class="row-actions">
                        ${
                          waUrl
                            ? `<a class="icon-btn btn-whatsapp-ghost" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer" title="Abrir WhatsApp">
                                 <span class="material-symbols-rounded">chat</span>
                               </a>`
                            : ''
                        }
                        <button class="icon-btn" data-edit-forn="${esc(f.id)}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-forn="${esc(f.id)}" title="Excluir">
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

  container.querySelector('#btn-novo-fornecedor')?.addEventListener('click', () => openFornecedorModal());

  const searchInput = container.querySelector('#search-fornecedores');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderFornecedores();
    const el = document.getElementById('search-fornecedores');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelector('#filter-forn-status')?.addEventListener('change', (e) => {
    filterStatus = e.target.value;
    renderFornecedores();
  });

  container.querySelector('#filter-forn-cat')?.addEventListener('change', (e) => {
    filterCat = e.target.value;
    renderFornecedores();
  });

  container.querySelectorAll('[data-edit-forn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const forn = db.fornecedores.find((f) => f.id === btn.dataset.editForn);
      if (forn) openFornecedorModal(forn);
    });
  });

  container.querySelectorAll('[data-del-forn]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Excluir fornecedor',
        message: 'Tem certeza que deseja excluir este fornecedor? As compras antigas não serão apagadas.',
        confirmText: 'Excluir',
        danger: true,
      });
      if (!ok) return;
      db.fornecedores = db.fornecedores.filter((f) => f.id !== btn.dataset.delForn);
      saveState();
      renderFornecedores();
    });
  });
}

/* ==========================================================================
   MODAL DE FORNECEDOR COM 4 ABAS (GERAL / ENDEREÇO / FISCAL / COMERCIAL & PIX)
   ========================================================================== */

function openFornecedorModal(forn = null) {
  const ativoIni = forn ? isAtivo(forn) : true;
  const tipoIni = forn ? getTipoPessoa(forn) : 'PJ';
  const contribIni = forn?.contribuinte || 'contribuinte';

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg cad-modal-card">
      <div class="modal-header">
        <div>
          <h2>${forn ? 'Editar fornecedor' : 'Novo fornecedor'}</h2>
          <p class="cad-modal-sub">Organize contatos, endereço, dados fiscais, chave PIX e prazos de entrega.</p>
        </div>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="cad-tabs" role="tablist">
        <button type="button" class="cad-tab active" data-cad-tab="geral">
          <span class="material-symbols-rounded">local_shipping</span>
          <span>Dados Gerais</span>
        </button>
        <button type="button" class="cad-tab" data-cad-tab="endereco">
          <span class="material-symbols-rounded">location_on</span>
          <span>Endereço</span>
        </button>
        <button type="button" class="cad-tab" data-cad-tab="fiscal">
          <span class="material-symbols-rounded">receipt_long</span>
          <span>Fiscal</span>
        </button>
        <button type="button" class="cad-tab" data-cad-tab="comercial">
          <span class="material-symbols-rounded">payments</span>
          <span>Comercial & PIX</span>
        </button>
      </div>

      <form id="form-fornecedor">
        <!-- ABA 1: DADOS GERAIS -->
        <div class="cad-tab-panel active" data-cad-panel="geral">
          <div class="form-grid">
            <div class="form-field">
              <label>Nome / Razão Social *</label>
              <input name="nome" required value="${esc(forn?.nome || '')}" placeholder="Ex: Distribuidora de Alho Central" />
            </div>
            <div class="form-field">
              <label>Apelido / Nome Fantasia</label>
              <input name="apelido" value="${esc(forn?.apelido || '')}" placeholder="Ex: Alho do Ceasa / João Potes" />
            </div>

            <div class="form-field">
              <label>Código do fornecedor</label>
              <div class="cat-select-row">
                <input name="codigo" id="forn-codigo" value="${esc(forn?.codigo || '')}" placeholder="Ex: FOR-0001" style="text-transform:uppercase;" />
                <button type="button" class="btn-mini-add" id="btn-gerar-cod-forn" title="Gerar código">Gerar</button>
              </div>
            </div>
            <div class="form-field">
              <label>Tipo de pessoa</label>
              <select name="tipoPessoa">
                <option value="PJ" ${tipoIni === 'PJ' ? 'selected' : ''}>Pessoa Jurídica (PJ)</option>
                <option value="PF" ${tipoIni === 'PF' ? 'selected' : ''}>Pessoa Física / Produtor (PF)</option>
              </select>
            </div>

            <div class="form-field">
              <label>Categoria</label>
              <div class="cat-select-row">
                <select name="categoria" id="forn-cat-select"></select>
                <button type="button" class="btn-mini-add" id="btn-forn-add-cat" title="Criar categoria">+ Nova</button>
              </div>
            </div>
            <div class="form-field">
              <label>Situação</label>
              <select name="ativo">
                <option value="true" ${ativoIni ? 'selected' : ''}>Ativo</option>
                <option value="false" ${!ativoIni ? 'selected' : ''}>Inativo</option>
              </select>
            </div>

            <div class="form-field">
              <label>WhatsApp / Contato</label>
              <input name="contato" value="${esc(forn?.contato || '')}" placeholder="(11) 99999-9999" />
            </div>
            <div class="form-field">
              <label>Representante / Vendedor (opcional)</label>
              <input name="representante" value="${esc(forn?.representante || '')}" placeholder="Ex: Carlos (Comercial)" />
            </div>

            <div class="form-field full">
              <label>E-mail (opcional)</label>
              <input name="email" type="email" value="${esc(forn?.email || '')}" placeholder="pedidos@fornecedor.com.br" />
            </div>

            <div class="form-field full">
              <label>Observações (dias de entrega, condições especiais...)</label>
              <textarea name="obs" rows="2">${esc(forn?.obs || '')}</textarea>
            </div>
          </div>
        </div>

        <!-- ABA 2: ENDEREÇO -->
        <div class="cad-tab-panel" data-cad-panel="endereco">
          <div class="form-grid">
            <div class="form-field">
              <label>CEP (preenche automático)</label>
              <input name="cep" id="forn-cep" value="${esc(forn?.cep || '')}" placeholder="00000-000" maxlength="9" />
              <span class="cep-status" id="forn-cep-status"></span>
            </div>
            <div class="form-field">
              <label>Bairro</label>
              <input name="bairro" id="forn-bairro" value="${esc(forn?.bairro || '')}" placeholder="Bairro" />
            </div>

            <div class="form-row-split">
              <div class="form-field">
                <label>Rua / Logradouro</label>
                <input name="logradouro" id="forn-logradouro" value="${esc(forn?.logradouro || '')}" placeholder="Rua, avenida..." />
              </div>
              <div class="form-field">
                <label>Número</label>
                <input name="numero" id="forn-numero" value="${esc(forn?.numero || '')}" placeholder="Ex: 450" />
              </div>
            </div>

            <div class="form-field">
              <label>Complemento</label>
              <input name="complemento" id="forn-complemento" value="${esc(forn?.complemento || '')}" placeholder="Galpão, box, sala..." />
            </div>
            <div class="form-field">
              <label>Cidade / UF</label>
              <div class="cad-city-row">
                <input name="cidade" id="forn-cidade" value="${esc(forn?.cidade || '')}" placeholder="Cidade" />
                <input name="uf" id="forn-uf" value="${esc(forn?.uf || '')}" placeholder="SP" maxlength="2" style="text-transform:uppercase;" />
              </div>
              <div class="form-field full">
                <label>Código IBGE do Município (preenche automático pelo CEP)</label>
                <input name="codigoIbge" id="forn-ibge" value="${esc(forn?.codigoIbge || '')}" placeholder="Ex: 3513009" maxlength="7" />
              </div>
            </div>
          </div>
        </div>

        <div class="form-field full">
              <label>Código IBGE do Município (preenche automático pelo CEP)</label>
              <input name="codigoIbge" id="forn-ibge" value="${esc(forn?.codigoIbge || '')}" placeholder="Ex: 3513009" maxlength="7" />
        </div>

        <!-- ABA 3: FISCAL -->
        <div class="cad-tab-panel" data-cad-panel="fiscal">
          <div class="form-grid">
            <div class="form-field">
              <label>CPF ou CNPJ</label>
              <input name="documento" id="forn-documento" value="${esc(forn?.documento || '')}" placeholder="00.000.000/0001-00" maxlength="18" />
            </div>
            <div class="form-field">
              <label>Contribuinte ICMS</label>
              <select name="contribuinte">
                ${Object.entries(CONTRIBUINTE_MAP)
                  .map(([k, v]) => `<option value="${k}" ${contribIni === k ? 'selected' : ''}>${v}</option>`)
                  .join('')}
              </select>
            </div>

            <div class="form-field">
              <label>Inscrição Estadual (IE)</label>
              <input name="ie" value="${esc(forn?.ie || '')}" placeholder="Somente se possuir" />
            </div>
            <div class="form-field">
              <label>Inscrição Municipal (IM)</label>
              <input name="im" value="${esc(forn?.im || '')}" placeholder="Opcional" />
            </div>

            <div class="form-field full">
              <label>Regime Tributário</label>
              <select name="regimeTributario">
                ${REGIMES.map((r) => `<option value="${esc(r)}" ${(forn?.regimeTributario || REGIMES[0]) === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <!-- ABA 4: COMERCIAL & PIX -->
        <div class="cad-tab-panel" data-cad-panel="comercial">
          <div class="form-grid">
            <div class="form-field">
              <label>Forma de pagamento padrão</label>
              <select name="pagamento">
                ${PAGAMENTOS.map((opt) => `<option value="${opt}" ${(forn?.pagamento || 'PIX') === opt ? 'selected' : ''}>${opt}</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label>Chave PIX (opcional)</label>
              <input name="chavePix" value="${esc(forn?.chavePix || '')}" placeholder="CNPJ, e-mail, celular ou aleatória" />
            </div>

            <div class="form-field">
              <label>Prazo médio de entrega (dias)</label>
              <input name="prazoEntregaDias" type="number" min="0" step="1" value="${Number(forn?.prazoEntregaDias) || ''}" placeholder="Ex: 2" />
            </div>
            <div class="form-field">
              <label>Pedido mínimo (R$)</label>
              <input name="pedidoMinimo" id="forn-minimo" type="text" value="${forn?.pedidoMinimo ?? 0}" />
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Cancelar</button>
          <button type="submit" class="btn-primary">Salvar fornecedor</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);

  /* ---------- Navegação entre abas ---------- */
  const tabs = backdrop.querySelectorAll('.cad-tab');
  const panels = backdrop.querySelectorAll('.cad-tab-panel');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.cadTab;
      tabs.forEach((t) => t.classList.toggle('active', t === tab));
      panels.forEach((p) => p.classList.toggle('active', p.dataset.cadPanel === target));
    });
  });

  backdrop.querySelector('#btn-gerar-cod-forn')?.addEventListener('click', () => {
    const codInput = backdrop.querySelector('#forn-codigo');
    if (codInput) {
      codInput.value = gerarCodigoFornecedor();
      codInput.focus();
    }
  });

  attachPhoneMask(backdrop.querySelector('input[name="contato"]'));
  attachCpfCnpjMask(backdrop.querySelector('#forn-documento'));
  attachMoneyMask(backdrop.querySelector('#forn-minimo'));

  // Popula categorias dinâmicas
  const catSelect = backdrop.querySelector('#forn-cat-select');
  function populateCats(selected = '') {
    const cats = getCategorias();
    catSelect.innerHTML = cats
      .map((c) => `<option value="${esc(c.nome)}" ${c.nome === selected ? 'selected' : ''}>${esc(c.nome)}</option>`)
      .join('');
    if (selected && !cats.some((c) => c.nome === selected)) {
      catSelect.innerHTML += `<option value="${esc(selected)}" selected>${esc(selected)}</option>`;
    }
  }
  populateCats(forn?.categoria || getCategorias()[0]?.nome || '');

  backdrop.querySelector('#btn-forn-add-cat')?.addEventListener('click', async () => {
    const nova = await uiPrompt({
      title: 'Nova categoria',
      placeholder: 'Ex: Embalagens, Frete...',
      confirmText: 'Criar',
    });
    if (!nova || !nova.trim()) return;
    addCategoriaOuSub(nova);
    populateCats(nova.trim());
  });

  attachCepLookup(
    backdrop.querySelector('#forn-cep'),
    {
      logradouro: backdrop.querySelector('#forn-logradouro'),
      numero: backdrop.querySelector('#forn-numero'),
      complemento: backdrop.querySelector('#forn-complemento'),
      bairro: backdrop.querySelector('#forn-bairro'),
      cidade: backdrop.querySelector('#forn-cidade'),
      uf: backdrop.querySelector('#forn-uf'),
      codigoIbge: backdrop.querySelector('#forn-ibge'),
    },
    backdrop.querySelector('#forn-cep-status')
  );

  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-fornecedor').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const data = {
      nome: raw.nome.trim(),
      apelido: raw.apelido.trim(),
      codigo: (raw.codigo || '').trim().toUpperCase(),
      tipoPessoa: raw.tipoPessoa || 'PJ',
      ativo: raw.ativo === 'true',
      documento: raw.documento.trim(),
      contribuinte: raw.contribuinte || 'contribuinte',
      ie: raw.ie.trim(),
      im: (raw.im || '').trim(),
      regimeTributario: raw.regimeTributario || REGIMES[0],
      categoria: raw.categoria,
      pagamento: raw.pagamento,
      chavePix: (raw.chavePix || '').trim(),
      prazoEntregaDias: raw.prazoEntregaDias !== '' ? Number(raw.prazoEntregaDias) : '',
      pedidoMinimo: parseMoney(raw.pedidoMinimo),
      contato: raw.contato.trim(),
      representante: (raw.representante || '').trim(),
      email: (raw.email || '').trim(),
      cep: raw.cep.trim(),
      logradouro: raw.logradouro.trim(),
      numero: raw.numero.trim(),
      complemento: raw.complemento.trim(),
      bairro: raw.bairro.trim(),
      cidade: raw.cidade.trim(),
      uf: raw.uf.trim().toUpperCase(),
      codigoIbge: (raw.codigoIbge || '').replace(/\D/g, '').slice(0, 7),
      obs: raw.obs.trim(),
    };

    if (forn) {
      Object.assign(forn, data);
    } else {
      db.fornecedores.unshift({ id: uid('forn'), createdAt: new Date().toISOString(), ...data });
    }

    saveState();
    renderFornecedores();
    close();
  });
}