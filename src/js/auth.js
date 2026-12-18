/* ==========================================================================
   AUTH — LOGIN SPLIT-SCREEN, ANTI-FLASH E INATIVIDADE CONFIGURÁVEL
   ========================================================================== */

import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from './firebase.js';
import { loadFromCloud, clearSession } from './store.js';
import { uiAlert, uiConfirm } from './dialogs.js';

/* ==========================================================================
   CONSTANTES & PRESETS DE INATIVIDADE
   ========================================================================== */

const ACTIVITY_KEY = 'alho_nobre_last_activity';
const AUTOLOGOUT_CFG_KEY = 'lerp_autologout_cfg';

const WARN_10_MS = 10 * 60 * 1000; // Aviso faltando 10 min
const WARN_5_MS = 5 * 60 * 1000;   // Aviso faltando 5 min
const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'wheel', 'click'];

export const AUTO_LOGOUT_PRESETS = [
  { id: '2d',  label: '2 dias (recomendado)', ms: 2 * 24 * 60 * 60 * 1000 },
  { id: '3d',  label: '3 dias',               ms: 3 * 24 * 60 * 60 * 1000 },
  { id: '1d',  label: '1 dia (24 horas)',     ms: 24 * 60 * 60 * 1000 },
  { id: '2h',  label: '2 horas',              ms: 2 * 60 * 60 * 1000 },
  { id: '20m', label: '20 minutos (PC compartilhado)', ms: 20 * 60 * 1000 },
];

const DEFAULT_CFG = { enabled: true, preset: '2d' };

let sessionTimer = null;
let activityBound = false;
let lastWriteTs = 0;
let warned10 = false;
let warned5 = false;
let toastEl = null;

let failedAttempts = 0;
let lockUntil = 0;

/* ==========================================================================
   LEITURA E GRAVAÇÃO DA CONFIGURAÇÃO DE INATIVIDADE
   ========================================================================== */

export function getAutoLogoutConfig() {
  try {
    const raw = localStorage.getItem(AUTOLOGOUT_CFG_KEY);
    if (!raw) return { ...DEFAULT_CFG };
    const parsed = JSON.parse(raw);
    const validPreset = AUTO_LOGOUT_PRESETS.some((p) => p.id === parsed.preset)
      ? parsed.preset
      : DEFAULT_CFG.preset;
    return {
      enabled: parsed.enabled !== false,
      preset: validPreset,
    };
  } catch {
    return { ...DEFAULT_CFG };
  }
}

function getPresetObj(presetId) {
  return AUTO_LOGOUT_PRESETS.find((p) => p.id === presetId) || AUTO_LOGOUT_PRESETS[0];
}

export function setAutoLogoutConfig({ enabled, preset }) {
  const current = getAutoLogoutConfig();
  const next = {
    enabled: typeof enabled === 'boolean' ? enabled : current.enabled,
    preset: AUTO_LOGOUT_PRESETS.some((p) => p.id === preset) ? preset : current.preset,
  };
  localStorage.setItem(AUTOLOGOUT_CFG_KEY, JSON.stringify(next));

  if (!next.enabled) {
    stopSessionWatcher();
  } else if (auth.currentUser) {
    recordActivity(true);
    startSessionWatcher();
  }
  return next;
}

/* ==========================================================================
   ALERTAS FLUTUANTES & MONITORAMENTO DE ATIVIDADE
   ========================================================================== */

function hideSessionToast() {
  if (!toastEl) return;
  const current = toastEl;
  toastEl = null;
  current.classList.add('hiding');
  setTimeout(() => current.remove(), 220);
}

function showSessionToast(minutesLeft, isUrgent = false) {
  hideSessionToast();

  const el = document.createElement('div');
  el.className = `session-toast ${isUrgent ? 'urgent' : ''}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <div class="session-toast-icon">
      <span class="material-symbols-rounded">${isUrgent ? 'warning' : 'schedule'}</span>
    </div>
    <div class="session-toast-body">
      <strong>${isUrgent ? 'Logout em 5 minutos' : 'Aviso de inatividade'}</strong>
      <p>Sua sessão será encerrada em <b>${minutesLeft} minutos</b> se não houver atividade.</p>
      <button type="button" class="session-toast-btn" id="btn-keep-session">Continuar conectado</button>
    </div>
    <button type="button" class="session-toast-close" id="btn-close-toast" aria-label="Fechar aviso">
      <span class="material-symbols-rounded">close</span>
    </button>
  `;

  document.body.appendChild(el);
  toastEl = el;

  el.querySelector('#btn-keep-session')?.addEventListener('click', () => {
    recordActivity(true);
  });

  el.querySelector('#btn-close-toast')?.addEventListener('click', hideSessionToast);
}

function recordActivity(force = false) {
  const now = Date.now();
  if (!force && !toastEl && now - lastWriteTs < 2000) return;

  lastWriteTs = now;
  localStorage.setItem(ACTIVITY_KEY, String(now));
  warned10 = false;
  warned5 = false;
  if (toastEl) hideSessionToast();
}

function onUserActivity() {
  recordActivity(false);
}

function stopSessionWatcher() {
  if (sessionTimer) {
    clearInterval(sessionTimer);
    sessionTimer = null;
  }
  if (activityBound) {
    ACTIVITY_EVENTS.forEach((evt) => window.removeEventListener(evt, onUserActivity, { passive: true }));
    activityBound = false;
  }
  hideSessionToast();
}

function startSessionWatcher() {
  const cfg = getAutoLogoutConfig();
  if (!cfg.enabled) {
    stopSessionWatcher();
    return;
  }

  if (!localStorage.getItem(ACTIVITY_KEY)) {
    localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
  }

  if (!activityBound) {
    ACTIVITY_EVENTS.forEach((evt) => window.addEventListener(evt, onUserActivity, { passive: true }));
    activityBound = true;
  }

  const checkInactivity = () => {
    const liveCfg = getAutoLogoutConfig();
    if (!liveCfg.enabled) {
      stopSessionWatcher();
      return;
    }

    const limitMs = getPresetObj(liveCfg.preset).ms;
    const last = Number(localStorage.getItem(ACTIVITY_KEY) || Date.now());
    const elapsed = Date.now() - last;
    const remaining = limitMs - elapsed;

    if (remaining <= 0) {
      doLogout(true);
      return;
    }

    if (remaining <= WARN_5_MS && !warned5) {
      warned5 = true;
      warned10 = true;
      showSessionToast(5, true);
    } else if (remaining <= WARN_10_MS && remaining > WARN_5_MS && !warned10) {
      warned10 = true;
      showSessionToast(10, false);
    }
  };

  checkInactivity();
  if (sessionTimer) clearInterval(sessionTimer);
  sessionTimer = setInterval(checkInactivity, 15000);
}

export async function doLogout(expired = false) {
  const cfg = getAutoLogoutConfig();
  const presetLabel = getPresetObj(cfg.preset).label.replace(/\s*\(.*?\)\s*/g, '').trim();

  localStorage.removeItem(ACTIVITY_KEY);
  stopSessionWatcher();
  clearSession();
  document.body.classList.add('auth-locked');
  await signOut(auth);

  if (expired) {
    await uiAlert({
      title: 'Sessão encerrada',
      message: `Sua sessão foi encerrada após ${presetLabel} sem atividade. Faça login novamente.`,
      tone: 'warning',
    });
  }
}

/* ==========================================================================
   INICIALIZAÇÃO DA AUTENTICAÇÃO & TELA DE LOGIN
   ========================================================================== */

export function initAuth(onReady) {
  let overlay = null;
  let initialized = false;

  const footer = document.querySelector('.sidebar-footer');
  if (footer && !document.getElementById('btn-logout')) {
    const btn = document.createElement('button');
    btn.className = 'nav-item btn-danger-ghost';
    btn.id = 'btn-logout';
    btn.innerHTML = `<span class="material-symbols-rounded">logout</span><span>Sair da conta</span>`;
    btn.addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Sair da conta',
        message: 'Deseja realmente sair do sistema agora?',
        confirmText: 'Sair',
        danger: true,
        tone: 'logout',
      });
      if (ok) doLogout(false);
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

    const cfg = getAutoLogoutConfig();
    const presetShort = getPresetObj(cfg.preset).label.replace(/\s*\(.*?\)\s*/g, '').trim();
    const autoLogoutNote = cfg.enabled ? `Auto-logout: ${presetShort}` : 'Auto-logout: desativado';

    overlay = document.createElement('div');
    overlay.className = 'auth-overlay';
    overlay.innerHTML = `
      <div class="auth-shell">
        <!-- Lado Esquerdo: Formulário -->
        <div class="auth-left">
          <div class="auth-pill-brand">
            <img src="/img/lerplogo1.svg" alt="LERP" class="auth-logo-img" />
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
            <span>LERP • Acesso seguro</span>
            <span>${autoLogoutNote}</span>
          </div>
        </div>

        <!-- Lado Direito: Painel Visual -->
        <div class="auth-right" aria-hidden="true">
          <img src="/img/lerplogo2.svg" alt="" class="auth-app-badge" />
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

    const passInput = overlay.querySelector('#login-password');
    const toggleBtn = overlay.querySelector('#btn-toggle-pass');
    toggleBtn?.addEventListener('click', () => {
      const showing = passInput.type === 'text';
      passInput.type = showing ? 'password' : 'text';
      toggleBtn.querySelector('.material-symbols-rounded').textContent = showing ? 'visibility_off' : 'visibility';
    });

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
        localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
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
      stopSessionWatcher();
      clearSession();
      showLogin();
      return;
    }

    const cfg = getAutoLogoutConfig();
    if (cfg.enabled) {
      const limitMs = getPresetObj(cfg.preset).ms;
      const last = Number(localStorage.getItem(ACTIVITY_KEY) || 0);
      if (last && Date.now() - last >= limitMs) {
        await doLogout(true);
        return;
      }
      recordActivity(true);
      startSessionWatcher();
    } else {
      stopSessionWatcher();
    }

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