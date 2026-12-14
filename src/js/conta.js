/* ==========================================================================
   CONTA & USUÁRIOS — SENHA, NOVOS USUÁRIOS E DADOS DA EMPRESA
   ========================================================================== */

import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  createUserWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { auth, firestore, firebaseConfig } from './firebase.js';
import { db, saveState } from './store.js';
import { doLogout } from './auth.js';
import { esc } from './security.js';

export function initConta() {
  renderConta();
}

export function renderConta() {
  const container = document.getElementById('view-conta');
  if (!container) return;

  const emailAtual = auth.currentUser?.email || '—';

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Conta & Usuários</h1>
        <p class="subtitle">Altere sua senha, cadastre acessos e configure os dados da empresa para o PDF.</p>
      </div>
      <button class="btn-secondary btn-danger-ghost" id="btn-conta-logout">
        <span class="material-symbols-rounded">logout</span>
        Sair da conta
      </button>
    </header>

    <div class="dashboard-grid">
      <!-- Card 1: Alterar senha -->
      <article class="card">
        <h2 class="card-title">Minha conta</h2>
        <p class="subtitle" style="margin-bottom: 16px;">Conectado como: <strong>${esc(emailAtual)}</strong></p>

        <form id="form-alterar-senha" class="auth-form">
          <div class="form-field">
            <label>Senha atual *</label>
            <input name="senhaAtual" type="password" required placeholder="Digite sua senha atual" />
          </div>
          <div class="form-field">
            <label>Nova senha * (mínimo 6 caracteres)</label>
            <input name="novaSenha" type="password" minlength="6" required placeholder="••••••••" />
          </div>
          <div class="form-field">
            <label>Confirmar nova senha *</label>
            <input name="confirmarSenha" type="password" minlength="6" required placeholder="••••••••" />
          </div>
          <div class="auth-error" id="msg-senha"></div>
          <button type="submit" class="btn-primary" id="btn-salvar-senha">Alterar senha</button>
        </form>
      </article>

      <!-- Card 2: Cadastrar novo usuário -->
      <article class="card">
        <h2 class="card-title">Registrar novo usuário</h2>
        <p class="subtitle" style="margin-bottom: 16px;">
          Crie um novo login para outra pessoa acessar o Leal ERP.
        </p>

        <form id="form-novo-usuario" class="auth-form">
          <div class="form-field">
            <label>E-mail do novo usuário *</label>
            <input name="email" type="email" required placeholder="usuario@email.com" />
          </div>
          <div class="form-field">
            <label>Senha inicial * (mínimo 6 caracteres)</label>
            <input name="password" type="password" minlength="6" required placeholder="••••••••" />
          </div>
          <div class="auth-error" id="msg-novo-user"></div>
          <button type="submit" class="btn-primary" id="btn-criar-user">Cadastrar usuário</button>
        </form>
      </article>

      <!-- Card 3: Dados da Empresa -->
      <article class="card" style="grid-column: 1 / -1;">
        <h2 class="card-title">Dados da Empresa (usados nos relatórios PDF)</h2>
        <p class="subtitle" style="margin-bottom: 16px;">
          Preencha os dados do seu negócio para personalizar o cabeçalho dos PDFs gerados no Balanço.
        </p>

        <form id="form-dados-empresa" class="form-grid">
          <div class="form-field">
            <label>Nome da Empresa / Fantasia</label>
            <input name="nome" value="${esc(db.empresa?.nome || '')}" placeholder="Ex: Alho Nobre Temperos" />
          </div>
          <div class="form-field">
            <label>CPF ou CNPJ</label>
            <input name="documento" value="${esc(db.empresa?.documento || '')}" placeholder="00.000.000/0001-00" />
          </div>
          <div class="form-field">
            <label>Inscrição Estadual (IE)</label>
            <input name="ie" value="${esc(db.empresa?.ie || '')}" placeholder="Opcional" />
          </div>
          <div class="form-field">
            <label>CEP</label>
            <input name="cep" value="${esc(db.empresa?.cep || '')}" placeholder="00000-000" />
          </div>
          <div class="form-field">
            <label>Endereço / Localização</label>
            <input name="endereco" value="${esc(db.empresa?.endereco || '')}" placeholder="Rua, número, bairro — Cidade/UF" />
          </div>
          <div class="form-field">
            <label>Telefone / WhatsApp</label>
            <input name="telefone" value="${esc(db.empresa?.telefone || '')}" placeholder="(11) 99999-9999" />
          </div>
          <div class="form-field full">
            <div class="auth-error" id="msg-empresa"></div>
            <button type="submit" class="btn-primary" style="width: fit-content;">Salvar dados da empresa</button>
          </div>
        </form>
      </article>
    </div>
  `;

  container.querySelector('#btn-conta-logout')?.addEventListener('click', () => {
    if (confirm('Deseja sair do sistema?')) doLogout(false);
  });

  // Alterar senha do usuário logado
  container.querySelector('#form-alterar-senha')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const msgEl = container.querySelector('#msg-senha');
    const btn = container.querySelector('#btn-salvar-senha');
    const { senhaAtual, novaSenha, confirmarSenha } = Object.fromEntries(new FormData(form));

    msgEl.classList.remove('visible');
    msgEl.style.color = '';
    msgEl.style.background = '';

    if (novaSenha !== confirmarSenha) {
      msgEl.textContent = 'As novas senhas não coincidem.';
      msgEl.classList.add('visible');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Salvando...';

    try {
      const user = auth.currentUser;
      const cred = EmailAuthProvider.credential(user.email, senhaAtual);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, novaSenha);

      msgEl.textContent = 'Senha alterada com sucesso!';
      msgEl.style.color = 'var(--positive)';
      msgEl.style.background = 'var(--positive-bg)';
      msgEl.classList.add('visible');
      form.reset();
    } catch {
      msgEl.textContent = 'Senha atual incorreta ou erro ao atualizar.';
      msgEl.classList.add('visible');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Alterar senha';
    }
  });

  // Registrar novo usuário sem deslogar quem está usando + liberar acesso no Firestore
  container.querySelector('#form-novo-usuario')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const msgEl = container.querySelector('#msg-novo-user');
    const btn = container.querySelector('#btn-criar-user');
    const { email, password } = Object.fromEntries(new FormData(form));
    const novoEmail = email.trim().toLowerCase();

    msgEl.classList.remove('visible');
    msgEl.style.color = '';
    msgEl.style.background = '';
    btn.disabled = true;
    btn.textContent = 'Cadastrando...';

    let secondaryApp = null;
    try {
      secondaryApp = initializeApp(firebaseConfig, `secondary-${Date.now()}`);
      const secondaryAuth = getAuth(secondaryApp);
      await createUserWithEmailAndPassword(secondaryAuth, novoEmail, password);
      await signOut(secondaryAuth);

      await setDoc(doc(firestore, 'usuarios_autorizados', novoEmail), {
        email: novoEmail,
        criadoPor: auth.currentUser?.email || '',
        criadoEm: new Date().toISOString(),
      });

      msgEl.textContent = `Usuário ${novoEmail} cadastrado e liberado com sucesso!`;
      msgEl.style.color = 'var(--positive)';
      msgEl.style.background = 'var(--positive-bg)';
      msgEl.classList.add('visible');
      form.reset();
    } catch (err) {
      msgEl.textContent =
        err.code === 'auth/email-already-in-use'
          ? 'Este e-mail já está cadastrado.'
          : 'Erro ao cadastrar usuário. Verifique o e-mail e a senha.';
      msgEl.classList.add('visible');
    } finally {
      if (secondaryApp) await deleteApp(secondaryApp);
      btn.disabled = false;
      btn.textContent = 'Cadastrar usuário';
    }
  });

  // Salvar dados da empresa
  container.querySelector('#form-dados-empresa')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    db.empresa = {
      nome: raw.nome.trim(),
      documento: raw.documento.trim(),
      ie: raw.ie.trim(),
      cep: raw.cep.trim(),
      endereco: raw.endereco.trim(),
      telefone: raw.telefone.trim(),
    };
    saveState();

    const msgEl = container.querySelector('#msg-empresa');
    msgEl.textContent = 'Dados da empresa salvos com sucesso!';
    msgEl.style.color = 'var(--positive)';
    msgEl.style.background = 'var(--positive-bg)';
    msgEl.classList.add('visible');
  });
}