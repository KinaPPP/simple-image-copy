const allowedDomainsEl = document.getElementById('allowedDomains');
const minWidthEl       = document.getElementById('minWidth');
const minHeightEl      = document.getElementById('minHeight');
const saveBtn          = document.getElementById('saveBtn');
const saveStatus       = document.getElementById('saveStatus');

const inclImagesEl = document.getElementById('inclImages');
const inclVideosEl = document.getElementById('inclVideos');
const inclBgEl     = document.getElementById('inclBg');

// 設定を読み込む
chrome.storage.sync.get(['allowedDomains', 'minWidth', 'minHeight', 'inclImages', 'inclVideos', 'inclBg'], (data) => {
  allowedDomainsEl.value = data.allowedDomains || '';
  minWidthEl.value       = data.minWidth  ?? 50;
  minHeightEl.value      = data.minHeight ?? 50;
  inclImagesEl.checked   = data.inclImages ?? true;
  inclVideosEl.checked   = data.inclVideos ?? true;
  inclBgEl.checked       = data.inclBg    ?? false;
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
  };
  saveBtn.disabled = true;
  chrome.storage.sync.set(settings, () => {
    saveStatus.classList.add('visible');
    setTimeout(() => window.close(), 800);
  });
});
