const urlInput = document.getElementById('urlInput');
const dropZone = document.getElementById('dropZone');
const inspectBtn = document.getElementById('inspectBtn');
const inspectHint = document.getElementById('inspectHint');
const appNameInput = document.getElementById('appNameInput');
const iconFileInput = document.getElementById('iconFileInput');
const chooseIconBtn = document.getElementById('chooseIconBtn');
const resetIconBtn = document.getElementById('resetIconBtn');
const mouseToggle = document.getElementById('mouseToggle');
const desktopToggle = document.getElementById('desktopToggle');
const buildForm = document.getElementById('buildForm');
const buildBtn = document.getElementById('buildBtn');
const errorBanner = document.getElementById('errorBanner');
const toolchainNotice = document.getElementById('toolchainNotice');
const toolchainPill = document.getElementById('toolchainPill');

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
let lastInspectedUrl = '';

function updatePreview() {
  const name = appNameInput.value.trim() || 'My Web TV';
  previewName.textContent = name;
  previewInitial.textContent = (name[0] || 'T').toUpperCase();

  if (currentIconDataUrl) {
    previewIconImg.src = currentIconDataUrl;
    previewIconImg.hidden = false;
    previewInitial.hidden = true;
    resetIconBtn.hidden = false;
  } else {
    previewIconImg.hidden = true;
    previewIconImg.removeAttribute('src');
    previewInitial.hidden = false;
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

async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    if (data.ready) {
      toolchainPill.textContent = 'APK Builder Ready';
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
      toolchainPill.textContent = 'Preview Mode (Missing APK Tools)';
      toolchainPill.className = 'status-pill status-warn';
      toolchainNotice.innerHTML =
        `URL detection &amp; TV preview are active. To build real <code>.apk</code> files, run via Docker or provide: <code>${missing.join(', ')}</code>.`;
      toolchainNotice.hidden = false;
    }
  } catch {
    toolchainPill.textContent = 'Server Offline';
    toolchainPill.className = 'status-pill status-warn';
  }
}

async function inspectUrl() {
  const raw = urlInput.value.trim();
  if (!raw || raw === lastInspectedUrl) return;
  lastInspectedUrl = raw;

  showError('');
  inspectBtn.disabled = true;
  inspectBtn.textContent = 'Detecting...';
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
      resetIconBtn.dataset.autofilled = '1';
    }
    inspectHint.textContent = data.isLocalNetwork
      ? 'Local network address detected — skipped server icon fetch; app will load directly on your TV LAN.'
      : 'Website metadata detected! Adjust name or icon if you like.';
    updatePreview();
  } catch {
    showError('Network error while inspecting URL.');
  } finally {
    inspectBtn.disabled = false;
    inspectBtn.textContent = 'Detect';
  }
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

// Support drag-and-drop URLs onto the input box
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
    inspectUrl();
  }
});

chooseIconBtn.addEventListener('click', () => iconFileInput.click());

iconFileInput.addEventListener('change', () => {
  const file = iconFileInput.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    currentIconDataUrl = String(reader.result || '');
    resetIconBtn.dataset.autofilled = '0';
    updatePreview();
  };
  reader.readAsDataURL(file);
});

resetIconBtn.addEventListener('click', () => {
  currentIconDataUrl = null;
  iconFileInput.value = '';
  resetIconBtn.dataset.autofilled = '0';
  updatePreview();
});

buildForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('');
  resultBox.hidden = true;

  const url = urlInput.value.trim();
  if (!url) {
    showError('Please enter or drop a website URL.');
    urlInput.focus();
    return;
  }

  buildBtn.disabled = true;
  buildBtn.textContent = 'Building Android TV APK...';

  try {
    const res = await fetch('/api/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        appName: appNameInput.value.trim(),
        iconDataUrl: currentIconDataUrl,
        enableMouseCursor: mouseToggle.checked,
        desktopMode: desktopToggle.checked
      })
    });
    const data = await readJsonSafe(res);
    if (!res.ok || !data) {
      showError(data?.error || `Server returned HTTP ${res.status}. Please retry in a few seconds.`);
      return;
    }

    const mb = (data.sizeBytes / (1024 * 1024)).toFixed(2);
    resultSize.textContent = `${mb} MB`;
    resultPackage.textContent = `Package: ${data.packageId}`;
    downloadApkLink.href = data.downloadPath;
    downloadApkLink.setAttribute('download', data.filename);
    shortUrlText.textContent = data.downloadUrl;
    shortCodeText.textContent = data.code;
    resultBox.hidden = false;
  } catch {
    showError('Failed to reach the Site2TV server.');
  } finally {
    buildBtn.disabled = false;
    buildBtn.textContent = 'Generate Android TV APK';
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

updatePreview();
checkHealth();
