/* ==========================================================================
   AUTH — LOGIN EMAIL/SENHA E BOTÃO DE SAIR
   ========================================================================== */

import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from './firebase.js';
import { loadFromCloud, clearSession } from './store.js';

export function initAuth(onReady) {
  let overlay = null;
  let initialized = false;

  // Adiciona botão "Sair" no rodapé da sidebar
  const footer = document.querySelector('.sidebar-footer');
  if (footer && !document.getElementById('btn-logout')) {
    const btn = document.createElement('button');
    btn.className = 'nav-item';
    btn.id = 'btn-logout';
    btn.innerHTML = `<span class="material-symbols-rounded">logout</span><span>Sair</span>`;
    btn.addEventListener('click', () => signOut(auth));
    footer.appendChild(btn);
  }

  function showLogin() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'auth-overlay';
    overlay.innerHTML = `
      <div class="auth-card">
        <div class="auth-brand">
          <img src="/logo-alho-nobre.png" alt="Alho Nobre" onerror="this.style.display='none'" />
          <h1>Alho Nobre ERP</h1>
          <p>Entre com seu e-mail e senha para acessar.</p>
        </div>
        <form class="auth-form" id="form-login">
          <div class="form-field">
            <label>E-mail</label>
            <input name="email" type="email" required placeholder="seu@email.com" />
          </div>
          <div class="form-field">
            <label>Senha</label>
            <input name="password" type="password" required placeholder="••••••••" />
          </div>
          <div class="auth-error" id="auth-error"></div>
          <button type="submit" class="btn-primary full-width" id="btn-login-submit">Entrar</button>
        </form>
      </div>
    `;

    document.body.appendChild(overlay);

    overlay.querySelector('#form-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = overlay.querySelector('#auth-error');
      const submitBtn = overlay.querySelector('#btn-login-submit');
      const { email, password } = Object.fromEntries(new FormData(e.target));

      errEl.classList.remove('visible');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Entrando...';

      try {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } catch {
        errEl.textContent = 'E-mail ou senha incorretos.';
        errEl.classList.add('visible');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Entrar';
      }
    });
  }

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      clearSession();
      showLogin();
      return;
    }

    if (overlay) {
      overlay.remove();
      overlay = null;
    }

    await loadFromCloud(user.uid);
    if (!initialized) {
      initialized = true;
      onReady();
    }
  });
}