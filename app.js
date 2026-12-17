const API_BASE = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbS9yZXBvcy9jaXR5ZWxmL1N0b3J5X2J1aWxkZXIvY29udGVudHMv');
const AI_URL = atob('aHR0cHM6Ly9hcGkudnNlZ3B0LnJ1L3YxL2NoYXQvY29tcGxldGlvbnM=');
let db = { characters: [], timeline: [], full_story: "", settings: { style_anchor: "" } };
let dbSha = '';
let tocItems = [];

function showTab(id, el) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  el.classList.add('active');
  document.getElementById(id).classList.add('active');
}

function setStatus(msg, err) {
  const el = document.getElementById('status');
  el.style.color = err ? '#f44336' : '#4caf50';
  el.textContent = msg;
}

function getHeaders() {
  return {
    'Authorization': 'Bearer ' + (localStorage.getItem('gh_token') || ''),
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json'
  };
}

async function fetchFileMeta(path) {
  const res = await fetch(API_BASE + path + '?t=' + Date.now(), { headers: getHeaders() });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.json();
}

async function loadDB() {
  document.getElementById('ghToken').value = localStorage.getItem('gh_token') || '';
  document.getElementById('aiToken').value = localStorage.getItem('ai_token') || '';
  document.getElementById('aiModel').value = localStorage.getItem('ai_model') || 'openai/gpt-4o-mini';
  try {
    const data = await fetchFileMeta('database.json');
    dbSha = data.sha;
    db = JSON.parse(decodeURIComponent(escape(atob(data.content))));
    if (!db.full_story) db.full_story = "";
    db.characters.forEach(c => { if (!c.photos) c.photos = c.photo ? [{ url: c.photo, age: 0, desc: c.base }] : []; });
    document.getElementById('ghAnchor').value = db.settings.style_anchor || '';
    document.getElementById('fullStory').value = db.full_story;
    buildToc();
    renderAll();
    setStatus('База синхронизирована', false);
  } catch (e) { setStatus('Проверьте ключи во вкладке "Ключ"', true); }
}

async function saveDB() {
  setStatus('Сохранение в GitHub...', false);
  try {
    if (!dbSha) { const meta = await fetchFileMeta('database.json'); dbSha = meta.sha; }
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(db, null, 2))));
    const res = await fetch(API_BASE + 'database.json', {
      method: 'PUT', headers: getHeaders(),
      body: JSON.stringify({ message: 'update db', content: content, sha: dbSha })
    });
    const data = await res.json();
    if (data.content) {
      dbSha = data.content.sha;
      renderAll();
      setStatus('Сохранено в репозиторий!', false);
    } else { setStatus('Ошибка GitHub: ' + (data.message || ''), true); }
  } catch (e) { setStatus('Ошибка сети или токена', true); }
}

async function saveCfg() {
  localStorage.setItem('gh_token', document.getElementById('ghToken').value.trim());
  localStorage.setItem('ai_token', document.getElementById('aiToken').value.trim());
  localStorage.setItem('ai_model', document.getElementById('aiModel').value.trim() || 'openai/gpt-4o-mini');
  try {
    const meta = await fetchFileMeta('database.json');
    dbSha = meta.sha;
    const cur = JSON.parse(decodeURIComponent(escape(atob(meta.content))));
    if (cur.characters) db = cur;
  } catch (e) {}
  db.settings.style_anchor = document.getElementById('ghAnchor').value.trim();
  await saveDB();
}

async function callAI(messages) {
  const key = localStorage.getItem('ai_token') || '';
  const model = localStorage.getItem('ai_model') || 'openai/gpt-4o-mini';
  if (!key) throw new Error('Нет ключа VseGPT');
  const res = await fetch(AI_URL, {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: model, messages: messages, temperature: 0.2 })
  });
  const data = await res.json();
  if (!data.choices) throw new Error(data.error ? data.error.message : 'Ошибка AI');
  return data.choices[0].message.content;
}

function resizeImage(file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const max = 800;
      let w = img.width, h = img.height;
      if (w > max || h > max) {
        if (w > h) { h = Math.round(h * max / w); w = max; }
        else { w = Math.round(w * max / h); h = max; }
      }
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.src = URL.createObjectURL(file);
  });
}
async function batchUploadPhotos() {
  const charId = document.getElementById('uploadCharSel').value;
  const files = document.getElementById('cFiles').files;
  if (!charId || !files.length) return alert('Выберите героя и фотографии');
  const ch = db.characters.find(c => c.id == charId);
  const safeName = ch.name.replace(/[^a-zA-Z0-9]/g, '') || 'Hero';

  for (let i = 0; i < files.length; i++) {
    setStatus(`Фото ${i + 1} из ${files.length}: анализ внешности и возраста...`, false);
    try {
      const dataUrl = await resizeImage(files[i]);
      const aiTxt = await callAI([{
        role: 'user',
        content: [
          { type: 'text', text: 'Analyze person on photo. Reply STRICTLY in JSON without markdown: {"age": number, "permanent": "concise English permanent facial features, eye color, build", "desc": "concise English clothes, hairstyle and condition on this specific photo"}' },
          { type: 'image_url', image_url: { url: dataUrl } }
        ]
      }]);
      const info = JSON.parse(aiTxt.replace(/```json|```/g, '').trim());
      if (!ch.base && info.permanent) ch.base = info.permanent;
      const age = info.age || 30;
      const fName = `images/${safeName}_age${age}_${Date.now().toString().slice(-4)}_${i + 1}.jpg`;
      const res = await fetch(API_BASE + fName, {
        method: 'PUT', headers: getHeaders(),
        body: JSON.stringify({ message: 'add char photo', content: dataUrl.split(',')[1] })
      });
      const up = await res.json();
      if (up.content) ch.photos.push({ url: up.content.download_url, age: age, desc: info.desc, file: fName });
    } catch (e) { setStatus(`Сбой на фото ${i + 1}: ${e.message}`, true); }
  }
  document.getElementById('cFiles').value = '';
  await saveDB();
}

async function addChar() {
  const name = document.getElementById('cName').value.trim();
  const base = document.getElementById('cBase').value.trim();
  if (!name) return alert('Введите имя');
  db.characters.push({ id: Date.now(), name: name, base: base, photos: [] });
  document.getElementById('cName').value = '';
  document.getElementById('cBase').value = '';
  await saveDB();
}

async function aiAnalyzeFragment() {
  const ta = document.getElementById('fullStory');
  const sel = ta.value.substring(ta.selectionStart, ta.selectionEnd).trim();
  if (!sel) return alert('Сначала выделите фрагмент текста в окне сюжета!');
  setStatus('ИИ разбирает сцену и подбирает фото...', false);
  try {
    const charsInfo = db.characters.map(c => ({ id: c.id, name: c.name, base: c.base, photos: c.photos.map((p, idx) => ({ idx, age: p.age, desc: p.desc })) }));
    const prompt = `Story fragment:\n"${sel}"\n\nAvailable characters DB:\n${JSON.stringify(charsInfo)}\n\nTask: Identify characters in fragment, their exact age/state in this scene, pick best matching photo idx for each, and write a vivid English video generation prompt combining permanent traits, current state, action and environment. Reply STRICTLY in JSON without markdown:\n{"title":"short Russian title","prompt":"English video prompt","refs":[{"charName":"name","age":number,"photoUrl":"exact url from DB"}]}`;
    const resTxt = await callAI([{ role: 'user', content: prompt }]);
    const parsed = JSON.parse(resTxt.replace(/```json|```/g, '').trim());
    db.timeline.push({ id: Date.now(), title: parsed.title || 'Сцена', prompt: parsed.prompt, refs: parsed.refs || [] });
    await saveDB();
    document.getElementById('selScene').value = db.timeline.length - 1;
    buildPrompt();
    document.querySelectorAll('.tab')[0].click();
  } catch (e) { setStatus('Ошибка ИИ-разбора: ' + e.message, true); }
}

function buildToc() {
  const txt = document.getElementById('fullStory').value;
  const sel = document.getElementById('tocSelect');
  tocItems = [];
  sel.innerHTML = '<option value="">-- Быстрый переход по содержанию --</option>';
  if (!txt) return;
  const lines = txt.split('\n');
  let pos = 0;
  lines.forEach(line => {
    const tr = line.trim();
    if (tr.length > 0 && tr.length < 70 && (/^(глава|часть|пролог|эпилог|акт|сцена|\d+[\.\)])/i.test(tr) || tr === tr.toUpperCase())) {
      tocItems.push({ title: tr, pos: pos });
    }
    pos += line.length + 1;
  });
  if (tocItems.length < 2) {
    tocItems = [];
    for (let i = 0; i < txt.length; i += 1500) {
      const preview = txt.slice(i, i + 60).replace(/\s+/g, ' ').trim();
      tocItems.push({ title: `Блок ${Math.floor(i / 1500) + 1}: ${preview}...`, pos: i });
    }
  }
  tocItems.forEach((item, idx) => { sel.innerHTML += `<option value="${idx}">${item.title}</option>`; });
}
function selectParagraphAt(pos) {
  const ta = document.getElementById('fullStory');
  const txt = ta.value;
  let start = txt.lastIndexOf('\n', pos);
  start = start === -1 ? 0 : start + 1;
  let end = txt.indexOf('\n', pos);
  if (end === -1) end = txt.length;
  ta.focus();
  ta.setSelectionRange(start, end);
  ta.scrollTop = ta.scrollHeight * (start / Math.max(1, txt.length)) - 60;
}

function jumpToToc() {
  const idx = document.getElementById('tocSelect').value;
  if (idx !== '') selectParagraphAt(tocItems[idx].pos);
}

function findInStory() {
  const q = document.getElementById('searchBox').value.trim().toLowerCase();
  if (!q) return alert('Введите слово для поиска');
  const ta = document.getElementById('fullStory');
  const txt = ta.value.toLowerCase();
  let found = txt.indexOf(q, ta.selectionEnd);
  if (found === -1) found = txt.indexOf(q, 0);
  if (found === -1) return setStatus('Совпадений не найдено', true);
  selectParagraphAt(found);
  setStatus('Найдено и выделено!', false);
}

async function updateRepoFile(path, newText) {
  setStatus(`Обновление ${path} в GitHub...`, false);
  const meta = await fetchFileMeta(path);
  const content = btoa(unescape(encodeURIComponent(newText)));
  const res = await fetch(API_BASE + path, {
    method: 'PUT', headers: getHeaders(),
    body: JSON.stringify({ message: 'self-update ' + path, content: content, sha: meta.sha })
  });
  if (!res.ok) throw new Error('Ошибка записи ' + path);
  setStatus(`Файл ${path} обновлен! Перезагрузка через 35 сек...`, false);
  setTimeout(() => location.reload(true), 35000);
}

async function pushSelfUpdate() {
  const path = document.getElementById('updTarget').value;
  const code = document.getElementById('updRawCode').value.trim();
  if (!code) return alert('Вставьте код в поле ниже');
  try { await updateRepoFile(path, code); } catch (e) { setStatus(e.message, true); }
}

async function aiSelfUpdate() {
  const path = document.getElementById('updTarget').value;
  const task = document.getElementById('updPrompt').value.trim();
  if (!task) return alert('Опишите, что нужно изменить');
  try {
    setStatus(`Читаю текущий ${path}...`, false);
    const meta = await fetchFileMeta(path);
    const oldCode = decodeURIComponent(escape(atob(meta.content)));
    setStatus('ИИ переписывает код программы...', false);
    const resTxt = await callAI([{ role: 'user', content: `You are a senior JS/HTML developer. Modify this ${path} file according to user request: "${task}". Return ONLY the complete valid updated file code without markdown blocks or explanations.\n\nCurrent code:\n${oldCode}` }]);
    const cleanCode = resTxt.replace(/^```[a-z]*\n?|```$/gi, '').trim();
    await updateRepoFile(path, cleanCode);
  } catch (e) { setStatus('Ошибка ИИ-обновления: ' + e.message, true); }
}

async function extractDocxText(buffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  let pos = 0;
  while (pos < bytes.length - 30) {
    if (view.getUint32(pos, true) === 0x04034b50) {
      const comp = view.getUint16(pos + 8, true), cSize = view.getUint32(pos + 18, true);
      const nLen = view.getUint16(pos + 26, true), eLen = view.getUint16(pos + 28, true);
      const name = new TextDecoder().decode(bytes.slice(pos + 30, pos + 30 + nLen));
      const start = pos + 30 + nLen + eLen;
      if (name === 'word/document.xml') {
        let raw = bytes.slice(start, start + cSize);
        if (comp === 8) {
          const ds = new DecompressionStream('deflate-raw');
          const w = ds.writable.getWriter(); w.write(raw); w.close();
          raw = new Uint8Array(await new Response(ds.readable).arrayBuffer());
        }
        const doc = new DOMParser().parseFromString(new TextDecoder().decode(raw), 'text/xml');
        return Array.from(doc.getElementsByTagName('w:p')).map(p => Array.from(p.getElementsByTagName('w:t')).map(t => t.textContent).join('')).join('\n');
      }
      pos = start + cSize;
    } else pos++;
  }
  throw new Error('XML not found');
}

async function readDocFile(input) {
  const file = input.files[0];
  if (!file) return;
  try {
    document.getElementById('fullStory').value = file.name.endsWith('.docx') ? await extractDocxText(await file.arrayBuffer()) : await file.text();
    buildToc();
    setStatus('Файл прочитан! Нажмите "Сохранить общий сюжет"', false);
  } catch (e) { setStatus('Ошибка чтения файла', true); }
}

async function saveFullStory() { db.full_story = document.getElementById('fullStory').value; buildToc(); await saveDB(); }

function renderAll() {
  const cList = document.getElementById('charList'), uSel = document.getElementById('uploadCharSel');
  cList.innerHTML = ''; uSel.innerHTML = '<option value="">-- Выберите героя --</option>';
  db.characters.forEach(c => {
    uSel.innerHTML += `<option value="${c.id}">${c.name} (${c.photos.length} фото)</option>`;
    const imgs = c.photos.map(p => `<div class="g-item"><img src="${p.url}"><div>~${p.age} лет</div></div>`).join('');
    cList.innerHTML += `<div class="card"><b>${c.name}</b> (${c.photos.length} фото)<br><small>${c.base || 'Черты заполнятся при загрузке фото'}</small><div class="gallery">${imgs}</div></div>`;
  });
  const sList = document.getElementById('sceneList'), selScene = document.getElementById('selScene');
  sList.innerHTML = ''; selScene.innerHTML = '<option value="">-- Выберите сцену --</option>';
  db.timeline.forEach((s, idx) => {
    sList.innerHTML += `<div class="card"><b>${s.title}</b><br><small>${s.prompt || s.action}</small></div>`;
    selScene.innerHTML += `<option value="${idx}">${s.title}</option>`;
  });
}

function buildPrompt() {
  const idx = document.getElementById('selScene').value;
  const linksDiv = document.getElementById('photoLinks');
  linksDiv.innerHTML = '';
  if (idx === '') return;
  const s = db.timeline[idx];
  const anchor = db.settings.style_anchor ? ', ' + db.settings.style_anchor : '';
  document.getElementById('outPrompt').value = (s.prompt || s.action || '') + anchor;
  if (s.refs && s.refs.length) {
    s.refs.forEach((r, i) => {
      if (r.photoUrl) linksDiv.innerHTML += `<div class="card"><b>${r.charName}</b> (~${r.age} лет):<br><input id="ref_${i}" value="${r.photoUrl}" readonly><button onclick="copyText('ref_${i}')">Скопировать ссылку</button></div>`;
    });
  }
}

function copyText(id) {
  const el = document.getElementById(id);
  el.select(); navigator.clipboard.writeText(el.value);
  setStatus('Скопировано в буфер!', false);
}

loadDB();