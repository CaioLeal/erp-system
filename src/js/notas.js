/* ==========================================================================
   NOTAS FISCAIS — CENTRAL DE NF-E, NFC-E E NFS-E (FASE 1: PRÉVIA & XML)
   ========================================================================== */

import { db, saveState, uid, formatBRL } from './store.js';
import { esc } from './security.js';
import { attachMoneyMask, parseMoney } from './masks.js';
import { uiConfirm, uiAlert, uiPrompt } from './dialogs.js';
import { todayISO } from './parcelas.js';
import {
  gerarChaveAcesso44,
  formatChave44,
  getSefazConsultaUrl,
  buildNotaXML,
  downloadNotaXML,
  exportDanfePDF,
} from './danfe.js';
import './datepicker.js';

/* ==========================================================================
   ESTADO DOS FILTROS & MAPAS DE STATUS / MODELOS
   ========================================================================== */

let searchTerm = '';
let filterModelo = 'todos'; // 'todos' | 'nfe' | 'nfce' | 'nfse'
let filterStatus = 'todos'; // 'todos' | 'rascunho' | 'homologacao' | 'autorizada' | 'cancelada'

const MODELO_MAP = {
  nfe: { label: 'NF-e (55)', desc: 'Nota de Produto', cls: 'nf-mod-nfe' },
  nfce: { label: 'NFC-e (65)', desc: 'Cupom Consumidor', cls: 'nf-mod-nfce' },
  nfse: { label: 'NFS-e', desc: 'Nota de Serviço', cls: 'nf-mod-nfse' },
};

const NF_STATUS_MAP = {
  rascunho: { label: 'Rascunho', cls: 'status-aberto' },
  homologacao: { label: 'Homologação', cls: 'status-producao' },
  autorizada: { label: 'Autorizada', cls: 'status-entregue' },
  cancelada: { label: 'Cancelada', cls: 'status-cancelado' },
};

function ensureNotas() {
  if (!Array.isArray(db.notas)) db.notas = [];
  return db.notas;
}

function formatDateBR(iso) {
  if (!iso) return '—';
  return String(iso).slice(0, 10).split('-').reverse().join('/');
}

function getNextNumber(modelo) {
  const emp = db.empresa || {};
  if (modelo === 'nfce') return { serie: Number(emp.nfceSerie) || 1, numero: Number(emp.nfceProximoNumero) || 1 };
  if (modelo === 'nfse') return { serie: emp.nfseSerie || '1', numero: Number(emp.nfseProximoNumero) || 1 };
  return { serie: Number(emp.nfeSerie) || 1, numero: Number(emp.nfeProximoNumero) || 1 };
}

function bumpNextNumber(modelo, usedNum) {
  if (!db.empresa) db.empresa = {};
  const next = (Number(usedNum) || 1) + 1;
  if (modelo === 'nfce') db.empresa.nfceProximoNumero = Math.max(Number(db.empresa.nfceProximoNumero) || 1, next);
  else if (modelo === 'nfse') db.empresa.nfseProximoNumero = Math.max(Number(db.empresa.nfseProximoNumero) || 1, next);
  else db.empresa.nfeProximoNumero = Math.max(Number(db.empresa.nfeProximoNumero) || 1, next);
}

function canDeleteNota(n) {
  if (n.ambiente === 'producao' && (n.status === 'autorizada' || n.status === 'cancelada')) {
    return false;
  }
  return true;
}

/* ==========================================================================
   VALIDADOR FISCAL AO VIVO (CHECKLIST PRÉ-EMISSÃO SEFAZ)
   ========================================================================== */

function validarNotaFiscal(nota) {
  const emp = db.empresa || {};
  const dest = nota.destinatario || {};
  const itens = Array.isArray(nota.itens) ? nota.itens : [];
  const checks = [];

  const empDoc = String(emp.documento || '').replace(/\D/g, '');
  checks.push({
    ok: empDoc.length === 11 || empDoc.length === 14,
    text: empDoc ? 'CPF/CNPJ da empresa preenchido' : 'Cadastre o CNPJ/CPF da empresa em Conta & Usuários',
  });

  checks.push({
    ok: String(emp.codigoIbge || '').replace(/\D/g, '').length === 7,
    text: emp.codigoIbge ? `IBGE da empresa: ${emp.codigoIbge}` : 'Preencha o CEP/IBGE da empresa em Conta & Usuários',
  });

  if (nota.modelo === 'nfe' || nota.modelo === 'nfse') {
    const destDoc = String(dest.documento || '').replace(/\D/g, '');
    checks.push({
      ok: destDoc.length === 11 || destDoc.length === 14,
      text: destDoc ? 'CPF/CNPJ do destinatário informado' : 'Destinatário sem CPF/CNPJ (exigido para NF-e e NFS-e)',
    });
  }

  if (nota.modelo === 'nfse') {
    const semCod = itens.some((it) => !(it.codigoServico || emp.nfseCodigoTribPadrao));
    checks.push({
      ok: !semCod && itens.length > 0,
      text: !semCod ? 'Código de Tributação Nacional (LC 116) configurado' : 'Algum serviço está sem Código de Tributação Nacional',
    });
  } else {
    const semNcm = itens.some((it) => String(it.ncm || '').replace(/\D/g, '').length < 8);
    checks.push({
      ok: !semNcm && itens.length > 0,
      text: !semNcm ? 'NCM de 8 dígitos preenchido nos itens' : 'Algum produto está sem NCM (8 dígitos)',
    });
  }

  checks.push({
    ok: Boolean(emp.certificadoNome),
    text: emp.certificadoNome
      ? `Certificado A1 vinculado (${emp.certificadoNome})`
      : 'Certificado A1 ainda não vinculado (ok para prévia / homologação)',
  });

  return checks;
}

/* ==========================================================================
   INICIALIZAÇÃO & RENDERIZAÇÃO PRINCIPAL
   ========================================================================== */

export function initNotas() {
  ensureNotas();
  renderNotas();
}

export function renderNotas() {
  const container = document.getElementById('view-notas');
  if (!container) return;

  const todas = ensureNotas();
  const totalEmitidas = todas.filter((n) => n.status === 'autorizada' || n.status === 'homologacao').length;
  const totalRascunhos = todas.filter((n) => n.status === 'rascunho').length;
  const valorFaturado = todas
    .filter((n) => n.status !== 'cancelada')
    .reduce((acc, n) => acc + (Number(n.valorTotal) || 0), 0);

  const q = searchTerm.toLowerCase();
  const filtradas = todas.filter((n) => {
    const matchText =
      String(n.numero || '').toLowerCase().includes(q) ||
      (n.chaveAcesso || '').toLowerCase().includes(q) ||
      (n.destinatario?.nome || '').toLowerCase().includes(q) ||
      (n.pedidoNumero || '').toLowerCase().includes(q);
    const matchMod = filterModelo === 'todos' || n.modelo === filterModelo;
    const matchSt = filterStatus === 'todos' || n.status === filterStatus;
    return matchText && matchMod && matchSt;
  });

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Notas Fiscais</h1>
        <p class="subtitle">Central de NF-e, NFC-e e NFS-e com DANFE arredondado, XML instantâneo e consulta SEFAZ.</p>
      </div>
      <button class="btn-primary" id="btn-nova-nota">+ Nova nota fiscal</button>
    </header>

    <!-- 4 KPIs fiscais -->
    <div class="cad-kpis">
      <div class="balanco-kpi-card">
        <span>Total de Notas</span>
        <strong>${todas.length}</strong>
        <small>armazenadas no LERP</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Emitidas / Homolog.</span>
        <strong class="text-positive">${totalEmitidas}</strong>
        <small>com XML e DANFE prontos</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Rascunhos</span>
        <strong>${totalRascunhos}</strong>
        <small>aguardando revisão</small>
      </div>
      <div class="balanco-kpi-card">
        <span>Valor em Notas</span>
        <strong>${formatBRL(valorFaturado)}</strong>
        <small>excluindo canceladas</small>
      </div>
    </div>

    <div class="section-toolbar">
      <div class="search-box">
        <span class="material-symbols-rounded">search</span>
        <input type="text" id="search-notas" placeholder="Buscar por nº, chave de 44 dígitos, cliente ou pedido..." value="${esc(searchTerm)}" />
      </div>
      <div class="toolbar-filters">
        <select class="filter-select" id="filter-nf-modelo">
          <option value="todos" ${filterModelo === 'todos' ? 'selected' : ''}>Todos os modelos</option>
          <option value="nfe" ${filterModelo === 'nfe' ? 'selected' : ''}>NF-e (Produto)</option>
          <option value="nfce" ${filterModelo === 'nfce' ? 'selected' : ''}>NFC-e (Cupom)</option>
          <option value="nfse" ${filterModelo === 'nfse' ? 'selected' : ''}>NFS-e (Serviço)</option>
        </select>
        <select class="filter-select" id="filter-nf-status">
          <option value="todos" ${filterStatus === 'todos' ? 'selected' : ''}>Todas situações</option>
          ${Object.entries(NF_STATUS_MAP)
            .map(([k, v]) => `<option value="${k}" ${filterStatus === k ? 'selected' : ''}>${v.label}</option>`)
            .join('')}
        </select>
      </div>
    </div>

    ${
      filtradas.length === 0
        ? `<div class="empty-state">Nenhuma nota fiscal encontrada. Clique em <strong>+ Nova nota fiscal</strong> ou gere direto a partir de um Pedido de Venda.</div>`
        : `
      <div class="table-wrap">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Modelo / Número</th>
              <th>Destinatário / Chave</th>
              <th>Valor Total</th>
              <th>Situação</th>
              <th style="text-align:right">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtradas
              .map((n) => {
                const mod = MODELO_MAP[n.modelo] || MODELO_MAP.nfe;
                const st = NF_STATUS_MAP[n.status] || NF_STATUS_MAP.rascunho;
                const sefazUrl = getSefazConsultaUrl(n);

                return `
                  <tr class="${n.status === 'cancelada' ? 'cad-row-inactive' : ''}">
                    <td>
                      <div class="cell-main cad-name-cell">
                        <span class="nf-mod-pill ${mod.cls}">${mod.label}</span>
                        <span>Nº ${String(n.numero || 1).padStart(6, '0')}</span>
                      </div>
                      <div class="cell-sub">
                        Série ${esc(n.serie || 1)} • ${formatDateBR(n.dataEmissao)}
                        ${n.pedidoNumero ? ` • Ped ${esc(n.pedidoNumero)}` : ''}
                      </div>
                    </td>
                    <td>
                      <div class="cell-main">${esc(n.destinatario?.nome || 'Consumidor Final')}</div>
                      ${
                        n.chaveAcesso
                          ? `<div class="cell-sub nf-key-line">
                               <span>${esc(n.chaveAcesso.slice(0, 22))}...</span>
                               <button type="button" class="nf-copy-mini" data-copy-chave="${esc(n.chaveAcesso)}" title="Copiar chave de 44 dígitos">Copiar chave</button>
                             </div>`
                          : `<div class="cell-sub">${esc(n.natureza || mod.desc)}</div>`
                      }
                    </td>
                    <td>
                      <strong class="text-positive">${formatBRL(n.valorTotal)}</strong>
                      <div class="cell-sub">${n.itens?.length || 0} item(ns)</div>
                    </td>
                    <td>
                      <div class="status-stack">
                        <span class="status-badge ${st.cls}">${st.label}</span>
                        <span class="cell-sub" style="margin-top:0;">${n.ambiente === 'producao' ? 'Produção' : 'Homologação'}</span>
                      </div>
                    </td>
                    <td>
                      <div class="row-actions">
                        <button class="icon-btn" data-nf-pdf="${esc(n.id)}" title="Baixar DANFE (PDF)">
                          <span class="material-symbols-rounded">picture_as_pdf</span>
                        </button>
                        <button class="icon-btn" data-nf-xml="${esc(n.id)}" title="Baixar XML">
                          <span class="material-symbols-rounded">code</span>
                        </button>
                        <a class="icon-btn" href="${esc(sefazUrl)}" target="_blank" rel="noopener noreferrer" title="Consultar na Receita / SEFAZ">
                          <span class="material-symbols-rounded">open_in_new</span>
                        </a>
                        <button class="icon-btn" data-nf-edit="${esc(n.id)}" title="Abrir / Editar">
                          <span class="material-symbols-rounded">edit</span>
                        </button>
                        ${
                          n.status !== 'rascunho' && n.status !== 'cancelada'
                            ? `<button class="icon-btn btn-danger-ghost" data-nf-cancel="${esc(n.id)}" title="Cancelar nota">
                                 <span class="material-symbols-rounded">block</span>
                               </button>`
                            : ''
                        }
                        ${
                          canDeleteNota(n)
                            ? `<button class="icon-btn btn-danger-ghost" data-nf-del="${esc(n.id)}" title="${n.status === 'rascunho' ? 'Excluir rascunho' : 'Excluir nota de teste'}">
                                 <span class="material-symbols-rounded">delete</span>
                               </button>`
                            : ''
                        }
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

  container.querySelector('#btn-nova-nota')?.addEventListener('click', () => openNotaModal());

  const searchInput = container.querySelector('#search-notas');
  searchInput?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderNotas();
    const el = document.getElementById('search-notas');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  container.querySelector('#filter-nf-modelo')?.addEventListener('change', (e) => {
    filterModelo = e.target.value;
    renderNotas();
  });

  container.querySelector('#filter-nf-status')?.addEventListener('change', (e) => {
    filterStatus = e.target.value;
    renderNotas();
  });

  container.querySelectorAll('[data-copy-chave]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copyChave);
        btn.textContent = 'Copiada!';
        setTimeout(() => { btn.textContent = 'Copiar chave'; }, 1600);
      } catch {
        // Fallback silencioso
      }
    });
  });

  container.querySelectorAll('[data-nf-pdf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nota = ensureNotas().find((n) => n.id === btn.dataset.nfPdf);
      if (nota) exportDanfePDF(nota);
    });
  });

  container.querySelectorAll('[data-nf-xml]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nota = ensureNotas().find((n) => n.id === btn.dataset.nfXml);
      if (nota) downloadNotaXML(nota);
    });
  });

  container.querySelectorAll('[data-nf-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nota = ensureNotas().find((n) => n.id === btn.dataset.nfEdit);
      if (nota) openNotaModal(nota);
    });
  });

  container.querySelectorAll('[data-nf-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nota = ensureNotas().find((n) => n.id === btn.dataset.nfDel);
      if (!nota) return;

      const ok = await uiConfirm({
        title: nota.status === 'rascunho' ? 'Excluir rascunho' : 'Excluir nota de teste',
        message: 'Esta nota não tem valor fiscal e será removida do sistema. Deseja continuar?',
        confirmText: 'Excluir',
        danger: true,
      });
      if (!ok) return;

      db.notas = ensureNotas().filter((n) => n.id !== nota.id);

      // Se era a última nota de teste emitida, volta o contador automaticamente
      if (db.empresa && nota.status !== 'rascunho') {
        const num = Number(nota.numero) || 0;
        if (nota.modelo === 'nfce' && Number(db.empresa.nfceProximoNumero) === num + 1) {
          db.empresa.nfceProximoNumero = Math.max(1, num);
        } else if (nota.modelo === 'nfse' && Number(db.empresa.nfseProximoNumero) === num + 1) {
          db.empresa.nfseProximoNumero = Math.max(1, num);
        } else if (nota.modelo === 'nfe' && Number(db.empresa.nfeProximoNumero) === num + 1) {
          db.empresa.nfeProximoNumero = Math.max(1, num);
        }
      }

      saveState();
      renderNotas();
    });
  });

  container.querySelectorAll('[data-nf-cancel]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nota = ensureNotas().find((n) => n.id === btn.dataset.nfCancel);
      if (!nota) return;
      const motivo = await uiPrompt({
        title: 'Cancelar Nota Fiscal',
        message: 'Informe a justificativa do cancelamento (mínimo 15 caracteres — padrão SEFAZ):',
        placeholder: 'Ex: Erro no preenchimento dos dados do destinatário...',
        confirmText: 'Cancelar nota',
      });
      if (!motivo) return;
      if (motivo.trim().length < 15) {
        await uiAlert({
          title: 'Justificativa muito curta',
          message: 'A SEFAZ exige pelo menos 15 caracteres na justificativa de cancelamento.',
          tone: 'warning',
        });
        return;
      }
      nota.status = 'cancelada';
      nota.motivoCancelamento = motivo.trim();
      nota.canceladaEm = new Date().toISOString();
      saveState();
      renderNotas();
    });
  });
}

/* ==========================================================================
   CONVERSÃO AUTOMÁTICA: PEDIDO DE VENDA OU COMPRA -> NOTA FISCAL
   ========================================================================== */

export function buildNotaDraftFromPedido(origem, pedido) {
  const emp = db.empresa || {};
  const empUf = (emp.uf || 'SP').toUpperCase();

  if (origem === 'compra') {
    const forn = (db.fornecedores || []).find((f) => f.id === pedido.fornecedorId) || {};
    const interestadual = forn.uf && forn.uf.toUpperCase() !== empUf;
    const seq = getNextNumber('nfe');
    return {
      modelo: 'nfe',
      tipoOperacao: 'entrada',
      pedidoOrigem: 'compra',
      pedidoId: pedido.id,
      pedidoNumero: pedido.numero || '',
      serie: seq.serie,
      numero: seq.numero,
      ambiente: emp.nfeAmbiente || 'homologacao',
      natureza: 'Compra para comercialização / insumos',
      dataEmissao: todayISO(),
      dataSaida: todayISO(),
      pagamento: pedido.pagamento || 'PIX',
      destinatario: {
        nome: forn.nome || pedido.fornecedorNome || 'Fornecedor',
        documento: forn.documento || '',
        ie: forn.ie || '',
        im: forn.im || '',
        email: forn.email || '',
        telefone: forn.contato || '',
        cep: forn.cep || '',
        logradouro: forn.logradouro || '',
        numero: forn.numero || '',
        bairro: forn.bairro || '',
        cidade: forn.cidade || '',
        uf: forn.uf || empUf,
        codigoIbge: forn.codigoIbge || '',
      },
      itens: [
        {
          nome: pedido.descricao || 'Insumos / Mercadorias',
          sku: 'CMP-001',
          ncm: '',
          csosn: '102',
          cfop: interestadual ? '2102' : '1102',
          origem: '0',
          unidade: 'UN',
          qtd: 1,
          precoUnit: Number(pedido.bruto ?? pedido.total ?? 0),
        },
      ],
      valorDesconto: Number(pedido.desconto) || 0,
      valorFrete: Number(pedido.frete) || 0,
      parcelas: Array.isArray(pedido.parcelas) ? structuredClone(pedido.parcelas) : [],
      obs: pedido.obs || emp.nfeObsPadrao || '',
    };
  }

  // Origem: Pedido de Venda
  const cli = (db.clientes || []).find((c) => c.id === pedido.clienteId) || {};
  const interestadual = cli.uf && cli.uf.toUpperCase() !== empUf;
  const cfopDef = interestadual ? (emp.cfopInterestadual || '6102') : (emp.cfopPadrao || '5102');

  const itensRaw = Array.isArray(pedido.itens) ? pedido.itens : [];
  const itens = itensRaw.map((it) => {
    const prod = (db.produtos || []).find((p) => p.id === it.produtoId) || {};
    return {
      produtoId: it.produtoId || '',
      tipo: prod.tipo || 'produto',
      nome: it.produtoNome || prod.nome || 'Item',
      sku: it.sku || prod.sku || '',
      ean: prod.ean || '',
      ncm: prod.ncm || '',
      csosn: (prod.csosn || '102').split(' ')[0],
      cfop: prod.cfop || cfopDef,
      origem: (prod.origem || '0').split(' ')[0],
      codigoServico: prod.codigoServico || emp.nfseCodigoTribPadrao || '',
      aliquotaIss: prod.aliquotaIss !== '' && prod.aliquotaIss !== undefined ? Number(prod.aliquotaIss) : Number(emp.nfseAliquotaIss || 0),
      unidade: it.unidade || prod.unidade || 'UN',
      qtd: Number(it.qtd) || 1,
      precoUnit: Number(it.precoUnit) || 0,
    };
  });

  const todosServicos = itens.length > 0 && itens.every((i) => i.tipo === 'servico');
  const semDocEnd = !cli.documento && !cli.logradouro;
  const modeloAuto = todosServicos ? 'nfse' : (semDocEnd ? 'nfce' : 'nfe');
  const seq = getNextNumber(modeloAuto);

  return {
    modelo: modeloAuto,
    tipoOperacao: 'saida',
    pedidoOrigem: 'venda',
    pedidoId: pedido.id,
    pedidoNumero: pedido.numero || '',
    serie: seq.serie,
    numero: seq.numero,
    ambiente: emp.nfeAmbiente || 'homologacao',
    natureza: modeloAuto === 'nfse' ? 'Prestação de serviços' : (emp.nfeNatureza || 'Venda de mercadoria'),
    dataEmissao: todayISO(),
    dataSaida: todayISO(),
    pagamento: pedido.pagamento || 'PIX',
    destinatario: {
      nome: cli.nome || pedido.clienteNome || 'Consumidor Final',
      documento: cli.documento || '',
      ie: cli.ie || '',
      im: cli.im || '',
      email: cli.emailNfe || cli.email || '',
      telefone: cli.telefone || '',
      cep: cli.cep || '',
      logradouro: cli.logradouro || '',
      numero: cli.numero || '',
      bairro: cli.bairro || '',
      cidade: cli.cidade || '',
      uf: cli.uf || empUf,
      codigoIbge: cli.codigoIbge || '',
    },
    itens,
    valorDesconto: Number(pedido.desconto) || 0,
    valorFrete: 0,
    parcelas: Array.isArray(pedido.parcelas) ? structuredClone(pedido.parcelas) : [],
    obs: emp.nfeObsPadrao || '',
  };
}

export function openNotaFromPedido(origem, pedido) {
  if (!pedido) return;
  const draft = buildNotaDraftFromPedido(origem, pedido);
  openNotaModal(null, draft);
}

/* ==========================================================================
   MODAL DE EMISSÃO / EDIÇÃO DE NOTA FISCAL (4 ABAS + CHECKLIST AO VIVO)
   ========================================================================== */

function openNotaModal(existingNota = null, presetDraft = null) {
  const emp = db.empresa || {};
  const isEdit = Boolean(existingNota);
  const src = existingNota || presetDraft || null;

  const modeloIni = src?.modelo || 'nfe';
  const seqIni = src ? { serie: src.serie, numero: src.numero } : getNextNumber(modeloIni);
  const destIni = src?.destinatario || {};
  const itens = Array.isArray(src?.itens) && src.itens.length > 0
    ? structuredClone(src.itens)
    : [
        {
          nome: db.produtos?.[0]?.nome || '',
          sku: db.produtos?.[0]?.sku || '',
          ncm: db.produtos?.[0]?.ncm || '',
          csosn: (db.produtos?.[0]?.csosn || '102').split(' ')[0],
          cfop: db.produtos?.[0]?.cfop || emp.cfopPadrao || '5102',
          origem: (db.produtos?.[0]?.origem || '0').split(' ')[0],
          codigoServico: db.produtos?.[0]?.codigoServico || emp.nfseCodigoTribPadrao || '',
          aliquotaIss: Number(db.produtos?.[0]?.aliquotaIss ?? emp.nfseAliquotaIss ?? 0),
          unidade: db.produtos?.[0]?.unidade || 'UN',
          qtd: 1,
          precoUnit: Number(db.produtos?.[0]?.precoDireto) || 0,
        },
      ];

  const parcelas = Array.isArray(src?.parcelas) ? structuredClone(src.parcelas) : [];
  const vendasRecentes = (db.vendas || []).filter((v) => v.status !== 'cancelado').slice(0, 30);

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card modal-lg cad-modal-card nf-modal-card">
      <div class="modal-header">
        <div>
          <h2>${isEdit ? `Nota Fiscal Nº ${String(existingNota.numero || 1).padStart(6, '0')}` : 'Nova Nota Fiscal'}</h2>
          <p class="cad-modal-sub">Emita NF-e (produto), NFC-e (cupom) ou NFS-e (serviço) e gere o DANFE arredondado e o XML.</p>
        </div>
        <button class="icon-btn" id="close-modal"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="cad-tabs" role="tablist">
        <button type="button" class="cad-tab active" data-nf-tab="geral">
          <span class="material-symbols-rounded">receipt_long</span>
          <span>Dados da NF</span>
        </button>
        <button type="button" class="cad-tab" data-nf-tab="dest">
          <span class="material-symbols-rounded">person</span>
          <span>Destinatário</span>
        </button>
        <button type="button" class="cad-tab" data-nf-tab="itens">
          <span class="material-symbols-rounded">inventory_2</span>
          <span>Itens & Tributos</span>
        </button>
        <button type="button" class="cad-tab" data-nf-tab="emissao">
          <span class="material-symbols-rounded">verified</span>
          <span>Revisão & NF</span>
        </button>
      </div>

      <form id="form-nota">
        <!-- ABA 1: DADOS DA NF -->
        <div class="cad-tab-panel active" data-nf-panel="geral">
          ${
            !isEdit && !presetDraft && vendasRecentes.length > 0
              ? `<div class="nf-import-bar">
                   <div class="form-field" style="flex:1;">
                     <label>Importar dados de um Pedido de Venda (opcional)</label>
                     <select id="nf-import-venda">
                       <option value="">Selecionar pedido para preencher tudo automaticamente...</option>
                       ${vendasRecentes
                         .map((v) => `<option value="${esc(v.id)}">${esc(v.numero)} • ${esc(v.clienteNome || 'Avulso')} (${formatBRL(v.liquido)})</option>`)
                         .join('')}
                     </select>
                   </div>
                 </div>`
              : ''
          }

          <div class="form-grid">
            <div class="form-field">
              <label>Modelo da Nota *</label>
              <select name="modelo" id="nf-modelo">
                <option value="nfe" ${modeloIni === 'nfe' ? 'selected' : ''}>NF-e (mod. 55 — Produtos / B2B / Entrega)</option>
                <option value="nfce" ${modeloIni === 'nfce' ? 'selected' : ''}>NFC-e (mod. 65 — Cupom Consumidor)</option>
                <option value="nfse" ${modeloIni === 'nfse' ? 'selected' : ''}>NFS-e (Serviços — Padrão Nacional)</option>
              </select>
            </div>
            <div class="form-field">
              <label>Tipo de Operação</label>
              <select name="tipoOperacao">
                <option value="saida" ${(src?.tipoOperacao || 'saida') === 'saida' ? 'selected' : ''}>1 - Saída (Venda / Serviço)</option>
                <option value="entrada" ${src?.tipoOperacao === 'entrada' ? 'selected' : ''}>0 - Entrada (Compra / Devolução)</option>
              </select>
            </div>

            <div class="form-field">
              <label>Série</label>
              <input name="serie" id="nf-serie" value="${esc(seqIni.serie)}" required />
            </div>
            <div class="form-field">
              <label>Número da Nota</label>
              <input name="numero" id="nf-numero" type="number" min="1" value="${esc(seqIni.numero)}" required />
            </div>

            <div class="form-field">
              <label>Data de Emissão *</label>
              <input name="dataEmissao" type="date" value="${esc(src?.dataEmissao || todayISO())}" required />
            </div>
            <div class="form-field">
              <label>Ambiente</label>
              <select name="ambiente">
                <option value="homologacao" ${(src?.ambiente || emp.nfeAmbiente || 'homologacao') === 'homologacao' ? 'selected' : ''}>Homologação (Testes)</option>
                <option value="producao" ${(src?.ambiente || emp.nfeAmbiente) === 'producao' ? 'selected' : ''}>Produção (SEFAZ)</option>
              </select>
            </div>

            <div class="form-field">
              <label>Natureza da Operação</label>
              <input name="natureza" id="nf-natureza" value="${esc(src?.natureza || emp.nfeNatureza || 'Venda de mercadoria')}" />
            </div>
            <div class="form-field">
              <label>Forma de Pagamento</label>
              <select name="pagamento">
                ${['PIX', 'Dinheiro', 'Cartão', 'Boleto', 'Repasse App']
                  .map((p) => `<option value="${p}" ${(src?.pagamento || 'PIX') === p ? 'selected' : ''}>${p}</option>`)
                  .join('')}
              </select>
            </div>

            <div class="form-field full">
              <label>Informações Complementares (impressas no rodapé da NF)</label>
              <textarea name="obs" rows="2">${esc(src?.obs || emp.nfeObsPadrao || '')}</textarea>
            </div>
          </div>
        </div>

        <!-- ABA 2: DESTINATÁRIO / TOMADOR -->
        <div class="cad-tab-panel" data-nf-panel="dest">
          <div class="form-grid">
            <div class="form-field full">
              <label>Nome / Razão Social *</label>
              <input name="destNome" value="${esc(destIni.nome || '')}" placeholder="Ex: Maria Silva ou Consumidor Final" required />
            </div>
            <div class="form-field">
              <label>CPF ou CNPJ</label>
              <input name="destDocumento" value="${esc(destIni.documento || '')}" placeholder="000.000.000-00 ou 00.000.000/0001-00" />
            </div>
            <div class="form-field">
              <label>Inscrição Estadual (IE) / Municipal (IM)</label>
              <input name="destIe" value="${esc(destIni.ie || destIni.im || '')}" placeholder="Opcional" />
            </div>
            <div class="form-field">
              <label>WhatsApp / Telefone</label>
              <input name="destTelefone" value="${esc(destIni.telefone || '')}" placeholder="(11) 99999-9999" />
            </div>
            <div class="form-field">
              <label>E-mail (para envio do XML / DANFE)</label>
              <input name="destEmail" type="email" value="${esc(destIni.email || '')}" placeholder="cliente@email.com" />
            </div>
            <div class="form-field">
              <label>CEP</label>
              <input name="destCep" value="${esc(destIni.cep || '')}" placeholder="00000-000" />
            </div>
            <div class="form-field">
              <label>Bairro</label>
              <input name="destBairro" value="${esc(destIni.bairro || '')}" />
            </div>
            <div class="form-row-split">
              <div class="form-field">
                <label>Logradouro</label>
                <input name="destLogradouro" value="${esc(destIni.logradouro || '')}" />
              </div>
              <div class="form-field">
                <label>Número</label>
                <input name="destNumero" value="${esc(destIni.numero || '')}" />
              </div>
            </div>
            <div class="form-field">
              <label>Cidade / UF</label>
              <div class="cad-city-row">
                <input name="destCidade" value="${esc(destIni.cidade || '')}" placeholder="Cidade" />
                <input name="destUf" value="${esc(destIni.uf || '')}" placeholder="SP" maxlength="2" style="text-transform:uppercase;" />
              </div>
            </div>
            <div class="form-field">
              <label>Código IBGE do Município</label>
              <input name="destIbge" value="${esc(destIni.codigoIbge || '')}" placeholder="Ex: 3513009" maxlength="7" />
            </div>
          </div>
        </div>

        <!-- ABA 3: ITENS & TRIBUTOS -->
        <div class="cad-tab-panel" data-nf-panel="itens">
          <div class="order-items-box" style="margin-top:0;">
            <div class="order-items-header">
              <strong>Itens da Nota Fiscal</strong>
              <button type="button" class="btn-secondary" id="btn-nf-add-item">+ Adicionar item</button>
            </div>
            <div id="nf-itens-list"></div>
          </div>

          <div class="form-grid" style="margin-top: 14px;">
            <div class="form-field">
              <label>Desconto total (R$)</label>
              <input id="nf-desconto" type="text" value="${src?.valorDesconto ?? 0}" />
            </div>
            <div class="form-field">
              <label>Frete / Outras despesas (R$)</label>
              <input id="nf-frete" type="text" value="${src?.valorFrete ?? 0}" />
            </div>
          </div>
        </div>

        <!-- ABA 4: REVISÃO, CHECKLIST FISCAL & CHAVE -->
        <div class="cad-tab-panel" data-nf-panel="emissao">
          <div class="nf-checklist-box" id="nf-checklist-box"></div>

          ${
            existingNota?.chaveAcesso
              ? `<div class="nf-key-card">
                   <span>Chave de Acesso (44 dígitos)</span>
                   <code>${esc(formatChave44(existingNota.chaveAcesso))}</code>
                   <div class="nf-key-actions">
                     <button type="button" class="btn-secondary" id="btn-modal-nf-pdf">
                       <span class="material-symbols-rounded">picture_as_pdf</span>
                       Baixar DANFE (PDF)
                     </button>
                     <button type="button" class="btn-secondary" id="btn-modal-nf-xml">
                       <span class="material-symbols-rounded">code</span>
                       Baixar XML
                     </button>
                     <a class="btn-secondary" href="${esc(getSefazConsultaUrl(existingNota))}" target="_blank" rel="noopener noreferrer">
                       <span class="material-symbols-rounded">open_in_new</span>
                       Consultar SEFAZ
                     </a>
                   </div>
                 </div>`
              : `<div class="fiscal-mode-banner" style="margin-top:12px;">
                   <span class="material-symbols-rounded">bolt</span>
                   <span>Ao clicar em <strong>Emitir (Homologação / Prévia)</strong>, o LERP gera a Chave de Acesso de 44 dígitos, monta o XML oficial e libera o <strong>DANFE arredondado</strong> imediatamente.</span>
                 </div>`
          }
        </div>

        <div class="order-summary">
          <div><span>Produtos / Serviços</span><strong id="nf-sum-prod">R$ 0,00</strong></div>
          <div><span>Desconto / Frete</span><strong id="nf-sum-ajustes">R$ 0,00</strong></div>
          <div><span>Total da Nota</span><strong class="text-positive" id="nf-sum-total">R$ 0,00</strong></div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-secondary" id="cancel-modal">Fechar</button>
          <button type="button" class="btn-secondary" id="btn-nf-rascunho">Salvar rascunho</button>
          <button type="submit" class="btn-primary">Emitir (Homologação / Prévia)</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.querySelector('#close-modal').addEventListener('click', close);
  backdrop.querySelector('#cancel-modal').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  /* ---------- Navegação entre abas ---------- */
  const tabs = backdrop.querySelectorAll('[data-nf-tab]');
  const panels = backdrop.querySelectorAll('[data-nf-panel]');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.nfTab;
      tabs.forEach((t) => t.classList.toggle('active', t === tab));
      panels.forEach((p) => p.classList.toggle('active', p.dataset.nfPanel === target));
      if (target === 'emissao') renderChecklist();
    });
  });

  /* ---------- Importação rápida de Pedido de Venda ---------- */
  backdrop.querySelector('#nf-import-venda')?.addEventListener('change', (e) => {
    const venda = (db.vendas || []).find((v) => v.id === e.target.value);
    if (!venda) return;
    close();
    openNotaFromPedido('venda', venda);
  });

  /* ---------- Troca de modelo atualiza série/número automaticamente (em novas notas) ---------- */
  const modSelect = backdrop.querySelector('#nf-modelo');
  const serieInput = backdrop.querySelector('#nf-serie');
  const numInput = backdrop.querySelector('#nf-numero');
  const natInput = backdrop.querySelector('#nf-natureza');

  modSelect?.addEventListener('change', () => {
    if (!isEdit) {
      const seq = getNextNumber(modSelect.value);
      serieInput.value = seq.serie;
      numInput.value = seq.numero;
      if (modSelect.value === 'nfse') natInput.value = 'Prestação de serviços';
      else if (natInput.value === 'Prestação de serviços') natInput.value = emp.nfeNatureza || 'Venda de mercadoria';
    }
    renderItens();
    renderChecklist();
  });

  const descInput = backdrop.querySelector('#nf-desconto');
  const freteInput = backdrop.querySelector('#nf-frete');
  const itensListEl = backdrop.querySelector('#nf-itens-list');

  function calcTotals() {
    const valorProdutos = itens.reduce((acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0), 0);
    const valorDesconto = parseMoney(descInput.value);
    const valorFrete = parseMoney(freteInput.value);
    const valorTotal = Math.max(0, valorProdutos - valorDesconto + valorFrete);

    backdrop.querySelector('#nf-sum-prod').textContent = formatBRL(valorProdutos);
    backdrop.querySelector('#nf-sum-ajustes').textContent = `${valorFrete > 0 ? `+${formatBRL(valorFrete)} ` : ''}${valorDesconto > 0 ? `-${formatBRL(valorDesconto)}` : ''}`.trim() || 'R$ 0,00';
    backdrop.querySelector('#nf-sum-total').textContent = formatBRL(valorTotal);
    return { valorProdutos, valorDesconto, valorFrete, valorTotal };
  }

  attachMoneyMask(descInput, calcTotals);
  attachMoneyMask(freteInput, calcTotals);

  function renderItens() {
    const isServ = modSelect.value === 'nfse';
    itensListEl.innerHTML = itens
      .map(
        (it, idx) => `
      <div class="nf-item-card" data-nf-idx="${idx}">
        <div class="nf-item-top">
          <input type="text" class="nf-it-nome" value="${esc(it.nome || '')}" placeholder="Descrição do produto ou serviço" />
          <input type="number" class="nf-it-qtd" min="1" step="1" value="${Number(it.qtd) || 1}" title="Quantidade" />
          <input type="text" class="nf-it-preco" value="${it.precoUnit ?? 0}" title="Valor unitário" />
          <button type="button" class="icon-btn btn-danger-ghost nf-it-del" title="Remover item">
            <span class="material-symbols-rounded">close</span>
          </button>
        </div>
        <div class="nf-item-fiscal">
          ${
            isServ
              ? `<input type="text" class="nf-it-codserv" value="${esc(it.codigoServico || '')}" placeholder="Cód. LC 116 (ex: 04.16)" />
                 <input type="number" class="nf-it-iss" min="0" max="5" step=".01" value="${it.aliquotaIss ?? ''}" placeholder="ISS %" />`
              : `<input type="text" class="nf-it-ncm" value="${esc(it.ncm || '')}" placeholder="NCM (8 dígitos)" maxlength="10" />
                 <input type="text" class="nf-it-csosn" value="${esc(it.csosn || '102')}" placeholder="CSOSN" maxlength="4" />
                 <input type="text" class="nf-it-cfop" value="${esc(it.cfop || emp.cfopPadrao || '5102')}" placeholder="CFOP" maxlength="4" />`
          }
        </div>
      </div>
    `
      )
      .join('');

    itensListEl.querySelectorAll('.nf-item-card').forEach((card) => {
      const idx = Number(card.dataset.nfIdx);
      const it = itens[idx];

      card.querySelector('.nf-it-nome').addEventListener('input', (e) => { it.nome = e.target.value; });
      card.querySelector('.nf-it-qtd').addEventListener('input', (e) => {
        it.qtd = Number(e.target.value) || 1;
        calcTotals();
      });
      attachMoneyMask(card.querySelector('.nf-it-preco'), (num) => {
        it.precoUnit = num;
        calcTotals();
      });
      card.querySelector('.nf-it-ncm')?.addEventListener('input', (e) => { it.ncm = e.target.value.trim(); });
      card.querySelector('.nf-it-csosn')?.addEventListener('input', (e) => { it.csosn = e.target.value.trim(); });
      card.querySelector('.nf-it-cfop')?.addEventListener('input', (e) => { it.cfop = e.target.value.replace(/\D/g, '').slice(0, 4); });
      card.querySelector('.nf-it-codserv')?.addEventListener('input', (e) => { it.codigoServico = e.target.value.trim(); });
      card.querySelector('.nf-it-iss')?.addEventListener('input', (e) => { it.aliquotaIss = Number(e.target.value) || 0; });

      card.querySelector('.nf-it-del').addEventListener('click', () => {
        if (itens.length === 1) return;
        itens.splice(idx, 1);
        renderItens();
      });
    });

    calcTotals();
  }

  backdrop.querySelector('#btn-nf-add-item')?.addEventListener('click', () => {
    itens.push({
      nome: '',
      sku: '',
      ncm: '',
      csosn: '102',
      cfop: emp.cfopPadrao || '5102',
      origem: '0',
      codigoServico: emp.nfseCodigoTribPadrao || '',
      aliquotaIss: Number(emp.nfseAliquotaIss || 0),
      unidade: modSelect.value === 'nfse' ? 'SV' : 'UN',
      qtd: 1,
      precoUnit: 0,
    });
    renderItens();
  });

  function buildPayload(statusFinal) {
    const raw = Object.fromEntries(new FormData(backdrop.querySelector('#form-nota')));
    const t = calcTotals();
    const modelo = raw.modelo || 'nfe';
    const numero = Number(raw.numero) || 1;
    const serie = raw.serie || '1';

    let chaveAcesso = existingNota?.chaveAcesso || '';
    if (statusFinal !== 'rascunho' && modelo !== 'nfse' && !chaveAcesso) {
      chaveAcesso = gerarChaveAcesso44({
        uf: emp.uf || 'SP',
        dataEmissao: raw.dataEmissao || todayISO(),
        cnpj: emp.documento || '',
        modelo,
        serie,
        numero,
      });
    }

    const payload = {
      modelo,
      tipoOperacao: raw.tipoOperacao || 'saida',
      pedidoOrigem: src?.pedidoOrigem || '',
      pedidoId: src?.pedidoId || '',
      pedidoNumero: src?.pedidoNumero || '',
      serie,
      numero,
      ambiente: raw.ambiente || 'homologacao',
      natureza: (raw.natureza || '').trim(),
      dataEmissao: raw.dataEmissao || todayISO(),
      dataSaida: raw.dataEmissao || todayISO(),
      pagamento: raw.pagamento || 'PIX',
      obs: (raw.obs || '').trim(),
      status: statusFinal,
      chaveAcesso,
      emitente: structuredClone(emp),
      destinatario: {
        nome: (raw.destNome || '').trim() || 'Consumidor Final',
        documento: (raw.destDocumento || '').trim(),
        ie: (raw.destIe || '').trim(),
        telefone: (raw.destTelefone || '').trim(),
        email: (raw.destEmail || '').trim(),
        cep: (raw.destCep || '').trim(),
        logradouro: (raw.destLogradouro || '').trim(),
        numero: (raw.destNumero || '').trim(),
        bairro: (raw.destBairro || '').trim(),
        cidade: (raw.destCidade || '').trim(),
        uf: (raw.destUf || '').trim().toUpperCase(),
        codigoIbge: (raw.destIbge || '').replace(/\D/g, '').slice(0, 7),
      },
      itens: structuredClone(itens),
      parcelas: structuredClone(parcelas),
      valorProdutos: t.valorProdutos,
      valorDesconto: t.valorDesconto,
      valorFrete: t.valorFrete,
      valorTotal: t.valorTotal,
    };

    if (statusFinal !== 'rascunho') {
      payload.xml = buildNotaXML(payload);
    }
    return payload;
  }

  function renderChecklist() {
    const box = backdrop.querySelector('#nf-checklist-box');
    if (!box) return;
    const preview = buildPayload(existingNota?.status || 'rascunho');
    const checks = validarNotaFiscal(preview);
    box.innerHTML = `
      <strong class="nf-check-title">Checklist Fiscal (SEFAZ / Padrão Nacional)</strong>
      <div class="nf-check-list">
        ${checks
          .map(
            (c) => `
          <div class="nf-check-item ${c.ok ? 'is-ok' : 'is-warn'}">
            <span class="material-symbols-rounded">${c.ok ? 'check_circle' : 'warning'}</span>
            <span>${esc(c.text)}</span>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  function persistNota(statusFinal, abrirPdfDepois = false) {
    const payload = buildPayload(statusFinal);
    const list = ensureNotas();
    let savedRef = null;

    if (isEdit) {
      Object.assign(existingNota, payload);
      savedRef = existingNota;
    } else {
      savedRef = { id: uid('nf'), createdAt: new Date().toISOString(), ...payload };
      list.unshift(savedRef);
    }

    if (statusFinal !== 'rascunho') {
      bumpNextNumber(payload.modelo, payload.numero);
    }

    saveState();
    renderNotas();
    close();
    if (abrirPdfDepois) exportDanfePDF(savedRef);
  }

  backdrop.querySelector('#btn-modal-nf-pdf')?.addEventListener('click', () => exportDanfePDF(existingNota));
  backdrop.querySelector('#btn-modal-nf-xml')?.addEventListener('click', () => downloadNotaXML(existingNota));

  backdrop.querySelector('#btn-nf-rascunho')?.addEventListener('click', () => {
    persistNota('rascunho', false);
  });

  backdrop.querySelector('#form-nota').addEventListener('submit', (e) => {
    e.preventDefault();
    persistNota('homologacao', true);
  });

  renderItens();
  renderChecklist();
}