/* ==========================================================================
   CLIENTES — CADASTRO COMPLETO, APELIDO, CPF/CNPJ, IE E CEP AUTOMÁTICO
   ========================================================================== */

import { db, saveState, uid } from './store.js';
import { attachPhoneMask, attachCepLookup, attachCpfCnpjMask } from './masks.js';
import { esc } from './security.js';

let searchTerm = '';

export function initClientes() {
  renderClientes();
}

function formatEnderecoResumo(c) {
  if (c.logradouro) {
    const ruaNum = [c.logradouro, c.numero ? `nº ${c.numero}` : ''].filter(Boolean).join(', ');
    const extra = [c.complemento, c.bairro, c.cidade && c.uf ? `${c.cidade}/${c.uf}` : c.cidade]
      .filter(Boolean)
      .join(' • ');
    return { linha1: ruaNum, linha2: extra };
  }
  return { linha1: c.bairro || '—', linha2: '' };
}

export function renderClientes() {
  const container = document.getElementById('view-clientes');
  if (!container) return;

  const filtrados = db.clientes.filter((c) => {
    const q = searchTerm.toLowerCase();
    const qDigits = searchTerm.replace(/\D/g, '');
    const docDigits = (c.documento || '').replace(/\D/g, '');
    return (
      (c.nome || '').toLowerCase().includes(q) ||
      (c.apelido || '').toLowerCase().includes(q) ||
      (c.documento || '').toLowerCase().includes(q) ||
      (qDigits && docDigits.includes(qDigits)) ||
      (c.ie || '').toLowerCase().includes(q) ||
      (c.telefone || '').toLowerCase().includes(q) ||
      (c.logradouro || '').toLowerCase().includes(q) ||
      (c.bairro || '').toLowerCase().includes(q) ||
      (c.cidade || '').toLowerCase().includes(q) ||
      (c.cep || '').toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Clientes</h1>
        <p class="subtitle">Cadastro de clientes fixos, apelidos, CPF/CNPJ e endereços de entrega.</p>
      </div>
      <button class="btn-primary" id="btn-novo-cliente">+ Novo cliente</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-clientes" placeholder="Buscar por nome, apelido, CPF/CNPJ, WhatsApp ou bairro..." value="${esc(searchTerm)}" />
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
              <th>WhatsApp</th>
              <th>Canal</th>
              <th>Endereço</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtrados
              .map((c) => {
                const end = formatEnderecoResumo(c);
                const docInfo = [
                  c.documento ? c.documento : '',
                  c.ie ? `IE: ${c.ie}` : '',
                ].filter(Boolean).join(' • ');
                return `
                  <tr>
                    <td>
                      <div class="cell-main">
                        ${esc(c.nome)}
                        ${c.apelido ? `<span class="alias-tag">${esc(c.apelido)}</span>` : ''}
                      </div>
                      ${docInfo ? `<div class="cell-sub">${esc(docInfo)}</div>` : ''}
                      ${c.obs ? `<div class="cell-sub">${esc(c.obs)}</div>` : ''}
                    </td>
                    <td>${esc(c.telefone || '—')}</td>
                    <td><span class="badge">${esc(c.canal || 'Direto')}</span></td>
                    <td>
                      <div class="cell-main" style="font-weight:500;">${esc(end.linha1)}</div>
                      ${end.linha2 ? `<div class="cell-sub">${esc(end.linha2)}</div>` : ''}
                    </td>
                    <td>
                      <div class="row-actions">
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

  container.querySelectorAll('[data-edit-cliente]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cliente = db.clientes.find((c) => c.id === btn.dataset.editCliente);
      if (cliente) openClienteModal(cliente);
    });
  });

  container.querySelectorAll('[data-del-cliente]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!confirm('Excluir este cliente?')) return;
      db.clientes = db.clientes.filter((c) => c.id !== btn.dataset.delCliente);
      saveState();
      renderClientes();
    });
  });
}

function openClienteModal(cliente = null) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg">
      <div class="modal-header">
        <h2>${cliente ? 'Editar cliente' : 'Novo cliente'}</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-cliente">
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
            <label>CPF ou CNPJ (opcional)</label>
            <input name="documento" id="cli-documento" value="${esc(cliente?.documento || '')}" placeholder="000.000.000-00 ou 00.000.000/0001-00" maxlength="18" />
          </div>
          <div class="form-field">
            <label>Inscrição Estadual — IE (opcional)</label>
            <input name="ie" value="${esc(cliente?.ie || '')}" placeholder="Somente se possuir" />
          </div>

          <div class="form-field">
            <label>WhatsApp / Telefone</label>
            <input name="telefone" value="${esc(cliente?.telefone || '')}" placeholder="(11) 99999-9999" />
          </div>
          <div class="form-field">
            <label>Canal principal</label>
            <select name="canal">
              ${['Direto', 'iFood', 'Keeta', '99Food']
                .map((opt) => `<option value="${opt}" ${cliente?.canal === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>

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
            <div style="display:grid; grid-template-columns: 1fr 72px; gap: 8px;">
              <input name="cidade" id="cli-cidade" value="${esc(cliente?.cidade || '')}" placeholder="Cidade" />
              <input name="uf" id="cli-uf" value="${esc(cliente?.uf || '')}" placeholder="SP" maxlength="2" style="text-transform:uppercase;" />
            </div>
          </div>

          <div class="form-field full">
            <label>Observações (preferência de pote, dia de entrega...)</label>
            <textarea name="obs" rows="2">${esc(cliente?.obs || '')}</textarea>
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
  attachPhoneMask(backdrop.querySelector('input[name="telefone"]'));
  attachCpfCnpjMask(backdrop.querySelector('#cli-documento'));
  attachCepLookup(
    backdrop.querySelector('#cli-cep'),
    {
      logradouro: backdrop.querySelector('#cli-logradouro'),
      numero: backdrop.querySelector('#cli-numero'),
      complemento: backdrop.querySelector('#cli-complemento'),
      bairro: backdrop.querySelector('#cli-bairro'),
      cidade: backdrop.querySelector('#cli-cidade'),
      uf: backdrop.querySelector('#cli-uf'),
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
    const data = {
      nome: raw.nome.trim(),
      apelido: raw.apelido.trim(),
      documento: raw.documento.trim(),
      ie: raw.ie.trim(),
      telefone: raw.telefone.trim(),
      canal: raw.canal,
      cep: raw.cep.trim(),
      logradouro: raw.logradouro.trim(),
      numero: raw.numero.trim(),
      complemento: raw.complemento.trim(),
      bairro: raw.bairro.trim(),
      cidade: raw.cidade.trim(),
      uf: raw.uf.trim().toUpperCase(),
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