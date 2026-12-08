/* ==========================================================================
   FORNECEDORES — ALHO, POTES, RÓTULOS E INSUMOS
   ========================================================================== */

import { db, saveState, uid } from './store.js';
import { attachPhoneMask } from './masks.js';

let searchTerm = '';

export function initFornecedores() {
  renderFornecedores();
}

export function renderFornecedores() {
  const container = document.getElementById('view-fornecedores');
  if (!container) return;

  const filtrados = db.fornecedores.filter((f) => {
    const q = searchTerm.toLowerCase();
    return (
      f.nome.toLowerCase().includes(q) ||
      (f.categoria || '').toLowerCase().includes(q) ||
      (f.contato || '').toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Fornecedores</h1>
        <p class="subtitle">Fornecedores de alho, potes de vidro, tampas, rótulos e insumos.</p>
      </div>
      <button class="btn-primary" id="btn-novo-fornecedor">+ Novo fornecedor</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-fornecedores" placeholder="Buscar fornecedor ou categoria..." value="${searchTerm}" />
      </div>
    </div>

    ${
      filtrados.length === 0
        ? `<div class="empty-state">Nenhum fornecedor cadastrado. Clique em <strong>+ Novo fornecedor</strong>.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Fornecedor</th>
              <th>Categoria</th>
              <th>Contato / WhatsApp</th>
              <th>Pagamento</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtrados
              .map(
                (f) => `
              <tr>
                <td>
                  <div class="cell-main">${f.nome}</div>
                  ${f.obs ? `<div class="cell-sub">${f.obs}</div>` : ''}
                </td>
                <td><span class="badge">${f.categoria || 'Insumos'}</span></td>
                <td>${f.contato || '—'}</td>
                <td>${f.pagamento || 'PIX'}</td>
                <td>
                  <div class="row-actions">
                    <button class="icon-btn" data-edit-forn="${f.id}" title="Editar">
                      <span class="material-symbols-rounded">edit</span>
                    </button>
                    <button class="icon-btn btn-danger-ghost" data-del-forn="${f.id}" title="Excluir">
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

  container.querySelector('#btn-novo-fornecedor')?.addEventListener('click', () => openFornecedorModal());

  const searchInput = container.querySelector('#search-fornecedores');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderFornecedores();
    const el = document.getElementById('search-fornecedores');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelectorAll('[data-edit-forn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const forn = db.fornecedores.find((f) => f.id === btn.dataset.editForn);
      if (forn) openFornecedorModal(forn);
    });
  });

  container.querySelectorAll('[data-del-forn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!confirm('Excluir este fornecedor?')) return;
      db.fornecedores = db.fornecedores.filter((f) => f.id !== btn.dataset.delForn);
      saveState();
      renderFornecedores();
    });
  });
}

function openFornecedorModal(forn = null) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <h2>${forn ? 'Editar fornecedor' : 'Novo fornecedor'}</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-fornecedor">
        <div class="form-grid">
          <div class="form-field full">
            <label>Nome / Empresa *</label>
            <input name="nome" required value="${forn?.nome || ''}" placeholder="Ex: Distribuidora de Alho Central" />
          </div>
          <div class="form-field">
            <label>Categoria</label>
            <select name="categoria">
              ${['Matéria-prima (Alho)', 'Potes & Embalagens', 'Rótulos & Adesivos', 'Óleo / Temperos', 'Outros']
                .map((opt) => `<option value="${opt}" ${forn?.categoria === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label>Forma de pagamento</label>
            <select name="pagamento">
              ${['PIX', 'Dinheiro', 'Cartão', 'Boleto']
                .map((opt) => `<option value="${opt}" ${forn?.pagamento === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field full">
            <label>WhatsApp / Contato</label>
            <input name="contato" value="${forn?.contato || ''}" placeholder="(11) 99999-9999" />
          </div>
          <div class="form-field full">
            <label>Observações (pedido mínimo, prazo de entrega...)</label>
            <textarea name="obs" rows="2">${forn?.obs || ''}</textarea>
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
  attachPhoneMask(backdrop.querySelector('input[name="contato"]'));
  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-fornecedor').addEventListener('submit', (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));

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