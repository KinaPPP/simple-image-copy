const allowedDomainsEl = document.getElementById('allowedDomains');
const minWidthEl       = document.getElementById('minWidth');
const minHeightEl      = document.getElementById('minHeight');
const saveBtn          = document.getElementById('saveBtn');
const saveStatus       = document.getElementById('saveStatus');

const inclImagesEl = document.getElementById('inclImages');
const inclVideosEl = document.getElementById('inclVideos');
const inclBgEl     = document.getElementById('inclBg');

const excludeKeywordsEl   = document.getElementById('excludeKeywords');
const autoExcludeRepeatEl = document.getElementById('autoExcludeRepeat');
const seenCountEl         = document.getElementById('seenCount');
const clearSeenBtn        = document.getElementById('clearSeenBtn');
const SEEN_KEY = 'seenImages';

// 設定を読み込む
chrome.storage.sync.get(['allowedDomains', 'minWidth', 'minHeight', 'inclImages', 'inclVideos', 'inclBg', 'excludeKeywords', 'autoExcludeRepeat'], (data) => {
  allowedDomainsEl.value = data.allowedDomains || '';
  minWidthEl.value       = data.minWidth  ?? 50;
  minHeightEl.value      = data.minHeight ?? 50;
  inclImagesEl.checked   = data.inclImages ?? true;
  inclVideosEl.checked   = data.inclVideos ?? true;
  inclBgEl.checked       = data.inclBg    ?? false;
  excludeKeywordsEl.value     = data.excludeKeywords || '';
  autoExcludeRepeatEl.checked = data.autoExcludeRepeat ?? true;
});

// 覚えている画像の件数
function showSeenCount() {
  chrome.storage.local.get(SEEN_KEY, (data) => {
    const store = data[SEEN_KEY] || {};
    const sites = Object.keys(store).length;
    const total = Object.values(store).reduce((n, s) => n + Object.keys(s).length, 0);
    seenCountEl.textContent = `覚えている画像：${total} 件（${sites} サイト）`;
    clearSeenBtn.disabled = total === 0;
  });
}
showSeenCount();

// 記憶を消す（保存ボタンを押さなくてもすぐ消える）
clearSeenBtn.addEventListener('click', () => {
  chrome.storage.local.remove(SEEN_KEY, showSeenCount);
});

// 保存 → 表示確認後にタブを閉じて元のタブへ戻る
saveBtn.addEventListener('click', () => {
  const settings = {
    allowedDomains: allowedDomainsEl.value.trim(),
    minWidth:       parseInt(minWidthEl.value, 10)  || 0,
    minHeight:      parseInt(minHeightEl.value, 10) || 0,
    inclImages:     inclImagesEl.checked,
    inclVideos:     inclVideosEl.checked,
    inclBg:         inclBgEl.checked,
    excludeKeywords:   excludeKeywordsEl.value.split('\n').map(s => s.trim()).filter(Boolean).join('\n'),
    autoExcludeRepeat: autoExcludeRepeatEl.checked,
  };
  saveBtn.disabled = true;
  chrome.storage.sync.set(settings, () => {
    saveStatus.classList.add('visible');
    setTimeout(() => window.close(), 800);
  });
});
