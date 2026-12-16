/* ==========================================================================
   FORNECEDORES — CADASTRO COMPLETO, CPF/CNPJ, IE, CEP E CATEGORIAS
   ========================================================================== */

import { db, saveState, uid, getCategorias, addCategoriaOuSub } from './store.js';
import { attachPhoneMask, attachCepLookup, attachCpfCnpjMask } from './masks.js';
import { esc } from './security.js';

let searchTerm = '';

export function initFornecedores() {
  renderFornecedores();
}

function formatEnderecoForn(f) {
  if (!f.logradouro && !f.bairro && !f.cidade) return '';
  const ruaNum = [f.logradouro, f.numero ? `nº ${f.numero}` : ''].filter(Boolean).join(', ');
  const rest = [f.bairro, f.cidade && f.uf ? `${f.cidade}/${f.uf}` : f.cidade].filter(Boolean).join(' • ');
  return [ruaNum, rest].filter(Boolean).join(' — ');
}

export function renderFornecedores() {
  const container = document.getElementById('view-fornecedores');
  if (!container) return;

  const filtrados = db.fornecedores.filter((f) => {
    const q = searchTerm.toLowerCase();
    const qDigits = searchTerm.replace(/\D/g, '');
    const docDigits = (f.documento || '').replace(/\D/g, '');
    return (
      (f.nome || '').toLowerCase().includes(q) ||
      (f.apelido || '').toLowerCase().includes(q) ||
      (f.documento || '').toLowerCase().includes(q) ||
      (qDigits && docDigits.includes(qDigits)) ||
      (f.ie || '').toLowerCase().includes(q) ||
      (f.categoria || '').toLowerCase().includes(q) ||
      (f.contato || '').toLowerCase().includes(q) ||
      (f.bairro || '').toLowerCase().includes(q) ||
      (f.cidade || '').toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Fornecedores</h1>
        <p class="subtitle">Fornecedores de alho, potes, tampas, rótulos e insumos.</p>
      </div>
      <button class="btn-primary" id="btn-novo-fornecedor">+ Novo fornecedor</button>
    </header>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-fornecedores" placeholder="Buscar por nome, fantasia, CPF/CNPJ, categoria ou cidade..." value="${esc(searchTerm)}" />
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
              <th>Fornecedor / Documento</th>
              <th>Categoria</th>
              <th>Contato / WhatsApp</th>
              <th>Pagamento</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtrados
              .map((f) => {
                const end = formatEnderecoForn(f);
                const docInfo = [
                  f.documento ? f.documento : '',
                  f.ie ? `IE: ${f.ie}` : '',
                ].filter(Boolean).join(' • ');
                return `
                  <tr>
                    <td>
                      <div class="cell-main">
                        ${esc(f.nome)}
                        ${f.apelido ? `<span class="alias-tag">${esc(f.apelido)}</span>` : ''}
                      </div>
                      ${docInfo ? `<div class="cell-sub">${esc(docInfo)}</div>` : ''}
                      ${end ? `<div class="cell-sub">${esc(end)}</div>` : ''}
                      ${f.obs ? `<div class="cell-sub">${esc(f.obs)}</div>` : ''}
                    </td>
                    <td><span class="badge">${esc(f.categoria || 'Insumos')}</span></td>
                    <td>${esc(f.contato || '—')}</td>
                    <td>${esc(f.pagamento || 'PIX')}</td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-edit-forn="${esc(f.id)}" title="Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button class="icon-btn btn-danger-ghost" data-del-forn="${esc(f.id)}" title="Excluir">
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
    <div class="modal-card modal-lg">
      <div class="modal-header">
        <h2>${forn ? 'Editar fornecedor' : 'Novo fornecedor'}</h2>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>
      <form id="form-fornecedor">
        <div class="form-grid">
          <div class="form-field">
            <label>Nome / Razão Social *</label>
            <input name="nome" required value="${esc(forn?.nome || '')}" placeholder="Ex: Distribuidora de Alho Central" />
          </div>
          <div class="form-field">
            <label>Apelido / Nome Fantasia</label>
            <input name="apelido" value="${esc(forn?.apelido || '')}" placeholder="Ex: Alho do Ceasa / João Potes" />
          </div>

          <div class="form-field">
            <label>CPF ou CNPJ (opcional)</label>
            <input name="documento" id="forn-documento" value="${esc(forn?.documento || '')}" placeholder="000.000.000-00 ou 00.000.000/0001-00" maxlength="18" />
          </div>
          <div class="form-field">
            <label>Inscrição Estadual — IE (opcional)</label>
            <input name="ie" value="${esc(forn?.ie || '')}" placeholder="Somente se possuir" />
          </div>

          <div class="form-field">
            <label>Categoria</label>
            <div class="cat-select-row">
              <select name="categoria" id="forn-cat-select"></select>
              <button type="button" class="btn-mini-add" id="btn-forn-add-cat" title="Criar categoria">+ Nova</button>
            </div>
          </div>
          <div class="form-field">
            <label>Forma de pagamento</label>
            <select name="pagamento">
              ${['PIX', 'Dinheiro', 'Cartão', 'Boleto']
                .map((opt) => `<option value="${opt}" ${forn?.pagamento === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>

          <div class="form-field">
            <label>WhatsApp / Contato</label>
            <input name="contato" value="${esc(forn?.contato || '')}" placeholder="(11) 99999-9999" />
          </div>
          <div class="form-field">
            <label>CEP (preenche automático)</label>
            <input name="cep" id="forn-cep" value="${esc(forn?.cep || '')}" placeholder="00000-000" maxlength="9" />
            <span class="cep-status" id="forn-cep-status"></span>
          </div>

          <div class="form-row-split">
            <div class="form-field">
              <label>Rua / Logradouro</label>
              <input name="logradouro" id="forn-logradouro" value="${esc(forn?.logradouro || '')}" placeholder="Rua, avenida..." />
            </div>
            <div class="form-field">
              <label>Número</label>
              <input name="numero" id="forn-numero" value="${esc(forn?.numero || '')}" placeholder="Ex: 450" />
            </div>
          </div>

          <div class="form-field">
            <label>Bairro</label>
            <input name="bairro" id="forn-bairro" value="${esc(forn?.bairro || '')}" placeholder="Bairro" />
          </div>
          <div class="form-field">
            <label>Complemento</label>
            <input name="complemento" id="forn-complemento" value="${esc(forn?.complemento || '')}" placeholder="Galpão, box, sala..." />
          </div>

          <div class="form-field full">
            <label>Cidade / UF</label>
            <div style="display:grid; grid-template-columns: 1fr 80px; gap: 8px;">
              <input name="cidade" id="forn-cidade" value="${esc(forn?.cidade || '')}" placeholder="Cidade" />
              <input name="uf" id="forn-uf" value="${esc(forn?.uf || '')}" placeholder="SP" maxlength="2" style="text-transform:uppercase;" />
            </div>
          </div>

          <div class="form-field full">
            <label>Observações (pedido mínimo, prazo de entrega...)</label>
            <textarea name="obs" rows="2">${esc(forn?.obs || '')}</textarea>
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
  attachCpfCnpjMask(backdrop.querySelector('#forn-documento'));

  // Popula categorias dinâmicas
  const catSelect = backdrop.querySelector('#forn-cat-select');
  function populateCats(selected = '') {
    const cats = getCategorias();
    catSelect.innerHTML = cats
      .map((c) => `<option value="${esc(c.nome)}" ${c.nome === selected ? 'selected' : ''}>${esc(c.nome)}</option>`)
      .join('');
    if (selected && !cats.some((c) => c.nome === selected)) {
      catSelect.innerHTML += `<option value="${esc(selected)}" selected>${esc(selected)}</option>`;
    }
  }
  populateCats(forn?.categoria || getCategorias()[0]?.nome || '');

  backdrop.querySelector('#btn-forn-add-cat')?.addEventListener('click', () => {
    const nova = prompt('Nome da nova categoria:');
    if (!nova || !nova.trim()) return;
    addCategoriaOuSub(nova);
    populateCats(nova.trim());
  });

  attachCepLookup(
    backdrop.querySelector('#forn-cep'),
    {
      logradouro: backdrop.querySelector('#forn-logradouro'),
      numero: backdrop.querySelector('#forn-numero'),
      complemento: backdrop.querySelector('#forn-complemento'),
      bairro: backdrop.querySelector('#forn-bairro'),
      cidade: backdrop.querySelector('#forn-cidade'),
      uf: backdrop.querySelector('#forn-uf'),
    },
    backdrop.querySelector('#forn-cep-status')
  );

  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector('#form-fornecedor').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    const data = {
      nome: raw.nome.trim(),
      apelido: raw.apelido.trim(),
      documento: raw.documento.trim(),
      ie: raw.ie.trim(),
      categoria: raw.categoria,
      pagamento: raw.pagamento,
      contato: raw.contato.trim(),
      cep: raw.cep.trim(),
      logradouro: raw.logradouro.trim(),
      numero: raw.numero.trim(),
      complemento: raw.complemento.trim(),
      bairro: raw.bairro.trim(),
      cidade: raw.cidade.trim(),
      uf: raw.uf.trim().toUpperCase(),
      obs: raw.obs.trim(),
    };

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