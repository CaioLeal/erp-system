/* ==========================================================================
   CATEGORIAS — MODAL GERENCIADOR DE CATEGORIAS, SUBCATEGORIAS E DIALOGS
   ========================================================================== */

import {
  getCategorias,
  addCategoriaOuSub,
  renameCategoria,
  deleteCategoria,
  renameSubcategoria,
  deleteSubcategoria,
} from './store.js';
import { esc } from './security.js';
import { uiConfirm, uiPrompt } from './dialogs.js';

export function openCategoriasModal(onUpdate = null) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  document.body.appendChild(backdrop);

  const close = () => {
    backdrop.remove();
    if (onUpdate) onUpdate();
  };

  function renderModal() {
    const cats = getCategorias();

    backdrop.innerHTML = `
      <div class="modal-card modal-lg">
        <div class="modal-header">
          <h2>Categorias & Subcategorias</h2>
          <button class="icon-btn" id="close-cat-modal">
            <span class="material-symbols-rounded">close</span>
          </button>
        </div>

        <form class="cat-manager-add" id="form-add-cat-main">
          <input type="text" id="input-nova-cat" placeholder="Nome da nova categoria (ex: Marketing, Frete...)" required />
          <button type="submit" class="btn-primary">+ Criar</button>
        </form>

        <div class="cat-manager-list">
          ${cats
            .map(
              (c) => `
            <div class="cat-manager-card">
              <div class="cat-manager-head">
                <strong>${esc(c.nome)}</strong>
                <div class="row-actions">
                  <button type="button" class="icon-btn" data-rename-cat="${esc(c.nome)}" title="Renomear categoria">
                    <span class="material-symbols-rounded">edit</span>
                  </button>
                  <button type="button" class="icon-btn btn-danger-ghost" data-del-cat="${esc(c.nome)}" title="Excluir categoria">
                    <span class="material-symbols-rounded">delete</span>
                  </button>
                </div>
              </div>

              <div class="subcat-chips">
                ${(c.subcategorias || [])
                  .map(
                    (sub) => `
                  <span class="subcat-chip">
                    <span>${esc(sub)}</span>
                    <button type="button" data-rename-sub="${esc(sub)}" data-parent="${esc(c.nome)}" title="Renomear">
                      <span class="material-symbols-rounded">edit</span>
                    </button>
                    <button type="button" data-del-sub="${esc(sub)}" data-parent="${esc(c.nome)}" title="Remover">
                      <span class="material-symbols-rounded">close</span>
                    </button>
                  </span>
                `
                  )
                  .join('')}
                <button type="button" class="subcat-add-btn" data-add-sub="${esc(c.nome)}">
                  + Subcategoria
                </button>
              </div>
            </div>
          `
            )
            .join('')}
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-primary" id="done-cat-modal">Concluir</button>
        </div>
      </div>
    `;

    backdrop.querySelector('#close-cat-modal')?.addEventListener('click', close);
    backdrop.querySelector('#done-cat-modal')?.addEventListener('click', close);

    backdrop.querySelector('#form-add-cat-main')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = backdrop.querySelector('#input-nova-cat');
      if (!input.value.trim()) return;
      addCategoriaOuSub(input.value);
      if (onUpdate) onUpdate();
      renderModal();
    });

    backdrop.querySelectorAll('[data-rename-cat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const oldName = btn.dataset.renameCat;
        const novo = await uiPrompt({
          title: 'Renomear categoria',
          defaultValue: oldName,
          confirmText: 'Salvar',
        });
        if (!novo || !novo.trim()) return;
        renameCategoria(oldName, novo);
        if (onUpdate) onUpdate();
        renderModal();
      });
    });

    backdrop.querySelectorAll('[data-del-cat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nome = btn.dataset.delCat;
        const ok = await uiConfirm({
          title: `Excluir "${nome}"?`,
          message: 'Os lançamentos antigos que usavam esta categoria não serão apagados.',
          confirmText: 'Excluir',
          danger: true,
        });
        if (!ok) return;
        deleteCategoria(nome);
        if (onUpdate) onUpdate();
        renderModal();
      });
    });

    backdrop.querySelectorAll('[data-add-sub]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cat = btn.dataset.addSub;
        const nova = await uiPrompt({
          title: 'Nova subcategoria',
          message: `Dentro de "${cat}":`,
          placeholder: 'Ex: Gasolina, Motoboy...',
          confirmText: 'Criar',
        });
        if (!nova || !nova.trim()) return;
        addCategoriaOuSub(cat, nova);
        if (onUpdate) onUpdate();
        renderModal();
      });
    });

    backdrop.querySelectorAll('[data-rename-sub]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const parent = btn.dataset.parent;
        const oldSub = btn.dataset.renameSub;
        const novo = await uiPrompt({
          title: 'Renomear subcategoria',
          defaultValue: oldSub,
          confirmText: 'Salvar',
        });
        if (!novo || !novo.trim()) return;
        renameSubcategoria(parent, oldSub, novo);
        if (onUpdate) onUpdate();
        renderModal();
      });
    });

    backdrop.querySelectorAll('[data-del-sub]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const parent = btn.dataset.parent;
        const sub = btn.dataset.delSub;
        const ok = await uiConfirm({
          title: `Remover "${sub}"?`,
          message: 'Deseja remover esta subcategoria?',
          confirmText: 'Remover',
          danger: true,
        });
        if (!ok) return;
        deleteSubcategoria(parent, sub);
        if (onUpdate) onUpdate();
        renderModal();
      });
    });
  }

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  renderModal();
}