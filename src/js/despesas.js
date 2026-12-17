/* ==========================================================================
   DESPESAS — CATEGORIAS, SUBCATEGORIAS DINÂMICAS E DIALOGS CUSTOMIZADOS
   ========================================================================== */

import { db, saveState, uid, formatBRL, getCategorias, addCategoriaOuSub } from './store.js';
import { attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';
import { openCategoriasModal } from './categorias.js';
import { uiConfirm, uiPrompt } from './dialogs.js';

let searchTerm = '';
let filterCat = 'todas';

export function initDespesas() {
  renderDespesas();
}

export function renderDespesas() {
  const container = document.getElementById('view-despesas');
  if (!container) return;

  const categorias = getCategorias();

  const filtradas = db.despesas.filter((d) => {
    const q = searchTerm.toLowerCase();
    const matchText =
      (d.descricao || '').toLowerCase().includes(q) ||
      (d.subcategoria || '').toLowerCase().includes(q);
    const matchCat = filterCat === 'todas' || d.categoria === filterCat;
    return matchText && matchCat;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Despesas</h1>
        <p class="subtitle">Combustível, divulgação, embalagens e outros gastos do dia a dia.</p>
      </div>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button class="btn-secondary" id="btn-gerenciar-cats">
          <span class="material-symbols-rounded">category</span>
          Categorias
        </button>
        <button class="btn-primary" id="btn-nova-despesa">+ Nova despesa</button>
      </div>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-despesas" placeholder="Buscar despesa ou subcategoria..." value="${esc(searchTerm)}" />
      </div>
      <select class="filter-select" id="filter-desp-cat">
        <option value="todas">Todas as categorias</option>
        ${categorias.map((c) => `<option value="${esc(c.nome)}" ${filterCat === c.nome ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}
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
                    <td><div class="cell-main">${esc(d.descricao)}</div></td>
                    <td>
                      <span class="badge">${esc(d.categoria)}</span>
                      ${d.subcategoria ? `<div class="cell-sub">${esc(d.subcategoria)}</div>` : ''}
                    </td>
                    <td><strong class="text-negative">${formatBRL(d.valor)}</strong></td>
                    <td><span class="status-badge ${cls}">${d.status === 'pago' ? 'Pago' : 'Pendente'}</span></td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-edit-desp="${esc(d.id)}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-desp="${esc(d.id)}" title="Excluir">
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

  container.querySelector('#btn-gerenciar-cats')?.addEventListener('click', () => {
    openCategoriasModal(() => renderDespesas());
  });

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
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Excluir despesa',
        message: 'Tem certeza que deseja excluir esta despesa?',
        confirmText: 'Excluir',
        danger: true,
      });
      if (!ok) return;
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
            <input name="descricao" required value="${esc(desp?.descricao || '')}" placeholder="Ex: Gasolina entregas da semana" />
          </div>
          <div class="form-field">
            <label>Categoria</label>
            <div class="cat-select-row">
              <select name="categoria" id="desp-cat-select"></select>
              <button type="button" class="btn-mini-add" id="btn-add-cat" title="Criar categoria">+ Nova</button>
            </div>
          </div>
          <div class="form-field">
            <label>Subcategoria (opcional)</label>
            <div class="cat-select-row">
              <select name="subcategoria" id="desp-sub-select"></select>
              <button type="button" class="btn-mini-add" id="btn-add-sub" title="Criar subcategoria">+ Nova</button>
            </div>
          </div>
          <div class="form-field">
            <label>Data</label>
            <input name="data" type="date" value="${desp?.data || hoje}" required />
          </div>
          <div class="form-field">
            <label>Valor (R$)</label>
            <input name="valor" id="desp-valor" type="text" value="${desp?.valor ?? 0}" required />
          </div>
          <div class="form-field full">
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

  const catSelect = backdrop.querySelector('#desp-cat-select');
  const subSelect = backdrop.querySelector('#desp-sub-select');

  function populateCats(selectedCat = '', selectedSub = '') {
    const cats = getCategorias();
    catSelect.innerHTML = cats
      .map((c) => `<option value="${esc(c.nome)}" ${c.nome === selectedCat ? 'selected' : ''}>${esc(c.nome)}</option>`)
      .join('');
    if (selectedCat && !cats.some((c) => c.nome === selectedCat)) {
      catSelect.innerHTML += `<option value="${esc(selectedCat)}" selected>${esc(selectedCat)}</option>`;
    }
    populateSubs(selectedSub);
  }

  function populateSubs(selectedSub = '') {
    const catObj = getCategorias().find((c) => c.nome === catSelect.value);
    const subs = catObj?.subcategorias || [];
    subSelect.innerHTML =
      `<option value="">Sem subcategoria</option>` +
      subs.map((s) => `<option value="${esc(s)}" ${s === selectedSub ? 'selected' : ''}>${esc(s)}</option>`).join('');
  }

  populateCats(desp?.categoria || getCategorias()[0]?.nome || '', desp?.subcategoria || '');
  catSelect.addEventListener('change', () => populateSubs(''));

  backdrop.querySelector('#btn-add-cat').addEventListener('click', async () => {
    const nova = await uiPrompt({
      title: 'Nova categoria',
      placeholder: 'Ex: Marketing, Frete...',
      confirmText: 'Criar',
    });
    if (!nova || !nova.trim()) return;
    addCategoriaOuSub(nova);
    populateCats(nova.trim(), '');
  });

  backdrop.querySelector('#btn-add-sub').addEventListener('click', async () => {
    const novaSub = await uiPrompt({
      title: 'Nova subcategoria',
      message: `Dentro de "${catSelect.value}":`,
      placeholder: 'Ex: Gasolina, Motoboy...',
      confirmText: 'Criar',
    });
    if (!novaSub || !novaSub.trim()) return;
    addCategoriaOuSub(catSelect.value, novaSub);
    populateSubs(novaSub.trim());
  });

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
      subcategoria: raw.subcategoria || '',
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