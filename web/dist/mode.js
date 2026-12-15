window.PUSH_MODE = location.origin === 'http://127.0.0.1:48973' ? 'island' : 'preview';
try { document.documentElement.dataset.theme = localStorage.getItem('push.theme') === 'dark' ? 'dark' : 'light'; } catch {}
