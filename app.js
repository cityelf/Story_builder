const CODE_BASE = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbS9yZXBvcy9jaXR5ZWxmL1N0b3J5X2J1aWxkZXIvY29udGVudHMv');
const DATA_BASE = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbS9yZXBvcy9jaXR5ZWxmL1N0b3J5X2RhdGEvY29udGVudHMv');
const AI_URL = atob('aHR0cHM6Ly9hcGkudnNlZ3B0LnJ1L3YxL2NoYXQvY29tcGxldGlvbnM=');
const BAL_URL = atob('aHR0cHM6Ly9hcGkudnNlZ3B0LnJ1L3YxL2JhbGFuY2U=');
let db = { characters: [], timeline: [], books: [], settings: { style_anchor: "" } };
let dbSha = '';
let tocItems = [];
let currentPartSha = '';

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
    } else { bar.textContent = 'Баланс: проверьте доступ API в кабинете VseGPT'; }
  } catch (e) { bar.textContent = 'Баланс: не удалось получить'; }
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
    setStatus('Закрытая база синхронизирована', false);
    if (db.books.length > 0) {
      loadBookPart(db.books[0].id);
    }
  } catch (e) { setStatus('Проверьте токен и доступ к Story_data', true); }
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
    if (cur.characters) db = cur;
  } catch (e) {}
  db.settings.style_anchor = document.getElementById('ghAnchor').value.trim();
  await saveDB();
  checkBalance();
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
  checkBalance();
  if (!data.choices) throw new Error(data.error ? data.error.message : 'Ошибка AI');
  return data.choices[0].message.content;
}

async function uploadNewBookPart(input) {
  const file = input.files[0];
  if (!file) return alert('Выберите файл');
  const title = document.getElementById('newPartTitle').value.trim() || file.name;
  let text;
  try {
    text = file.name.endsWith('.docx') ? await extractDocxText(await file.arrayBuffer()) : await file.text();
  } catch (e) {
    return setStatus('Ошибка чтения файла', true);
  }
  const fileName = `books/part_${Date.now()}.txt`;
  const base64Content = btoa(unescape(encodeURIComponent(text)));
  await fetch(DATA_BASE + fileName, {
    method: 'PUT', headers: getHeaders(),
    body: JSON.stringify({ message: 'add new book part', content: base64Content })
  });
  db.books.push({ id: Date.now(), title: title, file: fileName });
  await saveDB();
  document.getElementById('bookPartSel').value = db.books.length - 1;
  loadBookPart(db.books.length - 1);
}

async function loadBookPart(index) {
  const bookPart = db.books[index];
  if (!bookPart) return;
  const meta = await fetchMeta(DATA_BASE, bookPart.file);
  currentPartSha = meta.sha;
  const text = atob(meta.content);
  document.getElementById('fullStory').value = text;
  buildToc();
}

async function saveFullStory() {
  const currentIndex = document.getElementById('bookPartSel').value;
  const bookPart = db.books[currentIndex];
  if (!bookPart) return;
  const text = document.getElementById('fullStory').value;
  const base64Content = btoa(unescape(encodeURIComponent(text)));
  await fetch(DATA_BASE + bookPart.file, {
    method: 'PUT', headers: getHeaders(),
    body: JSON.stringify({ message: 'update book part', content: base64Content, sha: currentPartSha })
  });
  await saveDB();
}

function renderAll() {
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
  const bookPartSel = document.getElementById('bookPartSel');
  bookPartSel.innerHTML = '<option value="">-- Выберите часть книги --</option>';
  db.books.forEach((part, idx) => {
    bookPartSel.innerHTML += `<option value="${idx}">${part.title}</option>`;
  });
}

function findInStory() {
  const q = document.getElementById('searchBox').value.trim().toLowerCase();
  if (!q) return alert('Введите слово для поиска');
  const ta = document.getElementById('fullStory');
  const txt = ta.value.toLowerCase();
  let found = txt.indexOf(q, ta.selectionEnd);
  if (found === -1) found = txt.indexOf(q, 0);
  if (found === -1) {
    if (confirm('Не найдено в текущей части. Искать по остальным частям книги?')) {
      for (let i = 0; i < db.books.length; i++) {
        await loadBookPart(i);
        found = txt.indexOf(q);
        if (found !== -1) break;
      }
    }
  }
  if (found === -1) return setStatus('Совпадений не найдено', true);
  selectParagraphAt(found, 1);
  setStatus('Найдено и выделено!', false);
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

loadDB();