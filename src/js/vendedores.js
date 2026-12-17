/* ==========================================================================
   VENDEDORES — CADASTRO ESTILO BLING (ABAS, COMISSÃO, METAS, REPASSE E CEP)
   ========================================================================== */

import { db, saveState, uid, formatBRL } from './store.js';
import { attachPhoneMask, attachCepLookup, attachCpfCnpjMask, attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';
import { uiConfirm } from './dialogs.js';

/* ==========================================================================
   ESTADO DOS FILTROS & HELPERS
   ========================================================================== */

let searchTerm = '';
let filterStatus = 'todos'; // 'todos' | 'ativo' | 'inativo'

function ensureVendedores() {
  if (!Array.isArray(db.vendedores)) db.vendedores = [];
  return db.vendedores;
}

function isAtivo(v) {
  return v.ativo !== false;
}

function getTipoPessoa(v) {
  if (v.tipoPessoa) return v.tipoPessoa;
  const digits = (v.documento || '').replace(/\D/g, '');
  return digits.length > 11 ? 'PJ' : 'PF';
}

function gerarCodigoVendedor() {
  const num = String(ensureVendedores().length + 1).padStart(4, '0');
  return `VND-${num}`;
}

function getWhatsAppUrl(phone) {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  const full = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${full}`;
}

function getStatsVendedor(vend) {
  const vendasAtivas = db.vendas.filter((v) => {
    if (v.status === 'cancelado') return false;
    if (v.vendedorId && v.vendedorId === vend.id) return true;
    const alvo = (v.vendedorNome || '').trim().toLowerCase();
    const nome = (vend.nome || '').trim().toLowerCase();
    const comApelido = vend.apelido ? `${vend.nome} (${vend.apelido})`.trim().toLowerCase() : '';
    return alvo && (alvo === nome || alvo === comApelido);
  });

  const qtd = vendasAtivas.length;
  const totalVendido = vendasAtivas.reduce((acc, v) => acc + (Number(v.liquido) || 0), 0);
  const totalComissao = vendasAtivas.reduce((acc, v) => acc + (Number(v.comissao) || 0), 0);
  return { qtd, totalVendido, totalComissao };
}

function formatComissaoPadrao(v) {
  const val = Number(v.comissaoValor) || 0;
  if (val <= 0) return 'Sem comissão';
  return v.comissaoTipo === 'R$' ? `${formatBRL(val)} / ped.` : `${val}%`;
}

/* ==========================================================================
   INICIALIZAÇÃO & RENDERIZAÇÃO PRINCIPAL
   ========================================================================== */

export function initVendedores() {
  ensureVendedores();
  renderVendedores();
}

export function renderVendedores() {
  const container = document.getElementById('view-vendedores');
  if (!container) return;

  const list = ensureVendedores();
  const totalAtivos = list.filter(isAtivo).length;
  let somaVendido = 0;
  let somaComissao = 0;
  const statsMap = new Map();

  list.forEach((v) => {
    const st = getStatsVendedor(v);
    statsMap.set(v.id, st);
    somaVendido += st.totalVendido;
    somaComissao += st.totalComissao;
  });

  const q = searchTerm.toLowerCase();
  const qDigits = searchTerm.replace(/\D/g, '');

  const filtrados = list.filter((v) => {
    const docDigits = (v.documento || '').replace(/\D/g, '');
    const matchText =
      (v.nome || '').toLowerCase().includes(q) ||
      (v.apelido || '').toLowerCase().includes(q) ||
      (v.codigo || '').toLowerCase().includes(q) ||
      (v.regiao || '').toLowerCase().includes(q) ||
      (v.telefone || '').toLowerCase().includes(q) ||
      (v.email || '').toLowerCase().includes(q) ||
      (v.documento || '').toLowerCase().includes(q) ||
      (qDigits && docDigits.includes(qDigits));

    const ativo = isAtivo(v);
    const matchStatus =
      filterStatus === 'todos' ||
      (filterStatus === 'ativo' && ativo) ||
      (filterStatus === 'inativo' && !ativo);

    return matchText && matchStatus;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Vendedores</h1>
        <p class="subtitle">Equipe comercial com comissão padrão, meta mensal, repasse PIX e acompanhamento de vendas.</p>
      </div>
      <button class="btn-primary" id="btn-novo-vendedor">+ Novo vendedor</button>
    </header>

    <!-- KPIs rápidos da equipe -->
    <div class="cad-kpis">
      <div class="balanco-kpi-card">
        <span>Equipe Cadastrada</span>
        <strong>${list.length}</strong>
        <small>${totalAtivos} ativo(s) para pedidos</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Inativos</span>
        <strong>${list.length - totalAtivos}</strong>
        <small>ocultos nos pedidos</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Total Vendido</span>
        <strong class="text-positive">${formatBRL(somaVendido)}</strong>
        <small>somado pela equipe</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Total em Comissões</span>
        <strong>${formatBRL(somaComissao)}</strong>
        <small>acumulado em pedidos</small>
      </div>
    </div>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-vendedores" placeholder="Buscar por nome, código, região, CPF/CNPJ ou WhatsApp..." value="${esc(searchTerm)}" />
      </div>
      <div class="toolbar-filters">
        <select class="filter-select" id="filter-vend-status">
          <option value="todos" ${filterStatus === 'todos' ? 'selected' : ''}>Todas situações</option>
          <option value="ativo" ${filterStatus === 'ativo' ? 'selected' : ''}>Somente ativos</option>
          <option value="inativo" ${filterStatus === 'inativo' ? 'selected' : ''}>Somente inativos</option>
        </select>
      </div>
    </div>

    ${
      filtrados.length === 0
        ? `<div class="empty-state">Nenhum vendedor encontrado. Clique em <strong>+ Novo vendedor</strong> para cadastrar.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Vendedor / Documento</th>
              <th>Contato / Região</th>
              <th>Comissão / Meta</th>
              <th>Vendas / Comissões</th>
              <th>Status</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtrados
              .map((v) => {
                const st = statsMap.get(v.id) || { qtd: 0, totalVendido: 0, totalComissao: 0 };
                const ativo = isAtivo(v);
                const tipo = getTipoPessoa(v);
                const waUrl = getWhatsAppUrl(v.telefone);
                const subDoc = [v.documento, v.chavePix ? 'PIX cadastrado' : ''].filter(Boolean).join(' • ');

                return `
                  <tr class="${ativo ? '' : 'cad-row-inactive'}">
                    <td>
                      <div class="cell-main cad-name-cell">
                        <span>${esc(v.nome)}</span>
                        ${v.codigo ? `<span class="cad-code-tag">${esc(v.codigo)}</span>` : ''}
                        <span class="cad-type-pill">${tipo}</span>
                        ${v.apelido ? `<span class="alias-tag">${esc(v.apelido)}</span>` : ''}
                      </div>
                      ${subDoc ? `<div class="cell-sub">${esc(subDoc)}</div>` : ''}
                      ${v.obs ? `<div class="cell-sub">${esc(v.obs)}</div>` : ''}
                    </td>
                    <td>
                      <div class="cell-main" style="font-weight:500;">${esc(v.telefone || '—')}</div>
                      ${v.regiao ? `<div class="cell-sub">Região: ${esc(v.regiao)}</div>` : ''}
                      ${v.email ? `<div class="cell-sub">${esc(v.email)}</div>` : ''}
                    </td>
                    <td>
                      <span class="badge">${esc(formatComissaoPadrao(v))}</span>
                      ${Number(v.metaMensal) > 0 ? `<div class="cell-sub">Meta: ${formatBRL(v.metaMensal)}</div>` : ''}
                    </td>
                    <td>
                      <div class="cell-main text-positive">${formatBRL(st.totalVendido)}</div>
                      <div class="cell-sub">${st.qtd} ped. • Com: <strong>${formatBRL(st.totalComissao)}</strong></div>
                    </td>
                    <td>
                      <span class="status-badge ${ativo ? 'status-entregue' : 'status-cancelado'}">
                        ${ativo ? 'Ativo' : 'Inativo'}
                      </span>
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
                        <button class="icon-btn" data-edit-vend="${esc(v.id)}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-vend="${esc(v.id)}" title="Excluir">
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

  container.querySelector('#btn-novo-vendedor')?.addEventListener('click', () => openVendedorModal());

  const searchInput = container.querySelector('#search-vendedores');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderVendedores();
    const el = document.getElementById('search-vendedores');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelector('#filter-vend-status')?.addEventListener('change', (e) => {
    filterStatus = e.target.value;
    renderVendedores();
  });

  container.querySelectorAll('[data-edit-vend]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const vend = ensureVendedores().find((v) => v.id === btn.dataset.editVend);
      if (vend) openVendedorModal(vend);
    });
  });

  container.querySelectorAll('[data-del-vend]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Excluir vendedor',
        message: 'Os pedidos antigos vinculados a ele não serão apagados.',
        confirmText: 'Excluir',
        danger: true,
      });
      if (!ok) return;
      db.vendedores = ensureVendedores().filter((v) => v.id !== btn.dataset.delVend);
      saveState();
      renderVendedores();
    });
  });
}

/* ==========================================================================
   MODAL DE VENDEDOR COM 4 ABAS (GERAL / ENDEREÇO / COMISSÃO / REPASSE & FISCAL)
   ========================================================================== */

function openVendedorModal(vend = null) {
  let comissaoTipo = vend?.comissaoTipo || '%';
  const ativoIni = vend ? isAtivo(vend) : true;
  const tipoIni = vend ? getTipoPessoa(vend) : 'PF';

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg cad-modal-card">
      <div class="modal-header">
        <div>
          <h2>${vend ? 'Editar vendedor' : 'Novo vendedor'}</h2>
          <p class="cad-modal-sub">Defina comissão padrão, meta individual, região, endereço e dados para repasse.</p>
        </div>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="cad-tabs" role="tablist">
        <button type="button" class="cad-tab active" data-cad-tab="geral">
          <span class="material-symbols-rounded">badge</span>
          <span>Dados Gerais</span>
        </button>
        <button type="button" class="cad-tab" data-cad-tab="endereco">
          <span class="material-symbols-rounded">location_on</span>
          <span>Endereço</span>
        </button>
        <button type="button" class="cad-tab" data-cad-tab="comissao">
          <span class="material-symbols-rounded">trending_up</span>
          <span>Comissão & Metas</span>
        </button>
        <button type="button" class="cad-tab" data-cad-tab="repasse">
          <span class="material-symbols-rounded">account_balance</span>
          <span>Repasse & Fiscal</span>
        </button>
      </div>

      <form id="form-vendedor">
        <!-- ABA 1: DADOS GERAIS -->
        <div class="cad-tab-panel active" data-cad-panel="geral">
          <div class="form-grid">
            <div class="form-field">
              <label>Nome completo *</label>
              <input name="nome" required value="${esc(vend?.nome || '')}" placeholder="Ex: João Oliveira" />
            </div>
            <div class="form-field">
              <label>Apelido (opcional)</label>
              <input name="apelido" value="${esc(vend?.apelido || '')}" placeholder="Ex: João Vendas" />
            </div>

            <div class="form-field">
              <label>Código do vendedor</label>
              <div class="cat-select-row">
                <input name="codigo" id="vend-codigo" value="${esc(vend?.codigo || '')}" placeholder="Ex: VND-0001" style="text-transform:uppercase;" />
                <button type="button" class="btn-mini-add" id="btn-gerar-cod-vend" title="Gerar código">Gerar</button>
              </div>
            </div>
            <div class="form-field">
              <label>Tipo de pessoa</label>
              <select name="tipoPessoa">
                <option value="PF" ${tipoIni === 'PF' ? 'selected' : ''}>Pessoa Física (PF)</option>
                <option value="PJ" ${tipoIni === 'PJ' ? 'selected' : ''}>Pessoa Jurídica / MEI (PJ)</option>
              </select>
            </div>

            <div class="form-field">
              <label>WhatsApp / Telefone</label>
              <input name="telefone" value="${esc(vend?.telefone || '')}" placeholder="(11) 99999-9999" />
            </div>
            <div class="form-field">
              <label>E-mail (opcional)</label>
              <input name="email" type="email" value="${esc(vend?.email || '')}" placeholder="vendedor@email.com" />
            </div>

            <div class="form-field">
              <label>Região / Área de atuação (opcional)</label>
              <input name="regiao" value="${esc(vend?.regiao || '')}" placeholder="Ex: Zona Oeste, Cotia, Centro..." />
            </div>
            <div class="form-field">
              <label>Situação</label>
              <select name="ativo">
                <option value="true" ${ativoIni ? 'selected' : ''}>Ativo (aparece nos pedidos)</option>
                <option value="false" ${!ativoIni ? 'selected' : ''}>Inativo</option>
              </select>
            </div>

            <div class="form-field full">
              <label>Observações internas</label>
              <textarea name="obs" rows="2">${esc(vend?.obs || '')}</textarea>
            </div>
          </div>
        </div>

        <!-- ABA 2: ENDEREÇO -->
        <div class="cad-tab-panel" data-cad-panel="endereco">
          <div class="form-grid">
            <div class="form-field">
              <label>CEP (preenche automático)</label>
              <input name="cep" id="vend-cep" value="${esc(vend?.cep || '')}" placeholder="00000-000" maxlength="9" />
              <span class="cep-status" id="vend-cep-status"></span>
            </div>
            <div class="form-field">
              <label>Bairro</label>
              <input name="bairro" id="vend-bairro" value="${esc(vend?.bairro || '')}" placeholder="Bairro" />
            </div>

            <div class="form-row-split">
              <div class="form-field">
                <label>Rua / Logradouro</label>
                <input name="logradouro" id="vend-logradouro" value="${esc(vend?.logradouro || '')}" placeholder="Rua, avenida..." />
              </div>
              <div class="form-field">
                <label>Número</label>
                <input name="numero" id="vend-numero" value="${esc(vend?.numero || '')}" placeholder="Ex: 85" />
              </div>
            </div>

            <div class="form-field">
              <label>Complemento</label>
              <input name="complemento" id="vend-complemento" value="${esc(vend?.complemento || '')}" placeholder="Apto, casa..." />
            </div>
            <div class="form-field">
              <label>Cidade / UF</label>
              <div class="cad-city-row">
                <input name="cidade" id="vend-cidade" value="${esc(vend?.cidade || '')}" placeholder="Cidade" />
                <input name="uf" id="vend-uf" value="${esc(vend?.uf || '')}" placeholder="SP" maxlength="2" style="text-transform:uppercase;" />
              </div>
            </div>
          </div>
        </div>

        <!-- ABA 3: COMISSÃO & METAS -->
        <div class="cad-tab-panel" data-cad-panel="comissao">
          <div class="form-grid">
            <div class="form-field">
              <label>Comissão padrão (% ou valor fixo)</label>
              <div class="input-toggle-group">
                <input id="vend-comissao" type="text" value="${vend?.comissaoValor ?? 0}" />
                <div class="unit-toggle" id="toggle-vend-com">
                  <button type="button" data-unit="%" class="${comissaoTipo === '%' ? 'active' : ''}">%</button>
                  <button type="button" data-unit="R$" class="${comissaoTipo === 'R$' ? 'active' : ''}">R$</button>
                </div>
              </div>
            </div>
            <div class="form-field">
              <label>Meta mensal individual (R$)</label>
              <input name="metaMensal" id="vend-meta" type="text" value="${vend?.metaMensal ?? 0}" />
            </div>

            <div class="form-field full">
              <label>Desconto máximo permitido por pedido (%) — opcional</label>
              <input name="descontoMax" type="number" min="0" max="100" step=".5" value="${vend?.descontoMax ?? ''}" placeholder="Ex: 10" />
            </div>
          </div>
        </div>

        <!-- ABA 4: REPASSE & FISCAL -->
        <div class="cad-tab-panel" data-cad-panel="repasse">
          <div class="form-grid">
            <div class="form-field">
              <label>Chave PIX para repasse</label>
              <input name="chavePix" value="${esc(vend?.chavePix || '')}" placeholder="CPF, celular, e-mail ou aleatória" />
            </div>
            <div class="form-field">
              <label>CPF ou CNPJ</label>
              <input name="documento" id="vend-documento" value="${esc(vend?.documento || '')}" placeholder="000.000.000-00" maxlength="18" />
            </div>

            <div class="form-field">
              <label>RG (opcional)</label>
              <input name="rg" value="${esc(vend?.rg || '')}" placeholder="Somente PF" />
            </div>
            <div class="form-field">
              <label>Inscrição Estadual / Municipal (opcional)</label>
              <input name="ie" value="${esc(vend?.ie || '')}" placeholder="Somente se PJ" />
            </div>

            <div class="form-field full">
              <label>Dados bancários (Banco, Agência, Conta — opcional)</label>
              <input name="dadosBancarios" value="${esc(vend?.dadosBancarios || '')}" placeholder="Ex: Nubank • Ag 0001 • Cc 12345-6" />
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Cancelar</button>
          <button type="submit" class="btn-primary">Salvar vendedor</button>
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

  backdrop.querySelector('#btn-gerar-cod-vend')?.addEventListener('click', () => {
    const codInput = backdrop.querySelector('#vend-codigo');
    if (codInput) {
      codInput.value = gerarCodigoVendedor();
      codInput.focus();
    }
  });

  attachPhoneMask(backdrop.querySelector('input[name="telefone"]'));
  attachCpfCnpjMask(backdrop.querySelector('#vend-documento'));
  attachMoneyMask(backdrop.querySelector('#vend-meta'));
  attachCepLookup(
    backdrop.querySelector('#vend-cep'),
    {
      logradouro: backdrop.querySelector('#vend-logradouro'),
      numero: backdrop.querySelector('#vend-numero'),
      complemento: backdrop.querySelector('#vend-complemento'),
      bairro: backdrop.querySelector('#vend-bairro'),
      cidade: backdrop.querySelector('#vend-cidade'),
      uf: backdrop.querySelector('#vend-uf'),
    },
    backdrop.querySelector('#vend-cep-status')
  );

  const comInput = backdrop.querySelector('#vend-comissao');
  const formatCom = () => {
    const val = parseMoney(comInput.value);
    comInput.value = comissaoTipo === 'R$' ? formatBRL(val) : `${val}%`;
  };
  formatCom();

  comInput.addEventListener('focus', () => {
    const val = parseMoney(comInput.value);
    comInput.value = val ? String(val).replace('.', ',') : '';
    comInput.select();
  });
  comInput.addEventListener('blur', formatCom);

  backdrop.querySelectorAll('#toggle-vend-com button').forEach((btn) => {
    btn.addEventListener('click', () => {
      comissaoTipo = btn.dataset.unit;
      backdrop.querySelectorAll('#toggle-vend-com button').forEach((b) => b.classList.toggle('active', b === btn));
      formatCom();
    });
  });

  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-vendedor').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const payload = {
      nome: raw.nome.trim(),
      apelido: raw.apelido.trim(),
      codigo: (raw.codigo || '').trim().toUpperCase(),
      tipoPessoa: raw.tipoPessoa || 'PF',
      telefone: raw.telefone.trim(),
      email: raw.email.trim(),
      regiao: (raw.regiao || '').trim(),
      documento: raw.documento.trim(),
      rg: (raw.rg || '').trim(),
      ie: (raw.ie || '').trim(),
      chavePix: (raw.chavePix || '').trim(),
      dadosBancarios: (raw.dadosBancarios || '').trim(),
      comissaoTipo,
      comissaoValor: parseMoney(comInput.value),
      metaMensal: parseMoney(raw.metaMensal),
      descontoMax: raw.descontoMax !== '' ? Number(raw.descontoMax) : '',
      cep: (raw.cep || '').trim(),
      logradouro: (raw.logradouro || '').trim(),
      numero: (raw.numero || '').trim(),
      complemento: (raw.complemento || '').trim(),
      bairro: (raw.bairro || '').trim(),
      cidade: (raw.cidade || '').trim(),
      uf: (raw.uf || '').trim().toUpperCase(),
      ativo: raw.ativo === 'true',
      obs: raw.obs.trim(),
    };

    const list = ensureVendedores();
    if (vend) {
      Object.assign(vend, payload);
    } else {
      list.unshift({ id: uid('vndr'), createdAt: new Date().toISOString(), ...payload });
    }

    saveState();
    renderVendedores();
    close();
  });
}