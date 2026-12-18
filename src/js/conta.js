/* ==========================================================================
   CONTA & USUÁRIOS — SENHA, USUÁRIOS, EMPRESA, NF-E / NFS-E E CERTIFICADO A1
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
import { attachPhoneMask, attachCepLookup, attachCpfCnpjMask } from './masks.js';
import { doLogout, getAutoLogoutConfig, setAutoLogoutConfig, AUTO_LOGOUT_PRESETS } from './auth.js';
import { esc } from './security.js';
import { uiConfirm } from './dialogs.js';

/* ==========================================================================
   CONSTANTES FISCAIS & HELPERS DE FORMATAÇÃO
   ========================================================================== */

const CRT_OPCOES = [
  '1 - Simples Nacional',
  '2 - Simples Nacional (Excesso de Sublimite)',
  '3 - Regime Normal (Lucro Presumido / Real)',
  '4 - MEI (Microempreendedor Individual)',
];

const INDICADOR_IE_OPCOES = [
  '1 - Contribuinte ICMS',
  '2 - Contribuinte Isento',
  '9 - Não Contribuinte',
];

function formatPhoneInitial(val) {
  if (!val) return '';
  const d = String(val).replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(val).trim();
}

function formatCepInitial(val) {
  if (!val) return '';
  const d = String(val).replace(/\D/g, '');
  if (d.length === 8) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return String(val).trim();
}

function formatDocInitial(val) {
  if (!val) return '';
  const d = String(val).replace(/\D/g, '');
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  if (d.length === 14) {
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  }
  return String(val).trim();
}

function getCertStatus(emp = {}) {
  if (!emp.certificadoNome) return { label: 'Não vinculado', cls: 'is-empty' };
  if (emp.certificadoValidade) {
    const hoje = new Date().toISOString().slice(0, 10);
    if (emp.certificadoValidade < hoje) return { label: 'Vencido', cls: 'is-expired' };
  }
  return { label: 'Pronto p/ integração', cls: 'is-ready' };
}

/* ==========================================================================
   INICIALIZAÇÃO & RENDERIZAÇÃO PRINCIPAL
   ========================================================================== */

export function initConta() {
  renderConta();
}

export function renderConta() {
  const container = document.getElementById('view-conta');
  if (!container) return;

  const emailAtual = auth.currentUser?.email || '—';
  const emp = db.empresa || {};
  const logradouroIni = emp.logradouro || emp.endereco || '';
  const nfeAmbienteIni = emp.nfeAmbiente || 'homologacao';
  const certSt = getCertStatus(emp);
  const autoLogoutCfg = getAutoLogoutConfig();

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Conta & Usuários</h1>
        <p class="subtitle">Altere sua senha, cadastre acessos e configure os dados da empresa para PDFs, NF-e, NFC-e e NFS-e.</p>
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
          Crie um novo login para outra pessoa acessar o LERP.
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

      <!-- Card 2.5: Preferências & Segurança da Sessão -->
      <article class="card" style="grid-column: 1 / -1;">
        <div class="conta-empresa-head" style="margin-bottom: 12px;">
          <div>
            <h2 class="card-title">Preferências & Segurança da Sessão</h2>
            <p class="subtitle">
              Defina se o sistema deve desconectar automaticamente quando ficar sem uso neste dispositivo.
            </p>
          </div>
          <span class="conta-env-badge ${autoLogoutCfg.enabled ? 'is-prod' : ''}" id="pref-session-badge">
            ${autoLogoutCfg.enabled ? 'Proteção ativa' : 'Desativado'}
          </span>
        </div>

        <div class="pref-session-grid">
          <div class="pref-toggle-row">
            <div>
              <strong>Desconectar automaticamente por inatividade</strong>
              <small>Quando desativado, sua conta permanece conectada até você clicar em "Sair da conta".</small>
            </div>
            <label class="lerp-switch" aria-label="Ativar logout automático por inatividade">
              <input type="checkbox" id="pref-autologout-enabled" ${autoLogoutCfg.enabled ? 'checked' : ''} />
              <span class="lerp-switch-track"></span>
            </label>
          </div>

          <div class="form-field pref-time-field ${autoLogoutCfg.enabled ? '' : 'is-disabled'}" id="pref-time-wrap">
            <label>Tempo sem atividade para encerrar sessão</label>
            <select id="pref-autologout-preset" ${autoLogoutCfg.enabled ? '' : 'disabled'}>
              ${AUTO_LOGOUT_PRESETS.map(
                (p) => `<option value="${esc(p.id)}" ${autoLogoutCfg.preset === p.id ? 'selected' : ''}>${esc(p.label)}</option>`
              ).join('')}
            </select>
          </div>
        </div>
        <div class="pref-saved-hint" id="pref-saved-hint"></div>
      </article>

      <!-- Card 3: Dados da Empresa & Emissão Fiscal (4 abas estilo Bling) -->
      <article class="card conta-empresa-card" style="grid-column: 1 / -1;">
        <div class="conta-empresa-head">
          <div>
            <h2 class="card-title">Dados da Empresa & Fiscal (PDF / NF-e / NFS-e)</h2>
            <p class="subtitle">
              As informações preenchidas aparecem no cabeçalho dos PDFs e preparam o LERP para emissão fiscal completa.
            </p>
          </div>
          <span class="conta-env-badge ${nfeAmbienteIni === 'producao' ? 'is-prod' : ''}" id="conta-env-badge">
            ${nfeAmbienteIni === 'producao' ? 'NF: Produção' : 'NF: Homologação'}
          </span>
        </div>

        <div class="cad-tabs conta-emp-tabs" role="tablist">
          <button type="button" class="cad-tab active" data-emp-tab="geral">
            <span class="material-symbols-rounded">storefront</span>
            <span>Dados Gerais</span>
          </button>
          <button type="button" class="cad-tab" data-emp-tab="endereco">
            <span class="material-symbols-rounded">location_on</span>
            <span>Endereço</span>
          </button>
          <button type="button" class="cad-tab" data-emp-tab="fiscal">
            <span class="material-symbols-rounded">account_balance</span>
            <span>Fiscal & Tributário</span>
          </button>
          <button type="button" class="cad-tab" data-emp-tab="nfe">
            <span class="material-symbols-rounded">receipt_long</span>
            <span>Notas Fiscais</span>
          </button>
        </div>

        <form id="form-dados-empresa">
          <!-- ABA 1: DADOS GERAIS -->
          <div class="cad-tab-panel active" data-emp-panel="geral">
            <div class="form-grid">
              <div class="form-field">
                <label>Nome Fantasia / Exibição no PDF *</label>
                <input name="nome" value="${esc(emp.nome || '')}" placeholder="Ex: Alho Nobre Temperos" />
              </div>
              <div class="form-field">
                <label>Razão Social (opcional)</label>
                <input name="razaoSocial" value="${esc(emp.razaoSocial || '')}" placeholder="Ex: Alho Nobre Alimentos LTDA" />
              </div>
              <div class="form-field">
                <label>Telefone / WhatsApp</label>
                <input name="telefone" id="emp-telefone" value="${esc(formatPhoneInitial(emp.telefone))}" placeholder="(11) 99999-9999" />
              </div>
              <div class="form-field">
                <label>E-mail comercial (opcional)</label>
                <input name="email" type="email" value="${esc(emp.email || '')}" placeholder="contato@suaempresa.com.br" />
              </div>
              <div class="form-field full">
                <label>Site ou Instagram (opcional)</label>
                <input name="site" value="${esc(emp.site || '')}" placeholder="Ex: @alhonobre ou www.alhonobre.com.br" />
              </div>
            </div>
          </div>

          <!-- ABA 2: ENDEREÇO -->
          <div class="cad-tab-panel" data-emp-panel="endereco">
            <div class="form-grid">
              <div class="form-field">
                <label>CEP (preenche automático)</label>
                <input name="cep" id="emp-cep" value="${esc(formatCepInitial(emp.cep))}" placeholder="00000-000" maxlength="9" />
                <span class="cep-status" id="emp-cep-status"></span>
              </div>
              <div class="form-field">
                <label>Bairro</label>
                <input name="bairro" id="emp-bairro" value="${esc(emp.bairro || '')}" placeholder="Bairro" />
              </div>

              <div class="form-row-split">
                <div class="form-field">
                  <label>Rua / Logradouro</label>
                  <input name="logradouro" id="emp-logradouro" value="${esc(logradouroIni)}" placeholder="Ex: Avenida Nicodemos de Carvalho" />
                </div>
                <div class="form-field">
                  <label>Número</label>
                  <input name="numero" id="emp-numero" value="${esc(emp.numero || '')}" placeholder="Ex: 120" />
                </div>
              </div>

              <div class="form-field">
                <label>Complemento</label>
                <input name="complemento" id="emp-complemento" value="${esc(emp.complemento || '')}" placeholder="Sala, loja, bloco..." />
              </div>
              <div class="form-field">
                <label>Cidade / UF</label>
                <div class="cad-city-row">
                  <input name="cidade" id="emp-cidade" value="${esc(emp.cidade || '')}" placeholder="Cidade" />
                  <input name="uf" id="emp-uf" value="${esc(emp.uf || '')}" placeholder="SP" maxlength="2" style="text-transform:uppercase;" />
                </div>
              </div>

              <div class="form-field full">
                <label>Código IBGE do Município (preenche automático pelo CEP)</label>
                <input name="codigoIbge" id="emp-ibge" value="${esc(emp.codigoIbge || '')}" placeholder="Ex: 3513009 (Cotia/SP)" maxlength="7" />
              </div>
            </div>
          </div>

          <!-- ABA 3: FISCAL & TRIBUTÁRIO -->
          <div class="cad-tab-panel" data-emp-panel="fiscal">
            <div class="form-grid">
              <div class="form-field">
                <label>CPF ou CNPJ</label>
                <input name="documento" id="emp-documento" value="${esc(formatDocInitial(emp.documento))}" placeholder="00.000.000/0001-00" maxlength="18" />
              </div>
              <div class="form-field">
                <label>Regime Tributário (CRT)</label>
                <select name="crt">
                  ${CRT_OPCOES.map(
                    (o) => `<option value="${esc(o)}" ${(emp.crt || CRT_OPCOES[0]) === o ? 'selected' : ''}>${esc(o)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="form-field">
                <label>Inscrição Estadual (IE)</label>
                <input name="ie" value="${esc(emp.ie || '')}" placeholder="Somente se possuir" />
              </div>
              <div class="form-field">
                <label>Inscrição Municipal (IM)</label>
                <input name="im" value="${esc(emp.im || '')}" placeholder="Opcional (necessário p/ NFS-e)" />
              </div>

              <div class="form-field">
                <label>CNAE Principal (opcional)</label>
                <input name="cnae" value="${esc(emp.cnae || '')}" placeholder="Ex: 1095-3/00" />
              </div>
              <div class="form-field">
                <label>Indicador de IE</label>
                <select name="indicadorIe">
                  ${INDICADOR_IE_OPCOES.map(
                    (o) => `<option value="${esc(o)}" ${(emp.indicadorIe || INDICADOR_IE_OPCOES[0]) === o ? 'selected' : ''}>${esc(o)}</option>`
                  ).join('')}
                </select>
              </div>
            </div>
          </div>

          <!-- ABA 4: NOTAS FISCAIS (CERTIFICADO A1 + NF-E / NFC-E + NFS-E) -->
          <div class="cad-tab-panel" data-emp-panel="nfe">
            <!-- Card do Certificado Digital A1 -->
            <div class="cert-card">
              <div class="cert-card-top">
                <div class="cert-card-title">
                  <span class="cert-icon-box">
                    <span class="material-symbols-rounded">verified_user</span>
                  </span>
                  <div>
                    <strong>Certificado Digital A1 (.pfx / .p12)</strong>
                    <small id="cert-file-label">${emp.certificadoNome ? esc(emp.certificadoNome) : 'Nenhum arquivo selecionado'}</small>
                  </div>
                </div>
                <span class="cert-status-pill ${certSt.cls}" id="cert-status-pill">${certSt.label}</span>
              </div>

              <div class="cert-card-grid">
                <div class="form-field">
                  <label>Selecionar arquivo A1 (.pfx / .p12)</label>
                  <div class="cert-upload-row">
                    <input type="file" id="emp-cert-file" accept=".pfx,.p12" hidden />
                    <input type="hidden" name="certificadoNome" id="emp-cert-nome" value="${esc(emp.certificadoNome || '')}" />
                    <button type="button" class="btn-secondary cert-pick-btn" id="btn-pick-cert">
                      <span class="material-symbols-rounded">upload_file</span>
                      ${emp.certificadoNome ? 'Trocar arquivo' : 'Escolher arquivo .pfx'}
                    </button>
                    <button type="button" class="icon-btn btn-danger-ghost" id="btn-clear-cert" title="Remover vínculo" style="${emp.certificadoNome ? '' : 'display:none;'}">
                      <span class="material-symbols-rounded">delete</span>
                    </button>
                  </div>
                </div>

                <div class="form-field">
                  <label>Validade do certificado (opcional)</label>
                  <input name="certificadoValidade" id="emp-cert-validade" type="date" value="${esc(emp.certificadoValidade || '')}" />
                </div>
              </div>

              <p class="cert-security-note">
                <span class="material-symbols-rounded">lock</span>
                Por segurança, o arquivo <code>.pfx</code> e a senha nunca são salvos no banco do navegador — o envio criptografado direto para a API fiscal será ativado na etapa de emissão SEFAZ.
              </p>
            </div>

            <!-- NF-e & NFC-e (Produtos) -->
            <div class="fiscal-subhead">
              <span class="material-symbols-rounded">inventory_2</span>
              <span>NF-e (mod. 55) & NFC-e (mod. 65) — Produtos</span>
            </div>

            <div class="form-grid">
              <div class="form-field">
                <label>Ambiente de Emissão</label>
                <select name="nfeAmbiente" id="emp-nfe-ambiente">
                  <option value="homologacao" ${nfeAmbienteIni === 'homologacao' ? 'selected' : ''}>Homologação (Testes — sem valor fiscal)</option>
                  <option value="producao" ${nfeAmbienteIni === 'producao' ? 'selected' : ''}>Produção (Notas válidas na SEFAZ)</option>
                </select>
              </div>
              <div class="form-field">
                <label>Natureza da Operação padrão</label>
                <input name="nfeNatureza" value="${esc(emp.nfeNatureza || 'Venda de mercadoria')}" placeholder="Ex: Venda de mercadoria" />
              </div>

              <div class="form-field">
                <label>Série NF-e (mod. 55)</label>
                <input name="nfeSerie" type="number" min="1" step="1" value="${esc(emp.nfeSerie ?? 1)}" />
              </div>
              <div class="form-field">
                <label>Próximo número NF-e</label>
                <input name="nfeProximoNumero" type="number" min="1" step="1" value="${esc(emp.nfeProximoNumero ?? 1)}" />
              </div>

              <div class="form-field">
                <label>Série NFC-e (mod. 65)</label>
                <input name="nfceSerie" type="number" min="1" step="1" value="${esc(emp.nfceSerie ?? 1)}" />
              </div>
              <div class="form-field">
                <label>Próximo número NFC-e</label>
                <input name="nfceProximoNumero" type="number" min="1" step="1" value="${esc(emp.nfceProximoNumero ?? 1)}" />
              </div>

              <div class="form-field">
                <label>ID Token CSC (NFC-e)</label>
                <input name="nfceIdToken" value="${esc(emp.nfceIdToken || '')}" placeholder="Ex: 000001" />
              </div>
              <div class="form-field">
                <label>Código CSC (NFC-e)</label>
                <input name="nfceCsc" value="${esc(emp.nfceCsc || '')}" placeholder="Token gerado na SEFAZ" />
              </div>

              <div class="form-field">
                <label>CFOP padrão (mesmo estado)</label>
                <input name="cfopPadrao" value="${esc(emp.cfopPadrao || '5102')}" placeholder="Ex: 5102" maxlength="4" />
              </div>
              <div class="form-field">
                <label>CFOP interestadual (fora do estado)</label>
                <input name="cfopInterestadual" value="${esc(emp.cfopInterestadual || '6102')}" placeholder="Ex: 6102" maxlength="4" />
              </div>
            </div>

            <!-- NFS-e (Serviços — Padrão Nacional) -->
            <div class="fiscal-subhead">
              <span class="material-symbols-rounded">design_services</span>
              <span>NFS-e (Serviços — Padrão Nacional)</span>
            </div>

            <div class="form-grid">
              <div class="form-field">
                <label>Série RPS / DPS</label>
                <input name="nfseSerie" value="${esc(emp.nfseSerie || '1')}" placeholder="Ex: 1" />
              </div>
              <div class="form-field">
                <label>Próximo número NFS-e / RPS</label>
                <input name="nfseProximoNumero" type="number" min="1" step="1" value="${esc(emp.nfseProximoNumero ?? 1)}" />
              </div>

              <div class="form-field">
                <label>Código de Tributação Nacional padrão</label>
                <input name="nfseCodigoTribPadrao" value="${esc(emp.nfseCodigoTribPadrao || '')}" placeholder="Ex: 04.16 ou 01.03" />
              </div>
              <div class="form-field">
                <label>Alíquota ISS padrão (%)</label>
                <input name="nfseAliquotaIss" type="number" min="0" max="5" step=".01" value="${emp.nfseAliquotaIss ?? ''}" placeholder="Ex: 2.00" />
              </div>

              <div class="form-field full">
                <label>Informações Complementares padrão na Nota Fiscal</label>
                <textarea name="nfeObsPadrao" rows="2" placeholder="Ex: Documento emitido por ME ou EPP optante pelo Simples Nacional...">${esc(emp.nfeObsPadrao || '')}</textarea>
              </div>
            </div>
          </div>

          <div class="conta-empresa-footer">
            <div class="auth-error" id="msg-empresa"></div>
            <button type="submit" class="btn-primary">Salvar dados da empresa</button>
          </div>
        </form>
      </article>
    </div>
  `;

  /* ---------- Abas da empresa ---------- */
  const empTabs = container.querySelectorAll('[data-emp-tab]');
  const empPanels = container.querySelectorAll('[data-emp-panel]');
  empTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.empTab;
      empTabs.forEach((t) => t.classList.toggle('active', t === tab));
      empPanels.forEach((p) => p.classList.toggle('active', p.dataset.empPanel === target));
    });
  });

    /* ---------- Preferências de inatividade (salva instantaneamente) ---------- */
  const toggleAutoLogout = container.querySelector('#pref-autologout-enabled');
  const presetAutoLogout = container.querySelector('#pref-autologout-preset');
  const timeWrap = container.querySelector('#pref-time-wrap');
  const prefBadge = container.querySelector('#pref-session-badge');
  const prefHint = container.querySelector('#pref-saved-hint');

  const saveSessionPref = () => {
    const enabled = Boolean(toggleAutoLogout?.checked);
    const preset = presetAutoLogout?.value || '2d';
    setAutoLogoutConfig({ enabled, preset });

    if (presetAutoLogout) presetAutoLogout.disabled = !enabled;
    timeWrap?.classList.toggle('is-disabled', !enabled);
    if (prefBadge) {
      prefBadge.textContent = enabled ? 'Proteção ativa' : 'Desativado';
      prefBadge.classList.toggle('is-prod', enabled);
    }
    if (prefHint) {
      const label = AUTO_LOGOUT_PRESETS.find((p) => p.id === preset)?.label || '2 dias';
      prefHint.textContent = enabled
        ? `Preferência salva: desconectar após ${label} sem atividade.`
        : 'Preferência salva: logout automático desativado neste dispositivo.';
      prefHint.classList.add('visible');
    }
  };

  toggleAutoLogout?.addEventListener('change', saveSessionPref);
  presetAutoLogout?.addEventListener('change', saveSessionPref);

  /* ---------- Badge dinâmico de ambiente NF ---------- */
  const envSelect = container.querySelector('#emp-nfe-ambiente');
  const envBadge = container.querySelector('#conta-env-badge');
  envSelect?.addEventListener('change', () => {
    const isProd = envSelect.value === 'producao';
    if (envBadge) {
      envBadge.textContent = isProd ? 'NF: Produção' : 'NF: Homologação';
      envBadge.classList.toggle('is-prod', isProd);
    }
  });

  /* ---------- Certificado Digital A1 (metadados seguros) ---------- */
  const certFileInput = container.querySelector('#emp-cert-file');
  const certNomeInput = container.querySelector('#emp-cert-nome');
  const certValInput = container.querySelector('#emp-cert-validade');
  const certLabel = container.querySelector('#cert-file-label');
  const certPill = container.querySelector('#cert-status-pill');
  const btnPickCert = container.querySelector('#btn-pick-cert');
  const btnClearCert = container.querySelector('#btn-clear-cert');

  function refreshCertUI() {
    const st = getCertStatus({
      certificadoNome: certNomeInput.value,
      certificadoValidade: certValInput.value,
    });
    if (certLabel) certLabel.textContent = certNomeInput.value || 'Nenhum arquivo selecionado';
    if (certPill) {
      certPill.textContent = st.label;
      certPill.className = `cert-status-pill ${st.cls}`;
    }
    if (btnClearCert) btnClearCert.style.display = certNomeInput.value ? '' : 'none';
    if (btnPickCert) {
      btnPickCert.innerHTML = `<span class="material-symbols-rounded">upload_file</span>${certNomeInput.value ? 'Trocar arquivo' : 'Escolher arquivo .pfx'}`;
    }
  }

  btnPickCert?.addEventListener('click', () => certFileInput?.click());
  certFileInput?.addEventListener('change', () => {
    const file = certFileInput.files?.[0];
    if (!file) return;
    certNomeInput.value = file.name;
    refreshCertUI();
  });
  certValInput?.addEventListener('change', refreshCertUI);
  btnClearCert?.addEventListener('click', () => {
    certNomeInput.value = '';
    certValInput.value = '';
    if (certFileInput) certFileInput.value = '';
    refreshCertUI();
  });

  /* ---------- Máscaras & CEP + IBGE automático da empresa ---------- */
  attachPhoneMask(container.querySelector('#emp-telefone'));
  attachCpfCnpjMask(container.querySelector('#emp-documento'));
  attachCepLookup(
    container.querySelector('#emp-cep'),
    {
      logradouro: container.querySelector('#emp-logradouro'),
      numero: container.querySelector('#emp-numero'),
      complemento: container.querySelector('#emp-complemento'),
      bairro: container.querySelector('#emp-bairro'),
      cidade: container.querySelector('#emp-cidade'),
      uf: container.querySelector('#emp-uf'),
      codigoIbge: container.querySelector('#emp-ibge'),
    },
    container.querySelector('#emp-cep-status')
  );

  /* ---------- Logout ---------- */
  container.querySelector('#btn-conta-logout')?.addEventListener('click', async () => {
    const ok = await uiConfirm({
      title: 'Sair da conta',
      message: 'Deseja realmente sair do sistema agora?',
      confirmText: 'Sair',
      danger: true,
      tone: 'logout',
    });
    if (ok) doLogout(false);
  });

  /* ---------- Alterar senha do usuário logado ---------- */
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

  /* ---------- Registrar novo usuário no Firebase ---------- */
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

  /* ---------- Salvar dados da empresa & fiscal ---------- */
  container.querySelector('#form-dados-empresa')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));

    const logradouro = (raw.logradouro || '').trim();
    const numero = (raw.numero || '').trim();
    const complemento = (raw.complemento || '').trim();
    const bairro = (raw.bairro || '').trim();
    const cidade = (raw.cidade || '').trim();
    const uf = (raw.uf || '').trim().toUpperCase();

    const p1 = [logradouro, numero ? `nº ${numero}` : '', complemento].filter(Boolean).join(', ');
    const p2 = [bairro, cidade && uf ? `${cidade}/${uf}` : cidade].filter(Boolean).join(' • ');
    const enderecoResumo = [p1, p2].filter(Boolean).join(' — ');

    db.empresa = {
      ...(db.empresa || {}),
      nome: (raw.nome || '').trim(),
      razaoSocial: (raw.razaoSocial || '').trim(),
      telefone: (raw.telefone || '').trim(),
      email: (raw.email || '').trim(),
      site: (raw.site || '').trim(),
      cep: (raw.cep || '').trim(),
      logradouro,
      numero,
      complemento,
      bairro,
      cidade,
      uf,
      endereco: enderecoResumo,
      codigoIbge: (raw.codigoIbge || '').replace(/\D/g, '').slice(0, 7),
      documento: (raw.documento || '').trim(),
      crt: raw.crt || CRT_OPCOES[0],
      ie: (raw.ie || '').trim(),
      im: (raw.im || '').trim(),
      cnae: (raw.cnae || '').trim(),
      indicadorIe: raw.indicadorIe || INDICADOR_IE_OPCOES[0],
      certificadoNome: (raw.certificadoNome || '').trim(),
      certificadoValidade: raw.certificadoValidade || '',
      nfeAmbiente: raw.nfeAmbiente || 'homologacao',
      nfeNatureza: (raw.nfeNatureza || '').trim(),
      nfeSerie: Number(raw.nfeSerie) || 1,
      nfeProximoNumero: Number(raw.nfeProximoNumero) || 1,
      nfceSerie: Number(raw.nfceSerie) || 1,
      nfceProximoNumero: Number(raw.nfceProximoNumero) || 1,
      nfceIdToken: (raw.nfceIdToken || '').trim(),
      nfceCsc: (raw.nfceCsc || '').trim(),
      cfopPadrao: (raw.cfopPadrao || '').replace(/\D/g, '').slice(0, 4),
      cfopInterestadual: (raw.cfopInterestadual || '').replace(/\D/g, '').slice(0, 4),
      nfseSerie: (raw.nfseSerie || '1').trim(),
      nfseProximoNumero: Number(raw.nfseProximoNumero) || 1,
      nfseCodigoTribPadrao: (raw.nfseCodigoTribPadrao || '').trim(),
      nfseAliquotaIss: raw.nfseAliquotaIss !== '' ? Number(raw.nfseAliquotaIss) : '',
      nfeObsPadrao: (raw.nfeObsPadrao || '').trim(),
    };

    saveState();

    const msgEl = container.querySelector('#msg-empresa');
    msgEl.textContent = 'Dados da empresa, certificado e configurações fiscais salvos com sucesso!';
    msgEl.style.color = 'var(--positive)';
    msgEl.style.background = 'var(--positive-bg)';
    msgEl.classList.add('visible');
  });
}