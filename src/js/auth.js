/* ==========================================================================
   AUTH — LOGIN, LOGOUT E EXPIRAÇÃO AUTOMÁTICA DE 2 HORAS
   ========================================================================== */

import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from './firebase.js';
import { loadFromCloud, clearSession } from './store.js';

const SESSION_KEY = 'alho_nobre_session_start';
const SESSION_LIMIT_MS = 2 * 60 * 60 * 1000; // 2 horas

let sessionTimer = null;

export async function doLogout(expired = false) {
  localStorage.removeItem(SESSION_KEY);
  if (sessionTimer) {
    clearInterval(sessionTimer);
    sessionTimer = null;
  }
  await signOut(auth);
  if (expired) {
    alert('Sua sessão expirou após 2 horas. Faça login novamente.');
  }
}

function startSessionWatcher() {
  if (!localStorage.getItem(SESSION_KEY)) {
    localStorage.setItem(SESSION_KEY, String(Date.now()));
  }

  const checkExpired = () => {
    const start = Number(localStorage.getItem(SESSION_KEY) || 0);
    if (start && Date.now() - start >= SESSION_LIMIT_MS) {
      doLogout(true);
    }
  };

  checkExpired();
  if (sessionTimer) clearInterval(sessionTimer);
  sessionTimer = setInterval(checkExpired, 60 * 1000); // checa a cada 1 min
}

export function initAuth(onReady) {
  let overlay = null;
  let initialized = false;

  // Botão "Sair" fixo no rodapé da sidebar
  const footer = document.querySelector('.sidebar-footer');
  if (footer && !document.getElementById('btn-logout')) {
    const btn = document.createElement('button');
    btn.className = 'nav-item btn-danger-ghost';
    btn.id = 'btn-logout';
    btn.innerHTML = `<span class="material-symbols-rounded">logout</span><span>Sair da conta</span>`;
    btn.addEventListener('click', () => {
      if (confirm('Deseja sair do sistema?')) doLogout(false);
    });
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
        localStorage.setItem(SESSION_KEY, String(Date.now()));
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

    // Verifica se a sessão já passou das 2h antes de liberar a tela
    const start = Number(localStorage.getItem(SESSION_KEY) || 0);
    if (start && Date.now() - start >= SESSION_LIMIT_MS) {
      await doLogout(true);
      return;
    }

    startSessionWatcher();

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