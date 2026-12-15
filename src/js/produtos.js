/* ==========================================================================
   PRODUTOS — CADASTRO, BUSCA, PREÇOS (DIRETO / APP) E ESTOQUE
   ========================================================================== */

import { db, saveState, uid, formatBRL } from './store.js';
import { attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';

let searchTerm = '';

export function initProdutos() {
  renderProdutos();
}

export function renderProdutos() {
  const container = document.getElementById('view-produtos');
  if (!container) return;

  const filtrados = db.produtos.filter((p) => {
    const q = searchTerm.toLowerCase();
    return (
      (p.nome || '').toLowerCase().includes(q) ||
      (p.peso || '').toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Produtos</h1>
        <p class="subtitle">Catálogo de produtos, custos, preços (direto e apps) e estoque.</p>
      </div>
      <button class="btn-primary" id="btn-novo-produto">+ Novo produto</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-produtos" placeholder="Buscar produto por nome ou peso..." value="${esc(searchTerm)}" />
      </div>
    </div>

    ${
      filtrados.length === 0
        ? `<div class="empty-state">Nenhum produto encontrado. Clique em <strong>+ Novo produto</strong>.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Produto</th>
              <th>Custo</th>
              <th>Preço Direto</th>
              <th>Preço App</th>
              <th>Estoque</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtrados
              .map(
                (p) => `
              <tr>
                <td>
                  <div class="cell-main">${esc(p.nome)}</div>
                  ${p.peso ? `<div class="cell-sub">${esc(p.peso)}</div>` : ''}
                </td>
                <td>${formatBRL(p.custo)}</td>
                <td><strong class="text-positive">${formatBRL(p.precoDireto)}</strong></td>
                <td>${formatBRL(p.precoApp)}</td>
                <td><span class="badge">${Number(p.estoque) || 0} un.</span></td>
                <td>
                  <div class="row-actions">
                    <button class="icon-btn" data-edit-prod="${esc(p.id)}" title="Editar">
                      <span class="material-symbols-rounded">edit</span>
                    </button>
                    <button class="icon-btn btn-danger-ghost" data-del-prod="${esc(p.id)}" title="Excluir">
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

  container.querySelector('#btn-novo-produto')?.addEventListener('click', () => openProdutoModal());

  const searchInput = container.querySelector('#search-produtos');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderProdutos();
    const el = document.getElementById('search-produtos');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelectorAll('[data-edit-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prod = db.produtos.find((p) => p.id === btn.dataset.editProd);
      if (prod) openProdutoModal(prod);
    });
  });

  container.querySelectorAll('[data-del-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!confirm('Excluir este produto?')) return;
      db.produtos = db.produtos.filter((p) => p.id !== btn.dataset.delProd);
      saveState();
      renderProdutos();
    });
  });
}

function openProdutoModal(prod = null) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <h2>${prod ? 'Editar produto' : 'Novo produto'}</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-produto">
        <div class="form-grid">
          <div class="form-field full">
            <label>Nome do produto *</label>
            <input name="nome" required value="${esc(prod?.nome || '')}" placeholder="Ex: Alho Nobre 250g (Pote 240ml)" />
          </div>
          <div class="form-field">
            <label>Peso / Tamanho</label>
            <input name="peso" value="${esc(prod?.peso || '')}" placeholder="Ex: 250g, 500g, 1kg..." />
          </div>
          <div class="form-field">
            <label>Estoque (un.)</label>
            <input name="estoque" type="number" min="0" value="${Number(prod?.estoque) || 0}" />
          </div>
          <div class="form-field">
            <label>Custo unitário (R$)</label>
            <input name="custo" id="prod-custo" type="text" value="${prod?.custo ?? 0}" />
          </div>
          <div class="form-field">
            <label>Preço Direto (R$)</label>
            <input name="precoDireto" id="prod-direto" type="text" value="${prod?.precoDireto ?? 0}" />
          </div>
          <div class="form-field full">
            <label>Preço Apps / Delivery (R$)</label>
            <input name="precoApp" id="prod-app" type="text" value="${prod?.precoApp ?? 0}" />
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
  attachMoneyMask(backdrop.querySelector('#prod-custo'));
  attachMoneyMask(backdrop.querySelector('#prod-direto'));
  attachMoneyMask(backdrop.querySelector('#prod-app'));

  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-produto').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const payload = {
      nome: raw.nome.trim(),
      peso: raw.peso.trim(),
      estoque: Number(raw.estoque) || 0,
      custo: parseMoney(raw.custo),
      precoDireto: parseMoney(raw.precoDireto),
      precoApp: parseMoney(raw.precoApp),
    };

    if (prod) {
      Object.assign(prod, payload);
    } else {
      db.produtos.unshift({ id: uid('prod'), createdAt: new Date().toISOString(), ...payload });
    }

    saveState();
    renderProdutos();
    close();
  });
}
