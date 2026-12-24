/* =========================================================
   MC Voice Studio — 1단계 프로토타입
   - 사운드 목록 렌더링
   - 검색 / 카테고리 필터 / 미등록 필터
   - 원본 미리 듣기 (vanilla 폴더 선택 시)
   - IndexedDB: 더빙 등록 상태 읽기 (2단계에서 쓰기 추가)
   ========================================================= */

const state = {
  definitions: {},        // { [id]: { category, sounds: [...] } }
  sounds: [],             // [{ id, category, description, originalPath }]
  categories: [],         // ['hostile', 'player', ...]
  selectedId: null,
  filter: { category: 'all', query: '', onlyMissing: false },
  dubs: new Map(),        // soundId -> { blob, filename, ... }
  vanillaFiles: new Map() // 'sounds/mob/zombie/say1.ogg' -> File
};

/* ---------- 카테고리 한글 매핑 ---------- */
const CATEGORY_LABELS = {
  hostile: '몹 소리',
  neutral: '몹 소리 (중립)',
  player: '플레이어',
  block: '블록',
  ambient: '환경',
  weather: '날씨',
  music: '음악',
  ui: 'UI',
  record: '레코드',
  all: '전체'
};

/* ---------- IndexedDB ---------- */
const DB_NAME = 'mc_voice_studio';
const DB_VERSION = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('dubs')) {
        db.createObjectStore('dubs', { keyPath: 'soundId' });
      }
      if (!db.objectStoreNames.contains('project')) {
        db.createObjectStore('project', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function loadAllDubs() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('dubs', 'readonly');
    const store = tx.objectStore('dubs');
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

/* ---------- 데이터 로드 ---------- */
async function loadDefinitionsFromObject(obj, sourceLabel) {
  if (!obj || typeof obj !== 'object' || !obj.sound_definitions) {
    throw new Error('sound_definitions 키가 없습니다. 올바른 파일이 아닙니다.');
  }
  state.definitions = obj.sound_definitions;

  // sounds 배열에서 대표 원본 경로 추출
  const sounds = [];
  const catSet = new Set();
  for (const [id, def] of Object.entries(state.definitions)) {
    const category = def.category || 'other';
    catSet.add(category);
    const first = Array.isArray(def.sounds) && def.sounds.length ? def.sounds[0] : null;
    const name = typeof first === 'string' ? first : (first && first.name) || '';
    const originalPath = name ? (name.endsWith('.ogg') ? name : name + '.ogg') : '';
    sounds.push({
      id,
      category,
      description: def._desc || '',
      originalPath
    });
  }
  state.categories = ['all', ...Array.from(catSet).sort()];
  state.sounds = sounds;
  state.filter.category = 'all';
  document.getElementById('data-source-hint').textContent = `현재: ${sourceLabel} (${sounds.length}개)`;
  render();
}

async function loadSample() {
  try {
    const res = await fetch('data/sample_sounds.json');
    if (!res.ok) throw new Error('샘플 파일 없음');
    const obj = await res.json();
    await loadDefinitionsFromObject(obj, '샘플 데이터');
  } catch (e) {
    console.warn('샘플 로드 실패:', e);
    // fallback: 내장 샘플
    await loadDefinitionsFromObject({
      format_version: "1.14.0",
      sound_definitions: {
        "mob.zombie.say": { category: "hostile", sounds: [{ name: "sounds/mob/zombie/say1" }] }
      }
    }, '내장 샘플');
  }
}

/* ---------- 필터/검색 ---------- */
function getFilteredSounds() {
  const { category, query, onlyMissing } = state.filter;
  const q = query.trim().toLowerCase();
  return state.sounds.filter((s) => {
    if (category !== 'all' && s.category !== category) return false;
    if (onlyMissing && state.dubs.has(s.id)) return false;
    if (q) {
      const hay = (s.id + ' ' + s.description).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/* ---------- 렌더링 ---------- */
function render() {
  renderCategories();
  renderList();
  renderProgress();
  renderDetail();
  renderFooter();
}

function renderCategories() {
  const ul = document.getElementById('category-list');
  ul.innerHTML = '';
  const counts = {};
  for (const s of state.sounds) counts[s.category] = (counts[s.category] || 0) + 1;
  const total = state.sounds.length;

  for (const cat of state.categories) {
    const li = document.createElement('li');
    li.textContent = '';
    const label = document.createElement('span');
    label.textContent = CATEGORY_LABELS[cat] || cat;
    const cnt = document.createElement('span');
    cnt.className = 'count';
    cnt.textContent = cat === 'all' ? total : (counts[cat] || 0);
    li.appendChild(label);
    li.appendChild(cnt);
    if (state.filter.category === cat) li.classList.add('active');
    li.addEventListener('click', () => {
      state.filter.category = cat;
      render();
    });
    ul.appendChild(li);
  }
}

function renderList() {
  const ul = document.getElementById('sound-list');
  ul.innerHTML = '';
  const list = getFilteredSounds();

  document.getElementById('list-title').textContent =
    state.filter.category === 'all' ? '전체 효과음' : (CATEGORY_LABELS[state.filter.category] || state.filter.category);
  document.getElementById('list-count').textContent = `${list.length}개`;

  const frag = document.createDocumentFragment();
  for (const s of list) {
    const li = document.createElement('li');
    if (state.selectedId === s.id) li.classList.add('selected');

    const textWrap = document.createElement('div');
    const idEl = document.createElement('div');
    idEl.className = 'id';
    idEl.textContent = s.id;
    textWrap.appendChild(idEl);
    if (s.description) {
      const descEl = document.createElement('div');
      descEl.className = 'desc';
      descEl.textContent = s.description;
      textWrap.appendChild(descEl);
    }
    li.appendChild(textWrap);

    const badge = document.createElement('span');
    badge.className = 'badge' + (state.dubs.has(s.id) ? ' done' : '');
    badge.textContent = state.dubs.has(s.id) ? '완료' : '미등록';
    li.appendChild(badge);

    li.addEventListener('click', () => {
      state.selectedId = s.id;
      render();
    });
    frag.appendChild(li);
  }
  ul.appendChild(frag);

  if (list.length === 0) {
    const empty = document.createElement('li');
    empty.style.color = 'var(--muted)';
    empty.style.justifyContent = 'center';
    empty.textContent = '표시할 효과음이 없습니다.';
    ul.appendChild(empty);
  }
}

function renderProgress() {
  const total = state.sounds.length;
  const done = state.sounds.filter((s) => state.dubs.has(s.id)).length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  document.getElementById('count-done').textContent = done;
  document.getElementById('count-total').textContent = total;
  document.getElementById('ring-text').textContent = pct + '%';
  document.getElementById('ring-fg').setAttribute('stroke-dasharray', `${pct}, 100`);
}

function renderFooter() {
  const total = state.sounds.length;
  const done = state.sounds.filter((s) => state.dubs.has(s.id)).length;
  document.getElementById('footer-total').textContent = total;
  document.getElementById('footer-done').textContent = done;
  document.getElementById('footer-missing').textContent = total - done;
}

function renderDetail() {
  const emptyEl = document.getElementById('empty-detail');
  const contentEl = document.getElementById('detail-content');
  const sound = state.sounds.find((s) => s.id === state.selectedId);

  if (!sound) {
    emptyEl.hidden = false;
    contentEl.hidden = true;
    return;
  }
  emptyEl.hidden = true;
  contentEl.hidden = false;

  document.getElementById('detail-id').textContent = sound.id;
  document.getElementById('detail-category').textContent =
    `카테고리: ${CATEGORY_LABELS[sound.category] || sound.category}`;
  document.getElementById('detail-description').textContent =
    sound.description || '설명 없음';
  document.getElementById('detail-original-path').textContent =
    sound.originalPath || '(경로 정보 없음)';

  // 원본 재생 버튼
  const playOrigBtn = document.getElementById('play-original');
  const origHint = document.getElementById('original-hint');
  const audio = document.getElementById('original-audio');
  audio.pause();
  audio.removeAttribute('src');
  audio.hidden = true;

  if (state.vanillaFiles.has(sound.originalPath)) {
    playOrigBtn.disabled = false;
    origHint.textContent = 'vanilla 리소스팩에서 파일 발견';
  } else if (state.vanillaFiles.size > 0) {
    playOrigBtn.disabled = true;
    origHint.textContent = 'vanilla 폴더에 해당 파일이 없습니다';
  } else {
    playOrigBtn.disabled = true;
    origHint.textContent = 'vanilla 리소스팩 폴더를 선택하면 원본을 재생할 수 있습니다';
  }

  // 더빙 상태
  const dub = state.dubs.get(sound.id);
  const playDubBtn = document.getElementById('play-dub');
  const dubHint = document.getElementById('dub-hint');
  if (dub) {
    playDubBtn.disabled = false;
    dubHint.textContent = `등록됨: ${dub.filename || '(파일명 없음)'}`;
  } else {
    playDubBtn.disabled = true;
    dubHint.textContent = '아직 등록되지 않음';
  }
}

/* ---------- 원본 재생 ---------- */
document.getElementById('play-original').addEventListener('click', async () => {
  const sound = state.sounds.find((s) => s.id === state.selectedId);
  if (!sound) return;
  const file = state.vanillaFiles.get(sound.originalPath);
  if (!file) return;

  const audio = document.getElementById('original-audio');
  const url = URL.createObjectURL(file);
  audio.src = url;
  audio.hidden = false;
  try {
    await audio.play();
  } catch (e) {
    console.warn('재생 실패:', e);
  }
  audio.onended = () => {
    URL.revokeObjectURL(url);
    audio.hidden = true;
  };
});

/* ---------- 내 더빙 재생 (2단계에서 채워짐) ---------- */
document.getElementById('play-dub').addEventListener('click', async () => {
  const sound = state.sounds.find((s) => s.id === state.selectedId);
  const dub = sound && state.dubs.get(sound.id);
  if (!dub || !dub.blob) return;
  const url = URL.createObjectURL(dub.blob);
  const a = new Audio(url);
  a.play().catch((e) => console.warn(e));
  a.onended = () => URL.revokeObjectURL(url);
});

/* ---------- 검색 ---------- */
document.getElementById('search').addEventListener('input', (e) => {
  state.filter.query = e.target.value;
  renderList();
});

/* ---------- 미등록만 보기 ---------- */
document.getElementById('only-missing').addEventListener('change', (e) => {
  state.filter.onlyMissing = e.target.checked;
  renderList();
});

/* ---------- sound_definitions.json 업로드 ---------- */
document.getElementById('load-definitions').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const obj = JSON.parse(text);
    await loadDefinitionsFromObject(obj, file.name);
  } catch (err) {
    alert('불러오기 실패: ' + err.message);
  }
  e.target.value = '';
});

/* ---------- vanilla 리소스팩 폴더 선택 ---------- */
document.getElementById('load-vanilla-dir').addEventListener('change', (e) => {
  const files = Array.from(e.target.files || []);
  if (files.length === 0) return;

  state.vanillaFiles.clear();
  let soundsCount = 0;

  for (const file of files) {
    // webkitRelativePath 예: "vanilla_resource_pack/sounds/mob/zombie/say1.ogg"
    const rel = file.webkitRelativePath || '';
    const idx = rel.indexOf('sounds/');
    if (idx === -1) continue;
    const normalized = rel.slice(idx); // "sounds/..."
    state.vanillaFiles.set(normalized, file);
    if (normalized.endsWith('.ogg')) soundsCount++;
  }

  if (soundsCount === 0) {
    alert('선택한 폴더에서 sounds/ 하위의 ogg 파일을 찾지 못했습니다.');
  } else {
    alert(`vanilla 리소스팩에서 ${soundsCount}개의 사운드 파일을 인식했습니다.`);
  }
  renderDetail();
  e.target.value = '';
});

/* ---------- 내보내기 버튼 (5단계 예정) ---------- */
document.getElementById('export-btn').addEventListener('click', () => {
  alert('내보내기는 5단계에서 구현됩니다.');
});

/* ---------- 초기화 ---------- */
(async function init() {
  // IndexedDB에서 기존 더빙 상태 로드 (2단계에서 쓰기 추가 예정)
  try {
    const dubs = await loadAllDubs();
    for (const d of dubs) state.dubs.set(d.soundId, d);
  } catch (e) {
    console.warn('더빙 로드 실패:', e);
  }
  await loadSample();
  render();
})();