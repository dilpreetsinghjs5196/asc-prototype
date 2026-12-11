document.getElementById('openReports').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('report-import.html')});
