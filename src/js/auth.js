/* ==========================================================================
   AUTH — LOGIN SPLIT-SCREEN, ANTI-FLASH, ANTI-FORÇA BRUTA E SESSÃO 2H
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
  document.body.classList.add('auth-locked');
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
  sessionTimer = setInterval(checkExpired, 60 * 1000);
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
    const hoje = new Date().getDate();
    const dias = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(hoje - 3 + i);
      return d.getDate();
    });

    overlay = document.createElement('div');
    overlay.className = 'auth-overlay';
    overlay.innerHTML = `
      <div class="auth-shell">
        <!-- Lado Esquerdo: Formulário -->
        <div class="auth-left">
          <div class="auth-pill-brand">
            <span class="auth-pill-dot">L</span>
            <span>LERP</span>
          </div>

          <div class="auth-form-wrap">
            <div class="auth-heading">
              <h1>Acesse sua conta</h1>
              <p>Gestão simples, rápida e inteligente do seu negócio.</p>
            </div>

            <form class="auth-form" id="form-login">
              <div class="form-field">
                <label>E-mail</label>
                <input name="email" type="email" required autocomplete="email" placeholder="seu@email.com" />
              </div>

              <div class="form-field">
                <label>Senha</label>
                <div class="password-wrap">
                  <input name="password" id="login-password" type="password" required autocomplete="current-password" placeholder="••••••••••••" />
                  <button type="button" class="btn-toggle-pass" id="btn-toggle-pass" aria-label="Mostrar senha">
                    <span class="material-symbols-rounded">visibility_off</span>
                  </button>
                </div>
              </div>

              <div class="auth-error" id="auth-error"></div>
              <button type="submit" class="btn-primary full-width auth-submit-btn" id="btn-login-submit">Entrar</button>
            </form>
          </div>

          <div class="auth-footer-note">
            <span>Leal ERP • Acesso seguro</span>
            <span>Sessão protegida (2h)</span>
          </div>
        </div>

        <!-- Lado Direito: Painel Visual -->
        <div class="auth-right" aria-hidden="true">
          <div class="auth-visual-top">
            <div class="auth-float-pill">
              <strong>Controle em tempo real</strong>
              <span>Vendas, compras e estoque sincronizados</span>
            </div>
            <div class="auth-float-pill dark">
              <strong>Balanço & Relatórios PDF</strong>
              <span>Prontos em 1 clique</span>
            </div>
          </div>

          <div class="auth-glass-calendar">
            <div class="auth-cal-days">
              <span>SEG</span><span>TER</span><span>QUA</span><span>QUI</span><span>SEX</span><span>SÁB</span><span>DOM</span>
              ${dias.map((d) => `<strong class="${d === hoje ? 'active-day' : ''}">${d}</strong>`).join('')}
            </div>
          </div>

          <div class="auth-visual-bottom">
            <div class="auth-float-card">
              <div>
                <small>Operação protegida</small>
                <strong>Nuvem sincronizada</strong>
              </div>
              <span class="auth-status-dot"></span>
            </div>
            <p class="auth-tagline">Organize pedidos, clientes e fluxo de caixa em um só lugar.</p>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    // Mostrar / ocultar senha
    const passInput = overlay.querySelector('#login-password');
    const toggleBtn = overlay.querySelector('#btn-toggle-pass');
    toggleBtn?.addEventListener('click', () => {
      const showing = passInput.type === 'text';
      passInput.type = showing ? 'password' : 'text';
      toggleBtn.querySelector('.material-symbols-rounded').textContent = showing ? 'visibility_off' : 'visibility';
    });

    // Submit de login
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
          lockUntil = Date.now() + 30_000;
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
    document.body.classList.remove('auth-pending');

    if (!user) {
      document.body.classList.add('auth-locked');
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
    document.body.classList.remove('auth-locked');

    if (overlay) {
      overlay.remove();
      overlay = null;
    }

    try {
      await loadFromCloud(user.uid);
    } catch (err) {
      console.error('Erro ao carregar dados do Firestore:', err);
    }

    if (!initialized) {
      initialized = true;
      onReady();
    }
  });
}