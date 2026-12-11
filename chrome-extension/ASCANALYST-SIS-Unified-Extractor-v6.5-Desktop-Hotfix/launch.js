document.getElementById('openSync').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('sync.html')});
