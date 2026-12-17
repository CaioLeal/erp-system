/* ==========================================================================
   PARCELAS — MOTOR DE PARCELAMENTO ESTILO BLING (VENDAS E COMPRAS)
   ========================================================================== */

import { formatBRL, uid } from './store.js';
import { attachMoneyMask, parseMoney } from './masks.js';
import { esc } from './security.js';

/* ==========================================================================
   HELPERS DE DATA E CÁLCULO DE PARCELAS
   ========================================================================== */

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(iso, days) {
  const [y, m, d] = (iso || todayISO()).split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function addMonthsISO(iso, months) {
  const [y, m, d] = (iso || todayISO()).split('-').map(Number);
  const targetFirst = new Date(y, m - 1 + months, 1);
  const lastDay = new Date(targetFirst.getFullYear(), targetFirst.getMonth() + 1, 0).getDate();
  const dt = new Date(targetFirst.getFullYear(), targetFirst.getMonth(), Math.min(d, lastDay));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function gerarParcelas({
  total = 0,
  qtd = 1,
  primeiraData = todayISO(),
  intervalo = 'mensal',
  pagamento = 'PIX',
  statusInicial = 'pendente',
} = {}) {
  const n = Math.max(1, Math.min(36, parseInt(qtd, 10) || 1));
  const totalCents = Math.max(0, Math.round((Number(total) || 0) * 100));
  const baseCents = Math.floor(totalCents / n);
  const resto = totalCents - baseCents * n;
  const baseDate = primeiraData || todayISO();

  return Array.from({ length: n }, (_, i) => {
    const cents = baseCents + (i < resto ? 1 : 0);
    let vencimento = baseDate;
    if (i > 0) {
      if (intervalo === 'mensal') vencimento = addMonthsISO(baseDate, i);
      else vencimento = addDaysISO(baseDate, i * (parseInt(intervalo, 10) || 30));
    }
    const pago = statusInicial === 'pago';
    return {
      id: uid('prc'),
      numero: i + 1,
      totalParcelas: n,
      vencimento,
      valor: Number((cents / 100).toFixed(2)),
      pagamento,
      obs: '',
      status: pago ? 'pago' : 'pendente',
      dataPagamento: pago ? vencimento : '',
    };
  });
}

/* ==========================================================================
   RESUMO & SINCRONIZAÇÃO DE STATUS DO PEDIDO COM AS PARCELAS
   ========================================================================== */

export function hasParcelas(pedido) {
  return Boolean(pedido && Array.isArray(pedido.parcelas) && pedido.parcelas.length > 0);
}

export function resumirParcelas(parcelas = []) {
  const list = Array.isArray(parcelas) ? parcelas : [];
  const total = list.length;
  const pagasList = list.filter((p) => p.status === 'pago');
  const pendentesList = list.filter((p) => p.status !== 'pago');

  const valorPago = pagasList.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);
  const valorPendente = pendentesList.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);

  let statusPagamento = 'pendente';
  if (total > 0 && pagasList.length === total) statusPagamento = 'pago';
  else if (pagasList.length > 0) statusPagamento = 'parcial';

  const proxima = [...pendentesList].sort((a, b) => (a.vencimento || '').localeCompare(b.vencimento || ''))[0];
  const ultimaPaga = [...pagasList].sort((a, b) => (b.dataPagamento || b.vencimento || '').localeCompare(a.dataPagamento || a.vencimento || ''))[0];

  return {
    total,
    pagas: pagasList.length,
    pendentes: pendentesList.length,
    valorPago,
    valorPendente,
    statusPagamento,
    proximaData: proxima?.vencimento || list[0]?.vencimento || '',
    ultimaDataPagamento: ultimaPaga?.dataPagamento || ultimaPaga?.vencimento || '',
  };
}

export function syncPedidoComParcelas(pedido) {
  if (!hasParcelas(pedido)) return pedido;
  pedido.parcelas.forEach((p, idx) => {
    p.numero = idx + 1;
    p.totalParcelas = pedido.parcelas.length;
  });
  const r = resumirParcelas(pedido.parcelas);
  pedido.statusPagamento = r.statusPagamento;
  pedido.dataPrevisaoPagamento = r.proximaData || pedido.dataPrevisaoPagamento || pedido.data;
  pedido.dataPagamento = r.statusPagamento === 'pago' ? r.ultimaDataPagamento : '';
  return pedido;
}

/* ==========================================================================
   WIDGET VISUAL DE PARCELAS (VALORES LIVRES, FORMA DE PGTO E COMENTÁRIOS)
   ========================================================================== */

export function mountParcelasWidget(container, {
  parcelasIniciais = [],
  getTotal = () => 0,
  getPagamentoPadrao = () => 'PIX',
  getDataBase = () => todayISO(),
  formasPagamento = ['PIX', 'Dinheiro', 'Cartão', 'Boleto'],
  onChange = () => {},
} = {}) {
  let parcelas = Array.isArray(parcelasIniciais)
    ? parcelasIniciais.map((p, idx) => ({
        id: p.id || uid('prc'),
        numero: idx + 1,
        totalParcelas: parcelasIniciais.length,
        vencimento: p.vencimento || getDataBase(),
        valor: Number(p.valor) || 0,
        pagamento: p.pagamento || getPagamentoPadrao(),
        obs: (p.obs || '').trim(),
        status: p.status === 'pago' ? 'pago' : 'pendente',
        dataPagamento: p.status === 'pago' ? (p.dataPagamento || p.vencimento || todayISO()) : '',
      }))
    : [];

  let qtdSel = Math.max(1, parcelas.length || 1);
  let intervaloSel = 'mensal';
  let lastEditedIdx = 0;
  const openObsIds = new Set(parcelas.filter((p) => p.obs).map((p) => p.id));

  container.innerHTML = `
    <div class="parcelas-box">
      <div class="parcelas-gen-bar">
        <div class="form-field">
          <label>Nº de parcelas</label>
          <select id="prc-qtd">
            ${Array.from({ length: 12 }, (_, i) => i + 1)
              .concat([15, 18, 24])
              .map((n) => `<option value="${n}" ${n === qtdSel ? 'selected' : ''}>${n}x ${n === 1 ? '(À vista)' : ''}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-field">
          <label>Intervalo</label>
          <select id="prc-intervalo">
            <option value="mensal" selected>Mensal (mesmo dia)</option>
            <option value="30">A cada 30 dias</option>
            <option value="15">A cada 15 dias</option>
            <option value="7">A cada 7 dias</option>
          </select>
        </div>
        <div class="form-field">
          <label>1º Vencimento</label>
          <input type="date" id="prc-primeira-data" value="${esc(parcelas[0]?.vencimento || getDataBase())}" />
        </div>
        <button type="button" class="btn-secondary prc-gen-btn" id="btn-gerar-parcelas">
          <span class="material-symbols-rounded">autorenew</span>
          Gerar
        </button>
      </div>

      <div class="parcelas-list-head">
        <span>Parc.</span>
        <span>Vencimento</span>
        <span>Valor (R$)</span>
        <span>Forma de Pgto</span>
        <span>Situação</span>
        <span></span>
      </div>

      <div class="parcelas-list" id="prc-list"></div>

      <div class="parcelas-foot">
        <button type="button" class="btn-mini-add" id="btn-add-parcela">+ Adicionar parcela</button>
        <div class="parcelas-diff" id="prc-diff"></div>
      </div>
    </div>
  `;

  const qtdEl = container.querySelector('#prc-qtd');
  const intEl = container.querySelector('#prc-intervalo');
  const firstDateEl = container.querySelector('#prc-primeira-data');
  const listEl = container.querySelector('#prc-list');
  const diffEl = container.querySelector('#prc-diff');

  function distributeRemaining(fromIdx) {
    const remainingCount = parcelas.length - 1 - fromIdx;
    if (remainingCount <= 0) return;

    const totalCents = Math.max(0, Math.round((Number(getTotal()) || 0) * 100));
    const fixedCents = parcelas
      .slice(0, fromIdx + 1)
      .reduce((acc, p) => acc + Math.round((Number(p.valor) || 0) * 100), 0);

    const restCents = Math.max(0, totalCents - fixedCents);
    const baseCents = Math.floor(restCents / remainingCount);
    const modCents = restCents - baseCents * remainingCount;

    for (let i = 0; i < remainingCount; i++) {
      const target = parcelas[fromIdx + 1 + i];
      const cents = baseCents + (i < modCents ? 1 : 0);
      target.valor = Number((cents / 100).toFixed(2));
    }
    renderList();
  }

  function updateDiff() {
    const totalPedido = Number(getTotal()) || 0;
    const soma = parcelas.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);
    const diff = Number((totalPedido - soma).toFixed(2));

    if (parcelas.length === 0) {
      diffEl.innerHTML = `<span class="prc-hint">Clique em <strong>Gerar</strong> para dividir em parcelas.</span>`;
    } else if (Math.abs(diff) < .01) {
      diffEl.innerHTML = `<span class="prc-ok"><span class="material-symbols-rounded">check_circle</span> Soma confere: ${formatBRL(soma)}</span>`;
    } else {
      const sinal = diff > 0 ? `Faltam ${formatBRL(diff)}` : `Excede ${formatBRL(Math.abs(diff))}`;
      const canSplitNext = parcelas.length > 1 && lastEditedIdx < parcelas.length - 1;

      diffEl.innerHTML = `
        <span class="prc-warn">${sinal}</span>
        ${canSplitNext ? `<button type="button" class="prc-fix-btn is-split" id="btn-split-parcelas">Dividir nas demais</button>` : ''}
        <button type="button" class="prc-fix-btn" id="btn-fix-parcelas">Ajustar última</button>
      `;

      diffEl.querySelector('#btn-split-parcelas')?.addEventListener('click', () => {
        distributeRemaining(lastEditedIdx);
      });

      diffEl.querySelector('#btn-fix-parcelas')?.addEventListener('click', () => {
        if (parcelas.length === 0) return;
        const last = parcelas[parcelas.length - 1];
        last.valor = Math.max(0, Number((last.valor + diff).toFixed(2)));
        renderList();
      });
    }
    onChange(parcelas);
  }

  function renderList() {
    if (parcelas.length === 0) {
      listEl.innerHTML = `<div class="empty-state compact">Nenhuma parcela gerada. O pedido usará o pagamento único padrão.</div>`;
      updateDiff();
      return;
    }

    const totalN = parcelas.length;
    listEl.innerHTML = parcelas
      .map((p, idx) => {
        const hasObs = Boolean(p.obs);
        const obsOpen = openObsIds.has(p.id);
        return `
          <div class="parcela-item" data-prc-idx="${idx}">
            <div class="parcela-row">
              <span class="prc-num">${idx + 1}/${totalN}</span>
              <input type="date" class="prc-date" value="${esc(p.vencimento)}" />
              <input type="text" class="prc-val" value="${p.valor}" />
              <select class="prc-pay">
                ${formasPagamento
                  .map((opt) => `<option value="${esc(opt)}" ${p.pagamento === opt ? 'selected' : ''}>${esc(opt)}</option>`)
                  .join('')}
              </select>
              <select class="prc-status ${p.status === 'pago' ? 'is-pago' : 'is-pendente'}">
                <option value="pendente" ${p.status !== 'pago' ? 'selected' : ''}>Pendente</option>
                <option value="pago" ${p.status === 'pago' ? 'selected' : ''}>Pago</option>
              </select>
              <div class="prc-actions">
                <button type="button" class="icon-btn prc-obs-btn ${hasObs ? 'has-obs' : ''} ${obsOpen ? 'is-open' : ''}" title="${hasObs ? 'Ver/editar comentário' : 'Adicionar comentário'}">
                  <span class="material-symbols-rounded">comment</span>
                </button>
                <button type="button" class="icon-btn btn-danger-ghost prc-del" title="Remover parcela">
                  <span class="material-symbols-rounded">close</span>
                </button>
              </div>
            </div>
            <div class="prc-obs-row ${obsOpen ? 'open' : ''}">
              <span class="material-symbols-rounded">notes</span>
              <input type="text" class="prc-obs-input" value="${esc(p.obs || '')}" placeholder="Comentário da parcela ${idx + 1}/${totalN} (ex: pago em espécie, boleto nº..., pix...)..." />
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.parcela-item').forEach((item) => {
      const idx = Number(item.dataset.prcIdx);
      const p = parcelas[idx];

      const dateInput = item.querySelector('.prc-date');
      const valInput = item.querySelector('.prc-val');
      const paySel = item.querySelector('.prc-pay');
      const stSel = item.querySelector('.prc-status');
      const obsBtn = item.querySelector('.prc-obs-btn');
      const obsRow = item.querySelector('.prc-obs-row');
      const obsInput = item.querySelector('.prc-obs-input');

      dateInput.addEventListener('change', () => {
        p.vencimento = dateInput.value;
        if (p.status === 'pago' && !p.dataPagamento) p.dataPagamento = p.vencimento;
        onChange(parcelas);
      });

      attachMoneyMask(valInput, () => {
        p.valor = parseMoney(valInput.value);
        lastEditedIdx = idx;
        updateDiff();
      });

      paySel.addEventListener('change', () => {
        p.pagamento = paySel.value;
        onChange(parcelas);
      });

      stSel.addEventListener('change', () => {
        p.status = stSel.value;
        p.dataPagamento = p.status === 'pago' ? (p.dataPagamento || todayISO()) : '';
        stSel.classList.toggle('is-pago', p.status === 'pago');
        stSel.classList.toggle('is-pendente', p.status !== 'pago');
        onChange(parcelas);
      });

      obsBtn.addEventListener('click', () => {
        const willOpen = !obsRow.classList.contains('open');
        obsRow.classList.toggle('open', willOpen);
        obsBtn.classList.toggle('is-open', willOpen);
        if (willOpen) {
          openObsIds.add(p.id);
          obsInput.focus();
        } else {
          openObsIds.delete(p.id);
        }
      });

      obsInput.addEventListener('input', () => {
        p.obs = obsInput.value.trim();
        obsBtn.classList.toggle('has-obs', Boolean(p.obs));
        onChange(parcelas);
      });

      item.querySelector('.prc-del').addEventListener('click', () => {
        openObsIds.delete(p.id);
        parcelas.splice(idx, 1);
        lastEditedIdx = Math.min(lastEditedIdx, Math.max(0, parcelas.length - 1));
        renderList();
      });
    });

    updateDiff();
  }

  container.querySelector('#btn-gerar-parcelas')?.addEventListener('click', () => {
    qtdSel = parseInt(qtdEl.value, 10) || 1;
    intervaloSel = intEl.value || 'mensal';
    const primeira = firstDateEl.value || getDataBase() || todayISO();
    openObsIds.clear();
    lastEditedIdx = 0;
    parcelas = gerarParcelas({
      total: getTotal(),
      qtd: qtdSel,
      primeiraData: primeira,
      intervalo: intervaloSel,
      pagamento: getPagamentoPadrao(),
      statusInicial: 'pendente',
    });
    renderList();
  });

  container.querySelector('#btn-add-parcela')?.addEventListener('click', () => {
    const last = parcelas[parcelas.length - 1];
    const nextDate = last ? addMonthsISO(last.vencimento, 1) : (firstDateEl.value || getDataBase());
    const somaAtual = parcelas.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);
    const restante = Math.max(0, Number(((Number(getTotal()) || 0) - somaAtual).toFixed(2)));
    parcelas.push({
      id: uid('prc'),
      numero: parcelas.length + 1,
      totalParcelas: parcelas.length + 1,
      vencimento: nextDate,
      valor: restante,
      pagamento: last?.pagamento || getPagamentoPadrao(),
      obs: '',
      status: 'pendente',
      dataPagamento: '',
    });
    renderList();
  });

  renderList();

  return {
    getParcelas: () =>
      parcelas.map((p, idx) => ({
        ...p,
        obs: (p.obs || '').trim(),
        numero: idx + 1,
        totalParcelas: parcelas.length,
      })),
    refreshDiff: updateDiff,
    setDefaultDate: (iso) => {
      if (iso && parcelas.length === 0 && firstDateEl) firstDateEl.value = iso;
    },
  };
}