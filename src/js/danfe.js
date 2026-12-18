/* ==========================================================================
   DANFE & XML — GERADOR DE PDF ARREDONDADO LERP (NF-E, NFC-E E NFS-E) + XML
   ========================================================================== */

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { db, formatBRL } from './store.js';

/* ==========================================================================
   PALETA, CONSTANTES & TABELA UF -> CÓDIGO IBGE
   ========================================================================== */

const COLOR_DARK = [30, 41, 36];       // #1e2924 — Grafite esmeralda suave
const COLOR_DARK_SOFT = [46, 59, 53];  // #2e3b35
const COLOR_GREEN = [1, 255, 95];      // #01ff5f
const COLOR_GREEN_INK = [4, 120, 53];  // #047835
const COLOR_TEXT = [31, 41, 36];
const COLOR_MUTED = [95, 107, 101];
const COLOR_BG_SOFT = [246, 249, 247];
const COLOR_BORDER = [214, 224, 219];
const COLOR_WARN_BG = [254, 243, 199];
const COLOR_WARN_INK = [146, 64, 14];
const COLOR_RED = [220, 38, 38];

const UF_IBGE = {
  RO: '11', AC: '12', AM: '13', RR: '14', PA: '15', AP: '16', TO: '17',
  MA: '21', PI: '22', CE: '23', RN: '24', PB: '25', PE: '26', AL: '27',
  SE: '28', BA: '29', MG: '31', ES: '32', RJ: '33', SP: '35', PR: '41',
  SC: '42', RS: '43', MS: '50', MT: '51', GO: '52', DF: '53',
};

const FOOTER_TEXT =
  'LERP - Gestão Simples e Inteligente - desenvolvido por Caio Leal | Contato: (11) 96637-2547';

let cachedLogo = null;

/* ==========================================================================
   HELPERS DE FORMATAÇÃO, CHAVE DE 44 DÍGITOS (MÓDULO 11) E CONSULTA SEFAZ
   ========================================================================== */

function digits(v) {
  return String(v || '').replace(/\D/g, '');
}

function pad(v, len) {
  return String(v || '').replace(/\D/g, '').padStart(len, '0').slice(-len);
}

function formatDateBR(iso) {
  if (!iso) return '—';
  return String(iso).slice(0, 10).split('-').reverse().join('/');
}

function formatDocBR(val) {
  const d = digits(val);
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  return String(val || '').trim();
}

function formatCepBR(val) {
  const d = digits(val);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : String(val || '').trim();
}

function formatPhoneBR(val) {
  const d = digits(val);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(val || '').trim();
}

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function calcDVMod11(chave43) {
  let soma = 0;
  let peso = 2;
  for (let i = chave43.length - 1; i >= 0; i--) {
    soma += Number(chave43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto === 0 || resto === 1 ? '0' : String(11 - resto);
}

export function gerarChaveAcesso44({
  uf = 'SP',
  dataEmissao = new Date().toISOString().slice(0, 10),
  cnpj = '',
  modelo = 'nfe',
  serie = 1,
  numero = 1,
  tpEmis = '1',
} = {}) {
  const cUF = UF_IBGE[(uf || 'SP').toUpperCase()] || '35';
  const [ano, mes] = String(dataEmissao || '').split('-');
  const aamm = `${(ano || '2026').slice(-2)}${(mes || '01').padStart(2, '0')}`;
  const doc14 = pad(cnpj || '00000000000000', 14);
  const mod = modelo === 'nfce' ? '65' : '55';
  const ser = pad(serie || 1, 3);
  const nNF = pad(numero || 1, 9);
  const cNF = pad(Math.floor(10000000 + Math.random() * 89999999), 8);
  const base43 = `${cUF}${aamm}${doc14}${mod}${ser}${nNF}${tpEmis}${cNF}`;
  return `${base43}${calcDVMod11(base43)}`;
}

export function formatChave44(chave = '') {
  const clean = digits(chave);
  if (!clean) return '—';
  return clean.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function getSefazConsultaUrl(nota) {
  const chave = digits(nota?.chaveAcesso);
  if (nota?.modelo === 'nfse') {
    return 'https://www.nfse.gov.br/consultapublica';
  }
  if (!chave) return 'https://www.nfe.fazenda.gov.br/portal/principal.aspx';
  return `https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&nfe=${chave}`;
}

/* ==========================================================================
   GERADOR DE XML (NF-E / NFC-E 4.00 E DPS NFS-E PADRÃO NACIONAL)
   ========================================================================== */

export function buildNotaXML(nota) {
  const emp = nota.emitente || db.empresa || {};
  const dest = nota.destinatario || {};
  const itens = Array.isArray(nota.itens) ? nota.itens : [];
  const dhEmi = `${(nota.dataEmissao || new Date().toISOString().slice(0, 10))}T12:00:00-03:00`;
  const tpAmb = nota.ambiente === 'producao' ? '1' : '2';

  if (nota.modelo === 'nfse') {
    const servTotal = Number(nota.valorTotal) || 0;
    const aliqIss = Number(itens[0]?.aliquotaIss ?? emp.nfseAliquotaIss ?? 0);
    const valIss = Number(((servTotal * aliqIss) / 100).toFixed(2));
    const descServ = itens.map((it) => `${it.qtd}x ${it.nome}`).join('; ') || 'Prestação de serviços';

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<DPS versao="1.00" xmlns="http://www.sped.fazenda.gov.br/nfse">',
      `  <infDPS Id="DPS${pad(emp.codigoIbge || '3513009', 7)}${pad(emp.documento, 14)}${pad(nota.serie || 1, 5)}${pad(nota.numero || 1, 15)}">`,
      `    <tpAmb>${tpAmb}</tpAmb>`,
      `    <dhEmi>${dhEmi}</dhEmi>`,
      `    <serie>${escXml(nota.serie || '1')}</serie>`,
      `    <nDPS>${escXml(nota.numero || 1)}</nDPS>`,
      `    <dCompet>${escXml((nota.dataEmissao || '').slice(0, 10))}</dCompet>`,
      '    <prest>',
      `      <CNPJ>${pad(emp.documento, 14)}</CNPJ>`,
      emp.im ? `      <IM>${escXml(emp.im)}</IM>` : '',
      `      <xNome>${escXml(emp.razaoSocial || emp.nome || '')}</xNome>`,
      '    </prest>',
      '    <toma>',
      digits(dest.documento).length > 11
        ? `      <CNPJ>${pad(dest.documento, 14)}</CNPJ>`
        : `      <CPF>${pad(dest.documento, 11)}</CPF>`,
      `      <xNome>${escXml(dest.nome || 'Consumidor')}</xNome>`,
      dest.email ? `      <email>${escXml(dest.email)}</email>` : '',
      '    </toma>',
      '    <serv>',
      `      <cTribNac>${escXml((itens[0]?.codigoServico || emp.nfseCodigoTribPadrao || '01.03').split(' ')[0])}</cTribNac>`,
      `      <xDescServ>${escXml(descServ)}</xDescServ>`,
      '    </serv>',
      '    <valores>',
      `      <vServ>${servTotal.toFixed(2)}</vServ>`,
      `      <pAliq>${aliqIss.toFixed(2)}</pAliq>`,
      `      <vISSQN>${valIss.toFixed(2)}</vISSQN>`,
      '    </valores>',
      '  </infDPS>',
      '</DPS>',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const chave = digits(nota.chaveAcesso) || gerarChaveAcesso44(nota);
  const mod = nota.modelo === 'nfce' ? '65' : '55';
  const tpNF = nota.tipoOperacao === 'entrada' ? '0' : '1';
  const cUF = UF_IBGE[(emp.uf || 'SP').toUpperCase()] || '35';
  const crtCode = digits(emp.crt).slice(0, 1) || '1';
  const empDoc = digits(emp.documento);
  const destDoc = digits(dest.documento);

  const detXml = itens
    .map((it, idx) => {
      const qtd = Number(it.qtd) || 1;
      const vUn = Number(it.precoUnit) || 0;
      const vProd = Number((qtd * vUn).toFixed(2));
      const csosn = digits(it.csosn).slice(0, 3) || '102';
      const orig = digits(it.origem).slice(0, 1) || '0';
      const ncm = pad(it.ncm || '00000000', 8);
      const cfop = pad(it.cfop || emp.cfopPadrao || '5102', 4);

      return [
        `      <det nItem="${idx + 1}">`,
        '        <prod>',
        `          <cProd>${escXml(it.sku || `ITEM${idx + 1}`)}</cProd>`,
        `          <cEAN>${escXml(it.ean || 'SEM GTIN')}</cEAN>`,
        `          <xProd>${escXml(it.nome || 'Produto')}</xProd>`,
        `          <NCM>${ncm}</NCM>`,
        `          <CFOP>${cfop}</CFOP>`,
        `          <uCom>${escXml(it.unidade || 'UN')}</uCom>`,
        `          <qCom>${qtd.toFixed(4)}</qCom>`,
        `          <vUnCom>${vUn.toFixed(4)}</vUnCom>`,
        `          <vProd>${vProd.toFixed(2)}</vProd>`,
        `          <cEANTrib>${escXml(it.ean || 'SEM GTIN')}</cEANTrib>`,
        `          <uTrib>${escXml(it.unidade || 'UN')}</uTrib>`,
        `          <qTrib>${qtd.toFixed(4)}</qTrib>`,
        `          <vUnTrib>${vUn.toFixed(4)}</vUnTrib>`,
        '          <indTot>1</indTot>',
        '        </prod>',
        '        <imposto>',
        '          <ICMS>',
        `            <ICMSSN102><orig>${orig}</orig><CSOSN>${csosn}</CSOSN></ICMSSN102>`,
        '          </ICMS>',
        '        </imposto>',
        '      </det>',
      ].join('\n');
    })
    .join('\n');

  const vProdTot = Number(nota.valorProdutos ?? nota.valorTotal ?? 0).toFixed(2);
  const vDescTot = Number(nota.valorDesconto || 0).toFixed(2);
  const vFreteTot = Number(nota.valorFrete || 0).toFixed(2);
  const vNFTot = Number(nota.valorTotal || 0).toFixed(2);

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<NFe xmlns="http://www.portalfiscal.inf.br/nfe">',
    `  <infNFe versao="4.00" Id="NFe${chave}">`,
    '    <ide>',
    `      <cUF>${cUF}</cUF>`,
    `      <natOp>${escXml(nota.natureza || emp.nfeNatureza || 'Venda de mercadoria')}</natOp>`,
    `      <mod>${mod}</mod>`,
    `      <serie>${Number(nota.serie) || 1}</serie>`,
    `      <nNF>${Number(nota.numero) || 1}</nNF>`,
    `      <dhEmi>${dhEmi}</dhEmi>`,
    `      <tpNF>${tpNF}</tpNF>`,
    `      <cMunFG>${pad(emp.codigoIbge || '3513009', 7)}</cMunFG>`,
    `      <tpAmb>${tpAmb}</tpAmb>`,
    '      <finNFe>1</finNFe>',
    '      <indFinal>1</indFinal>',
    '    </ide>',
    '    <emit>',
    empDoc.length === 11 ? `      <CPF>${empDoc}</CPF>` : `      <CNPJ>${pad(empDoc, 14)}</CNPJ>`,
    `      <xNome>${escXml(emp.razaoSocial || emp.nome || '')}</xNome>`,
    emp.nome ? `      <xFant>${escXml(emp.nome)}</xFant>` : '',
    '      <enderEmit>',
    `        <xLgr>${escXml(emp.logradouro || emp.endereco || '')}</xLgr>`,
    `        <nro>${escXml(emp.numero || 'S/N')}</nro>`,
    `        <xBairro>${escXml(emp.bairro || '')}</xBairro>`,
    `        <cMun>${pad(emp.codigoIbge || '3513009', 7)}</cMun>`,
    `        <xMun>${escXml(emp.cidade || '')}</xMun>`,
    `        <UF>${escXml((emp.uf || 'SP').toUpperCase())}</UF>`,
    `        <CEP>${pad(emp.cep, 8)}</CEP>`,
    '      </enderEmit>',
    emp.ie ? `      <IE>${escXml(digits(emp.ie))}</IE>` : '',
    `      <CRT>${crtCode}</CRT>`,
    '    </emit>',
    '    <dest>',
    destDoc.length > 11
      ? `      <CNPJ>${pad(destDoc, 14)}</CNPJ>`
      : destDoc.length === 11
        ? `      <CPF>${destDoc}</CPF>`
        : '',
    `      <xNome>${escXml(tpAmb === '2' ? 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL' : (dest.nome || 'Consumidor Final'))}</xNome>`,
    '      <enderDest>',
    `        <xLgr>${escXml(dest.logradouro || '')}</xLgr>`,
    `        <nro>${escXml(dest.numero || 'S/N')}</nro>`,
    `        <xBairro>${escXml(dest.bairro || '')}</xBairro>`,
    `        <cMun>${pad(dest.codigoIbge || emp.codigoIbge || '3513009', 7)}</cMun>`,
    `        <xMun>${escXml(dest.cidade || '')}</xMun>`,
    `        <UF>${escXml((dest.uf || emp.uf || 'SP').toUpperCase())}</UF>`,
    `        <CEP>${pad(dest.cep, 8)}</CEP>`,
    '      </enderDest>',
    '    </dest>',
    detXml,
    '    <total>',
    '      <ICMSTot>',
    `        <vProd>${vProdTot}</vProd>`,
    `        <vFrete>${vFreteTot}</vFrete>`,
    `        <vDesc>${vDescTot}</vDesc>`,
    `        <vNF>${vNFTot}</vNF>`,
    '      </ICMSTot>',
    '    </total>',
    '    <infAdic>',
    `      <infCpl>${escXml(nota.obs || emp.nfeObsPadrao || '')}</infCpl>`,
    '    </infAdic>',
    '  </infNFe>',
    '</NFe>',
  ]
    .filter(Boolean)
    .join('\n');
}

export function downloadNotaXML(nota) {
  if (!nota) return;
  const xml = nota.xml || buildNotaXML(nota);
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const chave = digits(nota.chaveAcesso) || `${nota.modelo || 'nf'}-${nota.numero || '0'}`;
  a.href = url;
  a.download = `${nota.modelo === 'nfse' ? 'NFSe' : 'NFe'}-${chave}.xml`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ==========================================================================
   LOGO & CÓDIGO DE BARRAS VETORIAL (INTERLEAVED 2 OF 5 PARA 44 DÍGITOS)
   Obs: Na Fase 2 (Produção SEFAZ), trocar para CODE128C com jsbarcode.
   ========================================================================== */

const ITF_PATTERNS = [
  '00110', '10001', '01001', '11000', '00101',
  '10100', '01100', '00011', '10010', '01010',
];

function drawBarcode44(doc, code44, x, y, w, h) {
  const clean = pad(code44, 44);
  const bars = [];

  // Start pattern: narrow bar, narrow space, narrow bar, narrow space
  bars.push(1, 1, 1, 1);

  for (let i = 0; i < clean.length; i += 2) {
    const p1 = ITF_PATTERNS[Number(clean[i])];
    const p2 = ITF_PATTERNS[Number(clean[i + 1])];
    for (let j = 0; j < 5; j++) {
      bars.push(p1[j] === '1' ? 2.5 : 1);
      bars.push(p2[j] === '1' ? 2.5 : 1);
    }
  }

  // Stop pattern: wide bar, narrow space, narrow bar
  bars.push(2.5, 1, 1);

  const totalUnits = bars.reduce((a, b) => a + b, 0);
  const unitW = w / totalUnits;
  let cx = x;

  doc.setFillColor(255, 255, 255);
  doc.rect(x - 1, y - .5, w + 2, h + 1, 'F');

  doc.setFillColor(0, 0, 0);
  bars.forEach((u, idx) => {
    const bw = u * unitW;
    if (idx % 2 === 0) doc.rect(cx, y, bw, h, 'F');
    cx += bw;
  });
}

function drawQrPlaceholder(doc, seedStr, x, y, size) {
  const n = 21;
  const cell = size / n;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(x - 1.5, y - 1.5, size + 3, size + 3, 2.2, 2.2, 'F');
  doc.setFillColor(0, 0, 0);

  const drawFinder = (fx, fy) => {
    doc.rect(x + fx * cell, y + fy * cell, 7 * cell, 7 * cell, 'F');
    doc.setFillColor(255, 255, 255);
    doc.rect(x + (fx + 1) * cell, y + (fy + 1) * cell, 5 * cell, 5 * cell, 'F');
    doc.setFillColor(0, 0, 0);
    doc.rect(x + (fx + 2) * cell, y + (fy + 2) * cell, 3 * cell, 3 * cell, 'F');
  };

  drawFinder(0, 0);
  drawFinder(n - 7, 0);
  drawFinder(0, n - 7);

  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const inFinder =
        (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);
      if (inFinder) continue;
      hash ^= (r * 31 + c * 17);
      hash = Math.imul(hash, 16777619);
      if ((hash >>> 0) % 2 === 0) {
        doc.rect(x + c * cell, y + r * cell, cell, cell, 'F');
      }
    }
  }
}

function loadLogoPng(url = '/img/lerplogo1.svg') {
  if (cachedLogo) return Promise.resolve(cachedLogo);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const ratio = (img.naturalWidth || 400) / (img.naturalHeight || 160);
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = Math.round(640 / ratio);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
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

function drawRoundedBox(doc, x, y, w, h, title = '', accentTop = false) {
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineWidth(.35);
  doc.roundedRect(x, y, w, h, 3.6, 3.6, 'FD');

  if (accentTop) {
    doc.setFillColor(...COLOR_GREEN);
    doc.roundedRect(x + 4, y, 14, 1.3, .6, .6, 'F');
  }

  if (title) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(title.toUpperCase(), x + 4.2, y + 5.6);
  }
}

function drawStatusBanner(doc, nota, x, y, w) {
  if (nota.status === 'autorizada' && nota.ambiente === 'producao') return y;

  let text = 'PRÉ-VISUALIZAÇÃO / RASCUNHO — SEM VALOR FISCAL';
  let bg = COLOR_WARN_BG;
  let ink = COLOR_WARN_INK;

  if (nota.status === 'cancelada') {
    text = 'DOCUMENTO FISCAL CANCELADO';
    bg = [254, 226, 226];
    ink = COLOR_RED;
  } else if (nota.ambiente === 'homologacao' && nota.status === 'homologacao') {
    text = 'EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO — SEM VALOR FISCAL';
  }

  doc.setFillColor(...bg);
  doc.roundedRect(x, y, w, 6.8, 3.4, 3.4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(...ink);
  doc.text(text, x + w / 2, y + 4.6, { align: 'center' });
  return y + 9;
}

function drawFooterA4(doc) {
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...COLOR_BORDER);
    doc.setLineWidth(.35);
    doc.line(12, 283, 198, 283);

    doc.setFillColor(...COLOR_GREEN);
    doc.roundedRect(12, 282.4, 14, 1.2, .6, .6, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(FOOTER_TEXT, 105, 288.8, { align: 'center' });
    doc.text(`Página ${i}/${totalPages}`, 198, 288.8, { align: 'right' });
  }
}

/* ==========================================================================
   EXPORTAÇÃO PRINCIPAL — DANFE (NF-E), DANFCE (CUPOM 80MM) OU DANFSE (NFS-E)
   ========================================================================== */

export async function exportDanfePDF(nota) {
  if (!nota) return;
  if (nota.modelo === 'nfce') return exportDanfceCupom(nota);
  if (nota.modelo === 'nfse') return exportDanfseA4(nota);
  return exportDanfeNfeA4(nota);
}

/* ==========================================================================
   1. DANFE NF-E (MODELO 55) — A4 COM BORDAS ARREDONDADAS LERP
   ========================================================================== */

async function exportDanfeNfeA4(nota) {
  const doc = new jsPDF();
  const logo = await loadLogoPng();
  const emp = nota.emitente || db.empresa || {};
  const dest = nota.destinatario || {};
  const itens = Array.isArray(nota.itens) ? nota.itens : [];
  const chave = digits(nota.chaveAcesso) || gerarChaveAcesso44(nota);
  const numFmt = pad(nota.numero || 1, 9).replace(/(\d{3})(\d{3})(\d{3})/, '$1.$2.$3');

  // Filete superior verde
  doc.setFillColor(...COLOR_GREEN);
  doc.rect(0, 0, 210, 3.2, 'F');

  let y = 7;
  y = drawStatusBanner(doc, nota, 12, y, 186);

  // Canhoto destacável arredondado
  drawRoundedBox(doc, 12, y, 144, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...COLOR_MUTED);
  const txtCanhoto = `RECEBEMOS DE ${(emp.razaoSocial || emp.nome || 'EMITENTE').toUpperCase()} OS PRODUTOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO.`;
  doc.text(doc.splitTextToSize(txtCanhoto, 136), 15.5, y + 4.4);
  doc.setDrawColor(...COLOR_BORDER);
  doc.line(15.5, y + 10.5, 58, y + 10.5);
  doc.line(64, y + 10.5, 152, y + 10.5);
  doc.setFontSize(6.2);
  doc.text('DATA DE RECEBIMENTO', 15.5, y + 13.4);
  doc.text('IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR', 64, y + 13.4);

  drawRoundedBox(doc, 158, y, 40, 15);
  doc.setFillColor(...COLOR_DARK);
  doc.roundedRect(161, y + 2.2, 34, 5.2, 2.6, 2.6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLOR_GREEN);
  doc.text('NF-e', 178, y + 5.8, { align: 'center' });
  doc.setTextColor(...COLOR_DARK);
  doc.setFontSize(7.8);
  doc.text(`Nº ${numFmt}`, 178, y + 10.6, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...COLOR_MUTED);
  doc.text(`SÉRIE ${pad(nota.serie || 1, 3)}`, 178, y + 13.8, { align: 'center' });

  y += 17.5;

  // Linha pontilhada de corte
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineDashPattern([1.5, 1.5], 0);
  doc.line(12, y, 198, y);
  doc.setLineDashPattern([], 0);
  y += 3;

  // Bloco principal: Emitente (esq) | DANFE centro | Código de Barras + Chave (dir)
  const topH = 34;
  drawRoundedBox(doc, 12, y, 74, topH, '', true);
  if (logo?.dataUrl) {
    const lh = 7.2;
    doc.addImage(logo.dataUrl, 'PNG', 16, y + 4, Math.min(26, lh * logo.ratio), lh);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...COLOR_DARK);
  doc.text(emp.nome || 'Empresa Emitente', 16, y + 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...COLOR_MUTED);
  const emitLines = [
    emp.razaoSocial && emp.razaoSocial !== emp.nome ? emp.razaoSocial : '',
    [emp.logradouro || emp.endereco, emp.numero ? `nº ${emp.numero}` : ''].filter(Boolean).join(', '),
    [emp.bairro, emp.cidade && emp.uf ? `${emp.cidade}/${emp.uf}` : emp.cidade, formatCepBR(emp.cep)].filter(Boolean).join(' • '),
    [emp.documento ? `CNPJ/CPF: ${formatDocBR(emp.documento)}` : '', emp.ie ? `IE: ${emp.ie}` : ''].filter(Boolean).join(' | '),
    emp.telefone ? `Tel: ${formatPhoneBR(emp.telefone)}` : '',
  ].filter(Boolean);
  let ey = y + 20;
  emitLines.slice(0, 4).forEach((ln) => {
    doc.text(ln.slice(0, 46), 16, ey);
    ey += 3.3;
  });

  // Centro: DANFE
  drawRoundedBox(doc, 88, y, 32, topH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...COLOR_DARK);
  doc.text('DANFE', 104, y + 7.2, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(...COLOR_MUTED);
  doc.text('Documento Auxiliar da', 104, y + 10.6, { align: 'center' });
  doc.text('Nota Fiscal Eletrônica', 104, y + 13.4, { align: 'center' });

  const isEntrada = nota.tipoOperacao === 'entrada';
  doc.setFillColor(...COLOR_BG_SOFT);
  doc.roundedRect(92, y + 15.5, 24, 6.2, 2.2, 2.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...COLOR_DARK);
  doc.text(isEntrada ? '0 - ENTRADA' : '1 - SAÍDA', 104, y + 19.6, { align: 'center' });

  doc.setFontSize(7.4);
  doc.text(`Nº ${numFmt}`, 104, y + 26.2, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...COLOR_MUTED);
  doc.text(`SÉRIE ${pad(nota.serie || 1, 3)} • FOLHA 1/1`, 104, y + 30.2, { align: 'center' });

  // Direita: Código de Barras + Chave 44 dígitos
  drawRoundedBox(doc, 122, y, 76, topH);
  drawBarcode44(doc, chave, 126, y + 3.2, 68, 12.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text('CHAVE DE ACESSO', 126, y + 19.6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.setTextColor(...COLOR_DARK);
  doc.text(formatChave44(chave), 126, y + 23.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.setTextColor(...COLOR_MUTED);
  doc.text('Consulte a autenticidade em nfe.fazenda.gov.br', 126, y + 27.6);
  doc.text(
    nota.protocolo ? `Protocolo: ${nota.protocolo}` : 'Protocolo: Aguardando transmissão SEFAZ',
    126,
    y + 31.2
  );

  y += topH + 3.5;

  // Natureza da Operação + Protocolo/Datas
  drawRoundedBox(doc, 12, y, 186, 12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text('NATUREZA DA OPERAÇÃO', 16, y + 4.4);
  doc.text('DATA EMISSÃO', 124, y + 4.4);
  doc.text('SAÍDA / ENTRADA', 158, y + 4.4);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLOR_DARK);
  doc.text(nota.natureza || emp.nfeNatureza || 'Venda de mercadoria', 16, y + 9.4);
  doc.text(formatDateBR(nota.dataEmissao), 124, y + 9.4);
  doc.text(formatDateBR(nota.dataSaida || nota.dataEmissao), 158, y + 9.4);

  y += 15;

  // Destinatário / Remetente
  drawRoundedBox(doc, 12, y, 186, 24, 'Destinatário / Remetente', true);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...COLOR_DARK);
  doc.text(dest.nome || 'Consumidor Final', 16.2, y + 11.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...COLOR_TEXT);
  const destLinha1 = [
    dest.documento ? `CPF/CNPJ: ${formatDocBR(dest.documento)}` : 'CPF/CNPJ: Não informado',
    dest.ie ? `IE: ${dest.ie}` : '',
    dest.telefone ? `Tel: ${formatPhoneBR(dest.telefone)}` : '',
  ].filter(Boolean).join('   •   ');
  const destEnd = [
    dest.logradouro,
    dest.numero ? `nº ${dest.numero}` : '',
    dest.bairro,
    dest.cidade && dest.uf ? `${dest.cidade}/${dest.uf}` : dest.cidade,
    dest.cep ? `CEP ${formatCepBR(dest.cep)}` : '',
  ].filter(Boolean).join(', ');
  doc.text(destLinha1, 16.2, y + 16.2);
  doc.setTextColor(...COLOR_MUTED);
  doc.text(destEnd || 'Endereço não informado', 16.2, y + 20.8);

  y += 27;

  // Cálculo do Imposto / Totais (4 blocos compactos)
  const vProd = Number(nota.valorProdutos ?? nota.valorTotal ?? 0);
  const vDesc = Number(nota.valorDesconto || 0);
  const vFrete = Number(nota.valorFrete || 0);
  const vTotal = Number(nota.valorTotal || 0);

  const totais = [
    { label: 'VALOR DOS PRODUTOS', val: formatBRL(vProd), dark: false },
    { label: 'DESCONTO', val: formatBRL(vDesc), dark: false },
    { label: 'FRETE / OUTROS', val: formatBRL(vFrete), dark: false },
    { label: 'VALOR TOTAL DA NOTA', val: formatBRL(vTotal), dark: true },
  ];
  const tw = 44.25;
  totais.forEach((t, i) => {
    const tx = 12 + i * (tw + 3);
    if (t.dark) {
      doc.setFillColor(...COLOR_DARK);
      doc.roundedRect(tx, y, tw, 15, 3.6, 3.6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.4);
      doc.setTextColor(255, 255, 255);
      doc.text(t.label, tx + 4, y + 5.2);
      doc.setFontSize(10.5);
      doc.setTextColor(...COLOR_GREEN);
      doc.text(t.val, tx + 4, y + 11.8);
    } else {
      drawRoundedBox(doc, tx, y, tw, 15);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.4);
      doc.setTextColor(...COLOR_MUTED);
      doc.text(t.label, tx + 4, y + 5.2);
      doc.setFontSize(9.5);
      doc.setTextColor(...COLOR_DARK);
      doc.text(t.val, tx + 4, y + 11.6);
    }
  });

  y += 18.5;

  // Tabela de Produtos / Serviços
  autoTable(doc, {
    startY: y,
    head: [['Cód/SKU', 'Descrição do Produto', 'NCM', 'CSOSN', 'CFOP', 'UN', 'Qtd', 'V. Unit', 'V. Total']],
    body: itens.map((it, idx) => {
      const qtd = Number(it.qtd) || 1;
      const unit = Number(it.precoUnit) || 0;
      return [
        it.sku || String(idx + 1).padStart(3, '0'),
        it.nome || 'Produto',
        it.ncm || '—',
        digits(it.csosn).slice(0, 3) || '102',
        it.cfop || emp.cfopPadrao || '5102',
        it.unidade || 'UN',
        String(qtd),
        formatBRL(unit),
        formatBRL(qtd * unit),
      ];
    }),
    theme: 'striped',
    margin: { left: 12, right: 12 },
    styles: {
      font: 'helvetica',
      fontSize: 7.4,
      cellPadding: 2.5,
      textColor: COLOR_TEXT,
      lineColor: COLOR_BORDER,
      lineWidth: .2,
    },
    headStyles: {
      fillColor: COLOR_DARK,
      textColor: COLOR_GREEN,
      fontStyle: 'bold',
      fontSize: 7.2,
    },
    alternateRowStyles: { fillColor: COLOR_BG_SOFT },
    columnStyles: {
      0: { cellWidth: 18 },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 13, halign: 'center' },
      4: { cellWidth: 13, halign: 'center' },
      5: { cellWidth: 10, halign: 'center' },
      6: { cellWidth: 11, halign: 'center' },
      7: { cellWidth: 21, halign: 'right' },
      8: { cellWidth: 23, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = doc.lastAutoTable.finalY + 5;

  // Fatura / Parcelas (quando houver)
  if (Array.isArray(nota.parcelas) && nota.parcelas.length > 0) {
    if (y + 22 > 274) {
      doc.addPage();
      y = 14;
    }
    autoTable(doc, {
      startY: y,
      head: [['Fatura / Parcela', 'Vencimento', 'Forma de Pagamento', 'Valor']],
      body: nota.parcelas.map((p, i) => [
        `${p.numero || i + 1}/${nota.parcelas.length}`,
        formatDateBR(p.vencimento),
        p.pagamento || 'PIX',
        formatBRL(p.valor),
      ]),
      theme: 'striped',
      margin: { left: 12, right: 12 },
      styles: { fontSize: 7.5, cellPadding: 2.2, textColor: COLOR_TEXT, lineColor: COLOR_BORDER },
      headStyles: { fillColor: COLOR_DARK_SOFT, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.3 },
      alternateRowStyles: { fillColor: COLOR_BG_SOFT },
      columnStyles: { 0: { halign: 'center', cellWidth: 28 }, 1: { halign: 'center', cellWidth: 32 }, 3: { halign: 'right', fontStyle: 'bold', cellWidth: 32 } },
    });
    y = doc.lastAutoTable.finalY + 5;
  }

  // Dados Adicionais
  if (y + 24 > 278) {
    doc.addPage();
    y = 14;
  }
  const obsTexto = nota.obs || emp.nfeObsPadrao || 'Documento auxiliar gerado pelo LERP.';
  const obsLines = doc.splitTextToSize(obsTexto, 176);
  const obsH = Math.max(18, obsLines.length * 3.8 + 11);
  drawRoundedBox(doc, 12, y, 186, obsH, 'Informações Complementares / Dados Adicionais');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...COLOR_TEXT);
  doc.text(obsLines, 16.2, y + 10.6);

  drawFooterA4(doc);
  doc.save(`DANFE-NFe-${pad(nota.numero || 1, 6)}.pdf`);
}

/* ==========================================================================
   2. DANFCE NFC-E (MODELO 65) — CUPOM MODERNO ARREDONDADO (80MM)
   ========================================================================== */

async function exportDanfceCupom(nota) {
  const itens = Array.isArray(nota.itens) ? nota.itens : [];
  const estHeight = Math.max(155, 118 + itens.length * 8 + (nota.parcelas?.length || 1) * 5);
  const doc = new jsPDF({ unit: 'mm', format: [80, estHeight] });
  const emp = nota.emitente || db.empresa || {};
  const dest = nota.destinatario || {};
  const chave = digits(nota.chaveAcesso) || gerarChaveAcesso44(nota);

  doc.setFillColor(...COLOR_GREEN);
  doc.rect(0, 0, 80, 2.5, 'F');

  let y = 6;
  // Cabeçalho escuro arredondado do cupom
  doc.setFillColor(...COLOR_DARK);
  doc.roundedRect(4, y, 72, 18, 3.2, 3.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...COLOR_GREEN);
  doc.text((emp.nome || 'LERP').slice(0, 32), 40, y + 6.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(255, 255, 255);
  const cnpjTxt = emp.documento ? `CNPJ: ${formatDocBR(emp.documento)}` : 'CNPJ não informado';
  doc.text(cnpjTxt, 40, y + 11, { align: 'center' });
  const endCurto = [emp.cidade, emp.uf].filter(Boolean).join('/');
  if (endCurto) doc.text(endCurto, 40, y + 14.8, { align: 'center' });

  y += 21;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLOR_DARK);
  doc.text('DANFE NFC-e — Documento Auxiliar', 40, y, { align: 'center' });
  y += 3.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text(
    nota.status === 'autorizada' && nota.ambiente === 'producao'
      ? `NFC-e nº ${pad(nota.numero || 1, 6)} • Série ${pad(nota.serie || 1, 3)}`
      : 'HOMOLOGAÇÃO / PRÉVIA — SEM VALOR FISCAL',
    40,
    y,
    { align: 'center' }
  );

  y += 4;
  // Itens do cupom em caixa arredondada
  const itensH = Math.max(18, itens.length * 7.2 + 9);
  drawRoundedBox(doc, 4, y, 72, itensH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text('ITEM', 7, y + 4.8);
  doc.text('QTD × UNIT', 44, y + 4.8, { align: 'right' });
  doc.text('TOTAL', 73, y + 4.8, { align: 'right' });

  let iy = y + 9.2;
  itens.forEach((it) => {
    const q = Number(it.qtd) || 1;
    const u = Number(it.precoUnit) || 0;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...COLOR_DARK);
    doc.text(String(it.nome || 'Item').slice(0, 22), 7, iy);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(`${q}×${formatBRL(u)}`, 48, iy, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...COLOR_DARK);
    doc.text(formatBRL(q * u), 73, iy, { align: 'right' });
    iy += 6.6;
  });

  y += itensH + 3.5;

  // Total destacado
  doc.setFillColor(...COLOR_DARK);
  doc.roundedRect(4, y, 72, 10.5, 3, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text('TOTAL A PAGAR', 8, y + 6.7);
  doc.setFontSize(10);
  doc.setTextColor(...COLOR_GREEN);
  doc.text(formatBRL(nota.valorTotal || 0), 72, y + 6.8, { align: 'right' });

  y += 14;
  // Consumidor + Pagamento
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...COLOR_TEXT);
  doc.text(
    dest.documento ? `Consumidor: ${dest.nome || ''} (${formatDocBR(dest.documento)})` : 'Consumidor não identificado',
    40,
    y,
    { align: 'center' }
  );
  y += 4;
  doc.setTextColor(...COLOR_MUTED);
  doc.text(`Emissão: ${formatDateBR(nota.dataEmissao)}  •  Pgto: ${nota.pagamento || 'PIX'}`, 40, y, { align: 'center' });

  y += 5;
  // Chave + QR Code
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(...COLOR_DARK);
  const chLines = doc.splitTextToSize(formatChave44(chave), 70);
  doc.text(chLines, 40, y, { align: 'center' });
  y += chLines.length * 3.2 + 3;

  drawQrPlaceholder(doc, chave, 26, y, 28);
  y += 33;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(...COLOR_MUTED);
  doc.text('Consulte pela Chave de Acesso no portal SEFAZ', 40, y, { align: 'center' });

  doc.save(`DANFCE-${pad(nota.numero || 1, 6)}.pdf`);
}

/* ==========================================================================
   3. NFS-E (SERVIÇOS — PADRÃO NACIONAL) — A4 ARREDONDADO LERP
   ========================================================================== */

async function exportDanfseA4(nota) {
  const doc = new jsPDF();
  const logo = await loadLogoPng();
  const emp = nota.emitente || db.empresa || {};
  const dest = nota.destinatario || {};
  const itens = Array.isArray(nota.itens) ? nota.itens : [];
  const total = Number(nota.valorTotal) || 0;
  const aliqIss = Number(itens[0]?.aliquotaIss ?? emp.nfseAliquotaIss ?? 0);
  const valorIss = Number(((total * aliqIss) / 100).toFixed(2));
  const codTrib = itens[0]?.codigoServico || emp.nfseCodigoTribPadrao || '01.03';

  doc.setFillColor(...COLOR_GREEN);
  doc.rect(0, 0, 210, 3.5, 'F');

  let y = 8;
  y = drawStatusBanner(doc, nota, 12, y, 186);

  // Cabeçalho
  doc.setFillColor(...COLOR_BG_SOFT);
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineWidth(.35);
  doc.roundedRect(12, y, 186, 30, 4.2, 4.2, 'FD');

  if (logo?.dataUrl) {
    const lh = 8.5;
    doc.addImage(logo.dataUrl, 'PNG', 18, y + 4.5, Math.min(32, lh * logo.ratio), lh);
  }
  doc.setFillColor(...COLOR_DARK);
  doc.roundedRect(18, y + 16, 56, 7.2, 3.6, 3.6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLOR_GREEN);
  doc.text(`NFS-e  Nº ${pad(nota.numero || 1, 6)}`, 23, y + 20.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...COLOR_DARK);
  doc.text('NOTA FISCAL DE SERVIÇOS ELETRÔNICA', 192, y + 9, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...COLOR_MUTED);
  doc.text(`Padrão Nacional • Série/DPS ${nota.serie || '1'}`, 192, y + 14, { align: 'right' });
  doc.text(`Competência / Emissão: ${formatDateBR(nota.dataEmissao)}`, 192, y + 18.8, { align: 'right' });
  doc.text(`Município Prestador: ${emp.cidade || '—'}${emp.uf ? `/${emp.uf}` : ''}`, 192, y + 23.6, { align: 'right' });

  y += 35;

  // Prestador e Tomador lado a lado
  drawRoundedBox(doc, 12, y, 91, 30, 'Prestador de Serviços', true);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...COLOR_DARK);
  doc.text(emp.razaoSocial || emp.nome || 'Prestador', 16.2, y + 11.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLOR_TEXT);
  doc.text([emp.documento ? `CNPJ/CPF: ${formatDocBR(emp.documento)}` : '', emp.im ? `IM: ${emp.im}` : ''].filter(Boolean).join(' • ') || '—', 16.2, y + 16);
  doc.setTextColor(...COLOR_MUTED);
  doc.text([emp.cidade, emp.uf, formatCepBR(emp.cep)].filter(Boolean).join(' • ') || '—', 16.2, y + 20.8);
  doc.text([formatPhoneBR(emp.telefone), emp.email].filter(Boolean).join(' • ') || '—', 16.2, y + 25.4);

  drawRoundedBox(doc, 107, y, 91, 30, 'Tomador de Serviços', true);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...COLOR_DARK);
  doc.text(dest.nome || 'Tomador', 111.2, y + 11.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLOR_TEXT);
  doc.text([dest.documento ? `CPF/CNPJ: ${formatDocBR(dest.documento)}` : '', dest.im ? `IM: ${dest.im}` : ''].filter(Boolean).join(' • ') || '—', 111.2, y + 16);
  doc.setTextColor(...COLOR_MUTED);
  doc.text([dest.cidade, dest.uf, formatCepBR(dest.cep)].filter(Boolean).join(' • ') || '—', 111.2, y + 20.8);
  doc.text([formatPhoneBR(dest.telefone), dest.email].filter(Boolean).join(' • ') || '—', 111.2, y + 25.4);

  y += 35;

  // Discriminação dos Serviços
  autoTable(doc, {
    startY: y,
    head: [['#', 'Discriminação do Serviço', 'Cód. Trib.', 'Qtd', 'Valor Unit.', 'Total']],
    body: itens.map((it, idx) => {
      const q = Number(it.qtd) || 1;
      const u = Number(it.precoUnit) || 0;
      return [
        String(idx + 1).padStart(2, '0'),
        it.nome || 'Serviço',
        (it.codigoServico || codTrib).split(' ')[0],
        String(q),
        formatBRL(u),
        formatBRL(q * u),
      ];
    }),
    theme: 'striped',
    margin: { left: 12, right: 12 },
    styles: { fontSize: 8.2, cellPadding: 3, textColor: COLOR_TEXT, lineColor: COLOR_BORDER },
    headStyles: { fillColor: COLOR_DARK, textColor: COLOR_GREEN, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: COLOR_BG_SOFT },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      2: { cellWidth: 22, halign: 'center' },
      3: { cellWidth: 14, halign: 'center' },
      4: { cellWidth: 28, halign: 'right' },
      5: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = doc.lastAutoTable.finalY + 6;

  // Resumo ISS + Valor Líquido
  const cards = [
    { label: 'CÓD. TRIBUTAÇÃO', val: codTrib.split(' ')[0] },
    { label: 'ALÍQUOTA ISS', val: `${aliqIss.toFixed(2).replace('.', ',')}%` },
    { label: 'VALOR DO ISS', val: formatBRL(valorIss) },
    { label: 'VALOR TOTAL SERVIÇOS', val: formatBRL(total), dark: true },
  ];
  const cw = 44.25;
  cards.forEach((c, i) => {
    const cx = 12 + i * (cw + 3);
    if (c.dark) {
      doc.setFillColor(...COLOR_DARK);
      doc.roundedRect(cx, y, cw, 16, 3.6, 3.6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(255, 255, 255);
      doc.text(c.label, cx + 4, y + 5.6);
      doc.setFontSize(10.5);
      doc.setTextColor(...COLOR_GREEN);
      doc.text(c.val, cx + 4, y + 12.2);
    } else {
      drawRoundedBox(doc, cx, y, cw, 16);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(...COLOR_MUTED);
      doc.text(c.label, cx + 4, y + 5.6);
      doc.setFontSize(9.5);
      doc.setTextColor(...COLOR_DARK);
      doc.text(c.val, cx + 4, y + 12.2);
    }
  });

  y += 21;
  const obsLines = doc.splitTextToSize(nota.obs || emp.nfeObsPadrao || 'Espelho de NFS-e gerado pelo LERP.', 176);
  drawRoundedBox(doc, 12, y, 186, Math.max(20, obsLines.length * 4 + 12), 'Outras Informações');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...COLOR_TEXT);
  doc.text(obsLines, 16.2, y + 10.8);

  drawFooterA4(doc);
  doc.save(`DANFSe-${pad(nota.numero || 1, 6)}.pdf`);
}