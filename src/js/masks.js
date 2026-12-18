/* ==========================================================================
   MASKS — TELEFONE BR, MOEDA (R$ 10,00), CEP + IBGE E AUTOCOMPLETE
   ========================================================================== */

import { formatBRL } from './store.js';
import { esc } from './security.js';

/* ==========================================================================
   TELEFONE & MOEDA
   ========================================================================== */

export function formatPhone(value = '') {
  const digits = String(value).replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits ? `(${digits}` : '';
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function attachPhoneMask(input) {
  if (!input) return;
  input.value = formatPhone(input.value);
  input.addEventListener('input', () => {
    input.value = formatPhone(input.value);
  });
}

export function parseMoney(value) {
  if (typeof value === 'number') return value;
  const clean = String(value || '')
    .replace(/[^\d,.-]/g, '')
    .replace(/\.(?=\d{3}(?:,|$))/g, '')
    .replace(',', '.');
  return parseFloat(clean) || 0;
}

export function attachMoneyMask(input, onChange) {
  if (!input) return;
  const format = () => {
    const num = parseMoney(input.value);
    input.value = formatBRL(num);
    if (onChange) onChange(num);
  };

  format();

  input.addEventListener('focus', () => {
    const num = parseMoney(input.value);
    input.value = num ? String(num).replace('.', ',') : '';
    input.select();
  });

  input.addEventListener('input', () => {
    if (onChange) onChange(parseMoney(input.value));
  });

  input.addEventListener('blur', format);
}

/* ==========================================================================
   AUTOCOMPLETE CUSTOMIZADO (PROTEGIDO CONTRA XSS)
   ========================================================================== */

export function attachAutocomplete(input, getItems, onSelect) {
  if (!input) return;
  const wrap = document.createElement('div');
  wrap.className = 'autocomplete-wrap';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);

  const list = document.createElement('div');
  list.className = 'autocomplete-list';
  wrap.appendChild(list);

  function render(query = '') {
    const q = query.trim().toLowerCase();
    const matches = getItems().filter((item) => item.label.toLowerCase().includes(q)).slice(0, 6);

    if (!matches.length) {
      list.classList.remove('open');
      return;
    }

    list.innerHTML = matches
      .map(
        (m, idx) => `
      <button type="button" class="autocomplete-item" data-idx="${idx}">
        <strong>${esc(m.label)}</strong>
        ${m.sub ? `<span>${esc(m.sub)}</span>` : ''}
      </button>
    `
      )
      .join('');

    list.querySelectorAll('.autocomplete-item').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const chosen = matches[Number(btn.dataset.idx)];
        input.value = chosen.label;
        list.classList.remove('open');
        if (onSelect) onSelect(chosen);
      });
    });

    list.classList.add('open');
  }

  input.addEventListener('focus', () => render(input.value));
  input.addEventListener('input', () => render(input.value));
  input.addEventListener('blur', () => setTimeout(() => list.classList.remove('open'), 150));
}

/* ==========================================================================
   CEP AUTOMÁTICO VIA VIACEP (INCLUINDO CÓDIGO IBGE DO MUNICÍPIO)
   ========================================================================== */

export function formatCEP(value = '') {
  const digits = String(value).replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function attachCepLookup(cepInput, fields = {}, statusEl = null) {
  if (!cepInput) return;
  let lastSearched = '';

  const setStatus = (text = '', isError = false) => {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.style.color = isError ? 'var(--negative)' : 'var(--accent-ink)';
  };

  async function lookup() {
    const digits = cepInput.value.replace(/\D/g, '');
    if (digits.length !== 8 || digits === lastSearched) return;
    lastSearched = digits;
    setStatus('Buscando CEP...');

    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = await res.json();
      if (data.erro) {
        setStatus('CEP não encontrado.', true);
        return;
      }

      if (fields.logradouro && data.logradouro) fields.logradouro.value = data.logradouro;
      if (fields.bairro && data.bairro) fields.bairro.value = data.bairro;
      if (fields.cidade && data.localidade) fields.cidade.value = data.localidade;
      if (fields.uf && data.uf) fields.uf.value = data.uf;
      if (fields.codigoIbge && data.ibge) fields.codigoIbge.value = data.ibge;
      if (fields.complemento && data.complemento && !fields.complemento.value) {
        fields.complemento.value = data.complemento;
      }

      setStatus(data.ibge ? `Endereço e IBGE (${data.ibge}) preenchidos!` : 'Endereço preenchido!');
      fields.numero?.focus();
    } catch {
      setStatus('Erro ao consultar CEP.', true);
    }
  }

  cepInput.value = formatCEP(cepInput.value);

  cepInput.addEventListener('input', () => {
    cepInput.value = formatCEP(cepInput.value);
    if (cepInput.value.replace(/\D/g, '').length === 8) {
      lookup();
    } else {
      setStatus('');
    }
  });

  cepInput.addEventListener('blur', lookup);
}

/* ==========================================================================
   CPF / CNPJ AUTOMÁTICO
   ========================================================================== */

export function formatCpfCnpj(value = '') {
  const d = String(value).replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  return d
    .replace(/(\d{2})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
}

export function attachCpfCnpjMask(input) {
  if (!input) return;
  input.value = formatCpfCnpj(input.value);
  input.addEventListener('input', () => {
    input.value = formatCpfCnpj(input.value);
  });
}