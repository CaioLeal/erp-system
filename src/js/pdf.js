/* ==========================================================================
   PDF — MOTOR DE RELATÓRIOS MODERNOS LERP (VENDA, COMPRA E BALANÇO)
   ========================================================================== */

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { db, formatBRL } from './store.js';

/* ==========================================================================
   PALETA, CONSTANTES E CACHE DE LOGO
   ========================================================================== */

const COLOR_DARK = [30, 41, 36];       // #1e2924 — Grafite esmeralda suave
const COLOR_DARK_SOFT = [46, 59, 53];  // #2e3b35 — Tom mais leve para tabelas secundárias
const COLOR_GREEN = [1, 255, 95];      // #01ff5f
const COLOR_GREEN_INK = [4, 120, 53];  // #047835 (legível no branco)
const COLOR_TEXT = [31, 41, 36];       // Texto principal menos agressivo
const COLOR_MUTED = [95, 107, 101];
const COLOR_BG_SOFT = [246, 249, 247];
const COLOR_BORDER = [224, 231, 227];
const COLOR_RED = [220, 38, 38];

const FOOTER_TEXT =
  'LERP - Gestão Simples e Inteligente - desenvolvido por Caio Leal | Contato: (11) 96637-2547';

let cachedLogo = null;

/* ==========================================================================
   HELPERS DE FORMATAÇÃO (DATA, TELEFONE, CEP, CPF/CNPJ)
   ========================================================================== */

function formatDateBR(iso) {
  if (!iso) return '—';
  return iso.split('-').reverse().join('/');
}

function formatPhoneBR(val) {
  if (!val) return '';
  const d = String(val).replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(val).trim();
}

function formatCepBR(val) {
  if (!val) return '';
  const d = String(val).replace(/\D/g, '');
  if (d.length === 8) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return String(val).trim();
}

function formatDocBR(val) {
  if (!val) return '';
  const d = String(val).replace(/\D/g, '');
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  if (d.length === 14) {
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  }
  return String(val).trim();
}

/* ==========================================================================
   HELPERS DE BUSCA E IMAGEM
   ========================================================================== */

function loadLogoPng(url = '/img/lerplogo1.svg') {
  if (cachedLogo) return Promise.resolve(cachedLogo);

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || 400;
        const natH = img.naturalHeight || 160;
        const ratio = natW / natH;
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = Math.round(640 / ratio);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        cachedLogo = { dataUrl: canvas.toDataURL('image/png'), ratio };
        resolve(cachedLogo);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function findCliente(venda) {
  if (!venda) return null;
  if (venda.clienteId) {
    const byId = db.clientes.find((c) => c.id === venda.clienteId);
    if (byId) return byId;
  }
  const target = (venda.clienteNome || '').trim().toLowerCase();
  if (!target) return null;
  return (
    db.clientes.find((c) => {
      const n = (c.nome || '').trim().toLowerCase();
      const comApelido = c.apelido ? `${c.nome} (${c.apelido})`.trim().toLowerCase() : '';
      return n === target || comApelido === target;
    }) || null
  );
}

function findFornecedor(compra) {
  if (!compra) return null;
  if (compra.fornecedorId) {
    const byId = db.fornecedores.find((f) => f.id === compra.fornecedorId);
    if (byId) return byId;
  }
  const target = (compra.fornecedorNome || '').trim().toLowerCase();
  if (!target) return null;
  return (
    db.fornecedores.find((f) => {
      const n = (f.nome || '').trim().toLowerCase();
      const comApelido = f.apelido ? `${f.nome} (${f.apelido})`.trim().toLowerCase() : '';
      return n === target || comApelido === target;
    }) || null
  );
}

function findVendedor(venda) {
  const list = Array.isArray(db.vendedores) ? db.vendedores : [];
  if (!venda) return null;
  if (venda.vendedorId) {
    const byId = list.find((v) => v.id === venda.vendedorId);
    if (byId) return byId;
  }
  const target = (venda.vendedorNome || '').trim().toLowerCase();
  if (!target) return null;
  return (
    list.find((v) => {
      const n = (v.nome || '').trim().toLowerCase();
      const comApelido = v.apelido ? `${v.nome} (${v.apelido})`.trim().toLowerCase() : '';
      return n === target || comApelido === target;
    }) || null
  );
}

function formatEnderecoCompleto(entity) {
  if (!entity) return '';
  const cepFmt = formatCepBR(entity.cep);
  if (entity.logradouro) {
    const p1 = [entity.logradouro, entity.numero ? `nº ${entity.numero}` : '', entity.complemento]
      .filter(Boolean)
      .join(', ');
    const p2 = [
      entity.bairro,
      entity.cidade && entity.uf ? `${entity.cidade}/${entity.uf}` : entity.cidade,
      cepFmt ? `CEP ${cepFmt}` : '',
    ]
      .filter(Boolean)
      .join(' • ');
    return [p1, p2].filter(Boolean).join(' — ');
  }
  if (entity.endereco) {
    return [entity.endereco, cepFmt ? `CEP: ${cepFmt}` : ''].filter(Boolean).join(' — ');
  }
  return [entity.bairro, entity.cidade, cepFmt ? `CEP ${cepFmt}` : ''].filter(Boolean).join(' • ');
}

function formatInscricoes(entity) {
  if (!entity) return '';
  return [
    entity.ie ? `IE: ${entity.ie}` : '',
    entity.im ? `IM: ${entity.im}` : '',
  ]
    .filter(Boolean)
    .join('  •  ');
}

/* ==========================================================================
   COMPONENTES COMPARTILHADOS — CABEÇALHO, CARDS E RODAPÉ
   ========================================================================== */

function drawHeader(doc, logo, { docTipo, docNumero, subtitulo = '' }) {
  const emp = db.empresa || {};

  // Monta linhas do bloco da empresa (lado direito)
  const rightLines = [];
  if (emp.razaoSocial && emp.razaoSocial.trim().toLowerCase() !== (emp.nome || '').trim().toLowerCase()) {
    rightLines.push(emp.razaoSocial.trim());
  }

  const linhaFiscal = [
    emp.documento ? `CPF/CNPJ: ${formatDocBR(emp.documento)}` : '',
    emp.ie ? `IE: ${emp.ie}` : '',
    emp.im ? `IM: ${emp.im}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  if (linhaFiscal) rightLines.push(linhaFiscal);

  const linhaContato = [
    emp.telefone ? `Tel/WhatsApp: ${formatPhoneBR(emp.telefone)}` : '',
    emp.email ? emp.email.trim() : '',
  ]
    .filter(Boolean)
    .join('  •  ');
  if (linhaContato) rightLines.push(linhaContato);

  const linhaEnd = formatEnderecoCompleto(emp);
  if (linhaEnd) {
    rightLines.push(linhaEnd.length > 62 ? `${linhaEnd.slice(0, 59)}...` : linhaEnd);
  }

  rightLines.push(`Emitido em ${new Date().toLocaleDateString('pt-BR')}`);

  const headerH = Math.max(34, 16 + rightLines.length * 4.1);

  // Faixa superior neon #01ff5f
  doc.setFillColor(...COLOR_GREEN);
  doc.rect(0, 0, 210, 4, 'F');

  // Card arredondado do cabeçalho
  doc.setFillColor(...COLOR_BG_SOFT);
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineWidth(.35);
  doc.roundedRect(14, 10, 182, headerH, 4.5, 4.5, 'FD');

  // Lado esquerdo: Logo LERP
  if (logo?.dataUrl) {
    const logoH = 9.5;
    const logoW = Math.min(36, logoH * logo.ratio);
    doc.addImage(logo.dataUrl, 'PNG', 20, 14.5, logoW, logoH);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(...COLOR_DARK);
    doc.text('lerp', 20, 22);
    doc.setFillColor(...COLOR_GREEN);
    doc.roundedRect(36, 14.5, 4, 4, 1, 1, 'F');
  }

  // Número do pedido / documento em pílula escura logo abaixo da logo
  const pillLabel = docNumero ? `${docTipo}  ${docNumero}` : docTipo;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  const pillW = Math.min(82, doc.getTextWidth(pillLabel) + 10);
  doc.setFillColor(...COLOR_DARK);
  doc.roundedRect(20, 27.5, pillW, 7.2, 3.6, 3.6, 'F');
  doc.setTextColor(...COLOR_GREEN);
  doc.text(pillLabel, 25, 32.3);

  if (subtitulo) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(subtitulo, 20, 39.8);
  }

  // Lado direito: Dados da Empresa
  const rightX = 190;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...COLOR_DARK);
  doc.text(emp.nome || 'LERP — Gestão Inteligente', rightX, 18, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLOR_MUTED);

  let ry = 22.8;
  rightLines.forEach((line) => {
    doc.text(line, rightX, ry, { align: 'right' });
    ry += 4.1;
  });

  return 10 + headerH + 6; // próxima posição Y
}

function measureCardLines(doc, items, maxWidth) {
  doc.setFontSize(8.5);
  const measured = [];
  items.forEach((item) => {
    if (!item || !item.value) return;
    const prefix = item.label ? `${item.label}: ` : '';
    const wrapped = doc.splitTextToSize(`${prefix}${item.value}`, maxWidth);
    measured.push({ label: item.label || '', value: item.value, lines: wrapped, bold: !!item.bold });
  });
  return measured;
}

function countLines(measured) {
  return measured.reduce((acc, e) => acc + e.lines.length, 0);
}

function drawInfoCard(doc, x, y, w, h, title, measuredLines) {
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineWidth(.35);
  doc.roundedRect(x, y, w, h, 4, 4, 'FD');

  // Filete verde #01ff5f no topo do card
  doc.setFillColor(...COLOR_GREEN);
  doc.roundedRect(x + 5, y, 16, 1.4, .7, .7, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text(title.toUpperCase(), x + 5, y + 6.8);

  let cy = y + 12.2;
  measuredLines.forEach((entry) => {
    doc.setFont('helvetica', entry.bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...(entry.bold ? COLOR_DARK : COLOR_TEXT));
    entry.lines.forEach((ln) => {
      if (cy < y + h - 2) {
        doc.text(ln, x + 5, cy);
        cy += 4.3;
      }
    });
  });
}

function drawFooter(doc) {
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...COLOR_BORDER);
    doc.setLineWidth(.35);
    doc.line(14, 282, 196, 282);

    // Pequena marca verde no rodapé
    doc.setFillColor(...COLOR_GREEN);
    doc.roundedRect(14, 281.4, 14, 1.2, .6, .6, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(FOOTER_TEXT, 105, 288.5, { align: 'center' });

    doc.setFontSize(7.5);
    doc.text(`Página ${i}/${totalPages}`, 196, 288.5, { align: 'right' });
  }
}

function drawParcelasTable(doc, parcelas, startY) {
  if (!Array.isArray(parcelas) || parcelas.length === 0) return startY;

  let y = startY;
  if (y + 26 > 276) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COLOR_MUTED);
  doc.text('CONDIÇÕES DE PAGAMENTO / PARCELAS', 14, y + 3);

  const totalN = parcelas.length;
  const hasObs = parcelas.some((p) => (p.obs || '').trim().length > 0);

  const head = hasObs
    ? [['Parcela', 'Vencimento', 'Forma de Pgto', 'Observação', 'Situação', 'Valor']]
    : [['Parcela', 'Vencimento', 'Forma de Pgto', 'Situação', 'Valor']];

  const body = parcelas.map((p, idx) => {
    const sit = p.status === 'pago'
      ? `Pago${p.dataPagamento ? ` (${formatDateBR(p.dataPagamento)})` : ''}`
      : 'Pendente';
    const base = [
      `${p.numero || idx + 1}/${totalN}`,
      formatDateBR(p.vencimento),
      p.pagamento || 'PIX',
    ];
    if (hasObs) base.push((p.obs || '').trim() || '—');
    base.push(sit, formatBRL(p.valor));
    return base;
  });

  const columnStyles = hasObs
    ? {
        0: { cellWidth: 16, halign: 'center' },
        1: { cellWidth: 24, halign: 'center' },
        2: { cellWidth: 26 },
        4: { cellWidth: 26 },
        5: { cellWidth: 28, halign: 'right', fontStyle: 'bold' },
      }
    : {
        0: { cellWidth: 18, halign: 'center' },
        1: { cellWidth: 28, halign: 'center' },
        4: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
      };

  autoTable(doc, {
    startY: y + 5.5,
    head,
    body,
    theme: 'striped',
    margin: { left: 14, right: 14 },
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      cellPadding: 2.8,
      textColor: COLOR_TEXT,
      lineColor: COLOR_BORDER,
      lineWidth: .2,
    },
    headStyles: {
      fillColor: COLOR_DARK_SOFT,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
    },
    alternateRowStyles: { fillColor: COLOR_BG_SOFT },
    columnStyles,
  });

  return doc.lastAutoTable.finalY + 7;
}

/* ==========================================================================
   1. PDF DE PEDIDO DE VENDA
   ========================================================================== */

export async function exportVendaPDF(venda) {
  if (!venda) return;
  const doc = new jsPDF();
  const logo = await loadLogoPng();

  const cliente = findCliente(venda);
  const vendedor = findVendedor(venda);

  const statusLabels = {
    aberto: 'Em aberto',
    producao: 'Em produção',
    entregue: 'Entregue',
    cancelado: 'Cancelado',
  };
  const payLabel =
    !venda.statusPagamento || venda.statusPagamento === 'pago' ? 'Recebido / Pago' : 'A receber (Pendente)';

  let y = drawHeader(doc, logo, {
    docTipo: 'PEDIDO DE VENDA',
    docNumero: venda.numero || '#0000',
    subtitulo: `Canal: ${venda.canal || 'Direto'}  •  Status: ${statusLabels[venda.status] || 'Em aberto'}`,
  });

  // Card Esquerdo: Dados do Cliente
  const endCliente = formatEnderecoCompleto(cliente);
  const inscCliente = formatInscricoes(cliente);
  const nomeCliente = cliente?.nome || venda.clienteNome || 'Cliente avulso';
  const clienteItems = [
    { label: '', value: cliente?.codigo ? `${nomeCliente} (${cliente.codigo})` : nomeCliente, bold: true },
    cliente?.apelido ? { label: 'Apelido / Fantasia', value: cliente.apelido } : null,
    cliente?.documento ? { label: 'CPF / CNPJ', value: formatDocBR(cliente.documento) } : null,
    inscCliente ? { label: '', value: inscCliente } : null,
    cliente?.telefone ? { label: 'WhatsApp', value: formatPhoneBR(cliente.telefone) } : null,
    cliente?.email ? { label: 'E-mail', value: cliente.email } : null,
    endCliente ? { label: 'Endereço', value: endCliente } : null,
  ].filter(Boolean);

  // Card Direito: Pagamento & Datas
  const pagItems = [
    { label: 'Forma de pagamento', value: venda.pagamento || 'PIX', bold: true },
    { label: 'Situação financeira', value: payLabel },
    { label: 'Data do pedido', value: formatDateBR(venda.data) },
    venda.dataPrevisaoEntrega ? { label: 'Previsão de entrega', value: formatDateBR(venda.dataPrevisaoEntrega) } : null,
    venda.dataEntrega ? { label: 'Entrega efetiva', value: formatDateBR(venda.dataEntrega) } : null,
    venda.dataPrevisaoPagamento ? { label: 'Previsão de pagamento', value: formatDateBR(venda.dataPrevisaoPagamento) } : null,
    venda.dataPagamento ? { label: 'Data do pagamento', value: formatDateBR(venda.dataPagamento) } : null,
  ].filter(Boolean);

  const mCli = measureCardLines(doc, clienteItems, 79);
  const mPag = measureCardLines(doc, pagItems, 79);
  const cardH = Math.max(28, Math.max(countLines(mCli), countLines(mPag)) * 4.3 + 15);

  drawInfoCard(doc, 14, y, 89, cardH, 'Dados do Cliente', mCli);
  drawInfoCard(doc, 107, y, 89, cardH, 'Pagamento & Datas', mPag);
  y += cardH + 5;

  // Card do Vendedor (somente se houver vendedor vinculado — sem dados internos)
  if (venda.vendedorNome || vendedor) {
    const vendNome = vendedor?.nome || venda.vendedorNome;
    const vendExtras = [
      vendedor?.codigo ? `Cód: ${vendedor.codigo}` : '',
      vendedor?.apelido ? `(${vendedor.apelido})` : '',
      vendedor?.telefone ? `WhatsApp: ${formatPhoneBR(vendedor.telefone)}` : '',
      vendedor?.email ? `E-mail: ${vendedor.email}` : '',
    ]
      .filter(Boolean)
      .join('   •   ');

    const vendItems = [
      { label: 'Vendedor', value: vendNome, bold: true },
      vendExtras ? { label: 'Contato', value: vendExtras } : null,
    ].filter(Boolean);

    const mVend = measureCardLines(doc, vendItems, 172);
    const vendH = Math.max(19, countLines(mVend) * 4.3 + 13);
    drawInfoCard(doc, 14, y, 182, vendH, 'Vendedor Responsável', mVend);
    y += vendH + 6;
  } else {
    y += 1;
  }

  // Tabela de Itens do Pedido (com SKU e Unidade quando cadastrados)
  const itens = Array.isArray(venda.itens) ? venda.itens : [];
  autoTable(doc, {
    startY: y,
    head: [['#', 'Produto / Descrição', 'Qtd', 'Valor Unit.', 'Subtotal']],
    body: itens.map((it, idx) => {
      const prodCatalogo = db.produtos.find((p) => p.id === it.produtoId);
      const nomeBase = it.produtoNome || prodCatalogo?.nome || 'Produto';
      const sku = it.sku || prodCatalogo?.sku || '';
      const un = it.unidade || prodCatalogo?.unidade || '';
      const nome = sku ? `${sku} • ${nomeBase}` : nomeBase;
      const qtd = Number(it.qtd) || 0;
      const qtdFmt = un ? `${qtd} ${un}` : String(qtd);
      const unit = Number(it.precoUnit) || 0;
      return [String(idx + 1).padStart(2, '0'), nome, qtdFmt, formatBRL(unit), formatBRL(qtd * unit)];
    }),
    theme: 'striped',
    margin: { left: 14, right: 14 },
    styles: {
      font: 'helvetica',
      fontSize: 8.8,
      cellPadding: 3.4,
      textColor: COLOR_TEXT,
      lineColor: COLOR_BORDER,
      lineWidth: .2,
    },
    headStyles: {
      fillColor: COLOR_DARK,
      textColor: COLOR_GREEN,
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    alternateRowStyles: { fillColor: COLOR_BG_SOFT },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      2: { cellWidth: 20, halign: 'center' },
      3: { cellWidth: 30, halign: 'right' },
      4: { cellWidth: 32, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = doc.lastAutoTable.finalY + 8;
  y = drawParcelasTable(doc, venda.parcelas, y);

  if (y + 44 > 276) {
    doc.addPage();
    y = 20;
  }

  const sumX = 112;
  const sumW = 84;
  const rowsSum = [{ label: 'Subtotal dos itens', val: formatBRL(venda.bruto), color: COLOR_TEXT }];
  if (Number(venda.desconto) > 0) {
    rowsSum.push({ label: 'Desconto', val: `- ${formatBRL(venda.desconto)}`, color: COLOR_RED });
  }
  if (Number(venda.taxa) > 0) {
    rowsSum.push({ label: 'Taxa do canal', val: `- ${formatBRL(venda.taxa)}`, color: COLOR_RED });
  }
  if (Number(venda.taxaCartao) > 0) {
    rowsSum.push({ label: 'Taxa do cartão', val: `- ${formatBRL(venda.taxaCartao)}`, color: COLOR_RED });
  }

  const obsLines = [];
  if (cliente?.obs) obsLines.push({ label: 'Obs. do cliente', value: cliente.obs });
  obsLines.push({
    label: 'Condição',
    value: `${venda.pagamento || 'PIX'} — ${payLabel}`,
  });
  const mObs = measureCardLines(doc, obsLines, 82);
  const sumH = Math.max(38, rowsSum.length * 5.6 + 22, countLines(mObs) * 4.3 + 15);

  drawInfoCard(doc, 14, y, 92, sumH, 'Informações Adicionais', mObs);

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineWidth(.35);
  doc.roundedRect(sumX, y, sumW, sumH, 4, 4, 'FD');

  let sy = y + 8;
  rowsSum.forEach((r) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(r.label, sumX + 5, sy);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...r.color);
    doc.text(r.val, sumX + sumW - 5, sy, { align: 'right' });
    sy += 5.6;
  });

  const pillY = y + sumH - 13.8;
  doc.setFillColor(...COLOR_DARK);
  doc.roundedRect(sumX + 4, pillY, sumW - 8, 9.8, 3.2, 3.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('TOTAL LÍQUIDO', sumX + 8, pillY + 6.3);
  doc.setFontSize(10.5);
  doc.setTextColor(...COLOR_GREEN);
  doc.text(formatBRL(venda.liquido), sumX + sumW - 8, pillY + 6.5, { align: 'right' });

  drawFooter(doc);

  const safeNum = (venda.numero || venda.id || 'pedido').replace(/[^a-zA-Z0-9_-]/g, '');
  doc.save(`pedido-venda-${safeNum}.pdf`);
}

/* ==========================================================================
   2. PDF DE PEDIDO DE COMPRA
   ========================================================================== */

export async function exportCompraPDF(compra) {
  if (!compra) return;
  const doc = new jsPDF();
  const logo = await loadLogoPng();
  const forn = findFornecedor(compra);

  const statusLabels = {
    recebido: 'Recebido',
    pendente: 'Aguardando entrega',
    cancelado: 'Cancelado',
  };
  const payLabel =
    !compra.statusPagamento || compra.statusPagamento === 'pago' ? 'Pago' : 'A pagar (Pendente)';

  const numCompra = compra.numero || `#C-${(compra.id || '').slice(-4).toUpperCase()}`;

  let y = drawHeader(doc, logo, {
    docTipo: 'PEDIDO DE COMPRA',
    docNumero: numCompra,
    subtitulo: `Categoria: ${compra.categoria || 'Insumos'}  •  Status: ${statusLabels[compra.status] || 'Aguardando'}`,
  });

  // Card Esquerdo: Dados do Fornecedor
  const endForn = formatEnderecoCompleto(forn);
  const inscForn = formatInscricoes(forn);
  const nomeForn = forn?.nome || compra.fornecedorNome || 'Fornecedor';
  const fornItems = [
    { label: '', value: forn?.codigo ? `${nomeForn} (${forn.codigo})` : nomeForn, bold: true },
    forn?.apelido ? { label: 'Nome Fantasia', value: forn.apelido } : null,
    forn?.documento ? { label: 'CPF / CNPJ', value: formatDocBR(forn.documento) } : null,
    inscForn ? { label: '', value: inscForn } : null,
    forn?.representante ? { label: 'Representante', value: forn.representante } : null,
    forn?.contato ? { label: 'WhatsApp / Contato', value: formatPhoneBR(forn.contato) } : null,
    forn?.email ? { label: 'E-mail', value: forn.email } : null,
    endForn ? { label: 'Endereço', value: endForn } : null,
  ].filter(Boolean);

  // Card Direito: Pagamento & Datas
  const pagItems = [
    { label: 'Forma de pagamento', value: forn?.pagamento || compra.pagamento || 'PIX', bold: true },
    { label: 'Situação financeira', value: payLabel },
    { label: 'Data da compra', value: formatDateBR(compra.data) },
    compra.dataPrevisaoEntrega ? { label: 'Previsão de entrega', value: formatDateBR(compra.dataPrevisaoEntrega) } : null,
    compra.dataEntrega ? { label: 'Recebido em', value: formatDateBR(compra.dataEntrega) } : null,
    compra.dataPrevisaoPagamento ? { label: 'Previsão de pagamento', value: formatDateBR(compra.dataPrevisaoPagamento) } : null,
    compra.dataPagamento ? { label: 'Data do pagamento', value: formatDateBR(compra.dataPagamento) } : null,
  ].filter(Boolean);

  const mForn = measureCardLines(doc, fornItems, 79);
  const mPag = measureCardLines(doc, pagItems, 79);
  const cardH = Math.max(28, Math.max(countLines(mForn), countLines(mPag)) * 4.3 + 15);

  drawInfoCard(doc, 14, y, 89, cardH, 'Dados do Fornecedor', mForn);
  drawInfoCard(doc, 107, y, 89, cardH, 'Pagamento & Datas', mPag);
  y += cardH + 6;

  autoTable(doc, {
    startY: y,
    head: [['Categoria', 'Descrição dos Itens / Insumos', 'Valor Bruto', 'Desconto', 'Total']],
    body: [
      [
        compra.categoria || 'Compras',
        compra.descricao || '—',
        formatBRL(compra.bruto ?? compra.total),
        Number(compra.desconto) > 0 ? `- ${formatBRL(compra.desconto)}` : '—',
        formatBRL(compra.total),
      ],
    ],
    theme: 'striped',
    margin: { left: 14, right: 14 },
    styles: {
      font: 'helvetica',
      fontSize: 8.8,
      cellPadding: 4,
      textColor: COLOR_TEXT,
      lineColor: COLOR_BORDER,
      lineWidth: .2,
    },
    headStyles: {
      fillColor: COLOR_DARK,
      textColor: COLOR_GREEN,
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    alternateRowStyles: { fillColor: COLOR_BG_SOFT },
    columnStyles: {
      0: { cellWidth: 36 },
      2: { cellWidth: 28, halign: 'right' },
      3: { cellWidth: 26, halign: 'right' },
      4: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = doc.lastAutoTable.finalY + 8;
  y = drawParcelasTable(doc, compra.parcelas, y);

  const obsItems = [
    forn?.chavePix ? { label: 'Chave PIX', value: forn.chavePix, bold: true } : null,
    forn?.obs ? { label: 'Obs. fornecedor', value: forn.obs } : null,
    { label: 'Status financeiro', value: payLabel },
  ].filter(Boolean);
  const mObs = measureCardLines(doc, obsItems, 82);
  const boxH = Math.max(36, countLines(mObs) * 4.3 + 15);

  if (y + boxH + 6 > 276) {
    doc.addPage();
    y = 20;
  }

  drawInfoCard(doc, 14, y, 92, boxH, 'Observações & Pagamento', mObs);

  const sumX = 112;
  const sumW = 84;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineWidth(.35);
  doc.roundedRect(sumX, y, sumW, boxH, 4, 4, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text('Valor bruto', sumX + 5, y + 8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...COLOR_TEXT);
  doc.text(formatBRL(compra.bruto ?? compra.total), sumX + sumW - 5, y + 8, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...COLOR_MUTED);
  doc.text('Desconto', sumX + 5, y + 14.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...COLOR_GREEN_INK);
  doc.text(Number(compra.desconto) > 0 ? `- ${formatBRL(compra.desconto)}` : 'R$ 0,00', sumX + sumW - 5, y + 14.5, {
    align: 'right',
  });

  const pillY = y + boxH - 13.8;
  doc.setFillColor(...COLOR_DARK);
  doc.roundedRect(sumX + 4, pillY, sumW - 8, 9.8, 3.2, 3.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('TOTAL DA COMPRA', sumX + 8, pillY + 6.3);
  doc.setFontSize(10.5);
  doc.setTextColor(...COLOR_GREEN);
  doc.text(formatBRL(compra.total), sumX + sumW - 8, pillY + 6.5, { align: 'right' });

  drawFooter(doc);

  const safeNum = numCompra.replace(/[^a-zA-Z0-9_-]/g, '');
  doc.save(`pedido-compra-${safeNum}.pdf`);
}

/* ==========================================================================
   3. PDF DE BALANÇO FINANCEIRO (LAYOUT MODERNO)
   ========================================================================== */

export async function exportBalancoPDF(data, { startDate = '', endDate = '' } = {}) {
  if (!data) return;
  const doc = new jsPDF();
  const logo = await loadLogoPng();

  let periodoLabel = 'Todo o período';
  if (startDate && endDate) periodoLabel = `${formatDateBR(startDate)} até ${formatDateBR(endDate)}`;
  else if (startDate) periodoLabel = `A partir de ${formatDateBR(startDate)}`;
  else if (endDate) periodoLabel = `Até ${formatDateBR(endDate)}`;

  let y = drawHeader(doc, logo, {
    docTipo: 'BALANÇO FINANCEIRO',
    docNumero: '',
    subtitulo: `Período: ${periodoLabel}`,
  });

  const kpis = [
    { label: 'ENTRADAS (LÍQ.)', val: formatBRL(data.totalEntradas), sub: `${data.vendas.length} pedido(s)`, color: COLOR_GREEN_INK },
    { label: 'SAÍDAS TOTAIS', val: formatBRL(data.totalSaidas), sub: 'Compras + Despesas', color: COLOR_RED },
    {
      label: 'BALANÇO FINAL',
      val: formatBRL(data.saldoFinal),
      sub: `Margem: ${data.margem}%`,
      color: data.saldoFinal >= 0 ? COLOR_GREEN_INK : COLOR_RED,
    },
    {
      label: 'MÉDIA SEMANAL',
      val: formatBRL(data.mediaSemanalValor),
      sub: `${data.mediaSemanalQtd.toFixed(1).replace('.', ',')} ped/sem`,
      color: COLOR_DARK,
    },
  ];

  const cardW = 43.25;
  const gap = 3;
  kpis.forEach((k, idx) => {
    const cx = 14 + idx * (cardW + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLOR_BORDER);
    doc.setLineWidth(.35);
    doc.roundedRect(cx, y, cardW, 22, 3.8, 3.8, 'FD');

    doc.setFillColor(...COLOR_GREEN);
    doc.roundedRect(cx + 4, y, 12, 1.3, .6, .6, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(k.label, cx + 4, y + 6.5);

    doc.setFontSize(10.5);
    doc.setTextColor(...k.color);
    doc.text(k.val, cx + 4, y + 13.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(k.sub, cx + 4, y + 19);
  });

  y += 28;

  const resumoBody = [
    ['Entradas (Vendas Líquidas Baixadas)', `${formatBRL(data.totalEntradas)} (${data.vendas.length} pedidos)`],
    ['Saídas (Compras + Despesas Baixadas)', formatBRL(data.totalSaidas)],
    ['Balanço Final / Margem Líquida', `${formatBRL(data.saldoFinal)} (${data.margem}%)`],
    ['Ticket Médio por Pedido', formatBRL(data.ticketMedio)],
  ];
  if (data.totalTaxasCartao > 0) {
    resumoBody.splice(1, 0, ['Taxas de Cartão (descontadas nas vendas)', formatBRL(data.totalTaxasCartao)]);
  }

  autoTable(doc, {
    startY: y,
    head: [['Indicador Financeiro', 'Resultado']],
    body: resumoBody,
    theme: 'striped',
    margin: { left: 14, right: 14 },
    styles: { fontSize: 8.8, cellPadding: 3.2, textColor: COLOR_TEXT, lineColor: COLOR_BORDER },
    headStyles: { fillColor: COLOR_DARK, textColor: COLOR_GREEN, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: COLOR_BG_SOFT },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
  });

  if (data.topCompradores.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 7,
      head: [['Top Compradores', 'Pedidos', 'Total Comprado']],
      body: data.topCompradores.map((c, i) => [`${i + 1}º  ${c.nome}`, String(c.pedidos), formatBRL(c.valor)]),
      theme: 'striped',
      margin: { left: 14, right: 14 },
      styles: { fontSize: 8.6, cellPadding: 3, textColor: COLOR_TEXT },
      headStyles: { fillColor: COLOR_DARK_SOFT, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLOR_BG_SOFT },
      columnStyles: { 1: { halign: 'center' }, 2: { halign: 'right', fontStyle: 'bold' } },
    });
  }

  if (data.topProdutos.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 7,
      head: [['Produtos Mais Vendidos', 'Unidades', 'Faturamento']],
      body: data.topProdutos.map((p, i) => [`${i + 1}º  ${p.nome}`, `${p.qtd} un.`, formatBRL(p.total)]),
      theme: 'striped',
      margin: { left: 14, right: 14 },
      styles: { fontSize: 8.6, cellPadding: 3, textColor: COLOR_TEXT },
      headStyles: { fillColor: COLOR_DARK_SOFT, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLOR_BG_SOFT },
      columnStyles: { 1: { halign: 'center' }, 2: { halign: 'right', fontStyle: 'bold' } },
    });
  }

  if (data.categoriasOrdenadas.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 7,
      head: [['Onde o dinheiro foi gasto (Categoria)', 'Valor', '% das Saídas']],
      body: data.categoriasOrdenadas.map(([cat, val]) => [
        cat,
        formatBRL(val),
        `${data.totalSaidas > 0 ? Math.round((val / data.totalSaidas) * 100) : 0}%`,
      ]),
      theme: 'striped',
      margin: { left: 14, right: 14 },
      styles: { fontSize: 8.6, cellPadding: 3, textColor: COLOR_TEXT },
      headStyles: { fillColor: COLOR_DARK_SOFT, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLOR_BG_SOFT },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' }, 2: { halign: 'right' } },
    });
  }

  drawFooter(doc);

  const fileSuffix = startDate && endDate ? `${startDate}_a_${endDate}` : 'geral';
  doc.save(`balanco-lerp-${fileSuffix}.pdf`);
}