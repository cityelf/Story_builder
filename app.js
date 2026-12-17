const API_BASE = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbS9yZXBvcy9jaXR5ZWxmL1N0b3J5X2J1aWxkZXIvY29udGVudHMv');
let db = { characters: [], timeline: [], full_story: "", settings: { style_anchor: "" } };
let dbSha = '';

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

async function fetchDbMeta() {
  const res = await fetch(API_BASE + 'database.json?t=' + Date.now(), { headers: getHeaders() });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.json();
}

async function loadDB() {
  document.getElementById('ghToken').value = localStorage.getItem('gh_token') || '';
  try {
    const data = await fetchDbMeta();
    dbSha = data.sha;
    db = JSON.parse(decodeURIComponent(escape(atob(data.content))));
    if (!db.full_story) db.full_story = "";
    document.getElementById('ghAnchor').value = db.settings.style_anchor || '';
    document.getElementById('fullStory').value = db.full_story;
    renderAll();
    setStatus('База синхронизирована', false);
  } catch (e) { setStatus('Введите токен во вкладке "Ключ"', true); }
}

async function saveDB() {
  setStatus('Сохранение в GitHub...', false);
  try {
    if (!dbSha) { const meta = await fetchDbMeta(); dbSha = meta.sha; }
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
    } else { setStatus('Ошибка: ' + (data.message || 'проверьте токен'), true); }
  } catch (e) { setStatus('Ошибка сети или токена', true); }
}

async function saveCfg() {
  localStorage.setItem('gh_token', document.getElementById('ghToken').value.trim());
  try {
    const meta = await fetchDbMeta();
    dbSha = meta.sha;
    const cur = JSON.parse(decodeURIComponent(escape(atob(meta.content))));
    if (cur.characters) db = cur;
  } catch (e) {}
  db.settings.style_anchor = document.getElementById('ghAnchor').value.trim();
  await saveDB();
}

async function extractDocxText(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let pos = 0;
  while (pos < bytes.length - 30) {
    if (view.getUint32(pos, true) === 0x04034b50) {
      const comp = view.getUint16(pos + 8, true);
      const cSize = view.getUint32(pos + 18, true);
      const nLen = view.getUint16(pos + 26, true);
      const eLen = view.getUint16(pos + 28, true);
      const name = new TextDecoder().decode(bytes.slice(pos + 30, pos + 30 + nLen));
      const start = pos + 30 + nLen + eLen;
      if (name === 'word/document.xml') {
        let raw = bytes.slice(start, start + cSize);
        if (comp === 8) {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          writer.write(raw);
          writer.close();
          raw = new Uint8Array(await new Response(ds.readable).arrayBuffer());
        }
        const xml = new TextDecoder().decode(raw);
        const doc = new DOMParser().parseFromString(xml, 'text/xml');
        const paras = Array.from(doc.getElementsByTagName('w:p'));
        return paras.map(p => Array.from(p.getElementsByTagName('w:t')).map(t => t.textContent).join('')).join('\n');
      }
      pos = start + cSize;
    } else { pos++; }
  }
  throw new Error('XML not found');
}

async function readDocFile(input) {
  const file = input.files[0];
  if (!file) return;
  setStatus('Чтение файла...', false);
  try {
    if (file.name.endsWith('.txt')) {
      document.getElementById('fullStory').value = await file.text();
    } else if (file.name.endsWith('.docx')) {
      const buf = await file.arrayBuffer();
      document.getElementById('fullStory').value = await extractDocxText(buf);
    } else { return setStatus('Нужен файл .docx или .txt', true); }
    setStatus('Текст загружен! Нажмите "Сохранить общий сюжет"', false);
  } catch (e) { setStatus('Ошибка чтения файла: ' + e.message, true); }
}

async function saveFullStory() {
  db.full_story = document.getElementById('fullStory').value;
  await saveDB();
}

function grabSelection() {
  const ta = document.getElementById('fullStory');
  const sel = ta.value.substring(ta.selectionStart, ta.selectionEnd).trim();
  if (!sel) return alert('Выделите нужный фрагмент текста в окне сюжета');
  document.getElementById('sAction').value = sel;
  setStatus('Фрагмент перенесен в форму сцены!', false);
}

async function uploadPhoto(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = reader.result.split(',')[1];
      const fileName = 'images/' + Date.now() + '_' + file.name.replace(/[^a-zA-Z0-9.]/g, '');
      const res = await fetch(API_BASE + fileName, {
        method: 'PUT', headers: getHeaders(),
        body: JSON.stringify({ message: 'upload photo', content: base64 })
      });
      const data = await res.json();
      resolve(data.content ? data.content.download_url : '');
    };
    reader.readAsDataURL(file);
  });
}

async function addChar() {
  const name = document.getElementById('cName').value.trim();
  const base = document.getElementById('cBase').value.trim();
  const file = document.getElementById('cFile').files[0];
  if (!name || !base) return alert('Заполните имя и описание');
  setStatus('Загрузка фото и данных...', false);
  let photoUrl = file ? await uploadPhoto(file) : '';
  db.characters.push({ id: Date.now(), name: name, base: base, photo: photoUrl });
  document.getElementById('cName').value = '';
  document.getElementById('cBase').value = '';
  document.getElementById('cFile').value = '';
  await saveDB();
}

async function addScene() {
  const title = document.getElementById('sTitle').value.trim();
  const action = document.getElementById('sAction').value.trim();
  const charId = document.getElementById('sChar').value;
  const state = document.getElementById('sState').value.trim();
  if (!title || !action) return alert('Заполните сцену');
  db.timeline.push({ id: Date.now(), title: title, action: action, charId: charId, state: state });
  document.getElementById('sTitle').value = '';
  document.getElementById('sAction').value = '';
  document.getElementById('sState').value = '';
  await saveDB();
}

function renderAll() {
  const cList = document.getElementById('charList');
  const sChar = document.getElementById('sChar');
  cList.innerHTML = '';
  sChar.innerHTML = '<option value="">-- Без персонажа --</option>';
  db.characters.forEach(c => {
    cList.innerHTML += '<div class="card"><b>' + c.name + '</b><br><small>' + c.base + '</small>' + (c.photo ? '<img src="' + c.photo + '">' : '') + '</div>';
    sChar.innerHTML += '<option value="' + c.id + '">' + c.name + '</option>';
  });
  const sList = document.getElementById('sceneList');
  const selScene = document.getElementById('selScene');
  sList.innerHTML = '';
  selScene.innerHTML = '<option value="">-- Выберите сцену --</option>';
  db.timeline.forEach((s, idx) => {
    const ch = db.characters.find(c => c.id == s.charId);
    sList.innerHTML += '<div class="card"><b>' + s.title + '</b><br>' + s.action + '<br><small>' + (ch ? ch.name + ': ' + s.state : '') + '</small></div>';
    selScene.innerHTML += '<option value="' + idx + '">' + s.title + '</option>';
  });
}

function buildPrompt() {
  const idx = document.getElementById('selScene').value;
  const linksDiv = document.getElementById('photoLinks');
  linksDiv.innerHTML = '';
  if (idx === '') return;
  const s = db.timeline[idx];
  const ch = db.characters.find(c => c.id == s.charId);
  let parts = [];
  if (ch) {
    parts.push(ch.base + (s.state ? ', ' + s.state : ''));
    if (ch.photo) {
      linksDiv.innerHTML = '<div class="card">Референс (' + ch.name + '):<br><input id="refUrl" value="' + ch.photo + '" readonly><button onclick="copyText(\'refUrl\')">Скопировать ссылку на фото</button></div>';
    }
  }
  parts.push(s.action);
  if (db.settings.style_anchor) parts.push(db.settings.style_anchor);
  document.getElementById('outPrompt').value = parts.filter(Boolean).join(', ');
}

function copyText(id) {
  const el = document.getElementById(id);
  el.select();
  navigator.clipboard.writeText(el.value);
  setStatus('Скопировано в буфер!', false);
}

loadDB();
