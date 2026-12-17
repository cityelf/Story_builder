const CODE_BASE = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbS9yZXBvcy9jaXR5ZWxmL1N0b3J5X2J1aWxkZXIvY29udGVudHMv');
const AI_URL = atob('aHR0cHM6Ly9hcGkudnNlZ3B0LnJ1L3YxL2NoYXQvY29tcGxldGlvbnM=');

function showTab(id, el) {
  document.querySelectorAll('.tab,.panel').forEach(x => x.classList.remove('active'));
  el.classList.add('active'); document.getElementById(id).classList.add('active');
}
function setStatus(msg, err) {
  const el = document.getElementById('status'); el.style.color = err ? '#f44336' : '#4caf50'; el.textContent = msg;
}
function getHeaders() {
  return { 'Authorization': 'Bearer ' + (localStorage.getItem('gh_token') || ''), 'Accept': 'application/vnd.github+json', 'Content-Type': 'application/json' };
}
function saveCfg() {
  localStorage.setItem('gh_token', document.getElementById('ghToken').value.trim());
  localStorage.setItem('ai_token', document.getElementById('aiToken').value.trim());
  localStorage.setItem('ai_model', document.getElementById('aiModel').value.trim() || 'openai/gpt-4o-mini');
  if (window.onSaveCfg) window.onSaveCfg(); else setStatus('Ключи сохранены!', false);
}
async function updateRepoFile(path, newText) {
  const target = path === 'app.js' ? 'logic.js' : path;
  setStatus('Заливка ' + target + '...', false);
  const res = await fetch(CODE_BASE + target + '?t=' + Date.now(), { headers: getHeaders() });
  const body = { message: 'upd', content: btoa(unescape(encodeURIComponent(newText))) };
  if (res.ok) body.sha = (await res.json()).sha;
  const r = await fetch(CODE_BASE + target, { method: 'PUT', headers: getHeaders(), body: JSON.stringify(body) });
  if (!r.ok) throw new Error('GitHub ' + r.status);
  setStatus('Готово! Перезагрузка...', false); setTimeout(() => location.reload(true), 2000);
}
async function pushSelfUpdate() {
  try { await updateRepoFile(document.getElementById('updTarget').value, document.getElementById('updRawCode').value.trim()); } catch (e) { setStatus(e.message, true); }
}
async function aiSelfUpdate() {
  const path = document.getElementById('updTarget').value, task = document.getElementById('updPrompt').value.trim();
  if (!task) return alert('Введите задачу');
  try {
    setStatus('ИИ (gpt-4o) пишет код...', false);
    const target = path === 'app.js' ? 'logic.js' : path;
    const res = await fetch(CODE_BASE + target + '?t=' + Date.now(), { headers: getHeaders() });
    const old = res.ok ? decodeURIComponent(escape(atob((await res.json()).content))) : '';
    const r = await fetch(AI_URL, { method: 'POST', headers: { 'Authorization': 'Bearer ' + localStorage.getItem('ai_token'), 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'openai/gpt-4o', messages: [{ role: 'user', content: 'Task: ' + task + '\nReturn ONLY valid complete JS/HTML code without markdown.\n\nCurrent code:\n' + old }] }) });
    const d = await r.json();
    await updateRepoFile(target, d.choices[0].message.content.replace(/^```[a-z]*\n?|```$/gi, '').trim());
  } catch (e) { setStatus('Ошибка: ' + e.message, true); }
}
(async () => {
  document.getElementById('ghToken').value = localStorage.getItem('gh_token') || '';
  document.getElementById('aiToken').value = localStorage.getItem('ai_token') || '';
  document.getElementById('aiModel').value = localStorage.getItem('ai_model') || 'openai/gpt-4o-mini';
  try {
    const res = await fetch(CODE_BASE + 'logic.js?t=' + Date.now(), { headers: getHeaders() });
    if (res.ok) (new Function(decodeURIComponent(escape(atob((await res.json()).content)))))();
    else setStatus('Ядро готово. Откройте вкладку Ключ', false);
  } catch (e) { setStatus('Ошибка модуля: ' + e.message, true); }
})();
