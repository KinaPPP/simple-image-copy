// ============================================================
// Image Grabber — Content Script  v1.2.0
// ページから画像URLとページタイトルを収集する
// ============================================================

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === 'extractImages') {
    const result = extractImages(message.options || {});
    sendResponse(result);
  }
  return true; // 非同期応答のために必要
});

function extractImages(options) {
  const minW = options.minWidth  ?? 50;
  const minH = options.minHeight ?? 50;

  const seen = new Set();  // 重複チェック用（正規化URL）
  const images = [];

  // imgEl付きで登録（alt・コンテキスト取得あり）
  function addImageFromEl(url, imgEl, sourceType) {
    if (!url || url.startsWith('data:')) return;
    try {
      const abs      = new URL(url, location.href).href;
      const dedupKey = normalizeUrlForDedup(abs);
      if (seen.has(dedupKey)) return;
      seen.add(dedupKey);

      // ハッシュ系CDN URLはクエリなしのベースURLでダウンロード（フルサイズ）
      const downloadUrl = isHashCdnUrl(abs) ? dedupKey : abs;

      // img.alt属性のみ使用（コンテキスト探索は同一ページで全画像が同名になるため廃止）
      const alt = imgEl ? imgEl.alt.trim() : '';

      const filename = getFilename(downloadUrl);
      // ファイル名はURLのものをそのまま使用（altベース変換は並び順が崩れるため廃止）
      images.push({ url: downloadUrl, alt: alt || filename, filename, sourceType });
    } catch { /* 無効なURL はスキップ */ }
  }

  // imgElなしで登録（bg-image・linkなど）
  function addImage(url, alt, sourceType) {
    if (!url || url.startsWith('data:')) return;
    try {
      const abs      = new URL(url, location.href).href;
      const dedupKey = normalizeUrlForDedup(abs);
      if (seen.has(dedupKey)) return;
      seen.add(dedupKey);

      const downloadUrl   = isHashCdnUrl(abs) ? dedupKey : abs;
      const filename = getFilename(downloadUrl);
      images.push({ url: downloadUrl, alt: alt || filename, filename, sourceType });
    } catch { /* 無効なURL はスキップ */ }
  }

  // ---- <img> タグ ----
  for (const img of document.querySelectorAll('img')) {
    const w = img.naturalWidth  || img.width  || 9999;
    const h = img.naturalHeight || img.height || 9999;
    if (w < minW || h < minH) continue;

    const best = getBestSrcset(img.srcset) || img.src;
    if (best) addImageFromEl(best, img, 'img');
  }

  // ---- <picture> / <source> タグ ----
  for (const source of document.querySelectorAll('picture source')) {
    const best = getBestSrcset(source.srcset);
    if (!best) continue;
    const siblingImg = source.closest('picture')?.querySelector('img');
    addImageFromEl(best, siblingImg || null, 'picture');
  }

  // ---- <a href> で画像ファイルへのリンク ----
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.href;
    if (/\.(jpe?g|png|webp|avif|gif)(\?|$)/i.test(href)) {
      addImage(href, a.textContent.trim() || '', 'link');
    }
  }

  // ---- <video> / <source> 動画ファイル ----
  // 直リンクの .mp4 / .webm のみ対応（HLS/DASHストリームは対象外）
  const videoExts = /\.(mp4|webm|mov|m4v)(\?|$)/i;
  for (const el of document.querySelectorAll('video, video source, source')) {
    const src = el.src || el.getAttribute('src') || '';
    if (!src || !videoExts.test(src)) continue;
    try {
      const abs      = new URL(src, location.href).href;
      const dedupKey = normalizeUrlForDedup(abs);
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      const filename = getFilename(abs);
      images.push({ url: abs, alt: filename, filename, sourceType: 'video' });
    } catch { /* skip */ }
  }

  // ---- background-image (CSSスタイル) ----
  const bgCandidates = document.querySelectorAll(
    '[style*="background"], [class*="thumb"], [class*="image"], [class*="photo"], [class*="gallery"]'
  );
  for (const el of bgCandidates) {
    const style = window.getComputedStyle(el);
    const bg = style.backgroundImage;
    if (!bg || bg === 'none') continue;
    const match = bg.match(/url\(["']?([^"')]+)["']?\)/);
    if (match) addImage(match[1], '', 'bg');
  }

  return {
    images,
    pageTitle: document.title,
    pageUrl:   location.href,
  };
}

// ============================================================
// URL正規化（重複チェック用）
// パスのファイル名が32文字以上の16進数ハッシュならクエリを除去
// 例: hash.png?w=54&thumb=true と hash.png を同一視
// ============================================================
function normalizeUrlForDedup(url) {
  try {
    const u        = new URL(url);
    const basename = u.pathname.split('/').pop().replace(/\.[^.]+$/, '');
    if (/^[0-9a-f]{32,}$/i.test(basename)) {
      return u.origin + u.pathname;
    }
  } catch { /* fall through */ }
  return url;
}

function isHashCdnUrl(url) {
  try {
    const basename = new URL(url).pathname.split('/').pop().replace(/\.[^.]+$/, '');
    return /^[0-9a-f]{32,}$/i.test(basename);
  } catch {
    return false;
  }
}

// ============================================================
// コンテキストからタイトルテキストを取得（altが空の場合のフォールバック）
// 1) 親<a>のテキスト  2) 近傍の見出し/タイトル要素  3) data-qa属性
// ============================================================
function getContextAlt(imgEl) {
  if (!imgEl) return '';

  // 1) 親 <a> のテキスト（PS Storeのゲームタイトル等）
  const parentA = imgEl.closest('a');
  if (parentA) {
    const txt = parentA.textContent.trim();
    if (txt.length >= 2 && txt.length <= 120) return txt;
  }

  // 2) 同一カード要素内の見出し・タイトル
  const container = imgEl.closest(
    'li, article, figure, [class*="card"], [class*="tile"], [class*="item"], [class*="product"]'
  );
  if (container) {
    const heading = container.querySelector(
      'h1,h2,h3,h4,h5,span[class*="title"],span[class*="name"],p[class*="title"],div[class*="title"]'
    );
    if (heading) {
      const txt = heading.textContent.trim();
      if (txt.length >= 2 && txt.length <= 120) return txt;
    }
  }

  // 3) data-qa属性（PS Store独自）
  const qaEl = imgEl.closest('[data-qa]');
  if (qaEl?.dataset?.qa) {
    const qa = qaEl.dataset.qa;
    if (!/media|image|thumb|cover|gallery/i.test(qa) && qa.length >= 2) return qa;
  }

  return '';
}

// ============================================================
// alt属性テキストからファイル名を生成（拡張子はURLから引き継ぐ）
// ============================================================
function buildFilenameFromAlt(alt, urlFilename) {
  if (!alt || alt.trim().length < 2) return null;

  const dot  = urlFilename.lastIndexOf('.');
  const base = dot >= 0 ? urlFilename.slice(0, dot) : urlFilename;
  if (alt.trim() === base) return null;

  const ext = dot >= 0 ? urlFilename.slice(dot) : '.jpg';

  const sanitized = alt
    .replace(/[\u2460-\u2473]/g, c => `(${c.codePointAt(0) - 0x245F})`)
    .replace(/[\u2474-\u2487]/g, c => `(${c.codePointAt(0) - 0x2473})`)
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '_')
    .trim()
    .substring(0, 80);

  return sanitized ? sanitized + ext : null;
}

// ============================================================
// srcset から最高解像度のURLを返す
// ============================================================
function getBestSrcset(srcset) {
  if (!srcset) return null;
  const entries = srcset.split(',').map(s => {
    const parts = s.trim().split(/\s+/);
    const url   = parts[0];
    const desc  = parts[1] || '1x';
    const w     = desc.endsWith('w') ? parseFloat(desc) : 0;
    const x     = desc.endsWith('x') ? parseFloat(desc) : 1;
    return { url, w, x };
  }).filter(e => e.url);

  if (entries.length === 0) return null;

  const hasW = entries.some(e => e.w > 0);
  if (hasW) {
    return entries.reduce((a, b) => b.w > a.w ? b : a).url;
  } else {
    return entries.reduce((a, b) => b.x > a.x ? b : a).url;
  }
}

// ============================================================
// URLからファイル名を取得
// ============================================================
function getFilename(url) {
  try {
    const u     = new URL(url);
    const parts = u.pathname.split('/');
    const name  = parts[parts.length - 1];
    return decodeURIComponent(name.split('?')[0]) || 'image.jpg';
  } catch {
    return 'image.jpg';
  }
}
