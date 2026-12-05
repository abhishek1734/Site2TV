const urlInput = document.getElementById('urlInput');
const dropZone = document.getElementById('dropZone');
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

const mouseToggle = document.getElementById('mouseToggle');
const desktopToggle = document.getElementById('desktopToggle');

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

const previewName = document.getElementById('previewName');
const previewInitial = document.getElementById('previewInitial');
const previewIconImg = document.getElementById('previewIconImg');

const resultBox = document.getElementById('resultBox');
const resultSize = document.getElementById('resultSize');
const resultPackage = document.getElementById('resultPackage');
const downloadApkLink = document.getElementById('downloadApkLink');
const shortUrlText = document.getElementById('shortUrlText');
const shortCodeText = document.getElementById('shortCodeText');
const copyUrlBtn = document.getElementById('copyUrlBtn');

let currentIconDataUrl = null;
let currentIconFileName = '';
let lastInspectedUrl = '';
let isBuilding = false;
let isInspecting = false;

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
    btnUploadIcon.hidden = true;
    chooseIconLabel.textContent = currentIconFileName || 'Replace Custom Icon';
    resetIconBtn.hidden = false;
  } else {
    previewIconImg.hidden = true;
    previewIconImg.removeAttribute('src');
    previewInitial.hidden = false;

    btnIconPreview.hidden = true;
    btnIconPreview.removeAttribute('src');
    btnUploadIcon.hidden = false;
    chooseIconLabel.textContent = 'Upload Custom Icon';
    resetIconBtn.hidden = true;
  }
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
  buildAndroidIcon.hidden = loading;
  buildArrowIcon.hidden = loading;
  buildBtnText.textContent = loading ? 'Generating Android TV APK...' : 'Generate Android TV APK';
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
  } catch {
    toolchainPillText.textContent = 'Server Offline';
    toolchainPill.className = 'status-pill status-offline';
  }
}

async function inspectUrl() {
  const raw = urlInput.value.trim();
  if (!raw || raw === lastInspectedUrl || isInspecting) return;
  lastInspectedUrl = raw;

  showError('');
  setInspectLoading(true);
  try {
    const res = await fetch('/api/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: raw })
    });
    const data = await readJsonSafe(res);
    if (!res.ok || !data) {
      showError(data?.error || `Server returned HTTP ${res.status} while inspecting URL.`);
      return;
    }

    urlInput.value = data.url;
    lastInspectedUrl = data.url;

    if (!appNameInput.value.trim() || appNameInput.dataset.autofilled === '1') {
      appNameInput.value = data.appName;
      appNameInput.dataset.autofilled = '1';
    }
    if (!currentIconDataUrl || resetIconBtn.dataset.autofilled === '1') {
      currentIconDataUrl = data.iconDataUrl || null;
      currentIconFileName = data.iconDataUrl ? 'Detected Site Icon' : '';
      resetIconBtn.dataset.autofilled = '1';
    }

    inspectHint.textContent = data.isLocalNetwork
      ? 'Local network address detected — skipped server icon fetch; app will load directly on your TV LAN.'
      : 'Website metadata detected! Customize the name or icon below if you like.';
    inspectHint.hidden = false;
    updatePreview();
  } catch {
    showError('Network error while inspecting URL.');
  } finally {
    setInspectLoading(false);
  }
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
    resetIconBtn.dataset.autofilled = '0';
    updatePreview();
  };
  reader.readAsDataURL(file);
}

appNameInput.addEventListener('input', () => {
  appNameInput.dataset.autofilled = '0';
  updatePreview();
});

urlInput.addEventListener('paste', () => {
  setTimeout(inspectUrl, 60);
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
  resetIconBtn.dataset.autofilled = '0';
  updatePreview();
});

function renderBuildResult(data) {
  const mb = (data.sizeBytes / (1024 * 1024)).toFixed(2);
  resultSize.textContent = `${mb} MB`;
  resultPackage.textContent = data.packageId ? `Package: ${data.packageId}` : 'Signed Android TV APK';
  downloadApkLink.href = data.downloadPath;
  downloadApkLink.setAttribute('download', data.filename || 'Site2TV-tv.apk');
  shortUrlText.textContent = data.downloadUrl;
  shortCodeText.textContent = data.code;
  resultBox.hidden = false;
}

async function compactIconForDispatch(dataUrl) {
  if (!dataUrl || dataUrl.length <= 32_000) return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, size, size);
      const out = canvas.toDataURL('image/png');
      resolve(out.length <= 42_000 ? out : null);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function pollBuildStatus({ buildId, runId }) {
  let currentRunId = runId || '';
  const maxAttempts = 80; // ~4 minutes at 3s intervals

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    const qs = new URLSearchParams();
    if (currentRunId) qs.set('run_id', currentRunId);
    if (buildId) qs.set('build_id', buildId);

    const res = await fetch(`/api/status?${qs.toString()}`);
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
    const iconPayload = await compactIconForDispatch(currentIconDataUrl);
    const res = await fetch('/api/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        appName: appNameInput.value.trim(),
        iconDataUrl: iconPayload,
        enableMouseCursor: mouseToggle.checked,
        desktopMode: desktopToggle.checked
      })
    });
    const data = await readJsonSafe(res);
    if (!res.ok || !data) {
      showError(data?.error || `Server returned HTTP ${res.status}. Please retry in a few seconds.`);
      return;
    }

    if (data.status === 'queued') {
      buildProgressText.textContent = 'Triggered GitHub Actions build (~45–90s)...';
      const completed = await pollBuildStatus({ buildId: data.buildId, runId: data.runId });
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

// FAQ accordion
document.querySelectorAll('.faq-trigger').forEach((trigger) => {
  trigger.addEventListener('click', () => {
    const panelId = trigger.getAttribute('aria-controls');
    const panel = panelId ? document.getElementById(panelId) : null;
    if (!panel) return;
    const expanded = trigger.getAttribute('aria-expanded') === 'true';
    trigger.setAttribute('aria-expanded', String(!expanded));
    panel.hidden = expanded;
  });
});

updatePreview();
checkHealth();
