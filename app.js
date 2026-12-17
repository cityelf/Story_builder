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
  setStatus('Ключи сохранены!', false);
}
async function updateRepoFile(path, newText) {
  setStatus('Заливка ' + path + '...', false);
  const m = await (await fetch(CODE_BASE + path + '?t=' + Date.now(), { headers: getHeaders() })).json();
  const r = await fetch(CODE_BASE + path, { method: 'PUT', headers: getHeaders(), body: JSON.stringify({ message: 'upd', content: btoa(unescape(encodeURIComponent(newText))), sha: m.sha }) });
  if (!r.ok) throw new Error('Ошибка GitHub: ' + r.status);
  setStatus('Готово! Перезагрузка через 35 сек...', false);
  setTimeout(() => location.reload(true), 35000);
}
async function pushSelfUpdate() {
  try { await updateRepoFile(document.getElementById('updTarget').value, document.getElementById('updRawCode').value.trim()); } catch (e) { setStatus(e.message, true); }
}
async function aiSelfUpdate() {
  const path = document.getElementById('updTarget').value, task = document.getElementById('updPrompt').value.trim();
  if (!task) return alert('Введите задачу');
  try {
    setStatus('ИИ (gpt-4o) собирает программу...', false);
    const m = await (await fetch(CODE_BASE + path + '?t=' + Date.now(), { headers: getHeaders() })).json();
    const old = decodeURIComponent(escape(atob(m.content)));
    const r = await fetch(AI_URL, { method: 'POST', headers: { 'Authorization': 'Bearer ' + localStorage.getItem('ai_token'), 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'openai/gpt-4o', messages: [{ role: 'user', content: 'Task: ' + task + '\nReturn ONLY valid complete JS code without markdown.\n\nCurrent code:\n' + old }] }) });
    const d = await r.json();
    await updateRepoFile(path, d.choices[0].message.content.replace(/^```[a-z]*\n?|```$/gi, '').trim());
  } catch (e) { setStatus('Ошибка: ' + e.message, true); }
}
document.getElementById('ghToken').value = localStorage.getItem('gh_token') || '';
document.getElementById('aiToken').value = localStorage.getItem('ai_token') || '';
document.getElementById('aiModel').value = localStorage.getItem('ai_model') || 'openai/gpt-4o-mini';
setStatus('Самообновление готово! Откройте вкладку Ключ', false);
