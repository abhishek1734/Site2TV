const urlInput = document.getElementById('urlInput');
const dropZone = document.getElementById('dropZone');
const clearUrlBtn = document.getElementById('clearUrlBtn');
const inspectBtn = document.getElementById('inspectBtn');
const inspectSpinner = document.getElementById('inspectSpinner');
const inspectBtnText = document.getElementById('inspectBtnText');
const inspectHint = document.getElementById('inspectHint');

const appNameInput = document.getElementById('appNameInput');
const iconFileInput = document.getElementById('iconFileInput');
const iconDropTarget = document.getElementById('iconDropTarget');
const chooseIconBtn = document.getElementById('chooseIconBtn');
const btnIconPreview = document.getElementById('btnIconPreview');
const btnUploadIcon = document.getElementById('btnUploadIcon');
const chooseIconLabel = document.getElementById('chooseIconLabel');
const resetIconBtn = document.getElementById('resetIconBtn');

const remoteNavToggle = document.getElementById('remoteNavToggle');
const desktopToggle = document.getElementById('desktopToggle');
const adblockToggle = document.getElementById('adblockToggle');

const buildForm = document.getElementById('buildForm');
const buildBtn = document.getElementById('buildBtn');
const buildSpinner = document.getElementById('buildSpinner');
const buildAndroidIcon = document.getElementById('buildAndroidIcon');
const buildBtnText = document.getElementById('buildBtnText');
const buildArrowIcon = document.getElementById('buildArrowIcon');
const buildProgressWrap = document.getElementById('buildProgressWrap');
const buildProgressText = document.getElementById('buildProgressText');

const errorBanner = document.getElementById('errorBanner');
const toolchainNotice = document.getElementById('toolchainNotice');
const toolchainPill = document.getElementById('toolchainPill');
const toolchainPillText = document.getElementById('toolchainPillText');

const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const mobileNavDrawer = document.getElementById('mobileNavDrawer');

const previewActiveTile = document.getElementById('previewActiveTile');
const previewName = document.getElementById('previewName');
const previewInitial = document.getElementById('previewInitial');
const previewIconImg = document.getElementById('previewIconImg');
const siteHeader = document.getElementById('siteHeader');

const resultBox = document.getElementById('resultBox');
const resultSize = document.getElementById('resultSize');
const savedHistoryBadge = document.getElementById('savedHistoryBadge');
const resultPackage = document.getElementById('resultPackage');
const downloadApkLink = document.getElementById('downloadApkLink');
const clearResultBtn = document.getElementById('clearResultBtn');
const shortUrlText = document.getElementById('shortUrlText');
const shortCodeText = document.getElementById('shortCodeText');
const copyUrlBtn = document.getElementById('copyUrlBtn');

const authLoginBtn = document.getElementById('authLoginBtn');
const authUserBar = document.getElementById('authUserBar');
const openHistoryBtn = document.getElementById('openHistoryBtn');
const historyCountBadge = document.getElementById('historyCountBadge');
const logoutBtn = document.getElementById('logoutBtn');
const mobileAuthBtn = document.getElementById('mobileAuthBtn');
const mobileHistoryBtn = document.getElementById('mobileHistoryBtn');
const mobileLogoutBtn = document.getElementById('mobileLogoutBtn');

const authModal = document.getElementById('authModal');
const authModalTitle = document.getElementById('authModalTitle');
const authTabSignIn = document.getElementById('authTabSignIn');
const authTabSignUp = document.getElementById('authTabSignUp');
const authSetupNotice = document.getElementById('authSetupNotice');
const googleAuthBtn = document.getElementById('googleAuthBtn');
const authForm = document.getElementById('authForm');
const authEmailInput = document.getElementById('authEmailInput');
const authPasswordInput = document.getElementById('authPasswordInput');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const authMessage = document.getElementById('authMessage');

const historyModal = document.getElementById('historyModal');
const historyUserEmail = document.getElementById('historyUserEmail');
const historyNotice = document.getElementById('historyNotice');
const historyList = document.getElementById('historyList');
const toastStack = document.getElementById('toastStack');

const OAUTH_PENDING_KEY = 'site2tv_oauth_pending';

let currentIconDataUrl = null;
let currentIconFileName = '';
let lastInspectedUrl = '';
let userClearedIconForUrl = '';
let lastPreviewKey = '';
let inspectRequestSeq = 0;
let inspectAbortController = null;
let activeInspectPromise = null;
let isBuilding = false;
let isInspecting = false;

let authEnabled = false;
let historyEnabled = false;
let supabaseClient = null;
let currentSession = null;
let knownUserId = null;
let authActionInFlight = false;
let authMode = 'signin';
let cachedHistoryItems = [];

function showToast(message, type = 'info', duration = 3800) {
  if (!toastStack || !message) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const icon = document.createElement('span');
  icon.className = 'toast-icon';
  icon.setAttribute('aria-hidden', 'true');
  if (type === 'success') {
    icon.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>';
  } else if (type === 'error') {
    icon.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>';
  } else {
    icon.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>';
  }

  const body = document.createElement('span');
  body.className = 'toast-body';
  body.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.innerHTML = '&times;';

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.classList.add('toast-leaving');
    setTimeout(() => toast.remove(), 190);
  };

  closeBtn.addEventListener('click', dismiss);
  toast.append(icon, body, closeBtn);
  toastStack.appendChild(toast);

  if (duration > 0) {
    setTimeout(dismiss, duration);
  }
}

function updateClearUrlVisibility() {
  if (!clearUrlBtn) return;
  clearUrlBtn.hidden = urlInput.value.length === 0;
}

function resetBuilderFields({ notify = true } = {}) {
  inspectRequestSeq += 1;
  if (inspectAbortController) {
    inspectAbortController.abort();
    inspectAbortController = null;
  }
  setInspectLoading(false);

  urlInput.value = '';
  appNameInput.value = '';
  appNameInput.dataset.autofilled = '1';

  currentIconDataUrl = null;
  currentIconFileName = '';
  iconFileInput.value = '';
  resetIconBtn.dataset.autofilled = '0';

  lastInspectedUrl = '';
  userClearedIconForUrl = '';
  activeInspectPromise = null;
  inspectHint.hidden = true;
  inspectHint.textContent = '';
  showError('');

  if (remoteNavToggle) remoteNavToggle.checked = true;
  desktopToggle.checked = true;
  if (adblockToggle) adblockToggle.checked = true;

  resultBox.hidden = true;
  savedHistoryBadge.hidden = true;
  resultSize.textContent = '';
  resultPackage.textContent = '';
  downloadApkLink.setAttribute('href', '#');
  downloadApkLink.removeAttribute('download');
  shortUrlText.textContent = '';
  shortCodeText.textContent = '';

  updatePreview();
  updateClearUrlVisibility();
  urlInput.focus();

  if (notify) {
    showToast('Link cleared and fields reset.', 'info');
  }
}

function updatePreview() {
  const name = appNameInput.value.trim() || 'My Web TV';
  previewName.textContent = name;
  previewInitial.textContent = (name[0] || 'M').toUpperCase();

  if (currentIconDataUrl) {
    previewIconImg.src = currentIconDataUrl;
    previewIconImg.hidden = false;
    previewInitial.hidden = true;

    btnIconPreview.src = currentIconDataUrl;
    btnIconPreview.hidden = false;
    btnUploadIcon.toggleAttribute('hidden', true);
    chooseIconLabel.textContent = currentIconFileName || 'Replace Custom Icon';
    resetIconBtn.hidden = false;
  } else {
    previewIconImg.hidden = true;
    previewIconImg.removeAttribute('src');
    previewInitial.hidden = false;

    btnIconPreview.hidden = true;
    btnIconPreview.removeAttribute('src');
    btnUploadIcon.toggleAttribute('hidden', false);
    chooseIconLabel.textContent = 'Upload Custom Icon';
    resetIconBtn.hidden = true;
  }

  const nextPreviewKey = `${name}::${currentIconDataUrl || ''}`;
  if (lastPreviewKey && lastPreviewKey !== nextPreviewKey && previewActiveTile) {
    previewActiveTile.classList.remove('tv-tile-pulse');
    void previewActiveTile.offsetWidth;
    previewActiveTile.classList.add('tv-tile-pulse');
  }
  lastPreviewKey = nextPreviewKey;
}

function showError(msg) {
  if (!msg) {
    errorBanner.hidden = true;
    errorBanner.textContent = '';
    return;
  }
  errorBanner.textContent = msg;
  errorBanner.hidden = false;
}

async function readJsonSafe(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function setInspectLoading(loading) {
  isInspecting = loading;
  inspectBtn.disabled = loading;
  inspectSpinner.hidden = !loading;
  inspectBtnText.textContent = loading ? 'Detecting...' : 'Detect';
}

function setBuildLoading(loading, progressMsg = '') {
  isBuilding = loading;
  buildBtn.disabled = loading;
  buildSpinner.hidden = !loading;
  buildAndroidIcon.toggleAttribute('hidden', loading);
  buildArrowIcon.toggleAttribute('hidden', loading);
  buildBtnText.textContent = loading ? 'Generating your APK' : 'Generate your APK';
  buildProgressWrap.hidden = !loading;
  if (progressMsg) {
    buildProgressText.textContent = progressMsg;
  }
}

async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await readJsonSafe(res);
    if (!res.ok || !data) {
      throw new Error('Invalid health payload');
    }
    if (data.ready) {
      toolchainPillText.textContent = 'APK Builder Ready';
      toolchainPill.className = 'status-pill status-ready';
      toolchainNotice.hidden = true;
    } else {
      const missing = [];
      if (!data.hasTemplate) missing.push('template.apk');
      if (data.tools) {
        for (const [k, ok] of Object.entries(data.tools)) {
          if (!ok) missing.push(k);
        }
      }
      toolchainPillText.textContent = 'Preview Mode';
      toolchainPill.className = 'status-pill status-warn';
      if (data.mode === 'github-actions') {
        toolchainNotice.innerHTML =
          `URL detection &amp; TV preview are active. Missing Vercel configuration: <code>${(data.missing || []).join(', ')}</code>.`;
      } else {
        toolchainNotice.innerHTML =
          `URL detection &amp; TV preview are active. To build real <code>.apk</code> files, run via Docker or provide: <code>${missing.join(', ')}</code>.`;
      }
      toolchainNotice.hidden = false;
    }

    await initAuth(data);
  } catch {
    toolchainPillText.textContent = 'Server Offline';
    toolchainPill.className = 'status-pill status-offline';
  }
}

async function inspectUrl() {
  const raw = urlInput.value.trim();
  if (!raw) return;
  if (raw === lastInspectedUrl) {
    return activeInspectPromise || undefined;
  }

  const reqId = ++inspectRequestSeq;
  if (inspectAbortController) {
    inspectAbortController.abort();
  }
  const controller = new AbortController();
  inspectAbortController = controller;
  lastInspectedUrl = raw;

  showError('');
  setInspectLoading(true);
  const promise = (async () => {
    try {
      const res = await fetch('/api/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: raw }),
        signal: controller.signal
      });
      const data = await readJsonSafe(res);
      if (reqId !== inspectRequestSeq) return;
      if (!res.ok || !data) {
        showError(data?.error || `Server returned HTTP ${res.status} while inspecting URL.`);
        return;
      }

      urlInput.value = data.url;
      lastInspectedUrl = data.url;
      updateClearUrlVisibility();

      if (!appNameInput.value.trim() || appNameInput.dataset.autofilled === '1') {
        appNameInput.value = data.appName;
        appNameInput.dataset.autofilled = '1';
      }
      if (!currentIconDataUrl || resetIconBtn.dataset.autofilled === '1') {
        if (userClearedIconForUrl !== raw && userClearedIconForUrl !== data.url) {
          currentIconDataUrl = data.iconDataUrl || null;
          currentIconFileName = data.iconDataUrl ? 'Detected Site Icon' : '';
          resetIconBtn.dataset.autofilled = '1';
        }
      }

      inspectHint.textContent = data.isLocalNetwork
        ? 'Local network address detected — skipped server icon fetch; app will load directly on your TV LAN.'
        : 'Website metadata detected! Customize the name or icon below if you like.';
      inspectHint.hidden = false;
      updatePreview();
    } catch (err) {
      if (err?.name === 'AbortError' || reqId !== inspectRequestSeq) return;
      showError('Network error while inspecting URL.');
    } finally {
      if (inspectAbortController === controller) {
        inspectAbortController = null;
      }
      if (activeInspectPromise === promise) {
        activeInspectPromise = null;
      }
      if (reqId === inspectRequestSeq) {
        setInspectLoading(false);
      }
    }
  })();

  activeInspectPromise = promise;
  return promise;
}

function loadIconFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showError('Please choose a valid PNG, JPG, WebP, or SVG image.');
    return;
  }
  showError('');
  const reader = new FileReader();
  reader.onload = () => {
    currentIconDataUrl = String(reader.result || '');
    currentIconFileName = file.name || 'Custom Icon';
    userClearedIconForUrl = '';
    resetIconBtn.dataset.autofilled = '0';
    updatePreview();
  };
  reader.readAsDataURL(file);
}

appNameInput.addEventListener('input', () => {
  appNameInput.dataset.autofilled = '0';
  updatePreview();
});

urlInput.addEventListener('input', () => {
  if (urlInput.value.trim() !== userClearedIconForUrl) {
    userClearedIconForUrl = '';
  }
  updateClearUrlVisibility();
});

urlInput.addEventListener('paste', () => {
  setTimeout(() => {
    updateClearUrlVisibility();
    inspectUrl();
  }, 60);
});

clearUrlBtn.addEventListener('click', () => {
  resetBuilderFields({ notify: true });
});

clearResultBtn.addEventListener('click', () => {
  resetBuilderFields({ notify: true });
  dropZone.scrollIntoView({ behavior: 'smooth', block: 'center' });
});

urlInput.addEventListener('blur', () => {
  if (urlInput.value.trim()) inspectUrl();
});

inspectBtn.addEventListener('click', inspectUrl);

// Support drag-and-drop URLs onto the URL bar
['dragenter', 'dragover'].forEach((evt) => {
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });
});

['dragleave', 'drop'].forEach((evt) => {
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
  });
});

dropZone.addEventListener('drop', (e) => {
  const dropped =
    e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '';
  const firstLine = dropped
    .split(/\r?\n/)
    .find((line) => line.trim() && !line.startsWith('#'));
  if (firstLine) {
    urlInput.value = firstLine.trim();
    lastInspectedUrl = '';
    updateClearUrlVisibility();
    inspectUrl();
  }
});

// Custom icon click & drag-and-drop upload
chooseIconBtn.addEventListener('click', () => iconFileInput.click());

iconFileInput.addEventListener('change', () => {
  const file = iconFileInput.files?.[0];
  if (file) loadIconFile(file);
});

['dragenter', 'dragover'].forEach((evt) => {
  iconDropTarget.addEventListener(evt, (e) => {
    e.preventDefault();
    iconDropTarget.classList.add('drag-over');
  });
});

['dragleave', 'drop'].forEach((evt) => {
  iconDropTarget.addEventListener(evt, (e) => {
    e.preventDefault();
    iconDropTarget.classList.remove('drag-over');
  });
});

iconDropTarget.addEventListener('drop', (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (file) loadIconFile(file);
});

resetIconBtn.addEventListener('click', () => {
  currentIconDataUrl = null;
  currentIconFileName = '';
  iconFileInput.value = '';
  userClearedIconForUrl = urlInput.value.trim();
  resetIconBtn.dataset.autofilled = '0';
  updatePreview();
});

function renderBuildResult(data) {
  const mb = (data.sizeBytes / (1024 * 1024)).toFixed(2);
  resultSize.textContent = `${mb} MB`;
  savedHistoryBadge.hidden = !data.savedToHistory;
  resultPackage.textContent = data.packageId ? `Package: ${data.packageId}` : 'Signed Android TV APK';
  downloadApkLink.href = data.downloadPath;
  downloadApkLink.setAttribute('download', data.filename || 'Site2TV-tv.apk');
  shortUrlText.textContent = data.downloadUrl;
  shortCodeText.textContent = data.code;
  resultBox.hidden = false;
  requestAnimationFrame(() => {
    const prefersReduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    resultBox.scrollIntoView({
      behavior: prefersReduced ? 'auto' : 'smooth',
      block: 'center'
    });
  });
  if (data.savedToHistory && currentSession) {
    loadHistory(false);
  }
}

async function compactIconForDispatch(dataUrl) {
  if (!dataUrl) return null;
  const isPng = dataUrl.startsWith('data:image/png;base64,');
  if (isPng && dataUrl.length <= 36_000) return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      for (const size of [128, 96, 72, 64, 48]) {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.drawImage(img, 0, 0, size, size);
        const out = canvas.toDataURL('image/png');
        if (out.length <= 42_000) {
          return resolve(out);
        }
      }
      resolve(null);
    };
    img.onerror = () => resolve(dataUrl.length <= 42_000 ? dataUrl : null);
    img.src = dataUrl;
  });
}

async function pollBuildStatus({ buildId, runId, url, appName, enableMouseCursor, desktopMode }) {
  let currentRunId = runId || '';
  const maxAttempts = 80; // ~4 minutes at 3s intervals

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    const qs = new URLSearchParams();
    if (currentRunId) qs.set('run_id', currentRunId);
    if (buildId) qs.set('build_id', buildId);
    if (url) qs.set('url', url);
    if (appName) qs.set('app_name', appName);
    qs.set('mouse', String(enableMouseCursor !== false));
    qs.set('desktop', String(desktopMode !== false));

    const headers = {};
    if (currentSession?.access_token) {
      headers.Authorization = `Bearer ${currentSession.access_token}`;
    }

    const res = await fetch(`/api/status?${qs.toString()}`, { headers });
    const data = await readJsonSafe(res);
    if (!res.ok || !data) {
      throw new Error(data?.error || `Status check failed (HTTP ${res.status}).`);
    }

    if (data.runId) currentRunId = data.runId;

    if (data.status === 'queued') {
      buildProgressText.textContent = 'Queued on GitHub Actions builder...';
    } else if (data.status === 'in_progress') {
      buildProgressText.textContent = 'Building & signing Android TV APK on GitHub...';
    } else if (data.status === 'completed') {
      if (data.conclusion === 'success' && data.downloadPath) {
        return data;
      }
      throw new Error(data.error || `GitHub Actions build ${data.conclusion || 'failed'}.`);
    }
  }

  throw new Error('Build timed out waiting for GitHub Actions.');
}

// Form submission & APK build
buildForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isBuilding) return;

  showError('');
  resultBox.hidden = true;

  const url = urlInput.value.trim();
  if (!url) {
    showError('Please enter or drop a website URL.');
    urlInput.focus();
    return;
  }

  setBuildLoading(true, 'Preparing Android TV app configuration...');
  const stepTimer = setTimeout(() => {
    if (isBuilding && buildProgressText.textContent.startsWith('Preparing')) {
      buildProgressText.textContent = 'Patching TV banner and signing Android TV APK...';
    }
  }, 1500);

  try {
    if (activeInspectPromise) {
      await activeInspectPromise;
    } else if (!currentIconDataUrl && userClearedIconForUrl !== url && url !== lastInspectedUrl) {
      buildProgressText.textContent = 'Detecting website metadata and icon...';
      await inspectUrl();
      showError('');
    }
    const resolvedUrl = urlInput.value.trim() || url;
    const iconPayload = await compactIconForDispatch(currentIconDataUrl);
    const useRemoteNav = remoteNavToggle ? remoteNavToggle.checked : true;
    const res = await fetch('/api/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: resolvedUrl,
        appName: appNameInput.value.trim(),
        iconDataUrl: iconPayload,
        remoteNavigation: useRemoteNav,
        enableMouseCursor: false,
        desktopMode: desktopToggle.checked,
        blockAds: adblockToggle ? adblockToggle.checked : true
      })
    });
    const data = await readJsonSafe(res);
    if (!res.ok || !data) {
      showError(data?.error || `Server returned HTTP ${res.status}. Please retry in a few seconds.`);
      return;
    }

    if (data.status === 'queued') {
      buildProgressText.textContent = 'Triggered GitHub Actions build (~45–90s)...';
      const completed = await pollBuildStatus({
        buildId: data.buildId,
        runId: data.runId,
        url: data.url,
        appName: data.appName,
        enableMouseCursor: false,
        desktopMode: desktopToggle.checked,
        blockAds: adblockToggle ? adblockToggle.checked : true
      });
      renderBuildResult(completed);
    } else {
      renderBuildResult(data);
    }
  } catch (err) {
    showError(err?.message || 'Failed to reach the Site2TV server.');
  } finally {
    clearTimeout(stepTimer);
    setBuildLoading(false);
  }
});

copyUrlBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shortUrlText.textContent || '');
    copyUrlBtn.textContent = 'Copied!';
    setTimeout(() => {
      copyUrlBtn.textContent = 'Copy';
    }, 1500);
  } catch {
    copyUrlBtn.textContent = 'Copy manually';
  }
});

// Mobile menu drawer
mobileMenuBtn.addEventListener('click', () => {
  const expanded = mobileMenuBtn.getAttribute('aria-expanded') === 'true';
  mobileMenuBtn.setAttribute('aria-expanded', String(!expanded));
  mobileNavDrawer.hidden = expanded;
});

mobileNavDrawer.querySelectorAll('a').forEach((link) => {
  link.addEventListener('click', () => {
    mobileMenuBtn.setAttribute('aria-expanded', 'false');
    mobileNavDrawer.hidden = true;
  });
});

// FAQ accordion with smooth Grid height expand & collapse
const faqCloseCleanups = new WeakMap();
const prefersReducedFaqMotion = () =>
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

document.querySelectorAll('.faq-trigger').forEach((trigger) => {
  trigger.addEventListener('click', () => {
    const panelId = trigger.getAttribute('aria-controls');
    const panel = panelId ? document.getElementById(panelId) : null;
    if (!panel) return;

    const cleanup = faqCloseCleanups.get(panel);
    if (cleanup) {
      cleanup();
      faqCloseCleanups.delete(panel);
    }

    const isExpanded = trigger.getAttribute('aria-expanded') === 'true';
    const nextExpanded = !isExpanded;
    trigger.setAttribute('aria-expanded', String(nextExpanded));

    if (prefersReducedFaqMotion()) {
      panel.classList.toggle('is-open', nextExpanded);
      panel.hidden = !nextExpanded;
      return;
    }

    if (nextExpanded) {
      panel.hidden = false;
      // Force initial collapsed grid frame before expanding to 1fr
      void panel.offsetHeight;
      panel.classList.add('is-open');
    } else {
      panel.classList.remove('is-open');
      const finishCollapse = () => {
        if (trigger.getAttribute('aria-expanded') === 'false') {
          panel.hidden = true;
        }
        faqCloseCleanups.delete(panel);
      };
      const onEnd = (e) => {
        if (e.target === panel && e.propertyName === 'grid-template-rows') {
          clearTimeout(fallbackTimer);
          panel.removeEventListener('transitionend', onEnd);
          finishCollapse();
        }
      };
      const fallbackTimer = setTimeout(() => {
        panel.removeEventListener('transitionend', onEnd);
        finishCollapse();
      }, 380);
      panel.addEventListener('transitionend', onEnd);
      faqCloseCleanups.set(panel, () => {
        clearTimeout(fallbackTimer);
        panel.removeEventListener('transitionend', onEnd);
      });
    }
  });
});

// Auth & Account History
function openModal(modalEl) {
  modalEl.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeModal(modalEl) {
  modalEl.hidden = true;
  if (authModal.hidden && historyModal.hidden) {
    document.body.style.overflow = '';
  }
}

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = document.getElementById(btn.getAttribute('data-close-modal'));
    if (target) closeModal(target);
  });
});

[authModal, historyModal].forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal(backdrop);
  });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!authModal.hidden) closeModal(authModal);
    if (!historyModal.hidden) closeModal(historyModal);
  }
});

function showAuthMessage(msg, type = 'error') {
  if (!msg) {
    authMessage.hidden = true;
    authMessage.textContent = '';
    return;
  }
  authMessage.textContent = msg;
  authMessage.className = `alert ${type === 'success' ? 'alert-success' : 'alert-error'}`;
  authMessage.hidden = false;
}

function setAuthMode(mode) {
  authMode = mode;
  const isSignUp = mode === 'signup';
  authTabSignIn.classList.toggle('active', !isSignUp);
  authTabSignUp.classList.toggle('active', isSignUp);
  authTabSignIn.setAttribute('aria-selected', String(!isSignUp));
  authTabSignUp.setAttribute('aria-selected', String(isSignUp));
  authModalTitle.textContent = isSignUp ? 'Create your Site2TV account' : 'Sign in to Site2TV';
  authSubmitBtn.textContent = isSignUp ? 'Create account' : 'Log in';
  authPasswordInput.setAttribute('autocomplete', isSignUp ? 'new-password' : 'current-password');
  showAuthMessage('');
}

authTabSignIn.addEventListener('click', () => setAuthMode('signin'));
authTabSignUp.addEventListener('click', () => setAuthMode('signup'));

function updateAuthUi() {
  const signedIn = Boolean(currentSession?.user);
  authLoginBtn.hidden = signedIn;
  authUserBar.hidden = !signedIn;
  mobileAuthBtn.hidden = signedIn;
  mobileHistoryBtn.hidden = !signedIn;
  mobileLogoutBtn.hidden = !signedIn;

  if (signedIn) {
    historyUserEmail.textContent = currentSession.user.email || 'Signed-in account';
  } else {
    historyUserEmail.textContent = '';
    historyCountBadge.hidden = true;
    historyCountBadge.textContent = '0';
  }
}

async function initAuth(healthData) {
  authEnabled = Boolean(healthData?.authEnabled && healthData?.supabaseUrl && healthData?.supabaseAnonKey);
  historyEnabled = Boolean(healthData?.historyEnabled);
  authSetupNotice.hidden = authEnabled;
  googleAuthBtn.disabled = !authEnabled;
  authSubmitBtn.disabled = !authEnabled;

  if (!authEnabled) {
    updateAuthUi();
    return;
  }

  try {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    supabaseClient = createClient(healthData.supabaseUrl, healthData.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });

    let oauthPending = false;
    try {
      oauthPending = sessionStorage.getItem(OAUTH_PENDING_KEY) === '1';
      sessionStorage.removeItem(OAUTH_PENDING_KEY);
    } catch {
      oauthPending = false;
    }

    const { data } = await supabaseClient.auth.getSession();
    currentSession = data?.session || null;
    knownUserId = currentSession?.user?.id || null;
    updateAuthUi();
    if (currentSession) {
      if (oauthPending) {
        showToast(`Signed in as ${currentSession.user?.email || 'your account'}`, 'success');
      }
      loadHistory(false);
    }

    supabaseClient.auth.onAuthStateChange((event, session) => {
      const prevUserId = knownUserId;
      currentSession = session || null;
      knownUserId = currentSession?.user?.id || null;
      updateAuthUi();
      if (currentSession) {
        closeModal(authModal);
        loadHistory(false);
        if (event === 'SIGNED_IN' && !prevUserId && !authActionInFlight) {
          try {
            sessionStorage.removeItem(OAUTH_PENDING_KEY);
          } catch {
            // ignore storage failures
          }
          showToast(`Signed in as ${currentSession.user?.email || 'your account'}`, 'success');
        }
      } else {
        cachedHistoryItems = [];
      }
    });
  } catch {
    authSetupNotice.hidden = false;
    authSetupNotice.textContent = 'Could not load authentication client. Please try refreshing.';
  }
}

function openAuthModal() {
  setAuthMode('signin');
  openModal(authModal);
}

authLoginBtn.addEventListener('click', openAuthModal);
mobileAuthBtn.addEventListener('click', () => {
  mobileMenuBtn.setAttribute('aria-expanded', 'false');
  mobileNavDrawer.hidden = true;
  openAuthModal();
});

googleAuthBtn.addEventListener('click', async () => {
  if (!supabaseClient) return;
  showAuthMessage('');
  googleAuthBtn.disabled = true;
  try {
    try {
      sessionStorage.setItem(OAUTH_PENDING_KEY, '1');
    } catch {
      // ignore storage failures
    }
    showToast('Redirecting to Google sign-in...', 'info', 2500);
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin
      }
    });
    if (error) {
      try {
        sessionStorage.removeItem(OAUTH_PENDING_KEY);
      } catch {
        // ignore
      }
      showAuthMessage(error.message || 'Could not start Google sign in.');
      showToast(error.message || 'Could not start Google sign in.', 'error');
    }
  } finally {
    googleAuthBtn.disabled = false;
  }
});

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!supabaseClient) return;
  showAuthMessage('');

  const email = authEmailInput.value.trim();
  const password = authPasswordInput.value;
  if (!email || password.length < 6) {
    showAuthMessage('Enter a valid email and a password of at least 6 characters.');
    return;
  }

  authSubmitBtn.disabled = true;
  authSubmitBtn.textContent = authMode === 'signup' ? 'Creating account...' : 'Signing in...';
  authActionInFlight = true;
  try {
    if (authMode === 'signup') {
      const { data, error } = await supabaseClient.auth.signUp({ email, password });
      if (error) {
        showAuthMessage(error.message || 'Sign up failed.');
        showToast(error.message || 'Sign up failed.', 'error');
        return;
      }
      if (data?.session) {
        currentSession = data.session;
        knownUserId = data.session.user?.id || null;
        updateAuthUi();
        closeModal(authModal);
        showToast(`Account created! Welcome, ${data.session.user?.email || email}.`, 'success');
      } else {
        showAuthMessage('Account created! Check your email to confirm your address, then log in.', 'success');
        showToast('Account created! Check your email to confirm your address.', 'info', 5000);
      }
    } else {
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) {
        showAuthMessage(error.message || 'Invalid email or password.');
        showToast(error.message || 'Invalid email or password.', 'error');
        return;
      }
      currentSession = data?.session || null;
      knownUserId = currentSession?.user?.id || null;
      updateAuthUi();
      closeModal(authModal);
      showToast(`Signed in as ${data?.user?.email || email}`, 'success');
    }
  } finally {
    authActionInFlight = false;
    authSubmitBtn.disabled = false;
    authSubmitBtn.textContent = authMode === 'signup' ? 'Create account' : 'Log in';
  }
});

async function signOutUser() {
  if (!supabaseClient) return;
  authActionInFlight = true;
  logoutBtn.disabled = true;
  mobileLogoutBtn.disabled = true;
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) {
      showToast(error.message || 'Could not log out.', 'error');
      return;
    }
    currentSession = null;
    knownUserId = null;
    cachedHistoryItems = [];
    updateAuthUi();
    closeModal(historyModal);
    showToast('You have been logged out.', 'info');
  } finally {
    authActionInFlight = false;
    logoutBtn.disabled = false;
    mobileLogoutBtn.disabled = false;
  }
}

logoutBtn.addEventListener('click', signOutUser);
mobileLogoutBtn.addEventListener('click', () => {
  mobileMenuBtn.setAttribute('aria-expanded', 'false');
  mobileNavDrawer.hidden = true;
  signOutUser();
});

function renderHistoryItems(items) {
  historyList.innerHTML = '';
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = 'No saved APKs yet. Generate an Android TV app while signed in to save it here forever.';
    historyList.appendChild(empty);
    return;
  }

  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'history-item';

    const main = document.createElement('div');
    main.className = 'history-item-main';

    const badge = document.createElement('div');
    badge.className = 'history-item-badge';
    badge.textContent = (item.appName?.[0] || 'T').toUpperCase();

    const info = document.createElement('div');
    info.className = 'history-item-info';

    const title = document.createElement('strong');
    title.textContent = item.appName || 'Site2TV App';

    const urlEl = document.createElement('span');
    urlEl.className = 'history-item-url';
    urlEl.textContent = item.url || '';

    const meta = document.createElement('span');
    meta.className = 'history-item-meta';
    const mb = ((item.sizeBytes || 0) / (1024 * 1024)).toFixed(2);
    const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '';
    meta.textContent = `${mb} MB${dateStr ? ` · ${dateStr}` : ''}`;

    info.append(title, urlEl, meta);
    main.append(badge, info);

    const actions = document.createElement('div');
    actions.className = 'history-item-actions';

    if (item.downloadUrl) {
      const dl = document.createElement('a');
      dl.className = 'btn-hist btn-hist-primary';
      dl.href = item.downloadUrl;
      dl.setAttribute('download', item.filename || 'Site2TV-tv.apk');
      dl.textContent = 'Download';
      actions.appendChild(dl);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn-hist';
      copyBtn.textContent = 'Copy link';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(item.downloadUrl);
          copyBtn.textContent = 'Copied!';
          setTimeout(() => {
            copyBtn.textContent = 'Copy link';
          }, 1500);
        } catch {
          copyBtn.textContent = 'Failed';
        }
      });
      actions.appendChild(copyBtn);
    }

    const rebuildBtn = document.createElement('button');
    rebuildBtn.type = 'button';
    rebuildBtn.className = 'btn-hist';
    rebuildBtn.textContent = 'Load';
    rebuildBtn.title = 'Load settings into builder';
    rebuildBtn.addEventListener('click', () => {
      urlInput.value = item.url || '';
      appNameInput.value = item.appName || '';
      if (remoteNavToggle) {
        remoteNavToggle.checked =
          item.remoteNavigation !== undefined
            ? item.remoteNavigation !== false
            : item.enableMouseCursor !== true;
      }
      desktopToggle.checked = item.desktopMode !== false;
      if (adblockToggle) adblockToggle.checked = item.blockAds !== false;
      lastInspectedUrl = item.url || '';
      updateClearUrlVisibility();
      updatePreview();
      closeModal(historyModal);
      showToast(`Loaded "${item.appName || 'App'}" into builder.`, 'info');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    actions.appendChild(rebuildBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-hist btn-hist-danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!currentSession?.access_token) return;
      delBtn.disabled = true;
      delBtn.textContent = '...';
      try {
        const res = await fetch(`/api/history?id=${encodeURIComponent(item.id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${currentSession.access_token}` }
        });
        if (res.ok) {
          await loadHistory(true);
        }
      } finally {
        delBtn.disabled = false;
      }
    });
    actions.appendChild(delBtn);

    card.append(main, actions);
    historyList.appendChild(card);
  }
}

async function loadHistory(renderIntoModal = true) {
  if (!currentSession?.access_token) return;
  if (renderIntoModal) {
    historyNotice.hidden = true;
    historyList.innerHTML = '<div class="history-empty">Loading your saved TV apps...</div>';
  }
  try {
    const res = await fetch('/api/history', {
      headers: { Authorization: `Bearer ${currentSession.access_token}` }
    });
    const data = await readJsonSafe(res);
    if (!res.ok || !data) {
      if (renderIntoModal) {
        historyNotice.className = 'alert alert-warn';
        historyNotice.textContent = data?.error || 'Could not load APK history.';
        historyNotice.hidden = false;
        historyList.innerHTML = '';
      }
      return;
    }
    cachedHistoryItems = Array.isArray(data.items) ? data.items : [];
    historyCountBadge.textContent = String(cachedHistoryItems.length);
    historyCountBadge.hidden = cachedHistoryItems.length === 0;
    if (renderIntoModal) {
      renderHistoryItems(cachedHistoryItems);
    }
  } catch {
    if (renderIntoModal) {
      historyNotice.className = 'alert alert-error';
      historyNotice.textContent = 'Network error while loading history.';
      historyNotice.hidden = false;
      historyList.innerHTML = '';
    }
  }
}

openHistoryBtn.addEventListener('click', () => {
  openModal(historyModal);
  loadHistory(true);
});

mobileHistoryBtn.addEventListener('click', () => {
  mobileMenuBtn.setAttribute('aria-expanded', 'false');
  mobileNavDrawer.hidden = true;
  openModal(historyModal);
  loadHistory(true);
});

function initScrollMotion() {
  const revealNodes = Array.from(document.querySelectorAll('[data-reveal]'));
  if (!revealNodes.length) return;

  for (const el of revealNodes) {
    const delay = Number(el.dataset.delay || 0);
    if (delay > 0) {
      el.style.setProperty('--reveal-delay', `${delay}ms`);
    }
  }

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const markVisible = (el) => {
    if (el.classList.contains('is-visible')) return;
    el.classList.add('is-visible');
    if (el.classList.contains('step-card') || el.classList.contains('feature-card')) {
      const delay = Number(el.dataset.delay || 0);
      setTimeout(() => el.classList.add('reveal-settled'), delay + 680);
    }
  };

  if (reducedMotion || !('IntersectionObserver' in window)) {
    for (const el of revealNodes) markVisible(el);
    return;
  }

  const deferredNodes = revealNodes.filter((el) => !el.hasAttribute('data-reveal-immediate'));

  const revealPassedElements = () => {
    const triggerBottom = window.innerHeight * 0.92;
    for (const el of deferredNodes) {
      if (el.classList.contains('is-visible')) continue;
      const rect = el.getBoundingClientRect();
      // Reveal when element enters viewport cleanly or sits above current scroll offset
      if (rect.top <= triggerBottom && rect.height >= 0) {
        markVisible(el);
      }
    }
  };

  const elObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting || entry.boundingClientRect.top < 0) {
          markVisible(entry.target);
          elObserver.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.12, rootMargin: '0px 0px -10% 0px' }
  );

  for (const el of deferredNodes) {
    elObserver.observe(el);
  }

  // Hero cascades immediately on reload; below-the-fold sections wait until scrolled into view
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      for (const el of document.querySelectorAll('[data-reveal][data-reveal-immediate]')) {
        markVisible(el);
      }
      if (window.scrollY > 40) {
        revealPassedElements();
      }
    });
  });

  window.addEventListener('scroll', revealPassedElements, { passive: true });
  window.addEventListener('hashchange', () => setTimeout(revealPassedElements, 60));
}

function initHeaderScrollState() {
  if (!siteHeader) return;
  const syncHeader = () => {
    siteHeader.classList.toggle('is-scrolled', window.scrollY > 12);
  };
  syncHeader();
  window.addEventListener('scroll', syncHeader, { passive: true });
}

function initInteractiveGlassLighting() {
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches;
  if (reducedMotion || !finePointer) return;

  const surfaces = document.querySelectorAll('[data-glass-interactive]');
  for (const el of surfaces) {
    let rafId = 0;
    let targetX = 14;
    let targetY = 8;
    let currentX = 14;
    let currentY = 8;
    let active = false;

    const tick = () => {
      currentX += (targetX - currentX) * 0.22;
      currentY += (targetY - currentY) * 0.22;
      el.style.setProperty('--glass-light-x', `${currentX.toFixed(2)}%`);
      el.style.setProperty('--glass-light-y', `${currentY.toFixed(2)}%`);

      if (Math.abs(targetX - currentX) > 0.08 || Math.abs(targetY - currentY) > 0.08) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const scheduleTick = () => {
      if (!rafId) rafId = requestAnimationFrame(tick);
    };

    el.addEventListener('pointermove', (e) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      targetX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
      targetY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
      if (!active) {
        active = true;
        el.style.setProperty('--glass-pointer-active', '1');
      }
      scheduleTick();
    });

    el.addEventListener('pointerleave', () => {
      active = false;
      targetX = 14;
      targetY = 8;
      el.style.setProperty('--glass-pointer-active', '0');
      scheduleTick();
    });
  }
}

initHeaderScrollState();
initInteractiveGlassLighting();
initScrollMotion();
updatePreview();
updateClearUrlVisibility();
checkHealth();
