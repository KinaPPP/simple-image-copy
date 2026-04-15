// background.js — 軽量 service worker
// popup からのメッセージは直接 chrome.tabs.sendMessage で処理するため
// ここでは特別な処理は不要
chrome.runtime.onInstalled.addListener(() => {
  // デフォルト設定の初期化
  chrome.storage.sync.get(['allowedDomains', 'minWidth', 'minHeight'], (data) => {
    if (data.allowedDomains === undefined) {
      chrome.storage.sync.set({
        allowedDomains: '',   // 空 = 全サイト許可
        minWidth:  50,
        minHeight: 50,
      });
    }
  });
});
