window.DATA_BASE = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbS9yZXBvcy9jaXR5ZWxmL1N0b3J5X2RhdGEvY29udGVudHMv');
window.BAL_URL = atob('aHR0cHM6Ly9hcGkudnNlZ3B0LnJ1L3YxL2JhbGFuY2U=');
window.db = { characters: [], timeline: [], books: [], settings: { style_anchor: "" } };
window.dbSha = '';

window.fetchMeta = async (p, base = window.DATA_BASE) => {
  const r = await fetch(base + p + '?t=' + Date.now(), { headers: getHeaders() });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return await r.json();
};

window.checkBalance = async () => {
  let bar = document.getElementById('balBar');
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'balBar';
    bar.style.cssText = 'font-size:12px;color:#90caf9;text-align:center;margin-bottom:4px;';
    const st = document.getElementById('status'); st.parentNode.insertBefore(bar, st);
  }
  const key = localStorage.getItem('ai_token') || '';
  if (!key) return;
  try {
    const d = await (await fetch(window.BAL_URL, { headers: { 'Authorization': 'Bearer ' + key } })).json();
    if (d?.data?.credits !== undefined) bar.textContent = 'Баланс VseGPT: ' + Number(d.data.credits).toFixed(2) + ' кр.';
  } catch (e) {}
};

window.callAI = async (messages) => {
  const key = localStorage.getItem('ai_token') || '';
  const model = document.getElementById('aiModel').value.trim() || localStorage.getItem('ai_model') || 'google/gemini-2.5-flash';
  if (!key) throw new Error('Нет ключа VseGPT');
  const r = await fetch(AI_URL, {
    method: 'POST', headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, temperature: 0.2 })
  });
  const d = await r.json(); window.checkBalance();
  if (!d.choices) throw new Error(d.error ? d.error.message : JSON.stringify(d));
  return d.choices[0].message.content;
};

window.saveDB = async () => {
  setStatus('Сохранение в сейф...', false);
  if (!window.dbSha) window.dbSha = (await window.fetchMeta('database.json')).sha;
  const content = btoa(unescape(encodeURIComponent(JSON.stringify(window.db, null, 2))));
  const d = await (await fetch(window.DATA_BASE + 'database.json', { method: 'PUT', headers: getHeaders(), body: JSON.stringify({ message: 'db', content, sha: window.dbSha }) })).json();
  if (d.content) { window.dbSha = d.content.sha; if (window.renderAll) window.renderAll(); setStatus('Сохранено в сейф!', false); }
  else setStatus('Ошибка GitHub: ' + (d.message || ''), true);
};

window.onSaveCfg = async () => {
  try {
    const m = await window.fetchMeta('database.json'); window.dbSha = m.sha;
    const c = JSON.parse(decodeURIComponent(escape(atob(m.content))));
    if (c.characters) window.db = { characters: c.characters || [], timeline: c.timeline || [], books: c.books || [], settings: c.settings || {} };
  } catch (e) {}
  window.db.settings.style_anchor = document.getElementById('ghAnchor').value.trim();
  await window.saveDB(); window.checkBalance();
};

window.appendLogic = async () => {
  const add = document.getElementById('updRawCode').value.trim();
  if (!add) return alert('Вставьте код в поле выше');
  const m = await window.fetchMeta('logic.js', CODE_BASE);
  const old = decodeURIComponent(escape(atob(m.content)));
  await updateRepoFile('logic.js', old + '\n\n' + add);
};

if (!document.getElementById('btnAppend')) {
  const btn = document.createElement('button'); btn.id = 'btnAppend'; btn.className = 'green';
  btn.textContent = 'Дописать кусок в конец logic.js'; btn.onclick = window.appendLogic;
  document.getElementById('updRawCode').after(btn);
}

window.bootApp = async () => {
  try {
    const data = await window.fetchMeta('database.json'); window.dbSha = data.sha;
    const raw = JSON.parse(decodeURIComponent(escape(atob(data.content))));
    window.db = { characters: raw.characters || [], timeline: raw.timeline || [], books: raw.books || [], settings: raw.settings || { style_anchor: "" } };
    window.db.characters.forEach(c => { if (!c.photos) c.photos = []; });
    document.getElementById('ghAnchor').value = window.db.settings.style_anchor || '';
    if (window.renderAll) window.renderAll();
    if (window.initBooks) await window.initBooks();
    setStatus('База и баланс подключены!', false);
  } catch (e) { setStatus('Ошибка базы: ' + e.message, true); }
  window.checkBalance();
};
window.bootApp();