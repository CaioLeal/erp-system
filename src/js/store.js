/* ==========================================================================
   STORE — SINCRONIZAÇÃO LOCAL + FIRESTORE
   ========================================================================== */

import { doc, getDoc, setDoc } from 'firebase/firestore';
import { firestore } from './firebase.js';

const STORAGE_KEY = 'alho_nobre_erp_v1';

const defaultState = {
  clientes: [],
  fornecedores: [],
  vendedores: [],
  produtos: [
    { id: 'prod-200g', nome: 'Alho Nobre 200g', peso: '200g', custo: 0, precoDireto: 0, precoApp: 0, estoque: 0 },
    { id: 'prod-250g', nome: 'Alho Nobre 250g (Pote 240ml)', peso: '250g', custo: 0, precoDireto: 0, precoApp: 0, estoque: 0 },
    { id: 'prod-500g', nome: 'Alho Nobre 500g (Pote 600ml)', peso: '500g', custo: 0, precoDireto: 0, precoApp: 0, estoque: 0 },
    { id: 'prod-1kg',  nome: 'Alho Nobre 1kg', peso: '1kg', custo: 0, precoDireto: 0, precoApp: 0, estoque: 0 },
  ],
  vendas: [],
  compras: [],
  despesas: [],
  metaMensal: 3000,
  empresa: {
    nome: '',
    documento: '',
    ie: '',
    cep: '',
    endereco: '',
    telefone: '',
  },
  categorias: [
    { nome: 'Matéria-prima (Alho)', subcategorias: [] },
    { nome: 'Potes & Embalagens', subcategorias: [] },
    { nome: 'Rótulos & Adesivos', subcategorias: [] },
    { nome: 'Óleo / Temperos', subcategorias: [] },
    { nome: 'Combustível / Entrega', subcategorias: [] },
    { nome: 'Divulgação / Panfletos', subcategorias: [] },
    { nome: 'Taxas / Manutenção', subcategorias: [] },
    { nome: 'Outros', subcategorias: [] },
  ],
};

function loadLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    return { ...structuredClone(defaultState), ...JSON.parse(raw) };
  } catch {
    return structuredClone(defaultState);
  }
}

export const db = loadLocal();

let currentUserId = null;
const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify() {
  listeners.forEach((fn) => fn(db));
}

export async function loadFromCloud(userId) {
  currentUserId = userId;
  const ref = doc(firestore, 'erp_dados', 'alho_nobre');
  const snap = await getDoc(ref);

  if (snap.exists()) {
    Object.assign(db, structuredClone(defaultState), snap.data());
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } else {
    // Primeiro acesso: sobe os dados locais (ou padrão) para a nuvem
    await setDoc(ref, db);
  }
  notify();
}

export function clearSession() {
  currentUserId = null;
  localStorage.removeItem(STORAGE_KEY);
  Object.assign(db, structuredClone(defaultState));
  notify();
}

export function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  notify();

  if (currentUserId) {
    const ref = doc(firestore, 'erp_dados', 'alho_nobre');
    setDoc(ref, db).catch((err) => console.error('Erro ao salvar no Firestore:', err));
  }
}

export function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function formatBRL(value) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
}

export function exportBackupJSON() {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `backup-alho-nobre-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function getCategorias() {
  if (!Array.isArray(db.categorias) || db.categorias.length === 0) {
    db.categorias = structuredClone(defaultState.categorias);
  }
  return db.categorias;
}

export function addCategoriaOuSub(nomeCat, nomeSub = '') {
  const cats = getCategorias();
  const catClean = nomeCat.trim();
  const subClean = nomeSub.trim();
  if (!catClean) return;

  let found = cats.find((c) => c.nome.toLowerCase() === catClean.toLowerCase());
  if (!found) {
    found = { nome: catClean, subcategorias: [] };
    cats.push(found);
  }
  if (subClean && !found.subcategorias.some((s) => s.toLowerCase() === subClean.toLowerCase())) {
    found.subcategorias.push(subClean);
  }
  saveState();
}

/* ==========================================================================
   FUNÇÕES DE EDITAR E EXCLUIR CATEGORIAS
   ========================================================================== */
export function renameCategoria(oldName, newName) {
  const clean = newName.trim();
  if (!clean || clean === oldName) return;
  const cats = getCategorias();
  const target = cats.find((c) => c.nome === oldName);
  if (!target || cats.some((c) => c.nome.toLowerCase() === clean.toLowerCase())) return;

  target.nome = clean;
  db.despesas.forEach((d) => { if (d.categoria === oldName) d.categoria = clean; });
  db.compras.forEach((c) => { if (c.categoria === oldName) c.categoria = clean; });
  db.fornecedores.forEach((f) => { if (f.categoria === oldName) f.categoria = clean; });
  saveState();
}

export function deleteCategoria(nome) {
  db.categorias = getCategorias().filter((c) => c.nome !== nome);
  saveState();
}

export function renameSubcategoria(catName, oldSub, newSub) {
  const clean = newSub.trim();
  if (!clean || clean === oldSub) return;
  const cat = getCategorias().find((c) => c.nome === catName);
  if (!cat) return;
  const idx = cat.subcategorias.indexOf(oldSub);
  if (idx === -1 || cat.subcategorias.some((s) => s.toLowerCase() === clean.toLowerCase())) return;

  cat.subcategorias[idx] = clean;
  db.despesas.forEach((d) => {
    if (d.categoria === catName && d.subcategoria === oldSub) d.subcategoria = clean;
  });
  db.compras.forEach((c) => {
    if (c.categoria === catName && c.subcategoria === oldSub) c.subcategoria = clean;
  });
  saveState();
}

export function deleteSubcategoria(catName, subName) {
  const cat = getCategorias().find((c) => c.nome === catName);
  if (!cat) return;
  cat.subcategorias = cat.subcategorias.filter((s) => s !== subName);
  saveState();
}
