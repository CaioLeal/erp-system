/* ==========================================================================
   DIALOGS — ALERTAS, CONFIRMAÇÕES E PROMPTS CUSTOMIZADOS LERP (ESTILO APPLE)
   ========================================================================== */

import { esc } from './security.js';
import { attachMoneyMask, parseMoney } from './masks.js';

const TONE_ICONS = {
  info: 'info',
  accent: 'edit_note',
  warning: 'schedule',
  danger: 'delete_forever',
  logout: 'logout',
};

function closeWithAnimation(backdrop, done) {
  if (backdrop.dataset.closing) return;
  backdrop.dataset.closing = '1';
  backdrop.classList.add('closing');
  setTimeout(() => {
    backdrop.remove();
    done();
  }, 210);
}

/* ---------- 1. Alerta informativo (substitui alert()) ---------- */
export function uiAlert({
  title = 'Aviso',
  message = '',
  buttonText = 'Entendi',
  tone = 'info',
} = {}) {
  return new Promise((resolve) => {
    const icon = TONE_ICONS[tone] || TONE_ICONS.info;
    const backdrop = document.createElement('div');
    backdrop.className = 'ui-dialog-backdrop';
    backdrop.innerHTML = `
      <div class="ui-dialog-card tone-${esc(tone)}" role="alertdialog" aria-modal="true">
        <div class="ui-dialog-icon">
          <span class="material-symbols-rounded">${icon}</span>
        </div>
        <h3 class="ui-dialog-title">${esc(title)}</h3>
        ${message ? `<p class="ui-dialog-message">${esc(message)}</p>` : ''}
        <div class="ui-dialog-actions single">
          <button type="button" class="btn-primary ui-dialog-ok">${esc(buttonText)}</button>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);
    const okBtn = backdrop.querySelector('.ui-dialog-ok');
    okBtn.focus();

    const finish = () => {
      document.removeEventListener('keydown', onKey);
      closeWithAnimation(backdrop, () => resolve());
    };

    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        finish();
      }
    };

    document.addEventListener('keydown', onKey);
    okBtn.addEventListener('click', finish);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish();
    });
  });
}

/* ---------- 2. Confirmação (substitui confirm()) ---------- */
export function uiConfirm({
  title = 'Confirmar ação',
  message = '',
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  danger = false,
  tone = null,
} = {}) {
  return new Promise((resolve) => {
    const finalTone = tone || (danger ? 'danger' : 'accent');
    const icon = TONE_ICONS[finalTone] || (danger ? 'delete_forever' : 'help');

    const backdrop = document.createElement('div');
    backdrop.className = 'ui-dialog-backdrop';
    backdrop.innerHTML = `
      <div class="ui-dialog-card tone-${esc(finalTone)}" role="dialog" aria-modal="true">
        <div class="ui-dialog-icon">
          <span class="material-symbols-rounded">${icon}</span>
        </div>
        <h3 class="ui-dialog-title">${esc(title)}</h3>
        ${message ? `<p class="ui-dialog-message">${esc(message)}</p>` : ''}
        <div class="ui-dialog-actions">
          <button type="button" class="btn-secondary ui-dialog-cancel">${esc(cancelText)}</button>
          <button type="button" class="${danger ? 'btn-danger-solid' : 'btn-primary'} ui-dialog-confirm">
            ${esc(confirmText)}
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);
    const confirmBtn = backdrop.querySelector('.ui-dialog-confirm');
    const cancelBtn = backdrop.querySelector('.ui-dialog-cancel');
    confirmBtn.focus();

    const finish = (result) => {
      document.removeEventListener('keydown', onKey);
      closeWithAnimation(backdrop, () => resolve(result));
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    };

    document.addEventListener('keydown', onKey);
    cancelBtn.addEventListener('click', () => finish(false));
    confirmBtn.addEventListener('click', () => finish(true));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });
  });
}

/* ---------- 3. Prompt com input (substitui prompt()) ---------- */
export function uiPrompt({
  title = 'Informar valor',
  message = '',
  defaultValue = '',
  placeholder = '',
  confirmText = 'Salvar',
  cancelText = 'Cancelar',
  money = false,
} = {}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'ui-dialog-backdrop';
    backdrop.innerHTML = `
      <div class="ui-dialog-card tone-accent" role="dialog" aria-modal="true">
        <div class="ui-dialog-icon">
          <span class="material-symbols-rounded">${money ? 'payments' : 'edit_note'}</span>
        </div>
        <h3 class="ui-dialog-title">${esc(title)}</h3>
        ${message ? `<p class="ui-dialog-message">${esc(message)}</p>` : ''}
        <form class="ui-dialog-form">
          <input
            type="text"
            class="ui-dialog-input"
            value="${esc(String(defaultValue ?? ''))}"
            placeholder="${esc(placeholder)}"
            autocomplete="off"
          />
          <div class="ui-dialog-actions">
            <button type="button" class="btn-secondary ui-dialog-cancel">${esc(cancelText)}</button>
            <button type="submit" class="btn-primary ui-dialog-confirm">${esc(confirmText)}</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(backdrop);
    const form = backdrop.querySelector('.ui-dialog-form');
    const input = backdrop.querySelector('.ui-dialog-input');
    const cancelBtn = backdrop.querySelector('.ui-dialog-cancel');

    if (money) {
      attachMoneyMask(input);
    }

    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });

    const finish = (val) => {
      document.removeEventListener('keydown', onKey);
      closeWithAnimation(backdrop, () => resolve(val));
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(null);
      }
    };

    document.addEventListener('keydown', onKey);
    cancelBtn.addEventListener('click', () => finish(null));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(null);
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (money) {
        finish(String(parseMoney(input.value)));
      } else {
        finish(input.value);
      }
    });
  });
}