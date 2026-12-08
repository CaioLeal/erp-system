/* ==========================================================================
   PRODUTOS — CATÁLOGO ALHO NOBRE (CUSTO, PREÇO DIRETO, PREÇO APP, ESTOQUE)
   ========================================================================== */

import { db, saveState, uid, formatBRL } from './store.js';
import { attachMoneyMask, parseMoney } from './masks.js';

export function initProdutos() {
  renderProdutos();
}

export function renderProdutos() {
  const container = document.getElementById('view-produtos');
  if (!container) return;

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Produtos</h1>
        <p class="subtitle">Tabela de preços (Direto vs. Apps), custo unitário e estoque.</p>
      </div>
      <button class="btn-primary" id="btn-novo-produto">+ Novo produto</button>
    </header>

    ${
      db.produtos.length === 0
        ? `<div class="empty-state">Nenhum produto cadastrado.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Produto</th>
              <th>Custo</th>
              <th>Preço Direto</th>
              <th>Preço Apps</th>
              <th>Margem (Direto)</th>
              <th>Estoque</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${db.produtos
              .map((p) => {
                const lucro = (Number(p.precoDireto) || 0) - (Number(p.custo) || 0);
                const margem = p.precoDireto > 0 ? Math.round((lucro / p.precoDireto) * 100) : 0;
                return `
                  <tr>
                    <td>
                      <div class="cell-main">${p.nome}</div>
                      <div class="cell-sub">${p.peso || '—'}</div>
                    </td>
                    <td>${formatBRL(p.custo)}</td>
                    <td><strong>${formatBRL(p.precoDireto)}</strong></td>
                    <td>${formatBRL(p.precoApp)}</td>
                    <td><span class="badge">${margem}%</span></td>
                    <td>${p.estoque ?? 0} un.</td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-edit-prod="${p.id}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-prod="${p.id}" title="Excluir">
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
            <input name="nome" required value="${prod?.nome || ''}" placeholder="Ex: Alho Nobre 500g (Pote 600ml)" />
          </div>
          <div class="form-field">
            <label>Peso / Embalagem</label>
            <input name="peso" value="${prod?.peso || ''}" placeholder="Ex: 500g" />
          </div>
          <div class="form-field">
            <label>Estoque atual (un.)</label>
            <input name="estoque" type="number" min="0" value="${prod?.estoque ?? 0}" />
          </div>
          <div class="form-field">
            <label>Custo unitário (R$)</label>
            <input name="custo" type="text" value="${prod?.custo ?? 0}" />
          </div>
          <div class="form-field">
            <label>Preço venda direta (R$)</label>
            <input name="precoDireto" type="text" value="${prod?.precoDireto ?? 0}" />
          </div>
          <div class="form-field full">
            <label>Preço apps — iFood / Keeta / 99Food (R$)</label>
            <input name="precoApp" type="text" value="${prod?.precoApp ?? 0}" />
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

  // Aplica a máscara R$ 0,00 nos 3 campos de preço
  attachMoneyMask(backdrop.querySelector('input[name="custo"]'));
  attachMoneyMask(backdrop.querySelector('input[name="precoDireto"]'));
  attachMoneyMask(backdrop.querySelector('input[name="precoApp"]'));

  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-produto').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const data = {
      nome: raw.nome.trim(),
      peso: raw.peso.trim(),
      estoque: Number(raw.estoque) || 0,
      custo: parseMoney(raw.custo),
      precoDireto: parseMoney(raw.precoDireto),
      precoApp: parseMoney(raw.precoApp),
    };

    if (prod) {
      Object.assign(prod, data);
    } else {
      db.produtos.push({ id: uid('prod'), ...data });
    }

    saveState();
    renderProdutos();
    close();
  });
}