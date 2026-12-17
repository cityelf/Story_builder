const CODE_BASE = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbS9yZXBvcy9jaXR5ZWxmL1N0b3J5X2J1aWxkZXIvY29udGVudHMv');
const DATA_BASE = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbS9yZXBvcy9jaXR5ZWxmL1N0b3J5X2RhdGEvY29udGVudHMv');
const AI_URL = atob('aHR0cHM6Ly9hcGkudnNlZ3B0LnJ1L3YxL2NoYXQvY29tcGxldGlvbnM=');
const BAL_URL = atob('aHR0cHM6Ly9hcGkudnNlZ3B0LnJ1L3YxL2JhbGFuY2U=');
let db = { characters: [], timeline: [], books: [], settings: { style_anchor: "" } };
let dbSha = '';
let currentPartSha = '';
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

async function fetchMeta(base, path) {
  const res = await fetch(base + path + '?t=' + Date.now(), { headers: getHeaders() });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.json();
}

async function checkBalance() {
  let bar = document.getElementById('balBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'balBar';
    bar.style.cssText = 'font-size:12px;color:#90caf9;text-align:center;margin-bottom:4px;';
    const st = document.getElementById('status');
    st.parentNode.insertBefore(bar, st);
  }
  const key = localStorage.getItem('ai_token') || '';
  if (!key) { bar.textContent = ''; return; }
  try {
    const res = await fetch(BAL_URL, { headers: { 'Authorization': 'Bearer ' + key } });
    const d = await res.json();
    if (d && d.data && d.data.credits !== undefined) {
      bar.textContent = 'Баланс VseGPT: ' + Number(d.data.credits).toFixed(2) + ' кр.';
    }
  } catch (e) {}
}

async function loadDB() {
  document.getElementById('ghToken').value = localStorage.getItem('gh_token') || '';
  document.getElementById('aiToken').value = localStorage.getItem('ai_token') || '';
  document.getElementById('aiModel').value = localStorage.getItem('ai_model') || 'openai/gpt-4o-mini';
  try {
    const data = await fetchMeta(DATA_BASE, 'database.json');
    dbSha = data.sha;
    const raw = JSON.parse(decodeURIComponent(escape(atob(data.content))));
    db = {
      characters: raw.characters || [],
      timeline: raw.timeline || [],
      books: raw.books || [],
      settings: raw.settings || { style_anchor: "" }
    };
    db.characters.forEach(c => { if (!c.photos) c.photos = []; });
    document.getElementById('ghAnchor').value = db.settings.style_anchor || '';
    renderAll();
    if (db.books.length > 0) {
      document.getElementById('bookPartSel').value = 0;
      await loadBookPart();
    }
    setStatus('Закрытая база синхронизирована', false);
  } catch (e) { setStatus('Ошибка загрузки: ' + e.message, true); }
  checkBalance();
}

async function saveDB() {
  setStatus('Сохранение в закрытый сейф...', false);
  try {
    if (!dbSha) { const meta = await fetchMeta(DATA_BASE, 'database.json'); dbSha = meta.sha; }
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(db, null, 2))));
    const res = await fetch(DATA_BASE + 'database.json', {
      method: 'PUT', headers: getHeaders(),
      body: JSON.stringify({ message: 'update private db', content: content, sha: dbSha })
    });
    const data = await res.json();
    if (data.content) {
      dbSha = data.content.sha;
      renderAll();
      setStatus('Сохранено в закрытый репозиторий!', false);
    } else { setStatus('Ошибка GitHub: ' + (data.message || ''), true); }
  } catch (e) { setStatus('Ошибка сети или токена', true); }
}

async function saveCfg() {
  localStorage.setItem('gh_token', document.getElementById('ghToken').value.trim());
  localStorage.setItem('ai_token', document.getElementById('aiToken').value.trim());
  localStorage.setItem('ai_model', document.getElementById('aiModel').value.trim() || 'openai/gpt-4o-mini');
  try {
    const meta = await fetchMeta(DATA_BASE, 'database.json');
    dbSha = meta.sha;
    const cur = JSON.parse(decodeURIComponent(escape(atob(meta.content))));
    if (cur.characters) db = { characters: cur.characters || [], timeline: cur.timeline || [], books: cur.books || [], settings: cur.settings || {} };
  } catch (e) {}
  db.settings.style_anchor = document.getElementById('ghAnchor').value.trim();
  await saveDB();
  checkBalance();
}
async function callAI(messages, customModel) {
  const key = localStorage.getItem('ai_token') || '';
  const model = customModel || localStorage.getItem('ai_model') || 'openai/gpt-4o-mini';
  if (!key) throw new Error('Нет ключа VseGPT');
  const res = await fetch(AI_URL, {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: model, messages: messages, temperature: 0.2 })
  });
  const data = await res.json();
  checkBalance();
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
    setStatus(`Фото ${i + 1} из ${files.length}: анализ...`, false);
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
      const res = await fetch(DATA_BASE + fName, {
        method: 'PUT', headers: getHeaders(),
        body: JSON.stringify({ message: 'add private photo', content: dataUrl.split(',')[1] })
      });
      const up = await res.json();
      if (up.content) ch.photos.push({ age: age, desc: info.desc, file: fName });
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
  if (!sel) return alert('Сначала выделите фрагмент текста!');
  setStatus('ИИ разбирает сцену и подбирает фото...', false);
  try {
    const charsInfo = db.characters.map(c => ({ id: c.id, name: c.name, base: c.base, photos: c.photos.map((p, idx) => ({ idx, age: p.age, desc: p.desc, file: p.file })) }));
    const prompt = `Story fragment:\n"${sel}"\n\nCharacters DB:\n${JSON.stringify(charsInfo)}\n\nIdentify characters in fragment, their visual age/state, pick best matching photo file for each, and write an English video prompt. Reply STRICTLY in JSON without markdown:\n{"title":"короткое название на русском","prompt":"English video prompt","refs":[{"charName":"name","age":number,"file":"exact file path from DB"}]}`;
    const resTxt = await callAI([{ role: 'user', content: prompt }]);
    const parsed = JSON.parse(resTxt.replace(/```json|```/g, '').trim());
    db.timeline.push({ id: Date.now(), title: parsed.title || 'Сцена', prompt: parsed.prompt, refs: parsed.refs || [] });
    await saveDB();
    document.getElementById('selScene').value = db.timeline.length - 1;
    buildPrompt();
    document.querySelectorAll('.tab')[0].click();
  } catch (e) { setStatus('Ошибка ИИ-разбора: ' + e.message, true); }
}

async function uploadNewBookPart(input) {
  const file = input.files[0];
  if (!file) return;
  setStatus('Чтение и загрузка части книги в сейф...', false);
  try {
    const text = file.name.endsWith('.docx') ? await extractDocxText(await file.arrayBuffer()) : await file.text();
    const titleInput = document.getElementById('newPartTitle');
    const title = (titleInput && titleInput.value.trim()) || file.name.replace(/\.(docx|txt)$/i, '');
    const fName = 'books/part_' + Date.now() + '.txt';
    const content = btoa(unescape(encodeURIComponent(text)));
    const res = await fetch(DATA_BASE + fName, {
      method: 'PUT', headers: getHeaders(),
      body: JSON.stringify({ message: 'add book part', content: content })
    });
    const up = await res.json();
    if (!up.content) throw new Error(up.message || 'Ошибка записи');
    db.books.push({ id: Date.now(), title: title, file: fName });
    if (titleInput) titleInput.value = '';
    input.value = '';
    await saveDB();
    document.getElementById('bookPartSel').value = db.books.length - 1;
    currentPartSha = up.content.sha;
    document.getElementById('fullStory').value = text;
    buildToc();
    setStatus('Часть "' + title + '" сохранена в сейф!', false);
  } catch (e) { setStatus('Ошибка загрузки части: ' + e.message, true); }
}

async function loadBookPart() {
  const sel = document.getElementById('bookPartSel');
  if (!sel || sel.value === '') return;
  const book = db.books[sel.value];
  if (!book) return;
  setStatus('Загрузка "' + book.title + '"...', false);
  try {
    const meta = await fetchMeta(DATA_BASE, book.file);
    currentPartSha = meta.sha;
    const text = decodeURIComponent(escape(atob(meta.content)));
    document.getElementById('fullStory').value = text;
    buildToc();
    setStatus('Открыта часть: ' + book.title, false);
  } catch (e) { setStatus('Ошибка чтения части: ' + e.message, true); }
}

async function saveFullStory() {
  const sel = document.getElementById('bookPartSel');
  if (!sel || sel.value === '' || !db.books[sel.value]) {
    return alert('Сначала загрузите часть книги файлом выше');
  }
  const book = db.books[sel.value];
  setStatus('Сохранение правок в "' + book.title + '"...', false);
  try {
    const text = document.getElementById('fullStory').value;
    const content = btoa(unescape(encodeURIComponent(text)));
    const res = await fetch(DATA_BASE + book.file, {
      method: 'PUT', headers: getHeaders(),
      body: JSON.stringify({ message: 'update book part', content: content, sha: currentPartSha })
    });
    const data = await res.json();
    if (data.content) {
      currentPartSha = data.content.sha;
      buildToc();
      setStatus('Правки сохранены в ' + book.title + '!', false);
    } else { setStatus('Ошибка сохранения: ' + (data.message || ''), true); }
  } catch (e) { setStatus('Ошибка сети', true); }
}
function buildToc() {
  const txt = document.getElementById('fullStory').value;
  const sel = document.getElementById('tocSelect');
  if (!sel) return;
  tocItems = [];
  sel.innerHTML = '<option value="">-- Быстрый переход по главам --</option>';
  if (!txt) return;
  const lines = txt.split('\n');
  let pos = 0;
  lines.forEach(line => {
    const tr = line.trim();
    const isPrintedToc = /\.{3,}/.test(tr) || /\d+$/.test(tr);
    if (!isPrintedToc && tr.length > 0 && tr.length < 75 && (/^(глава|часть|пролог|эпилог|акт|сцена|\d+[\.\)])/i.test(tr) || (tr.length > 3 && tr === tr.toUpperCase()))) {
      tocItems.push({ title: tr, pos: pos });
    }
    pos += line.length + 1;
  });
  if (tocItems.length < 2) {
    tocItems = [];
    for (let i = 0; i < txt.length; i += 2000) {
      const preview = txt.slice(i, i + 55).replace(/\s+/g, ' ').trim();
      tocItems.push({ title: `Блок ${Math.floor(i / 2000) + 1}: ${preview}...`, pos: i });
    }
  }
  tocItems.forEach((item, idx) => { sel.innerHTML += `<option value="${idx}">${item.title}</option>`; });
}

function selectParagraphAt(pos, count = 1) {
  const ta = document.getElementById('fullStory');
  const txt = ta.value;
  let start = txt.lastIndexOf('\n', pos);
  start = start === -1 ? 0 : start + 1;
  let end = pos;
  for (let i = 0; i < count; i++) {
    const next = txt.indexOf('\n', end + 1);
    if (next === -1) { end = txt.length; break; }
    end = next;
  }
  ta.focus();
  ta.setSelectionRange(start, end);
  ta.scrollTop = ta.scrollHeight * (start / Math.max(1, txt.length)) - 60;
}

function jumpToToc() {
  const idx = document.getElementById('tocSelect').value;
  if (idx !== '') selectParagraphAt(tocItems[idx].pos, 3);
}

async function findInStory() {
  const q = document.getElementById('searchBox').value.trim().toLowerCase();
  if (!q) return alert('Введите слово для поиска');
  const ta = document.getElementById('fullStory');
  const txt = ta.value.toLowerCase();
  let found = txt.indexOf(q, ta.selectionEnd);
  if (found === -1) found = txt.indexOf(q, 0);
  if (found !== -1) {
    selectParagraphAt(found, 1);
    return setStatus('Найдено и выделено!', false);
  }
  if (db.books.length > 1 && confirm('Не найдено в текущей части. Искать по остальным частям книги?')) {
    const curIdx = Number(document.getElementById('bookPartSel').value);
    for (let i = 0; i < db.books.length; i++) {
      if (i === curIdx) continue;
      setStatus(`Поиск в "${db.books[i].title}"...`, false);
      try {
        const meta = await fetchMeta(DATA_BASE, db.books[i].file);
        const partTxt = decodeURIComponent(escape(atob(meta.content)));
        const pFound = partTxt.toLowerCase().indexOf(q);
        if (pFound !== -1) {
          document.getElementById('bookPartSel').value = i;
          currentPartSha = meta.sha;
          ta.value = partTxt;
          buildToc();
          selectParagraphAt(pFound, 1);
          return setStatus(`Найдено в "${db.books[i].title}"!`, false);
        }
      } catch (e) {}
    }
  }
  setStatus('Совпадений не найдено', true);
}

async function getPrivateDataUrl(filePath) {
  const meta = await fetchMeta(DATA_BASE, filePath);
  return 'data:image/jpeg;base64,' + meta.content.replace(/\n/g, '');
}

async function downloadPrivatePhoto(filePath) {
  setStatus('Скачивание фото из сейфа...', false);
  try {
    const url = await getPrivateDataUrl(filePath);
    const a = document.createElement('a');
    a.href = url;
    a.download = filePath.split('/').pop();
    a.click();
    setStatus('Фото сохранено в загрузки телефона!', false);
  } catch (e) { setStatus('Ошибка скачивания фото', true); }
}

async function updateRepoFile(path, newText) {
  setStatus(`Обновление ${path} в GitHub...`, false);
  const meta = await fetchMeta(CODE_BASE, path);
  const content = btoa(unescape(encodeURIComponent(newText)));
  const res = await fetch(CODE_BASE + path, {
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
    const meta = await fetchMeta(CODE_BASE, path);
    const oldCode = decodeURIComponent(escape(atob(meta.content)));
    setStatus('ИИ (gpt-4o) переписывает код программы...', false);
    const resTxt = await callAI([{ role: 'user', content: `You are a senior JS/HTML developer. Modify this ${path} file according to user request: "${task}". Return ONLY the complete valid updated file code without markdown blocks or explanations.\n\nCurrent code:\n${oldCode}` }], 'openai/gpt-4o');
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

function renderAll() {
  const bSel = document.getElementById('bookPartSel');
  if (bSel) {
    const curVal = bSel.value;
    bSel.innerHTML = db.books.length ? '' : '<option value="">-- Нет загруженных частей --</option>';
    db.books.forEach((b, idx) => { bSel.innerHTML += `<option value="${idx}">${b.title}</option>`; });
    if (curVal !== '' && db.books[curVal]) bSel.value = curVal;
  }
  const cList = document.getElementById('charList'), uSel = document.getElementById('uploadCharSel');
  cList.innerHTML = ''; uSel.innerHTML = '<option value="">-- Выберите героя --</option>';
  db.characters.forEach(c => {
    uSel.innerHTML += `<option value="${c.id}">${c.name} (${c.photos.length} фото)</option>`;
    const imgs = c.photos.map((p, idx) => `<div class="g-item"><img data-file="${p.file}" id="img_${c.id}_${idx}"><div>~${p.age} лет</div></div>`).join('');
    cList.innerHTML += `<div class="card"><b>${c.name}</b> (${c.photos.length} фото)<br><small>${c.base || 'Черты заполнятся при загрузке фото'}</small><div class="gallery">${imgs}</div></div>`;
  });
  document.querySelectorAll('img[data-file]').forEach(async img => {
    const f = img.getAttribute('data-file');
    if (f) try { img.src = await getPrivateDataUrl(f); } catch (e) {}
  });
  const sList = document.getElementById('sceneList'), selScene = document.getElementById('selScene');
  sList.innerHTML = ''; selScene.innerHTML = '<option value="">-- Выберите сцену --</option>';
  db.timeline.forEach((s, idx) => {
    sList.innerHTML += `<div class="card"><b>${s.title}</b><br><small>${s.prompt || s.action}</small></div>`;
    selScene.innerHTML += `<option value="${idx}">${s.title}</option>`;
  });
}

async function buildPrompt() {
  const idx = document.getElementById('selScene').value;
  const linksDiv = document.getElementById('photoLinks');
  linksDiv.innerHTML = '';
  if (idx === '') return;
  const s = db.timeline[idx];
  const anchor = db.settings.style_anchor ? ', ' + db.settings.style_anchor : '';
  document.getElementById('outPrompt').value = (s.prompt || s.action || '') + anchor;
  if (s.refs && s.refs.length) {
    for (let i = 0; i < s.refs.length; i++) {
      const r = s.refs[i];
      if (r.file) {
        linksDiv.innerHTML += `<div class="card"><b>${r.charName}</b> (~${r.age} лет):<br><img id="refImg_${i}" style="max-width:120px;border-radius:6px;margin:8px 0;display:block;"><button onclick="downloadPrivatePhoto('${r.file}')">Скачать референс на телефон</button></div>`;
        try { document.getElementById(`refImg_${i}`).src = await getPrivateDataUrl(r.file); } catch (e) {}
      }
    }
  }
}

function copyText(id) {
  const el = document.getElementById(id);
  el.select(); navigator.clipboard.writeText(el.value);
  setStatus('Скопировано в буфер!', false);
}

loadDB();