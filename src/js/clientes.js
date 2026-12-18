/* ==========================================================================
   CLIENTES — CADASTRO COMPLETO ESTILO BLING (ABAS, FISCAL, COMERCIAL E CEP)
   ========================================================================== */

import { db, saveState, uid, formatBRL } from './store.js';
import { attachPhoneMask, attachCepLookup, attachCpfCnpjMask, attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';
import { uiConfirm } from './dialogs.js';

/* ==========================================================================
   ESTADO DOS FILTROS & MAPAS DE OPÇÕES
   ========================================================================== */

let searchTerm = '';
let filterStatus = 'todos'; // 'todos' | 'ativo' | 'inativo'
let filterCanal = 'todos';

const CONTRIBUINTE_MAP = {
  nao_contribuinte: '9 - Não Contribuinte',
  contribuinte: '1 - Contribuinte ICMS',
  isento: '2 - Contribuinte Isento',
};

const CANAIS = ['Direto', 'iFood', 'Keeta', '99Food'];
const PAGAMENTOS = ['PIX', 'Dinheiro', 'Cartão', 'Boleto', 'Repasse App'];

/* ==========================================================================
   HELPERS DE NORMALIZAÇÃO & FORMATAÇÃO
   ========================================================================== */

function isAtivo(c) {
  return c.ativo !== false;
}

function getTipoPessoa(c) {
  if (c.tipoPessoa) return c.tipoPessoa;
  const digits = (c.documento || '').replace(/\D/g, '');
  return digits.length > 11 ? 'PJ' : 'PF';
}

function gerarCodigoCliente() {
  const num = String((db.clientes?.length || 0) + 1).padStart(4, '0');
  return `CLI-${num}`;
}

function getWhatsAppUrl(phone) {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  const full = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${full}`;
}

function formatEnderecoResumo(c) {
  if (c.logradouro) {
    const ruaNum = [c.logradouro, c.numero ? `nº ${c.numero}` : ''].filter(Boolean).join(', ');
    const extra = [c.complemento, c.bairro, c.cidade && c.uf ? `${c.cidade}/${c.uf}` : c.cidade]
      .filter(Boolean)
      .join(' • ');
    return { linha1: ruaNum, linha2: extra };
  }
  return { linha1: c.bairro || '—', linha2: c.cidade || '' };
}

/* ==========================================================================
   INICIALIZAÇÃO & RENDERIZAÇÃO PRINCIPAL
   ========================================================================== */

export function initClientes() {
  renderClientes();
}

export function renderClientes() {
  const container = document.getElementById('view-clientes');
  if (!container) return;

  const todos = db.clientes || [];
  const totalAtivos = todos.filter(isAtivo).length;
  const totalPJ = todos.filter((c) => getTipoPessoa(c) === 'PJ').length;
  const totalDireto = todos.filter((c) => (c.canal || 'Direto') === 'Direto').length;

  const filtrados = todos.filter((c) => {
    const q = searchTerm.toLowerCase();
    const qDigits = searchTerm.replace(/\D/g, '');
    const docDigits = (c.documento || '').replace(/\D/g, '');
    const matchText =
      (c.nome || '').toLowerCase().includes(q) ||
      (c.apelido || '').toLowerCase().includes(q) ||
      (c.codigo || '').toLowerCase().includes(q) ||
      (c.documento || '').toLowerCase().includes(q) ||
      (qDigits && docDigits.includes(qDigits)) ||
      (c.ie || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q) ||
      (c.telefone || '').toLowerCase().includes(q) ||
      (c.logradouro || '').toLowerCase().includes(q) ||
      (c.bairro || '').toLowerCase().includes(q) ||
      (c.cidade || '').toLowerCase().includes(q) ||
      (c.cep || '').toLowerCase().includes(q);

    const ativo = isAtivo(c);
    const matchStatus =
      filterStatus === 'todos' ||
      (filterStatus === 'ativo' && ativo) ||
      (filterStatus === 'inativo' && !ativo);

    const matchCanal = filterCanal === 'todos' || (c.canal || 'Direto') === filterCanal;

    return matchText && matchStatus && matchCanal;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Clientes</h1>
        <p class="subtitle">Cadastro completo com dados fiscais, endereço automático, canal e condições comerciais.</p>
      </div>
      <button class="btn-primary" id="btn-novo-cliente">+ Novo cliente</button>
    </header>

    <!-- KPIs rápidos de clientes -->
    <div class="cad-kpis">
      <div class="balanco-kpi-card">
        <span>Total de Clientes</span>
        <strong>${todos.length}</strong>
        <small>${totalAtivos} ativo(s) na base</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Inativos</span>
        <strong>${todos.length - totalAtivos}</strong>
        <small>cadastros pausados</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Empresas (PJ)</span>
        <strong>${totalPJ}</strong>
        <small>${todos.length - totalPJ} pessoa(s) física(s)</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Canal Direto</span>
        <strong class="text-positive">${totalDireto}</strong>
        <small>venda sem taxas de app</small>
      </div>
    </div>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-clientes" placeholder="Buscar por nome, código, apelido, CPF/CNPJ, WhatsApp ou bairro..." value="${esc(searchTerm)}" />
      </div>
      <div class="toolbar-filters">
        <select class="filter-select" id="filter-cli-status">
          <option value="todos" ${filterStatus === 'todos' ? 'selected' : ''}>Todas situações</option>
          <option value="ativo" ${filterStatus === 'ativo' ? 'selected' : ''}>Somente ativos</option>
          <option value="inativo" ${filterStatus === 'inativo' ? 'selected' : ''}>Somente inativos</option>
        </select>
        <select class="filter-select" id="filter-cli-canal">
          <option value="todos" ${filterCanal === 'todos' ? 'selected' : ''}>Todos os canais</option>
          ${CANAIS.map((cn) => `<option value="${cn}" ${filterCanal === cn ? 'selected' : ''}>${cn}</option>`).join('')}
        </select>
      </div>
    </div>

    ${
      filtrados.length === 0
        ? `<div class="empty-state">Nenhum cliente encontrado. Clique em <strong>+ Novo cliente</strong> para cadastrar.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Cliente / Documento</th>
              <th>Contato</th>
              <th>Canal / Situação</th>
              <th>Endereço</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtrados
              .map((c) => {
                const ativo = isAtivo(c);
                const tipo = getTipoPessoa(c);
                const end = formatEnderecoResumo(c);
                const waUrl = getWhatsAppUrl(c.telefone);
                const docInfo = [
                  c.documento ? c.documento : '',
                  c.ie ? `IE: ${c.ie}` : '',
                ]
                  .filter(Boolean)
                  .join(' • ');

                return `
                  <tr class="${ativo ? '' : 'cad-row-inactive'}">
                    <td>
                      <div class="cell-main cad-name-cell">
                        <span>${esc(c.nome)}</span>
                        ${c.codigo ? `<span class="cad-code-tag">${esc(c.codigo)}</span>` : ''}
                        <span class="cad-type-pill">${tipo}</span>
                        ${c.apelido ? `<span class="alias-tag">${esc(c.apelido)}</span>` : ''}
                      </div>
                      ${docInfo ? `<div class="cell-sub">${esc(docInfo)}</div>` : ''}
                      ${c.obs ? `<div class="cell-sub">${esc(c.obs)}</div>` : ''}
                    </td>
                    <td>
                      <div class="cell-main" style="font-weight:500;">${esc(c.telefone || '—')}</div>
                      ${c.email ? `<div class="cell-sub">${esc(c.email)}</div>` : ''}
                    </td>
                    <td>
                      <div class="status-stack">
                        <span class="badge">${esc(c.canal || 'Direto')}</span>
                        <span class="status-badge ${ativo ? 'status-entregue' : 'status-cancelado'}">
                          ${ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div class="cell-main" style="font-weight:500;">${esc(end.linha1)}</div>
                      ${end.linha2 ? `<div class="cell-sub">${esc(end.linha2)}</div>` : ''}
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
                        <button class="icon-btn" data-edit-cliente="${esc(c.id)}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-cliente="${esc(c.id)}" title="Excluir">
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

  container.querySelector('#btn-novo-cliente')?.addEventListener('click', () => openClienteModal());

  const searchInput = container.querySelector('#search-clientes');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderClientes();
    const el = document.getElementById('search-clientes');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelector('#filter-cli-status')?.addEventListener('change', (e) => {
    filterStatus = e.target.value;
    renderClientes();
  });

  container.querySelector('#filter-cli-canal')?.addEventListener('change', (e) => {
    filterCanal = e.target.value;
    renderClientes();
  });

  container.querySelectorAll('[data-edit-cliente]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cliente = db.clientes.find((c) => c.id === btn.dataset.editCliente);
      if (cliente) openClienteModal(cliente);
    });
  });

  container.querySelectorAll('[data-del-cliente]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Excluir cliente',
        message: 'Tem certeza que deseja excluir este cliente? Os pedidos antigos não serão apagados.',
        confirmText: 'Excluir',
        danger: true,
      });
      if (!ok) return;
      db.clientes = db.clientes.filter((c) => c.id !== btn.dataset.delCliente);
      saveState();
      renderClientes();
    });
  });
}

/* ==========================================================================
   MODAL DE CLIENTE COM 4 ABAS (GERAL / ENDEREÇO / FISCAL / COMERCIAL)
   ========================================================================== */

function openClienteModal(cliente = null) {
  const ativoIni = cliente ? isAtivo(cliente) : true;
  const tipoIni = cliente ? getTipoPessoa(cliente) : 'PF';
  const contribIni = cliente?.contribuinte || 'nao_contribuinte';
  const vendedores = Array.isArray(db.vendedores) ? db.vendedores.filter((v) => v.ativo !== false) : [];

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg cad-modal-card">
      <div class="modal-header">
        <div>
          <h2>${cliente ? 'Editar cliente' : 'Novo cliente'}</h2>
          <p class="cad-modal-sub">Preencha o básico na primeira aba ou complete endereço, fiscal e comercial.</p>
        </div>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="cad-tabs" role="tablist">
        <button type="button" class="cad-tab active" data-cad-tab="geral">
          <span class="material-symbols-rounded">person</span>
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
          <span class="material-symbols-rounded">storefront</span>
          <span>Comercial</span>
        </button>
      </div>

      <form id="form-cliente">
        <!-- ABA 1: DADOS GERAIS -->
        <div class="cad-tab-panel active" data-cad-panel="geral">
          <div class="form-grid">
            <div class="form-field">
              <label>Nome completo / Razão Social *</label>
              <input name="nome" required value="${esc(cliente?.nome || '')}" placeholder="Ex: Maria Silva" />
            </div>
            <div class="form-field">
              <label>Apelido / Nome Fantasia</label>
              <input name="apelido" value="${esc(cliente?.apelido || '')}" placeholder="Ex: Dona Maria / Mercado Central" />
            </div>

            <div class="form-field">
              <label>Código do cliente</label>
              <div class="cat-select-row">
                <input name="codigo" id="cli-codigo" value="${esc(cliente?.codigo || '')}" placeholder="Ex: CLI-0001" style="text-transform:uppercase;" />
                <button type="button" class="btn-mini-add" id="btn-gerar-cod-cli" title="Gerar código">Gerar</button>
              </div>
            </div>
            <div class="form-field">
              <label>Tipo de pessoa</label>
              <select name="tipoPessoa">
                <option value="PF" ${tipoIni === 'PF' ? 'selected' : ''}>Pessoa Física (PF)</option>
                <option value="PJ" ${tipoIni === 'PJ' ? 'selected' : ''}>Pessoa Jurídica (PJ)</option>
              </select>
            </div>

            <div class="form-field">
              <label>WhatsApp / Telefone</label>
              <input name="telefone" value="${esc(cliente?.telefone || '')}" placeholder="(11) 99999-9999" />
            </div>
            <div class="form-field">
              <label>E-mail (opcional)</label>
              <input name="email" type="email" value="${esc(cliente?.email || '')}" placeholder="cliente@email.com" />
            </div>

            <div class="form-field">
              <label>Canal principal</label>
              <select name="canal">
                ${CANAIS.map((opt) => `<option value="${opt}" ${cliente?.canal === opt ? 'selected' : ''}>${opt}</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label>Situação</label>
              <select name="ativo">
                <option value="true" ${ativoIni ? 'selected' : ''}>Ativo</option>
                <option value="false" ${!ativoIni ? 'selected' : ''}>Inativo</option>
              </select>
            </div>

            <div class="form-field full">
              <label>Observações (preferência de pote, melhor horário de entrega...)</label>
              <textarea name="obs" rows="2">${esc(cliente?.obs || '')}</textarea>
            </div>
          </div>
        </div>

        <!-- ABA 2: ENDEREÇO -->
        <div class="cad-tab-panel" data-cad-panel="endereco">
          <div class="form-grid">
            <div class="form-field">
              <label>CEP (preenche automático)</label>
              <input name="cep" id="cli-cep" value="${esc(cliente?.cep || '')}" placeholder="00000-000" maxlength="9" />
              <span class="cep-status" id="cli-cep-status"></span>
            </div>
            <div class="form-field">
              <label>Bairro</label>
              <input name="bairro" id="cli-bairro" value="${esc(cliente?.bairro || '')}" placeholder="Bairro" />
            </div>

            <div class="form-row-split">
              <div class="form-field">
                <label>Rua / Logradouro</label>
                <input name="logradouro" id="cli-logradouro" value="${esc(cliente?.logradouro || '')}" placeholder="Ex: Av. Paulista" />
              </div>
              <div class="form-field">
                <label>Número</label>
                <input name="numero" id="cli-numero" value="${esc(cliente?.numero || '')}" placeholder="Ex: 120" />
              </div>
            </div>

            <div class="form-field">
              <label>Complemento</label>
              <input name="complemento" id="cli-complemento" value="${esc(cliente?.complemento || '')}" placeholder="Apto, bloco, fundos..." />
            </div>
            <div class="form-field">
              <label>Cidade / UF</label>
              <div class="cad-city-row">
                <input name="cidade" id="cli-cidade" value="${esc(cliente?.cidade || '')}" placeholder="Cidade" />
                <input name="uf" id="cli-uf" value="${esc(cliente?.uf || '')}" placeholder="SP" maxlength="2" style="text-transform:uppercase;" />
              </div>
            </div>

            <div class="form-field full">
              <label>Código IBGE do Município (preenche automático pelo CEP)</label>
              <input name="codigoIbge" id="cli-ibge" value="${esc(cliente?.codigoIbge || '')}" placeholder="Ex: 3513009" maxlength="7" />
            </div>
            </div>
          </div>
        </div>

        <!-- ABA 3: FISCAL -->
        <div class="cad-tab-panel" data-cad-panel="fiscal">
          <div class="form-grid">
            <div class="form-field">
              <label>CPF ou CNPJ</label>
              <input name="documento" id="cli-documento" value="${esc(cliente?.documento || '')}" placeholder="000.000.000-00 ou 00.000.000/0001-00" maxlength="18" />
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
              <input name="ie" value="${esc(cliente?.ie || '')}" placeholder="Somente se possuir" />
            </div>
            <div class="form-field">
              <label>Inscrição Municipal (IM)</label>
              <input name="im" value="${esc(cliente?.im || '')}" placeholder="Opcional" />
            </div>

            <div class="form-field">
              <label>RG (opcional)</label>
              <input name="rg" value="${esc(cliente?.rg || '')}" placeholder="Somente PF" />
            </div>
            <div class="form-field">
              <label>Data de nascimento (opcional)</label>
              <input name="dataNascimento" type="date" value="${esc(cliente?.dataNascimento || '')}" />
            </div>

            <div class="form-field full">
              <label>E-mail para envio de NF-e / XML (opcional)</label>
              <input name="emailNfe" type="email" value="${esc(cliente?.emailNfe || '')}" placeholder="financeiro@empresa.com.br" />
            </div>
          </div>
        </div>

        <!-- ABA 4: COMERCIAL -->
        <div class="cad-tab-panel" data-cad-panel="comercial">
          <div class="form-grid">
            <div class="form-field">
              <label>Forma de pagamento padrão</label>
              <select name="pagamentoPadrao">
                ${PAGAMENTOS.map((p) => `<option value="${p}" ${(cliente?.pagamentoPadrao || 'PIX') === p ? 'selected' : ''}>${p}</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label>Limite de crédito (R$)</label>
              <input name="limiteCredito" id="cli-limite" type="text" value="${cliente?.limiteCredito ?? 0}" />
            </div>

            <div class="form-field full">
              <label>Vendedor padrão vinculado (opcional)</label>
              <select name="vendedorPadraoId">
                <option value="">Nenhum (venda própria)</option>
                ${vendedores
                  .map(
                    (v) => `<option value="${esc(v.id)}" ${cliente?.vendedorPadraoId === v.id ? 'selected' : ''}>${esc(v.nome)}${v.apelido ? ` (${esc(v.apelido)})` : ''}</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Cancelar</button>
          <button type="submit" class="btn-primary">Salvar cliente</button>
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

  backdrop.querySelector('#btn-gerar-cod-cli')?.addEventListener('click', () => {
    const codInput = backdrop.querySelector('#cli-codigo');
    if (codInput) {
      codInput.value = gerarCodigoCliente();
      codInput.focus();
    }
  });

  attachPhoneMask(backdrop.querySelector('input[name="telefone"]'));
  attachCpfCnpjMask(backdrop.querySelector('#cli-documento'));
  attachMoneyMask(backdrop.querySelector('#cli-limite'));
  attachCepLookup(
    backdrop.querySelector('#cli-cep'),
    {
      logradouro: backdrop.querySelector('#cli-logradouro'),
      numero: backdrop.querySelector('#cli-numero'),
      complemento: backdrop.querySelector('#cli-complemento'),
      bairro: backdrop.querySelector('#cli-bairro'),
      cidade: backdrop.querySelector('#cli-cidade'),
      uf: backdrop.querySelector('#cli-uf'),
      codigoIbge: backdrop.querySelector('#cli-ibge'),
    },
    backdrop.querySelector('#cli-cep-status')
  );

  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-cliente').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const vendObj = vendedores.find((v) => v.id === raw.vendedorPadraoId);

    const data = {
      nome: raw.nome.trim(),
      apelido: raw.apelido.trim(),
      codigo: (raw.codigo || '').trim().toUpperCase(),
      tipoPessoa: raw.tipoPessoa || 'PF',
      ativo: raw.ativo === 'true',
      documento: raw.documento.trim(),
      contribuinte: raw.contribuinte || 'nao_contribuinte',
      ie: raw.ie.trim(),
      im: (raw.im || '').trim(),
      rg: (raw.rg || '').trim(),
      dataNascimento: raw.dataNascimento || '',
      email: (raw.email || '').trim(),
      emailNfe: (raw.emailNfe || '').trim(),
      telefone: raw.telefone.trim(),
      canal: raw.canal,
      pagamentoPadrao: raw.pagamentoPadrao || 'PIX',
      limiteCredito: parseMoney(raw.limiteCredito),
      vendedorPadraoId: vendObj ? vendObj.id : '',
      vendedorPadraoNome: vendObj ? vendObj.nome : '',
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

    if (cliente) {
      Object.assign(cliente, data);
    } else {
      db.clientes.unshift({ id: uid('cli'), createdAt: new Date().toISOString(), ...data });
    }

    saveState();
    renderClientes();
    close();
  });
}