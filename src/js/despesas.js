/* ==========================================================================
   DESPESAS — CONTROLE DE GASTOS OPERACIONAIS POR CATEGORIA
   ========================================================================== */

import { db, saveState, uid, formatBRL } from './store.js';
import { attachMoneyMask, parseMoney } from './masks.js';

let searchTerm = '';
let filterCat = 'todas';

const CATEGORIAS = [
  'Combustível / Entrega',
  'Divulgação / Panfletos',
  'Embalagens & Potes',
  'Rótulos & Adesivos',
  'Matéria-prima (Alho)',
  'Taxas / Manutenção',
  'Outros',
];

export function initDespesas() {
  renderDespesas();
}

export function renderDespesas() {
  const container = document.getElementById('view-despesas');
  if (!container) return;

  const filtradas = db.despesas.filter((d) => {
    const q = searchTerm.toLowerCase();
    const matchText = (d.descricao || '').toLowerCase().includes(q);
    const matchCat = filterCat === 'todas' || d.categoria === filterCat;
    return matchText && matchCat;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Despesas</h1>
        <p class="subtitle">Combustível, divulgação, embalagens e outros gastos do dia a dia.</p>
      </div>
      <button class="btn-primary" id="btn-nova-despesa">+ Nova despesa</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-despesas" placeholder="Buscar despesa..." value="${searchTerm}" />
      </div>
      <select class="filter-select" id="filter-desp-cat">
        <option value="todas">Todas as categorias</option>
        ${CATEGORIAS.map((c) => `<option value="${c}" ${filterCat === c ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
    </div>

    ${
      filtradas.length === 0
        ? `<div class="empty-state">Nenhuma despesa lançada. Clique em <strong>+ Nova despesa</strong>.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Data</th>
              <th>Descrição</th>
              <th>Categoria</th>
              <th>Valor</th>
              <th>Status</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtradas
              .map((d) => {
                const dataFmt = d.data ? d.data.split('-').reverse().join('/') : '—';
                const cls = d.status === 'pago' ? 'status-entregue' : 'status-aberto';
                return `
                  <tr>
                    <td>${dataFmt}</td>
                    <td><div class="cell-main">${d.descricao}</div></td>
                    <td><span class="badge">${d.categoria}</span></td>
                    <td><strong class="text-negative">${formatBRL(d.valor)}</strong></td>
                    <td><span class="status-badge ${cls}">${d.status === 'pago' ? 'Pago' : 'Pendente'}</span></td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-edit-desp="${d.id}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-desp="${d.id}" title="Excluir">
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

  container.querySelector('#btn-nova-despesa')?.addEventListener('click', () => openDespesaModal());

  const searchInput = container.querySelector('#search-despesas');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderDespesas();
    const el = document.getElementById('search-despesas');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelector('#filter-desp-cat')?.addEventListener('change', (e) => {
    filterCat = e.target.value;
    renderDespesas();
  });

  container.querySelectorAll('[data-edit-desp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const desp = db.despesas.find((d) => d.id === btn.dataset.editDesp);
      if (desp) openDespesaModal(desp);
    });
  });

  container.querySelectorAll('[data-del-desp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!confirm('Excluir esta despesa?')) return;
      db.despesas = db.despesas.filter((d) => d.id !== btn.dataset.delDesp);
      saveState();
      renderDespesas();
    });
  });
}

function openDespesaModal(desp = null) {
  const hoje = new Date().toISOString().slice(0, 10);
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <h2>${desp ? 'Editar despesa' : 'Nova despesa'}</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-despesa">
        <div class="form-grid">
          <div class="form-field full">
            <label>Descrição *</label>
            <input name="descricao" required value="${desp?.descricao || ''}" placeholder="Ex: Gasolina entregas da semana" />
          </div>
          <div class="form-field">
            <label>Categoria</label>
            <select name="categoria">
              ${CATEGORIAS.map((c) => `<option value="${c}" ${desp?.categoria === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label>Data</label>
            <input name="data" type="date" value="${desp?.data || hoje}" required />
          </div>
          <div class="form-field">
            <label>Valor (R$)</label>
            <input name="valor" id="desp-valor" type="text" value="${desp?.valor ?? 0}" required />
          </div>
          <div class="form-field">
            <label>Status</label>
            <select name="status">
              <option value="pago" ${(desp?.status || 'pago') === 'pago' ? 'selected' : ''}>Pago</option>
              <option value="pendente" ${desp?.status === 'pendente' ? 'selected' : ''}>Pendente</option>
            </select>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Cancelar</button>
          <button type="submit" class="btn-primary">Salvar despesa</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);
  attachMoneyMask(backdrop.querySelector('#desp-valor'));

  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-despesa').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const payload = {
      descricao: raw.descricao.trim(),
      categoria: raw.categoria,
      data: raw.data,
      valor: parseMoney(raw.valor),
      status: raw.status,
    };

    if (desp) {
      Object.assign(desp, payload);
    } else {
      db.despesas.unshift({ id: uid('dsp'), createdAt: new Date().toISOString(), ...payload });
    }

    saveState();
    renderDespesas();
    close();
  });
}