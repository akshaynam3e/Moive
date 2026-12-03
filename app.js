(() => {
  'use strict';

  const DEFAULT_REPOSITORY = 'https://github.com/akshaynam3e/Moive.git';
  const DEFAULT_BRANCH = 'main';
  const KEYS = {
    settings: 'youplay.settings.v1',
    scan: 'youplay.lastScan.v1',
    favorites: 'youplay.favorites.v1',
    recent: 'youplay.recent.v1',
    audioRepeat: 'youplay.audioRepeat.v1'
  };
  const EXTENSIONS = {
    video: new Set(['mp4', 'webm', 'ogv', 'mov']),
    audio: new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac']),
    image: new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif']),
    game: new Set(['html', 'htm'])
  };
  const CATEGORY_NAMES = { video: 'Video', audio: 'Audio', image: 'Image', game: 'Game / web' };
  const ICONS = {
    video: [['rect', { x: 3, y: 5, width: 13, height: 14, rx: 2 }], ['path', { d: 'm16 10 5-3v10l-5-3z' }]],
    audio: [['path', { d: 'M9 18V5l12-2v13' }], ['circle', { cx: 6, cy: 18, r: 3 }], ['circle', { cx: 18, cy: 16, r: 3 }]],
    image: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['circle', { cx: 8.5, cy: 9, r: 1.5 }], ['path', { d: 'm21 15-5-5L5 20' }]],
    game: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['path', { d: 'M3 9h18M8 6.5h.01M11 6.5h.01M8 13v4m-2-2h4m6-1h.01M18 16h.01' }]],
    star: [['path', { d: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z' }]],
    file: [['path', { d: 'M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z' }], ['path', { d: 'M13 3v7h7M8 15h8m-8 3h6' }]],
    play: [['path', { d: 'M7 4.8a1 1 0 0 1 1.5-.9l11 7.1a1.2 1.2 0 0 1 0 2l-11 7.1a1 1 0 0 1-1.5-.9V4.8Z' }]],
    previous: [['path', { d: 'M5 5v14' }], ['path', { d: 'm19 5-10 7 10 7z' }]],
    next: [['path', { d: 'M19 5v14' }], ['path', { d: 'm5 5 10 7-10 7z' }]],
    repeat: [['path', { d: 'm17 2 4 4-4 4' }], ['path', { d: 'M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4' }], ['path', { d: 'M21 13v2a3 3 0 0 1-3 3H3' }]],
    search: [['circle', { cx: 10.8, cy: 10.8, r: 6.8 }], ['path', { d: 'm16 16 4.4 4.4' }]]
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = {
    repository: DEFAULT_REPOSITORY,
    branch: DEFAULT_BRANCH,
    repo: null,
    files: [],
    scanInfo: null,
    category: 'all',
    query: '',
    sort: 'recent',
    favorites: readJSON(KEYS.favorites, []),
    recent: readJSON(KEYS.recent, []),
    scanning: false,
    imageFiles: [],
    imageIndex: 0,
    audioQueue: [],
    audioIndex: 0,
    repeatMode: readJSON(KEYS.audioRepeat, 'off'),
    toastTimer: null
  };

  function readJSON(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value == null ? fallback : value;
    } catch (_) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_) {
      showToast('Browser storage is full. The current session still works, but some preferences may not persist.', 'error');
      return false;
    }
  }

  function normalizeRepository(value) {
    let input = String(value || '').trim();
    if (!input) throw new Error('Enter a GitHub repository URL or owner/repository.');
    input = input.replace(/\/+$/, '').replace(/\.git$/i, '');
    let parts;
    if (/^https?:\/\//i.test(input)) {
      let url;
      try { url = new URL(input); } catch (_) { throw new Error('That repository URL does not look valid.'); }
      if (url.hostname.toLowerCase() !== 'github.com' && url.hostname.toLowerCase() !== 'www.github.com') {
        throw new Error('Please use a repository hosted on github.com.');
      }
      parts = url.pathname.split('/').filter(Boolean);
    } else {
      parts = input.split('/').filter(Boolean);
    }
    if (parts.length !== 2 || !/^[A-Za-z0-9_.-]+$/.test(parts[0]) || !/^[A-Za-z0-9_.-]+$/.test(parts[1])) {
      throw new Error('Use a GitHub URL or the format owner/repository.');
    }
    return { owner: parts[0], name: parts[1], canonical: `${parts[0]}/${parts[1]}` };
  }

  function extensionFor(path) {
    const filename = String(path).split('/').pop() || '';
    const dot = filename.lastIndexOf('.');
    return dot > 0 ? filename.slice(dot + 1).toLowerCase() : '';
  }

  function categoryFor(path) {
    const ext = extensionFor(path);
    for (const [category, extensions] of Object.entries(EXTENSIONS)) {
      if (extensions.has(ext)) return category;
    }
    return null;
  }

  function fileKey(file) {
    const owner = file.owner || (state.repo && state.repo.owner) || '';
    const repo = file.repository || (state.repo && state.repo.name) || '';
    const branch = file.branch || state.branch;
    return `${owner}/${repo}@${branch}:${file.path}`;
  }

  function rawURL(file) {
    const owner = file.owner || (state.repo && state.repo.owner);
    const repo = file.repository || (state.repo && state.repo.name);
    const branch = file.branch || state.branch;
    const encodedBranch = encodeURIComponent(branch);
    const encodedPath = String(file.path).split('/').map(encodeURIComponent).join('/');
    return `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodedBranch}/${encodedPath}`;
  }

  function fileName(file) {
    return String(file.path).split('/').pop() || file.path;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return 'Size unavailable';
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const level = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / Math.pow(1024, level)).toFixed(level === 0 ? 0 : 1)} ${units[level]}`;
  }

  function iconNode(type, extraClass = '') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    if (extraClass) svg.setAttribute('class', extraClass);
    for (const [tag, attributes] of ICONS[type] || ICONS.file) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
      svg.append(node);
    }
    return svg;
  }

  function setStatus(text, mode = 'idle', count = '') {
    const status = $('#scanStatus');
    status.className = `scan-status${mode === 'idle' ? '' : ` is-${mode}`}`;
    $('#statusText').textContent = text;
    $('#statusCount').textContent = count;
  }

  function showToast(message, type = '') {
    const region = $('#toastRegion');
    const toast = document.createElement('div');
    toast.className = `toast${type ? ` ${type}` : ''}`;
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    region.append(toast);
    window.setTimeout(() => toast.remove(), 3900);
  }

  function setScanning(isScanning) {
    state.scanning = isScanning;
    $$('[data-scan]').forEach(button => { button.disabled = isScanning; });
    $('#scanButton').disabled = isScanning;
    $('#scanProgress').hidden = !isScanning;
    $('#mediaGrid').setAttribute('aria-busy', String(isScanning));
    if (isScanning) renderSkeletons();
    else renderAll();
  }

  function renderSkeletons() {
    const grid = $('#mediaGrid');
    grid.replaceChildren();
    grid.hidden = false;
    for (let i = 0; i < 8; i += 1) {
      const card = document.createElement('div');
      card.className = 'skeleton-card';
      card.setAttribute('aria-hidden', 'true');
      const visual = document.createElement('div'); visual.className = 'skeleton-visual';
      const copy = document.createElement('div'); copy.className = 'skeleton-copy';
      const line1 = document.createElement('div'); line1.className = 'skeleton-line';
      const line2 = document.createElement('div'); line2.className = 'skeleton-line short';
      copy.append(line1, line2); card.append(visual, copy); grid.append(card);
    }
    $('#emptyState').hidden = true;
  }

  function cacheKey(repo, branch) { return `${repo.owner}/${repo.name}@${branch}`.toLowerCase(); }

  function validCachedScan(scan) {
    return scan && Array.isArray(scan.files) && scan.repo && typeof scan.repo.owner === 'string' && typeof scan.repo.name === 'string' && typeof scan.branch === 'string';
  }

  function hydrateCache() {
    const cached = readJSON(KEYS.scan, null);
    let inputRepo;
    try { inputRepo = normalizeRepository(state.repository); } catch (_) { inputRepo = null; }
    if (!validCachedScan(cached) || !inputRepo) return;
    if (cacheKey(cached.repo, cached.branch) !== cacheKey(inputRepo, state.branch)) return;
    state.repo = cached.repo;
    state.files = cached.files;
    state.scanInfo = cached;
    $('#libraryTotal').textContent = `${cached.files.length} media file${cached.files.length === 1 ? '' : 's'}${cached.partial ? ' · partial scan' : ''}`;
    const when = cached.scannedAt ? ` · cached ${new Date(cached.scannedAt).toLocaleString()}` : ' · cached result';
    setStatus(`Showing saved scan for ${cached.repo.canonical || `${cached.repo.owner}/${cached.repo.name}`}${when}; scan again to refresh.`, cached.partial ? 'error' : 'success', `${cached.files.length} found`);
  }

  function persistSettings() {
    writeJSON(KEYS.settings, { repository: state.repository, branch: state.branch });
  }

  async function apiJSON(url) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    let response;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        signal: controller.signal,
        cache: 'no-store'
      });
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('GitHub did not respond in time. Check your connection and try again.');
      throw new Error('Could not reach GitHub. Check your connection and try again.');
    } finally {
      window.clearTimeout(timeout);
    }
    const remaining = response.headers.get('X-RateLimit-Remaining');
    let body = {};
    try { body = await response.json(); } catch (_) { /* keep useful HTTP error below */ }
    if (!response.ok) {
      const message = String(body.message || '').toLowerCase();
      if (response.status === 403 && (remaining === '0' || message.includes('rate limit'))) {
        const reset = response.headers.get('X-RateLimit-Reset');
        const resetText = reset ? ` Try again after ${new Date(Number(reset) * 1000).toLocaleTimeString()}.` : ' Try again later.';
        throw new Error(`GitHub's unauthenticated API rate limit has been reached.${resetText}`);
      }
      if (response.status === 404) throw Object.assign(new Error('GitHub returned 404.'), { status: 404 });
      if (response.status === 422) throw Object.assign(new Error('GitHub could not resolve that branch. Check the branch name.'), { status: 422 });
      if (response.status === 403) throw new Error('GitHub denied this request. The repository may be unavailable, or the public API limit may have been reached.');
      throw new Error(body.message ? `GitHub API: ${body.message}` : `GitHub returned an error (${response.status}).`);
    }
    return body;
  }

  function apiTreeURL(repo, ref, recursive = true) {
    const encodedRef = encodeURIComponent(ref);
    return `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/git/trees/${encodedRef}${recursive ? '?recursive=1' : ''}`;
  }

  function mapBlob(entry, repo, branch) {
    if (!entry || entry.type !== 'blob' || typeof entry.path !== 'string') return null;
    const category = categoryFor(entry.path);
    if (!category) return null;
    return {
      owner: repo.owner,
      repository: repo.name,
      branch,
      path: entry.path,
      name: fileName({ path: entry.path }),
      category,
      extension: extensionFor(entry.path),
      size: Number.isFinite(entry.size) ? entry.size : null,
      sha: typeof entry.sha === 'string' ? entry.sha : '',
      order: 0
    };
  }

  async function scanTruncatedTree(initialTree, repo, branch) {
    if (!initialTree.sha) throw new Error('GitHub marked this tree as truncated and did not provide a tree ID for a complete fallback scan.');
    const files = [];
    const seenTrees = new Set();
    const queue = [initialTree.sha];
    let processed = 0;
    let limited = false;
    while (queue.length) {
      const sha = queue.shift();
      if (seenTrees.has(sha)) continue;
      seenTrees.add(sha);
      if (processed >= 5000) { limited = true; break; }
      const tree = await apiJSON(apiTreeURL(repo, sha, false));
      processed += 1;
      for (const entry of tree.tree || []) {
        const file = mapBlob(entry, repo, branch);
        if (file) files.push(file);
        if (entry.type === 'tree' && entry.sha) queue.push(entry.sha);
      }
      if (tree.truncated) { limited = true; break; }
      setStatus(`Large repository — checking folders (${processed} scanned)…`, 'loading');
    }
    return { files, partial: limited, directories: processed };
  }

  async function distinguish404(repo, branch) {
    try {
      await apiJSON(`https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`);
      return `Repository ${repo.owner}/${repo.name} exists, but branch “${branch}” was not found. Check the branch name.`;
    } catch (error) {
      if (error.status === 404) return `Repository ${repo.owner}/${repo.name} was not found or is not public.`;
      return error.message;
    }
  }

  async function performScan() {
    if (state.scanning) return;
    let repo;
    const enteredRepository = $('#repoInput').value.trim();
    const enteredBranch = $('#branchInput').value.trim();
    let branch = enteredBranch;
    try {
      repo = normalizeRepository(enteredRepository);
      if (!branch) throw new Error('Enter a branch name, such as main.');
      if (branch.length > 250 || /[\s?#]/.test(branch)) throw new Error('Enter a valid branch name without spaces, ? or #.');
    } catch (error) {
      setStatus(error.message, 'error');
      showToast(error.message, 'error');
      return;
    }

    state.repo = repo;
    state.repository = `https://github.com/${repo.owner}/${repo.name}`;
    state.branch = branch;
    $('#repoInput').value = state.repository;
    $('#branchInput').value = branch;
    persistSettings();
    setScanning(true);
    setStatus(`Connecting to ${repo.owner}/${repo.name}…`, 'loading');

    try {
      let tree;
      try {
        tree = await apiJSON(apiTreeURL(repo, branch, true));
      } catch (error) {
        if (error.status === 404) throw new Error(await distinguish404(repo, branch));
        throw error;
      }
      let rawEntries = [];
      let partial = false;
      if (tree.truncated) {
        setStatus('Large repository — completing a folder-by-folder scan…', 'loading');
        const fallback = await scanTruncatedTree(tree, repo, branch);
        rawEntries = fallback.files;
        partial = fallback.partial;
      } else {
        rawEntries = (tree.tree || []).map(entry => mapBlob(entry, repo, branch)).filter(Boolean);
      }
      rawEntries.forEach((file, index) => { file.order = index; });
      const result = {
        repo,
        branch,
        files: rawEntries,
        partial,
        scannedAt: new Date().toISOString(),
        treeSha: typeof tree.sha === 'string' ? tree.sha : ''
      };
      state.files = result.files;
      state.scanInfo = result;
      writeJSON(KEYS.scan, result);
      $('#libraryTotal').textContent = `${result.files.length} media file${result.files.length === 1 ? '' : 's'}${partial ? ' · partial scan' : ''}`;
      if (partial) {
        setStatus(`Scan completed with a partial result; GitHub's tree limit stopped the folder scan.`, 'error', `${result.files.length} found`);
        showToast('Some folders could not be fully checked. Results are labeled as partial.', 'error');
      } else {
        const treeFiles = (tree.tree || []).length;
        const summary = result.files.length
          ? `Scan complete · ${result.files.length} supported media file${result.files.length === 1 ? '' : 's'} discovered.`
          : (treeFiles ? 'Scan complete · no supported media files found in this repository.' : 'Scan complete · this repository tree is empty.');
        setStatus(summary, 'success', `${result.files.length} found`);
        showToast(result.files.length ? `Found ${result.files.length} media file${result.files.length === 1 ? '' : 's'}.` : 'Scan complete. No supported media files were found.', 'success');
      }
      renderAll();
    } catch (error) {
      state.files = [];
      state.scanInfo = null;
      $('#libraryTotal').textContent = 'Scan unavailable';
      setStatus(error.message || 'The repository could not be scanned.', 'error');
      showToast(error.message || 'The repository could not be scanned.', 'error');
      renderAll();
    } finally {
      setScanning(false);
      $('#mediaGrid').setAttribute('aria-busy', 'false');
    }
  }

  function isFavorite(file) { return state.favorites.includes(fileKey(file)); }

  function toggleFavorite(file) {
    const key = fileKey(file);
    if (state.favorites.includes(key)) {
      state.favorites = state.favorites.filter(item => item !== key);
      showToast('Removed from favorites.');
    } else {
      state.favorites = [...state.favorites, key];
      showToast('Added to favorites.', 'success');
    }
    writeJSON(KEYS.favorites, state.favorites);
    renderAll();
  }

  function getVisibleFiles() {
    let files = [...state.files];
    if (state.category === 'favorites') files = files.filter(isFavorite);
    else if (state.category !== 'all') files = files.filter(file => file.category === state.category);
    if (state.query) {
      const query = state.query.toLocaleLowerCase();
      files = files.filter(file => file.path.toLocaleLowerCase().includes(query) || fileName(file).toLocaleLowerCase().includes(query));
    }
    switch (state.sort) {
      case 'az': files.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })); break;
      case 'za': files.sort((a, b) => b.name.localeCompare(a.name, undefined, { sensitivity: 'base' })); break;
      case 'type': files.sort((a, b) => CATEGORY_NAMES[a.category].localeCompare(CATEGORY_NAMES[b.category]) || a.name.localeCompare(b.name)); break;
      default: files.sort((a, b) => b.order - a.order);
    }
    return files;
  }

  function updateStats() {
    const count = category => state.files.filter(file => file.category === category).length;
    $('#statTotal').textContent = String(state.files.length);
    $('#statVideos').textContent = String(count('video'));
    $('#statAudio').textContent = String(count('audio'));
    $('#statImages').textContent = String(count('image'));
    $('#statGames').textContent = String(count('game'));
    $('#countAll').textContent = String(state.files.length);
    $('#countVideos').textContent = String(count('video'));
    $('#countAudio').textContent = String(count('audio'));
    $('#countImages').textContent = String(count('image'));
    $('#countGames').textContent = String(count('game'));
    $('#countFavorites').textContent = String(state.files.filter(isFavorite).length);
  }

  function makeCard(file, index) {
    const article = document.createElement('article');
    article.className = 'media-card';
    article.style.animationDelay = `${Math.min(index * 32, 240)}ms`;
    const visual = document.createElement('div');
    visual.className = `card-visual ${file.category === 'image' ? 'image-visual' : `${file.category}-visual`}`;
    const kind = document.createElement('span');
    kind.className = 'file-kind';
    kind.textContent = CATEGORY_NAMES[file.category];
    visual.append(kind);

    const orb = document.createElement('div');
    orb.className = 'visual-orb';
    orb.append(iconNode(file.category));
    visual.append(orb);
    if (file.category === 'image') {
      const image = document.createElement('img');
      image.className = 'preview-image';
      image.src = rawURL(file);
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.addEventListener('load', () => { orb.hidden = true; }, { once: true });
      image.addEventListener('error', () => image.remove(), { once: true });
      visual.append(image);
    }

    const favorite = document.createElement('button');
    favorite.className = `favorite-button${isFavorite(file) ? ' is-favorite' : ''}`;
    favorite.type = 'button';
    favorite.setAttribute('aria-label', `${isFavorite(file) ? 'Remove' : 'Add'} ${file.name} ${isFavorite(file) ? 'from' : 'to'} favorites`);
    favorite.setAttribute('aria-pressed', String(isFavorite(file)));
    favorite.append(iconNode('star'));
    favorite.addEventListener('click', () => toggleFavorite(file));
    visual.append(favorite);

    const body = document.createElement('div');
    body.className = 'card-body';
    const title = document.createElement('h3');
    title.className = 'card-title';
    title.title = file.name;
    title.textContent = file.name;
    const path = document.createElement('p');
    path.className = 'card-path';
    path.title = file.path;
    path.textContent = file.path;
    const meta = document.createElement('div');
    meta.className = 'card-meta';
    const badge = document.createElement('span');
    badge.className = 'extension-badge';
    badge.textContent = `.${file.extension}`;
    const size = document.createElement('span');
    size.className = 'file-size';
    size.textContent = formatBytes(file.size);
    const open = document.createElement('button');
    open.className = 'card-open';
    open.type = 'button';
    open.textContent = file.category === 'game' ? 'Open safely' : 'Open';
    open.setAttribute('aria-label', `Open ${file.name}`);
    open.addEventListener('click', () => openFile(file));
    meta.append(badge, size, open);
    body.append(title, path, meta);
    article.append(visual, body);
    return article;
  }

  function setEmptyState() {
    const isScanned = Boolean(state.scanInfo);
    const empty = $('#emptyState');
    const title = $('#emptyTitle');
    const message = $('#emptyMessage');
    const eyebrow = $('#emptyEyebrow');
    if (!state.files.length) {
      eyebrow.textContent = isScanned ? 'A QUIET LIBRARY' : 'A LITTLE ROOM TO FILL';
      title.textContent = isScanned ? 'Nothing to play just yet.' : 'Your library starts here.';
      message.textContent = isScanned ? 'This scan did not find supported video, audio, image or HTML files.' : 'Scan a public GitHub repository to discover the media waiting inside.';
      $('[data-scan]', empty).hidden = isScanned;
      return;
    }
    $('[data-scan]', empty).hidden = true;
    if (state.category === 'favorites' && !state.files.some(isFavorite)) {
      eyebrow.textContent = 'YOUR SHORTLIST';
      title.textContent = 'No favorites yet.';
      message.textContent = 'Tap the star on any card to keep it close.';
    } else if (state.query) {
      eyebrow.textContent = 'NO MATCHES';
      title.textContent = 'Nothing found for that search.';
      message.textContent = 'Try another file name or repository path.';
    } else {
      const label = state.category === 'video' ? 'videos' : state.category === 'audio' ? 'audio files' : state.category === 'image' ? 'images' : 'web experiences';
      eyebrow.textContent = 'THIS SHELF IS EMPTY';
      title.textContent = `No ${label} here yet.`;
      message.textContent = 'Try another category or scan a different repository.';
    }
  }

  function renderGrid() {
    const grid = $('#mediaGrid');
    const empty = $('#emptyState');
    const visible = getVisibleFiles();
    grid.replaceChildren();
    if (state.scanning) { empty.hidden = true; return; }
    if (!visible.length) {
      grid.hidden = true;
      empty.hidden = false;
      setEmptyState();
    } else {
      grid.hidden = false;
      empty.hidden = true;
      const fragment = document.createDocumentFragment();
      visible.forEach((file, index) => fragment.append(makeCard(file, index)));
      grid.append(fragment);
    }
    const totalText = state.query || state.category !== 'all' ? `${visible.length} of ${state.files.length}` : `${state.files.length} file${state.files.length === 1 ? '' : 's'}`;
    $('#libraryTotal').textContent = state.scanInfo ? `${totalText} media ${state.scanInfo.partial ? '· partial scan' : ''}`.trim() : 'No scan yet';
  }

  function renderRecent() {
    const section = $('#recentSection');
    const list = $('#recentList');
    const recent = state.recent.slice(0, 12);
    section.hidden = recent.length === 0;
    list.replaceChildren();
    for (const item of recent) {
      const button = document.createElement('button');
      button.className = 'recent-item';
      button.type = 'button';
      button.setAttribute('aria-label', `Open recently opened ${item.name}`);
      const thumb = document.createElement('span');
      thumb.className = 'recent-thumb';
      if (item.category === 'image') {
        const image = document.createElement('img');
        image.loading = 'lazy'; image.alt = ''; image.src = rawURL(item);
        image.addEventListener('error', () => image.remove(), { once: true });
        thumb.append(image);
      } else thumb.append(iconNode(item.category || 'file'));
      const meta = document.createElement('span'); meta.className = 'recent-meta';
      const name = document.createElement('strong'); name.textContent = item.name;
      const repoPath = document.createElement('small'); repoPath.textContent = `${item.repository || ''} / ${item.path}`;
      meta.append(name, repoPath);
      const arrow = document.createElement('span'); arrow.className = 'recent-arrow'; arrow.setAttribute('aria-hidden', 'true'); arrow.textContent = '↗';
      button.append(thumb, meta, arrow);
      button.addEventListener('click', () => openFile(item));
      list.append(button);
    }
  }

  function renderAll() {
    updateStats();
    $$('.category-tab').forEach(tab => {
      const active = tab.dataset.category === state.category;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-pressed', String(active));
    });
    renderGrid();
    renderRecent();
  }

  function addRecent(file) {
    const item = {
      owner: file.owner || state.repo.owner,
      repository: file.repository || state.repo.name,
      branch: file.branch || state.branch,
      path: file.path,
      name: file.name || fileName(file),
      category: file.category || categoryFor(file.path),
      extension: file.extension || extensionFor(file.path),
      size: Number.isFinite(file.size) ? file.size : null,
      openedAt: new Date().toISOString()
    };
    const key = fileKey(item);
    state.recent = [item, ...state.recent.filter(other => fileKey(other) !== key)].slice(0, 15);
    writeJSON(KEYS.recent, state.recent);
    renderRecent();
  }

  function showDialog(dialog) {
    if (dialog.open) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function updateRepeatButton(button) {
    const labels = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat song' };
    const descriptions = { off: 'Repeat is off', all: 'Repeat all songs in the queue', one: 'Repeat the current song' };
    button.textContent = labels[state.repeatMode];
    button.setAttribute('aria-label', `${descriptions[state.repeatMode]}. Click to change repeat mode.`);
    button.setAttribute('aria-pressed', String(state.repeatMode !== 'off'));
    button.title = descriptions[state.repeatMode];
    button.classList.toggle('is-active', state.repeatMode !== 'off');
    button.dataset.mode = state.repeatMode;
  }

  function playQueuedAudio(index) {
    const file = state.audioQueue[index];
    if (!file) return;
    state.audioIndex = index;
    openFile(file, { keepAudioQueue: true });
  }

  function moveAudioTrack(direction) {
    const audio = $('#playerStage audio');
    if (!audio || !state.audioQueue.length) return;
    if (direction < 0 && audio.currentTime > 3.5) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      return;
    }
    let nextIndex = state.audioIndex + direction;
    if (nextIndex < 0 || nextIndex >= state.audioQueue.length) {
      if (state.repeatMode !== 'all') return;
      nextIndex = (nextIndex + state.audioQueue.length) % state.audioQueue.length;
    }
    playQueuedAudio(nextIndex);
  }

  function toggleRepeatMode() {
    state.repeatMode = ({ off: 'all', all: 'one', one: 'off' })[state.repeatMode] || 'off';
    writeJSON(KEYS.audioRepeat, state.repeatMode);
    const audio = $('#playerStage audio');
    if (audio) audio.loop = state.repeatMode === 'one';
    const repeatButton = $('.repeat-control', $('#playerStage'));
    if (repeatButton) updateRepeatButton(repeatButton);
    const messages = { all: 'Repeat all is on. The queue will start again after the last song.', one: 'Repeat song is on.', off: 'Repeat is off. Songs will advance automatically and stop at the end of the queue.' };
    showToast(messages[state.repeatMode]);
  }

  function addAudioTransport(audio) {
    const transport = document.createElement('div');
    transport.className = 'audio-transport';
    const previous = document.createElement('button');
    previous.type = 'button';
    previous.className = 'audio-transport-button';
    previous.setAttribute('aria-label', 'Play previous song, or restart the current song');
    previous.append(iconNode('previous'));
    previous.addEventListener('click', () => moveAudioTrack(-1));

    const queuePosition = document.createElement('span');
    queuePosition.className = 'audio-queue-position';
    queuePosition.textContent = `Track ${state.audioIndex + 1} of ${state.audioQueue.length} · Auto-next on`;
    queuePosition.setAttribute('aria-live', 'polite');

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'audio-transport-button';
    next.setAttribute('aria-label', 'Play next song');
    next.append(iconNode('next'));
    next.addEventListener('click', () => moveAudioTrack(1));

    const repeat = document.createElement('button');
    repeat.type = 'button';
    repeat.className = 'repeat-control';
    repeat.prepend(iconNode('repeat'));
    updateRepeatButton(repeat);
    repeat.addEventListener('click', toggleRepeatMode);

    transport.append(previous, queuePosition, next, repeat);
    audio.addEventListener('ended', () => {
      if (audio !== $('#playerStage audio') || state.repeatMode === 'one') return;
      if (state.audioIndex + 1 < state.audioQueue.length) playQueuedAudio(state.audioIndex + 1);
      else if (state.repeatMode === 'all' && state.audioQueue.length) playQueuedAudio(0);
    });
    audio.loop = state.repeatMode === 'one';
    $('#playerStage').append(transport);
  }

  function openFile(file, options = {}) {
    if (!file || !file.path || !file.category) {
      showToast('This item is missing its media details. Run a fresh repository scan.', 'error');
      return;
    }
    if (file.category === 'image') {
      state.imageFiles = getVisibleFiles().filter(item => item.category === 'image');
      let index = state.imageFiles.findIndex(item => fileKey(item) === fileKey(file));
      if (index < 0) { state.imageFiles = [file]; index = 0; }
      state.imageIndex = index;
      showImageAtCurrent();
      addRecent(file);
      return;
    }
    if (!['video', 'audio', 'game'].includes(file.category)) {
      showToast('This file type cannot be opened in YouPlay.', 'error');
      return;
    }
    const url = rawURL(file);
    const stage = $('#playerStage');
    $$('video,audio', stage).forEach(media => { media.pause(); media.removeAttribute('src'); media.load(); });
    stage.classList.toggle('audio-stage', file.category === 'audio');
    stage.replaceChildren();
    $('#playerTitle').textContent = file.name || fileName(file);
    $('#playerPath').textContent = `${file.repository || state.repo?.name || ''} / ${file.path}`;
    $('#playerType').textContent = CATEGORY_NAMES[file.category].toUpperCase();
    $('#openOriginal').href = url;
    $('#sandboxWarning').hidden = file.category !== 'game';

    if (file.category === 'video') {
      const video = document.createElement('video');
      video.controls = true; video.autoplay = true; video.playsInline = true; video.preload = 'metadata';
      video.src = url;
      video.setAttribute('aria-label', file.name || fileName(file));
      video.addEventListener('error', () => showToast('This video could not be played in this browser. Try opening the original file.', 'error'), { once: true });
      stage.append(video);
    } else if (file.category === 'audio') {
      if (!options.keepAudioQueue) {
        const queue = getVisibleFiles().filter(item => item.category === 'audio');
        let index = queue.findIndex(item => fileKey(item) === fileKey(file));
        if (index < 0) { queue.push(file); index = queue.length - 1; }
        state.audioQueue = queue.length ? queue : [file];
        state.audioIndex = Math.max(0, index);
      }
      const cover = document.createElement('div'); cover.className = 'audio-cover';
      const orb = document.createElement('div'); orb.className = 'audio-orb'; orb.append(iconNode('audio'));
      const caption = document.createElement('p'); caption.textContent = 'Audio file · artwork not provided by the repository';
      cover.append(orb, caption);
      const audio = document.createElement('audio'); audio.controls = true; audio.autoplay = true; audio.preload = 'metadata'; audio.src = url;
      audio.setAttribute('aria-label', file.name || fileName(file));
      audio.addEventListener('error', () => showToast('This audio file could not be played in this browser.', 'error'), { once: true });
      stage.append(cover, audio);
      addAudioTransport(audio);
    } else {
      const frame = document.createElement('iframe');
      frame.title = `Sandboxed view of ${file.name || fileName(file)}`;
      frame.src = url;
      frame.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
      frame.setAttribute('allow', 'fullscreen');
      frame.setAttribute('allowfullscreen', '');
      stage.append(frame);
    }
    showDialog($('#playerDialog'));
    addRecent(file);
  }

  function showImageAtCurrent() {
    const file = state.imageFiles[state.imageIndex];
    if (!file) return;
    const image = $('#fullImage');
    image.alt = file.name || fileName(file);
    image.src = rawURL(file);
    $('#imageTitle').textContent = `${file.repository || state.repo?.name || ''} / ${file.path}`;
    $('#imageCounter').textContent = `${state.imageIndex + 1} / ${state.imageFiles.length}`;
    $('#imagePrev').disabled = state.imageFiles.length < 2;
    $('#imageNext').disabled = state.imageFiles.length < 2;
    image.onerror = () => showToast('This image could not be loaded from the repository.', 'error');
    showDialog($('#imageDialog'));
  }

  function moveImage(direction) {
    if (state.imageFiles.length < 2) return;
    state.imageIndex = (state.imageIndex + direction + state.imageFiles.length) % state.imageFiles.length;
    showImageAtCurrent();
    addRecent(state.imageFiles[state.imageIndex]);
  }

  function openSettings() {
    $('#settingsRepo').value = state.repository;
    $('#settingsBranch').value = state.branch;
    showDialog($('#settingsDialog'));
  }

  function closePlayer() {
    const stage = $('#playerStage');
    $$('video,audio', stage).forEach(media => { media.pause(); media.removeAttribute('src'); media.load(); });
    stage.replaceChildren();
  }

  function clearHistory() {
    state.recent = [];
    writeJSON(KEYS.recent, state.recent);
    renderRecent();
    showToast('Recently opened history cleared.');
  }

  function clearFavorites() {
    state.favorites = [];
    writeJSON(KEYS.favorites, state.favorites);
    renderAll();
    showToast('Favorites cleared.');
  }

  function bindEvents() {
    $('#repoInput').value = state.repository;
    $('#branchInput').value = state.branch;
    $('#scanForm').addEventListener('submit', event => { event.preventDefault(); performScan(); });
    $$('[data-scan]').forEach(button => button.addEventListener('click', performScan));
    $('#settingsOpen').addEventListener('click', openSettings);
    $('#settingsForm').addEventListener('submit', event => {
      event.preventDefault();
      let repo;
      const branch = $('#settingsBranch').value.trim();
      try {
        repo = normalizeRepository($('#settingsRepo').value);
        if (!branch) throw new Error('Enter a branch name.');
        if (branch.length > 250 || /[\s?#]/.test(branch)) throw new Error('Enter a valid branch name.');
      } catch (error) { showToast(error.message, 'error'); return; }
      const nextRepository = `https://github.com/${repo.owner}/${repo.name}`;
      const changed = nextRepository.toLowerCase() !== state.repository.toLowerCase() || branch !== state.branch;
      state.repository = nextRepository;
      state.branch = branch;
      $('#repoInput').value = state.repository;
      $('#branchInput').value = branch;
      persistSettings();
      $('#settingsDialog').close();
      if (changed && state.scanInfo && cacheKey(state.scanInfo.repo, state.scanInfo.branch) !== cacheKey(repo, branch)) {
        state.repo = null; state.files = []; state.scanInfo = null;
        $('#libraryTotal').textContent = 'No scan yet';
        setStatus('Settings saved. Scan this repository to discover its media.', 'idle');
        renderAll();
      }
      showToast('Settings saved.', 'success');
    });
    $('#clearRecent').addEventListener('click', clearHistory);
    $('#clearRecentInline').addEventListener('click', clearHistory);
    $('#clearFavorites').addEventListener('click', clearFavorites);
    $('#resetSettings').addEventListener('click', () => {
      state.repository = DEFAULT_REPOSITORY; state.branch = DEFAULT_BRANCH;
      $('#repoInput').value = state.repository; $('#branchInput').value = state.branch;
      $('#settingsRepo').value = state.repository; $('#settingsBranch').value = state.branch;
      persistSettings();
      if (state.scanInfo && cacheKey(state.scanInfo.repo, state.scanInfo.branch) !== cacheKey(normalizeRepository(DEFAULT_REPOSITORY), DEFAULT_BRANCH)) {
        state.repo = null; state.files = []; state.scanInfo = null;
        $('#libraryTotal').textContent = 'No scan yet';
        setStatus('Settings reset. Scan the default repository to discover its media.', 'idle');
        renderAll();
      }
      showToast('Repository and branch reset to defaults.');
    });
    $$('.category-tab').forEach(tab => tab.addEventListener('click', () => { state.category = tab.dataset.category; renderAll(); }));
    $('#searchInput').addEventListener('input', event => { state.query = event.target.value.trim(); renderGrid(); });
    $('#sortSelect').addEventListener('change', event => { state.sort = event.target.value; renderGrid(); });
    $$('[data-close-dialog]').forEach(button => button.addEventListener('click', () => {
      const dialog = document.getElementById(button.dataset.closeDialog);
      if (dialog && typeof dialog.close === 'function') dialog.close();
      else if (dialog) dialog.removeAttribute('open');
    }));
    $('#playerDialog').addEventListener('close', closePlayer);
    $('#imagePrev').addEventListener('click', () => moveImage(-1));
    $('#imageNext').addEventListener('click', () => moveImage(1));
    $('#imageDialog').addEventListener('close', () => { $('#fullImage').removeAttribute('src'); });
    document.addEventListener('keydown', event => {
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && !$('#settingsDialog').open && !$('#playerDialog').open && !$('#imageDialog').open) {
        event.preventDefault(); $('#searchInput').focus();
      }
      if ($('#imageDialog').open && event.key === 'ArrowLeft') moveImage(-1);
      if ($('#imageDialog').open && event.key === 'ArrowRight') moveImage(1);
    });
  }

  function init() {
    const settings = readJSON(KEYS.settings, null);
    if (settings && typeof settings.repository === 'string') state.repository = settings.repository;
    if (settings && typeof settings.branch === 'string' && settings.branch.trim()) state.branch = settings.branch;
    if (!Array.isArray(state.favorites)) state.favorites = [];
    if (!Array.isArray(state.recent)) state.recent = [];
    if (!['off', 'all', 'one'].includes(state.repeatMode)) state.repeatMode = 'off';
    bindEvents();
    hydrateCache();
    renderAll();
  }

  init();
})();
