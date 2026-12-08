/* ==========================================================================
   CLIENTES — CADASTRO, BUSCA, EDIÇÃO E EXCLUSÃO
   ========================================================================== */

import { db, saveState, uid } from './store.js';
import { attachPhoneMask } from './masks.js';

let searchTerm = '';

export function initClientes() {
  renderClientes();
}

export function renderClientes() {
  const container = document.getElementById('view-clientes');
  if (!container) return;

  const filtrados = db.clientes.filter((c) => {
    const q = searchTerm.toLowerCase();
    return (
      c.nome.toLowerCase().includes(q) ||
      (c.telefone || '').toLowerCase().includes(q) ||
      (c.bairro || '').toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Clientes</h1>
        <p class="subtitle">Cadastro de clientes fixas e recorrência de pedidos.</p>
      </div>
      <button class="btn-primary" id="btn-novo-cliente">+ Novo cliente</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-clientes" placeholder="Buscar por nome, WhatsApp ou bairro..." value="${searchTerm}" />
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
              <th>Cliente</th>
              <th>WhatsApp</th>
              <th>Canal</th>
              <th>Endereço / Bairro</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtrados
              .map(
                (c) => `
              <tr>
                <td>
                  <div class="cell-main">${c.nome}</div>
                  ${c.obs ? `<div class="cell-sub">${c.obs}</div>` : ''}
                </td>
                <td>${c.telefone || '—'}</td>
                <td><span class="badge">${c.canal || 'Direto'}</span></td>
                <td>${c.bairro || '—'}</td>
                <td>
                  <div class="row-actions">
                    <button class="icon-btn" data-edit-cliente="${c.id}" title="Editar">
                      <span class="material-symbols-rounded">edit</span>
                    </button>
                    <button class="icon-btn btn-danger-ghost" data-del-cliente="${c.id}" title="Excluir">
                      <span class="material-symbols-rounded">delete</span>
                    </button>
                  </div>
                </td>
              </tr>
            `
              )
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
    <div class="modal-card">
      <div class="modal-header">
        <h2>${cliente ? 'Editar cliente' : 'Novo cliente'}</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-cliente">
        <div class="form-grid">
          <div class="form-field full">
            <label>Nome completo *</label>
            <input name="nome" required value="${cliente?.nome || ''}" placeholder="Ex: Maria Silva" />
          </div>
          <div class="form-field">
            <label>WhatsApp / Telefone</label>
            <input name="telefone" value="${cliente?.telefone || ''}" placeholder="(11) 99999-9999" />
          </div>
          <div class="form-field">
            <label>Canal principal</label>
            <select name="canal">
              ${['Direto', 'iFood', 'Keeta', '99Food']
                .map((opt) => `<option value="${opt}" ${cliente?.canal === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field full">
            <label>Endereço / Bairro</label>
            <input name="bairro" value="${cliente?.bairro || ''}" placeholder="Rua, número e bairro" />
          </div>
          <div class="form-field full">
            <label>Observações (preferência de pote, dia de entrega...)</label>
            <textarea name="obs" rows="2">${cliente?.obs || ''}</textarea>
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
  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-cliente').addEventListener('submit', (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));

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