/* ==========================================================================
   AUTH — LOGIN, LOGOUT, ANTI-FORÇA BRUTA E EXPIRAÇÃO AUTOMÁTICA DE 2 HORAS
   ========================================================================== */

import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from './firebase.js';
import { loadFromCloud, clearSession } from './store.js';

const SESSION_KEY = 'alho_nobre_session_start';
const SESSION_LIMIT_MS = 2 * 60 * 60 * 1000; // 2 horas

let sessionTimer = null;
let failedAttempts = 0;
let lockUntil = 0;

export async function doLogout(expired = false) {
  localStorage.removeItem(SESSION_KEY);
  if (sessionTimer) {
    clearInterval(sessionTimer);
    sessionTimer = null;
  }
  clearSession();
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
          <img src="/logo-alho-nobre.png" alt="Leal ERP" onerror="this.style.display='none'" />
          <h1>LERP</h1>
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

      if (Date.now() < lockUntil) {
        const secs = Math.ceil((lockUntil - Date.now()) / 1000);
        errEl.textContent = `Muitas tentativas. Aguarde ${secs}s para tentar novamente.`;
        errEl.classList.add('visible');
        return;
      }

      errEl.classList.remove('visible');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Entrando...';

      try {
        localStorage.setItem(SESSION_KEY, String(Date.now()));
        await signInWithEmailAndPassword(auth, email.trim(), password);
        failedAttempts = 0;
        lockUntil = 0;
      } catch {
        failedAttempts++;
        if (failedAttempts >= 5) {
          lockUntil = Date.now() + 30_000; // trava 30 segundos
          failedAttempts = 0;
          errEl.textContent = 'Muitas tentativas incorretas. Aguarde 30s.';
        } else {
          errEl.textContent = 'E-mail ou senha incorretos.';
        }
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

    try {
      await loadFromCloud(user.uid);
    } catch (err) {
      console.error('E-MAIL LOGADO BLOQUEADO:', user.email, err);
      alert(`Acesso negado no Firestore para o e-mail: ${user.email}`);
      return;
    }
  });
}