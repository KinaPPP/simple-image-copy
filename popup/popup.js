// ============================================================
// シンプルイメージコピー — Popup Script  v1.7.1
// ============================================================

// ---- State ----
let allExtractedImages = [];  // 抽出した全画像（フィルター前）
let extractedImages = [];     // フィルター後（グリッド表示対象）
let selectedSet     = new Set();
let selectedFormat  = 'jpg';
let pageTitle       = '';
let bgVisible       = false;  // 背景画像を一覧に出すか（ポップアップを開いている間だけ有効）
let excludeKeywords = [];     // 除外キーワード（設定ページと共通）
let repeatSet       = new Set(); // 同じサイトの別ページでも見かけた画像URL
let pageHost        = '';     // 抽出したページのホスト名

// ---- DOM refs ----
const extractBtn      = document.getElementById('extractBtn');
const extractBtnLarge = document.getElementById('extractBtnLarge');
const compactExtract  = document.getElementById('compactExtract');
const controlsRow     = document.getElementById('controlsRow');
const selectAllBtn    = document.getElementById('selectAllBtn');
const deselectAllBtn  = document.getElementById('deselectAllBtn');
const bgToggleBtn     = document.getElementById('bgToggleBtn');
const downloadZipBtn  = document.getElementById('downloadZipBtn');
const statusEl        = document.getElementById('status');
const statusRow       = document.getElementById('statusRow');
const pageTitleEl     = document.getElementById('pageTitle');
const blockedWarning  = document.getElementById('blockedWarning');
const imageContainer  = document.getElementById('imageContainer');
const imageGrid       = document.getElementById('imageGrid');
const emptyState      = document.getElementById('emptyState');
const formatGroup     = document.getElementById('formatGroup');
const fmtBtns         = document.querySelectorAll('.fmt-btn');
const selectedCountEl = document.getElementById('selectedCount');
const progressOverlay = document.getElementById('progressOverlay');
const progressBar     = document.getElementById('progressBar');
const progressLabel   = document.getElementById('progressLabel');
const progressTitle   = document.getElementById('progressTitle');
const optionsBtn      = document.getElementById('optionsBtn');



// ---- 設定ボタン ----
optionsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());

// ---- フォーマット選択 ----
fmtBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    fmtBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedFormat = btn.dataset.fmt;
  });
});

// ---- 全解除 ----
deselectAllBtn.addEventListener('click', () => {
  selectedSet.clear();
  updateAllCardStates();
  updateDownloadButton();
});

// ---- 背景画像トグル（再取得なし・手元のリストで出し入れ） ----
bgToggleBtn.addEventListener('click', () => {
  bgVisible = !bgVisible;
  refreshList({ addBgToSelection: bgVisible });
});

// ---- 全選択（動画は除外） ----
selectAllBtn.addEventListener('click', () => {
  selectedSet.clear();
  extractedImages.forEach(img => { if (img.sourceType !== 'video') selectedSet.add(img.url); });
  updateAllCardStates();
  updateDownloadButton();
});

// ---- ZIPダウンロード ----
downloadZipBtn.addEventListener('click', () => {
  runZipDownload();
});

// ============================================================
// 初期化
// ============================================================
(async () => {
  const tab = await getActiveTab();
  if (!tab) return;

  const settings = await getSettings();

  // ドメインフィルタチェック
  if (settings.allowedDomains) {
    const domains = settings.allowedDomains.split('\n').map(d => d.trim()).filter(Boolean);
    if (domains.length > 0) {
      const host = new URL(tab.url).hostname;
      const allowed = domains.some(d => host === d || host.endsWith('.' + d));
      if (!allowed) {
        blockedWarning.classList.remove('hidden');
        extractBtn.disabled = true;
        extractBtnLarge.disabled = true;
        return;
      }
    }
  }

  // 初期状態: コントロール行を隠してコンパクトモード
  controlsRow.classList.add('hidden');

  extractBtn.addEventListener('click', () => runExtract(tab, settings));
  extractBtnLarge.addEventListener('click', () => runExtract(tab, settings));
})();

// ============================================================
// 抽出処理
// ============================================================
async function runExtract(tab, settings) {
  // コンパクト→フル展開
  document.body.classList.add('expanded');
  compactExtract.classList.add('hidden');
  controlsRow.classList.remove('hidden');

  setStatus('loading', '画像を抽出中...');
  statusRow.classList.remove('hidden');
  extractBtn.disabled = true;
  extractBtnLarge.disabled = true;
  imageContainer.classList.add('hidden');
  emptyState.classList.add('hidden');
  selectAllBtn.classList.add('hidden');
  deselectAllBtn.classList.add('hidden');
  bgToggleBtn.classList.add('hidden');
  formatGroup.classList.add('hidden');
  imageGrid.innerHTML = '';
  extractedImages = [];
  selectedSet.clear();

  try {
    const options = { minWidth: settings.minWidth, minHeight: settings.minHeight };
    let response;
    try {
      response = await chrome.tabs.sendMessage(tab.id, { action: 'extractImages', options });
    } catch {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      response = await chrome.tabs.sendMessage(tab.id, { action: 'extractImages', options });
    }

    const rawImages = response?.images ?? [];
    allExtractedImages = rawImages;

    // ---- 除外判定の準備（キーワード・別ページでの出現履歴） ----
    const pageUrl = response?.pageUrl || tab.url || '';
    try { pageHost = new URL(pageUrl).hostname; } catch { pageHost = ''; }
    excludeKeywords = parseKeywords(settings.excludeKeywords);
    repeatSet = await updateSeenMemory(pageUrl, rawImages, settings.autoExcludeRepeat);

    // ---- タイトル処理: サイト名部分を除去 ----
    const rawTitle = response?.pageTitle ?? tab.title ?? 'images';
    pageTitle = rawTitle
      .split(/\s[-–—|｜]\s/)   // " - " " | " " ｜ " 等で分割
      [0]
      .trim();

    // ページタイトルバッジ表示
    pageTitleEl.textContent = pageTitle;
    pageTitleEl.classList.remove('hidden');

    if (allExtractedImages.length === 0) {
      setStatus('', '');
      statusRow.classList.add('hidden');
      emptyState.classList.remove('hidden');
      extractBtn.disabled = false;
      return;
    }

    applyMediaFilter(settings);  // フィルターを適用してextractedImagesをセット・レンダリング


    selectAllBtn.classList.remove('hidden');
    deselectAllBtn.classList.remove('hidden');
    bgToggleBtn.classList.remove('hidden');
    formatGroup.classList.remove('hidden');

  } catch (err) {
    setStatus('error', `エラー: ${err.message}`);
  } finally {
    extractBtn.disabled = false;
  }
}

// ============================================================
// 重複ファイル名の解決（1パス）
// ============================================================
function resolveFilenameConflicts(images) {
  const seen = {};
  return images.map(img => {
    const key = img.filename;
    seen[key] = (seen[key] || 0) + 1;
    if (seen[key] === 1) return img;
    const dot  = key.lastIndexOf('.');
    const base = dot >= 0 ? key.slice(0, dot) : key;
    const ext  = dot >= 0 ? key.slice(dot)    : '';
    return { ...img, filename: `${base}_${seen[key]}${ext}` };
  });
}

// ============================================================
// カードレンダリング（トグルボタンなし）
// ============================================================
// ---- メディアタイプ フィルター適用 ----
let mediaSettingsCache = {};

// 抽出直後：設定を読み、背景画像トグルの初期状態を決めて一覧を作る
function applyMediaFilter(mediaSettings) {
  mediaSettingsCache = mediaSettings;
  bgVisible = mediaSettings.inclBg ?? false;   // 設定「常に含める」ならON状態で開始
  selectedSet.clear();
  refreshList({ addBgToSelection: true, initial: true });
}

// 手元の allExtractedImages から表示リストを作り直す（ページへの再アクセスなし）
function refreshList({ addBgToSelection = false, initial = false } = {}) {
  const ms = mediaSettingsCache;
  const filtered = allExtractedImages.filter(img => {
    if (img.sourceType === 'video') return ms.inclVideos ?? true;
    if (img.sourceType === 'bg')    return bgVisible;
    return ms.inclImages ?? true;
  });
  extractedImages = resolveFilenameConflicts(filtered);

  if (initial) {
    // 初回：動画と除外対象以外をすべて選択
    extractedImages.forEach(img => {
      if (img.sourceType !== 'video' && !excludeReasonOf(img)) selectedSet.add(img.url);
    });
  } else {
    // トグル時：他の画像の選択状態はそのまま、背景画像だけ出し入れ
    const shownUrls = new Set(extractedImages.map(img => img.url));
    for (const url of [...selectedSet]) if (!shownUrls.has(url)) selectedSet.delete(url);
    if (addBgToSelection) {
      extractedImages.forEach(img => {
        if (img.sourceType === 'bg' && !excludeReasonOf(img)) selectedSet.add(img.url);
      });
    }
  }

  const scrollTop = imageGrid.scrollTop;
  renderImages(extractedImages);
  updateAllCardStates();   // 選択状態をカードの見た目に反映
  imageGrid.scrollTop = scrollTop;
  updateBgToggleBtn();
  updateDownloadButton();
  const exCount = extractedImages.filter(img => excludeReasonOf(img)).length;
  setStatus('success', `✅ ${extractedImages.length} 枚の画像を検出しました` + (exCount ? `（${exCount} 枚を除外）` : ''));
}

// 背景画像ボタンの表示（枚数・点灯状態）
function updateBgToggleBtn() {
  const bgCount = allExtractedImages.filter(img => img.sourceType === 'bg').length;
  bgToggleBtn.textContent = `背景画像 +${Math.min(bgCount, 99)}`;
  bgToggleBtn.disabled = bgCount === 0;
  bgToggleBtn.classList.toggle('active', bgVisible && bgCount > 0);
}

function renderImages(images) {
  imageGrid.innerHTML = '';

  images.forEach(img => {
    const card = document.createElement('div');
    card.className = img.sourceType === 'video' ? 'image-card deselected' : 'image-card selected';
    card.dataset.url = img.url;

    // チェックバッジ
    const check = document.createElement('div');
    check.className = 'card-check';
    check.textContent = '✓';

    // 画像 or 動画プレビュー
    const wrap = document.createElement('div');
    wrap.className = 'card-img-wrap';
    const isVideo = img.sourceType === 'video';
    if (isVideo) {
      // 動画はサムネイル代わりに🎬バッジ＋背景
      wrap.style.cssText = 'background:#111;display:flex;align-items:center;justify-content:center;font-size:32px;';
      wrap.textContent = '🎬';
      // 動画バッジ
      const vbadge = document.createElement('div');
      vbadge.className = 'video-badge';
      vbadge.textContent = 'VIDEO';
      card.appendChild(vbadge);
    } else {
      const thumb = document.createElement('img');
      thumb.src = img.url;
      thumb.alt = '';
      thumb.loading = 'lazy';
      thumb.onerror = () => { thumb.style.opacity = '0.2'; };
      wrap.appendChild(thumb);
    }

    // ファイル名
    const body = document.createElement('div');
    body.className = 'card-body';
    const label = document.createElement('span');
    label.className = 'card-filename';
    label.textContent = img.filename;
    label.title = img.filename;
    body.appendChild(label);

    card.appendChild(check);
    card.appendChild(wrap);
    card.appendChild(body);

    // 除外タグ（理由はマウスを乗せると表示）
    const reason = excludeReasonOf(img);
    if (reason) {
      const tag = document.createElement('div');
      tag.className = 'exclude-tag';
      tag.textContent = '除外';
      tag.title = reason;
      card.appendChild(tag);
    }

    // 右クリック → 除外フィルタへ送るメニュー
    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openExcludeMenu(e, img);
    });

    // カードクリックでトグル
    // ピルボタン（個別DL・画像/ファイル名境界に浮かぶ）
    const pill = document.createElement('div');
    pill.className = 'dl-pill';
    pill.textContent = '1枚だけ保存';
    pill.addEventListener('click', (e) => {
      e.stopPropagation();  // カードのトグルを防ぐ
      runSingleDownload(img);
    });
    // img-wrap（.card-img-wrap）に追加してposition:relativeの中に配置
    wrap.appendChild(pill);

    card.addEventListener('click', () => toggleSelection(img.url, card, check));

    imageGrid.appendChild(card);
  });

  imageContainer.classList.remove('hidden');
}

// ============================================================
// 選択トグル
// ============================================================
function toggleSelection(url, card, check) {
  if (selectedSet.has(url)) {
    selectedSet.delete(url);
    card.classList.replace('selected', 'deselected');
    check.textContent = '○';
  } else {
    selectedSet.add(url);
    card.classList.replace('deselected', 'selected');
    check.textContent = '✓';
  }
  updateDownloadButton();
}

function updateAllCardStates() {
  document.querySelectorAll('.image-card').forEach(card => {
    const url   = card.dataset.url;
    const check = card.querySelector('.card-check');
    if (selectedSet.has(url)) {
      card.className = 'image-card selected';
      check.textContent = '✓';
    } else {
      card.className = 'image-card deselected';
      check.textContent = '○';
    }
  });
}

function updateDownloadButton() {
  const n = selectedSet.size;
  selectedCountEl.textContent = `${n} / ${extractedImages.length} 枚選択中`;
  downloadZipBtn.disabled = n === 0;
  downloadZipBtn.textContent = `ZIPでダウンロード（${n}枚）`;
  downloadZipBtn.classList.remove('btn-individual');
  downloadZipBtn.classList.add('btn-zip');
}

// ============================================================
// ZIPダウンロード
// ============================================================
async function runZipDownload() {
  const targets = extractedImages.filter(img => selectedSet.has(img.url));
  if (targets.length === 0) return;

  showProgress('画像を取得中...', 0, targets.length);
  downloadZipBtn.disabled = true;
  extractBtn.disabled = true;

  const files = [];
  let done = 0;

  for (const img of targets) {
    try {
      const { data, mimeType } = await fetchImage(img.url, selectedFormat);
      const filename = buildZipFilename(img.filename, selectedFormat, mimeType);
      files.push({ name: filename, data });
    } catch (err) {
      console.warn('skip:', img.url, err);
    }
    done++;
    updateProgress(done, targets.length);
  }

  if (files.length === 0) {
    hideProgress();
    setStatus('error', '画像の取得に失敗しました');
    downloadZipBtn.disabled = false;
    extractBtn.disabled = false;
    return;
  }

  updateProgressTitle('ZIPを作成中...');

  try {
    const zipData = buildZip(files);
    const blob    = new Blob([zipData], { type: 'application/zip' });
    const blobUrl = URL.createObjectURL(blob);
    const zipName = buildZipName(pageTitle);

    await chromeDL({ url: blobUrl, filename: zipName, saveAs: false });
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);

    hideProgress();
    setStatus('success', `✅ 完了: ${files.length} 枚を「${zipName}」に保存しました`);
  } catch (err) {
    hideProgress();
    setStatus('error', `ZIPエラー: ${err.message}`);
  }

  downloadZipBtn.disabled = false;
  extractBtn.disabled = false;
}

// ============================================================
// 1枚だけダウンロード（ホバーボタン用）
async function runSingleDownload(img) {
  try {
    const { data, mimeType } = await fetchImage(img.url, selectedFormat);
    const filename = buildZipFilename(img.filename, selectedFormat, mimeType);
    const blob = new Blob([data], { type: mimeType });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (err) {
    console.error('Single download error:', err);
  }
}

// 個別ダウンロード（1枚ずつ）
// ============================================================
async function runIndividualDownload() {
  const targets = extractedImages.filter(img => selectedSet.has(img.url));
  if (targets.length === 0) return;

  showProgress('ダウンロード中...', 0, targets.length);
  downloadZipBtn.disabled = true;
  extractBtn.disabled = true;

  let done = 0;
  let succeeded = 0;

  for (const img of targets) {
    try {
      const { data, mimeType } = await fetchImage(img.url, selectedFormat);
      const filename = buildZipFilename(img.filename, selectedFormat, mimeType);
      const blob    = new Blob([data], { type: mimeType });
      const blobUrl = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href     = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

      succeeded++;
      // ブラウザのダウンロード連射ブロック回避のため少し待つ
      await new Promise(r => setTimeout(r, 300));
    } catch (err) {
      console.warn('skip:', img.url, err);
    }
    done++;
    updateProgress(done, targets.length);
  }

  hideProgress();
  if (succeeded > 0) {
    setStatus('success', `✅ 完了: ${succeeded} 枚をダウンロードしました`);
  } else {
    setStatus('error', '画像の取得に失敗しました');
  }

  downloadZipBtn.disabled = false;
  extractBtn.disabled = false;
}

// ============================================================
// 画像取得 + フォーマット変換
// ============================================================
async function fetchImage(url, fmt) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const srcBlob = await res.blob();

  // 動画はフォーマット変換しない
  if (fmt === 'original' || srcBlob.type.startsWith('video/')) {
    return { data: new Uint8Array(await srcBlob.arrayBuffer()), mimeType: srcBlob.type };
  }

  // JPG / PNG 変換
  const bitmap = await createImageBitmap(srcBlob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx    = canvas.getContext('2d');
  if (fmt === 'jpg') {
    // JPGは透過非対応 → 白背景
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, bitmap.width, bitmap.height);
  }
  ctx.drawImage(bitmap, 0, 0);
  const isPng     = fmt === 'png';
  const mimeType  = isPng ? 'image/png' : 'image/jpeg';
  const blobOpts  = isPng ? { type: mimeType } : { type: mimeType, quality: 0.92 };
  const converted = await canvas.convertToBlob(blobOpts);
  return { data: new Uint8Array(await converted.arrayBuffer()), mimeType };
}

// ============================================================
// ファイル名
// ============================================================
function buildZipFilename(originalName, fmt, mimeType = '') {
  const dot  = originalName.lastIndexOf('.');
  const base = dot >= 0 ? originalName.slice(0, dot) : originalName;

  let ext;
  // 動画はfmt設定に関わらず元の形式を維持
  if (mimeType.startsWith('video/')) {
    const videoExt = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov', 'video/x-m4v': '.m4v' };
    ext = videoExt[mimeType] || (dot >= 0 ? originalName.slice(dot) : '.mp4');
  } else if (fmt === 'jpg') {
    ext = '.jpg';
  } else if (fmt === 'png') {
    ext = '.png';
  } else {
    // Content-Typeから正確な拡張子を決定（URLの拡張子より優先）
    const mimeToExt = {
      'image/jpeg': '.jpg',
      'image/png':  '.png',
      'image/webp': '.webp',
      'image/avif': '.avif',
      'image/gif':  '.gif',
    };
    ext = mimeToExt[mimeType] || (dot >= 0 ? originalName.slice(dot) : '.jpg');
  }

  const name = base + ext;
  // ZIP内ファイル名もサニタイズ（丸数字変換・Windows禁止文字除去）
  return name
    .replace(/[①-⑳]/g, c => `(${c.codePointAt(0) - 0x245F})`)
    .replace(/[⑴-⒇]/g, c => `(${c.codePointAt(0) - 0x2473})`)
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim() || 'image.jpg';
}

function buildZipName(title) {
  const safe = title
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/[\u2460-\u2473]/g, c => `(${c.codePointAt(0) - 0x245F})`)
    .replace(/[\u2474-\u2487]/g, c => `(${c.codePointAt(0) - 0x2473})`)
    .replace(/[^\w\u3040-\u30ff\u4e00-\u9fff\s\-().]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .substring(0, 100);
  return (safe || 'images') + '.zip';
}

// ============================================================
// ZIP Builder (Pure JS / Store 無圧縮)
// ============================================================
const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c;
  }
  return t;
})();

function crc32(data) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) crc = CRC32_TABLE[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function buildZip(files) {
  const enc    = new TextEncoder();
  const parts  = [];
  const cds    = [];
  let   offset = 0;
  const now    = new Date();
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);

  for (const file of files) {
    const nameBytes = enc.encode(file.name);
    const crc       = crc32(file.data);
    const size      = file.data.length;

    const lh = new DataView(new ArrayBuffer(30 + nameBytes.length));
    setU32(lh, 0, 0x04034b50); setU16(lh, 4, 20); setU16(lh, 6, 0x0800);
    setU16(lh, 8, 0); setU16(lh, 10, dosTime); setU16(lh, 12, dosDate);
    setU32(lh, 14, crc); setU32(lh, 18, size); setU32(lh, 22, size);
    setU16(lh, 26, nameBytes.length); setU16(lh, 28, 0);
    new Uint8Array(lh.buffer, 30).set(nameBytes);
    const lhBytes = new Uint8Array(lh.buffer);
    parts.push(lhBytes, file.data);

    const cd = new DataView(new ArrayBuffer(46 + nameBytes.length));
    setU32(cd, 0, 0x02014b50); setU16(cd, 4, 0x031E); setU16(cd, 6, 20);
    setU16(cd, 8, 0x0800); setU16(cd, 10, 0); setU16(cd, 12, dosTime); setU16(cd, 14, dosDate);
    setU32(cd, 16, crc); setU32(cd, 20, size); setU32(cd, 24, size);
    setU16(cd, 28, nameBytes.length); setU16(cd, 30, 0); setU16(cd, 32, 0);
    setU16(cd, 34, 0); setU16(cd, 36, 0); setU32(cd, 38, 0); setU32(cd, 42, offset);
    new Uint8Array(cd.buffer, 46).set(nameBytes);
    cds.push(new Uint8Array(cd.buffer));
    offset += lhBytes.length + size;
  }

  const cdOffset = offset;
  const cdSize   = cds.reduce((a, b) => a + b.length, 0);
  const eocd     = new DataView(new ArrayBuffer(22));
  setU32(eocd, 0, 0x06054b50); setU16(eocd, 4, 0); setU16(eocd, 6, 0);
  setU16(eocd, 8, files.length); setU16(eocd, 10, files.length);
  setU32(eocd, 12, cdSize); setU32(eocd, 16, cdOffset); setU16(eocd, 20, 0);

  const allParts  = [...parts, ...cds, new Uint8Array(eocd.buffer)];
  const totalSize = allParts.reduce((a, b) => a + b.length, 0);
  const result    = new Uint8Array(totalSize);
  let pos = 0;
  for (const p of allParts) { result.set(p, pos); pos += p.length; }
  return result;
}

function setU16(dv, o, v) { dv.setUint16(o, v, true); }
function setU32(dv, o, v) { dv.setUint32(o, v, true); }

// ============================================================
// Progress
// ============================================================
function showProgress(title, done, total) {
  progressTitle.textContent = title;
  updateProgress(done, total);
  progressOverlay.classList.remove('hidden');
}
function updateProgress(done, total) {
  progressBar.style.width = (total > 0 ? done / total * 100 : 0) + '%';
  progressLabel.textContent = `${done} / ${total}`;
}
function updateProgressTitle(t) { progressTitle.textContent = t; }
function hideProgress() { progressOverlay.classList.add('hidden'); }

// ============================================================
// Helpers
// ============================================================
function setStatus(type, message) {
  if (!message) { statusRow.classList.add('hidden'); return; }
  statusEl.className = `status-badge${type ? ' ' + type : ''}`;
  statusEl.textContent = message;
  statusEl.title = message; // ホバーでフルテキスト確認
  statusRow.classList.remove('hidden');
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

function chromeDL(options) {
  // chrome.downloads.download はblobURL+日本語ファイル名でUUIDになる場合があるため
  // <a download> 方式を使用
  return new Promise((resolve) => {
    const a = document.createElement('a');
    a.href = options.url;
    a.download = options.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    resolve(true);
  });
}

async function getSettings() {
  return new Promise(resolve => {
    chrome.storage.sync.get(['allowedDomains', 'minWidth', 'minHeight', 'inclImages', 'inclVideos', 'inclBg', 'excludeKeywords', 'autoExcludeRepeat'], data => {
      resolve({
        allowedDomains: data.allowedDomains || '',
        minWidth:       data.minWidth  ?? 50,
        minHeight:      data.minHeight ?? 50,
        inclImages:     data.inclImages ?? true,
        inclVideos:     data.inclVideos ?? true,
        inclBg:         data.inclBg    ?? false,
        excludeKeywords:   data.excludeKeywords || '',
        autoExcludeRepeat: data.autoExcludeRepeat ?? true,
      });
    });
  });
}


// ============================================================
// 除外フィルタ（v1.7.0）
// ============================================================
const SEEN_KEY      = 'seenImages';  // chrome.storage.local に保存
const SEEN_PER_SITE = 1000;          // 1サイトあたり覚える画像数
const SEEN_SITES    = 40;            // 覚えるサイト数

function parseKeywords(text) {
  return (text || '').split('\n').map(s => s.trim()).filter(Boolean);
}

// 除外理由（なければ空文字）
function excludeReasonOf(img) {
  const k = excludeKeywords.find(k => img.url.includes(k));
  if (k) return `除外キーワード「${k}」に一致`;
  if (repeatSet.has(img.url)) return '同じサイトの別ページでも表示された画像';
  return '';
}

// 短いハッシュ（ページURLを短く保存するため）
function shortHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// 出現履歴を更新し、「別ページでも見た画像」のURL集合を返す
async function updateSeenMemory(pageUrl, images, enabled) {
  const repeat = new Set();
  if (!enabled || !pageUrl) return repeat;
  try {
    const u       = new URL(pageUrl);
    const host    = u.hostname;
    const pageKey = shortHash(u.origin + u.pathname + u.search);
    const store   = (await chrome.storage.local.get(SEEN_KEY))[SEEN_KEY] || {};
    const site    = store[host] || {};

    for (const img of images) {
      const prev = site[img.url];
      if (prev === undefined) {
        site[img.url] = pageKey;          // 初めて見た
      } else if (prev !== pageKey) {
        repeat.add(img.url);              // 別のページで見たことがある
        delete site[img.url];             // 最近見たものとして末尾へ
        site[img.url] = '*';
      }
    }

    // 古いものから削る
    const keys = Object.keys(site);
    if (keys.length > SEEN_PER_SITE) keys.slice(0, keys.length - SEEN_PER_SITE).forEach(k => delete site[k]);
    delete store[host];
    store[host] = site;                   // 最近使ったサイトを末尾へ
    const hosts = Object.keys(store);
    if (hosts.length > SEEN_SITES) hosts.slice(0, hosts.length - SEEN_SITES).forEach(h => delete store[h]);

    await chrome.storage.local.set({ [SEEN_KEY]: store });
  } catch { /* 記録に失敗しても抽出は続ける */ }
  return repeat;
}

// ---- 右クリックメニュー ----
const ctxMenu  = document.getElementById('ctxMenu');
const toastEl  = document.getElementById('toast');
const toastMsg = document.getElementById('toastMsg');
const undoBtn  = document.getElementById('undoBtn');
let lastUndo   = null;
let toastTimer = null;

function sameSite(a, b) {
  return a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
}

function openExcludeMenu(e, img) {
  let u;
  try { u = new URL(img.url); } catch { return; }
  const path   = u.pathname;
  const file   = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
  const folder = u.hostname + path.slice(0, path.lastIndexOf('/') + 1);
  const ownSite = pageHost && sameSite(u.hostname, pageHost);
  const hit = excludeKeywords.find(k => img.url.includes(k));

  ctxMenu.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'ctx-head';
  head.textContent = img.filename;
  ctxMenu.appendChild(head);

  const addItem = (label, keyText, onClick) => {
    const it = document.createElement('div');
    it.className = 'ctx-item' + (onClick ? '' : ' disabled');
    const l = document.createElement('span'); l.textContent = label;
    const k = document.createElement('span'); k.className = 'ctx-key'; k.textContent = keyText; k.title = keyText;
    it.append(l, k);
    if (onClick) it.addEventListener('click', () => { closeMenu(); onClick(); });
    ctxMenu.appendChild(it);
  };

  addItem('このファイル名を除外', file ? '/' + file : '（ファイル名なし）',
          file ? () => addKeyword('/' + file) : null);
  addItem('このフォルダの画像を除外', folder, () => addKeyword(folder));
  addItem('このドメインの画像を除外', ownSite ? 'このサイト自身' : u.hostname,
          ownSite ? null : () => addKeyword(u.hostname));
  if (hit) {
    const sep = document.createElement('div'); sep.className = 'ctx-sep'; ctxMenu.appendChild(sep);
    addItem('除外フィルタから外す', hit, () => removeKeyword(hit));
  }

  ctxMenu.classList.remove('hidden');
  const w = ctxMenu.offsetWidth, h = ctxMenu.offsetHeight;
  ctxMenu.style.left = Math.max(4, Math.min(e.clientX, window.innerWidth  - w - 6)) + 'px';
  ctxMenu.style.top  = Math.max(4, Math.min(e.clientY, window.innerHeight - h - 6)) + 'px';
}

function closeMenu() { ctxMenu.classList.add('hidden'); }
document.addEventListener('click', (e) => { if (!ctxMenu.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
imageGrid.addEventListener('scroll', closeMenu);

// 設定（chrome.storage.sync）の除外キーワードを保存
function saveKeywords() {
  return new Promise(resolve => chrome.storage.sync.set({ excludeKeywords: excludeKeywords.join('\n') }, resolve));
}

async function addKeyword(k) {
  if (excludeKeywords.includes(k)) { showToast(`「${k}」はすでに除外フィルタにあります`, false); return; }
  const prevKeywords = [...excludeKeywords];
  const prevSelected = new Set(selectedSet);
  excludeKeywords.push(k);
  await saveKeywords();
  // 新しく一致した画像のチェックを外す
  let n = 0;
  extractedImages.forEach(img => { if (img.url.includes(k)) { selectedSet.delete(img.url); n++; } });
  refreshList();
  lastUndo = async () => {
    excludeKeywords = prevKeywords; await saveKeywords();
    selectedSet = prevSelected; refreshList();
  };
  showToast(`「${k}」を除外フィルタに追加しました（${n} 枚）`, true);
}

async function removeKeyword(k) {
  const prevKeywords = [...excludeKeywords];
  excludeKeywords = excludeKeywords.filter(x => x !== k);
  await saveKeywords();
  refreshList();
  lastUndo = async () => { excludeKeywords = prevKeywords; await saveKeywords(); refreshList(); };
  showToast(`「${k}」を除外フィルタから外しました`, true);
}

function showToast(msg, canUndo) {
  toastMsg.textContent = msg;
  undoBtn.classList.toggle('hidden', !canUndo);
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 5000);
}
undoBtn.addEventListener('click', async () => {
  toastEl.classList.add('hidden');
  if (lastUndo) { const f = lastUndo; lastUndo = null; await f(); }
});
