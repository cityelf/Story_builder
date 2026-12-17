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

window.resizeImg = (file) => new Promise(res => {
  const img = new Image();
  img.onload = () => {
    let w = img.width, h = img.height, max = 800;
    if (w > max || h > max) { if (w > h) { h = Math.round(h * max / w); w = max; } else { w = Math.round(w * max / h); h = max; } }
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h); res(c.toDataURL('image/jpeg', 0.82));
  };
  img.src = URL.createObjectURL(file);
});

window.getPrivImg = async (p) => 'data:image/jpeg;base64,' + (await window.fetchMeta(p)).content.replace(/\n/g, '');

window.downloadPrivatePhoto = async (p) => {
  setStatus('Скачивание фото...', false);
  try { const a = document.createElement('a'); a.href = await window.getPrivImg(p); a.download = p.split('/').pop(); a.click(); setStatus('Фото скачано!', false); }
  catch (e) { setStatus('Ошибка скачивания', true); }
};

window.addChar = async () => {
  const name = document.getElementById('cName').value.trim(), base = document.getElementById('cBase').value.trim();
  if (!name) return alert('Введите имя');
  window.db.characters.push({ id: Date.now(), name, base, photos: [] });
  document.getElementById('cName').value = ''; document.getElementById('cBase').value = '';
  await window.saveDB();
};

window.batchUploadPhotos = async () => {
  const cid = document.getElementById('uploadCharSel').value, files = document.getElementById('cFiles').files;
  if (!cid || !files.length) return alert('Выберите героя и фото');
  const ch = window.db.characters.find(c => c.id == cid), safe = ch.name.replace(/[^a-zA-Z0-9]/g, '') || 'Hero';
  for (let i = 0; i < files.length; i++) {
    setStatus(`Фото ${i + 1}/${files.length}: анализ...`, false);
    try {
      const dataUrl = await window.resizeImg(files[i]);
      const aiTxt = await window.callAI([{ role: 'user', content: [
        { type: 'text', text: 'Analyze person. Reply STRICTLY JSON without markdown: {"age":number,"permanent":"English permanent facial features","desc":"English clothes and condition"}' },
        { type: 'image_url', image_url: { url: dataUrl } }
      ]}]);
      const info = JSON.parse(aiTxt.replace(/```json|```/g, '').trim());
      if (!ch.base && info.permanent) ch.base = info.permanent;
      const age = info.age || 30, fName = `images/${safe}_age${age}_${Date.now().toString().slice(-4)}_${i + 1}.jpg`;
      const up = await (await fetch(window.DATA_BASE + fName, { method: 'PUT', headers: getHeaders(), body: JSON.stringify({ message: 'img', content: dataUrl.split(',')[1] }) })).json();
      if (up.content) ch.photos.push({ age, desc: info.desc, file: fName });
    } catch (e) { setStatus(`Сбой фото ${i + 1}: ${e.message}`, true); }
  }
  document.getElementById('cFiles').value = ''; await window.saveDB();
};

window.renderAll = () => {
  const cList = document.getElementById('charList'), uSel = document.getElementById('uploadCharSel');
  if (cList && uSel) {
    cList.innerHTML = ''; uSel.innerHTML = '<option value="">-- Выберите героя --</option>';
    window.db.characters.forEach(c => {
      uSel.innerHTML += `<option value="${c.id}">${c.name} (${c.photos.length})</option>`;
      const imgs = c.photos.map(p => `<div class="g-item"><img data-file="${p.file}"><div>~${p.age}л</div></div>`).join('');
      cList.innerHTML += `<div class="card"><b>${c.name}</b> (${c.photos.length} фото)<br><small>${c.base || 'Черты заполнятся с фото'}</small><div class="gallery">${imgs}</div></div>`;
    });
    document.querySelectorAll('img[data-file]').forEach(async img => { try { img.src = await window.getPrivImg(img.getAttribute('data-file')); } catch (e) {} });
  }
  if (window.renderBooksAndScenes) window.renderBooksAndScenes();
};
window.renderAll();