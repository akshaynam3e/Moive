(() => {
  const DEFAULTS = { owner: "akshaynam3e", repo: "Moive", branch: "" };
  const STORAGE_KEY = "side-a-repository-v1";
  const MAX_DIRECTORIES = 120;
  const MAX_FILES = 5000;
  const AUDIO_EXT = new Set(["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "aif", "aiff", "wma"]);
  const VIDEO_EXT = new Set(["mp4", "webm", "ogv", "ogg", "mov", "m4v", "mkv", "avi"]);
  const GAME_EXT = new Set(["html", "htm"]);
  const GAME_HINT = /(^|[/_. -])(game|games|arcade|play|player)([/_. -]|$)/i;
  const state = { repo: loadSettings(), files: [], kind: "all", query: "", branch: "", selected: null, busy: false, lastScan: null };
  const $ = (selector) => document.querySelector(selector);
  const grid = $("#media-grid");
  const banner = $("#status-banner");
  const dialog = $("#settings-dialog");
  const audio = $("#audio-player");
  let toastTimer;

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return saved && saved.owner && saved.repo ? { ...DEFAULTS, ...saved } : { ...DEFAULTS };
    } catch {
      return { ...DEFAULTS };
    }
  }

  function saveSettings() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.repo));
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  }

  function extension(name) {
    return name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  }

  function kindOf(entry) {
    const ext = extension(entry.name);
    if (AUDIO_EXT.has(ext)) return "audio";
    if (VIDEO_EXT.has(ext)) return "video";
    if (GAME_EXT.has(ext) && GAME_HINT.test(entry.path || entry.name)) return "game";
    return null;
  }

  function titleOf(path) {
    return path.split("/").pop().replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
  }

  function bytesOf(bytes) {
    if (!bytes) return "—";
    const units = ["B", "KB", "MB", "GB"];
    const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / 1024 ** power).toFixed(power ? 1 : 0)} ${units[power]}`;
  }

  function showToast(message) {
    const element = $("#toast");
    element.textContent = message;
    element.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("visible"), 3600);
  }

  function setStatus(message, mode = "loading") {
    banner.className = `status-banner ${mode}`;
    banner.innerHTML = `<span class="loading-ring"></span><span>${escapeHtml(message)}</span>`;
    banner.hidden = false;
  }

  async function getJson(url) {
    const response = await fetch(url, { headers: { Accept: "application/vnd.github+json" } });
    if (!response.ok) {
      if (response.status === 403 || response.status === 429) {
        throw new Error("GitHub API rate limit reached. Give it a moment, then scan again.");
      }
      if (response.status === 404) {
        throw new Error("Repository or branch not found. Check the owner, repo name and branch. This version supports public repos.");
      }
      throw new Error(`GitHub returned ${response.status}. Try again shortly.`);
    }
    return response.json();
  }

  async function scanRepository(owner, repo, chosenBranch) {
    const root = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const meta = await getJson(root);
    const branch = chosenBranch.trim() || meta.default_branch;
    const folders = [""];
    const seen = new Set();
    const files = [];
    while (folders.length) {
      const folder = folders.shift();
      if (seen.has(folder)) continue;
      seen.add(folder);
      if (seen.size > MAX_DIRECTORIES) throw new Error(`This repository has more than ${MAX_DIRECTORIES} folders. Try a smaller media-only repository.`);
      const path = folder ? `/${folder.split("/").map(encodeURIComponent).join("/")}` : "";
      const items = await getJson(`${root}/contents${path}?ref=${encodeURIComponent(branch)}&per_page=1000`);
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (item.type === "dir") {
          if (!item.name.startsWith(".")) folders.push(item.path);
          continue;
        }
        if (item.type !== "file") continue;
        const kind = kindOf(item);
        if (!kind) continue;
        files.push({
          name: item.name,
          path: item.path,
          size: item.size || 0,
          kind,
          extension: extension(item.name),
          downloadUrl: item.download_url || "",
          htmlUrl: item.html_url || `https://github.com/${owner}/${repo}/blob/${branch}/${item.path}`,
          owner,
          repo,
          branch,
        });
        if (files.length > MAX_FILES) throw new Error(`More than ${MAX_FILES} media files found. Narrow the repository to keep the library manageable.`);
      }
    }
    return { files: files.sort((a, b) => a.path.localeCompare(b.path)), branch };
  }

  async function scan() {
    if (state.busy) return;
    state.busy = true;
    setStatus(`Scanning ${state.repo.owner}/${state.repo.repo}…`);
    $("#scan-button").disabled = true;
    $("#scan-button").querySelector("span").textContent = "Scanning…";
    $("#source-dot").classList.remove("online");
    $("#source-name").textContent = `${state.repo.owner}/${state.repo.repo}`;
    try {
      const result = await scanRepository(state.repo.owner, state.repo.repo, state.repo.branch || "");
      state.files = result.files;
      state.branch = result.branch;
      state.lastScan = new Date();
      $("#source-branch").textContent = `Branch: ${result.branch}`;
      $("#source-dot").classList.add("online");
      $("#last-scan").textContent = `SCANNED ${state.lastScan.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · PUBLIC GITHUB CONTENTS`;
      render();
      const amount = state.files.length;
      setStatus(amount ? `${amount} supported ${amount === 1 ? "file" : "files"} found in ${state.repo.owner}/${state.repo.repo}.` : "No supported media found. Audio, video, and game HTML in a games folder are picked up.", amount ? "success" : "");
      if (amount) showFeature();
      else showFeatureEmpty();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to scan this repository.";
      setStatus(message, "error");
      $("#source-branch").textContent = "Scan unavailable";
      $("#source-dot").classList.remove("online");
      showFeatureError(message);
      render();
    } finally {
      state.busy = false;
      $("#scan-button").disabled = false;
      $("#scan-button").querySelector("span").textContent = "Scan repo";
    }
  }

  function filteredFiles() {
    const query = state.query.trim().toLowerCase();
    return state.files.filter((file) => {
      const matchesKind = state.kind === "all" || file.kind === state.kind;
      const matchesText = !query || `${file.name} ${file.path} ${file.kind}`.toLowerCase().includes(query);
      return matchesKind && matchesText;
    });
  }

  function renderCounts() {
    const counts = { all: state.files.length, audio: 0, video: 0, game: 0 };
    state.files.forEach((file) => counts[file.kind]++);
    for (const kind of Object.keys(counts)) {
      $(`#count-${kind}`).textContent = counts[kind];
      $(`#tab-${kind}`).textContent = counts[kind];
    }
    $("#total-count").textContent = state.files.length;
  }

  function cardTemplate(file, index) {
    const title = titleOf(file.path);
    const symbol = file.kind === "audio" ? "♫" : file.kind === "video" ? "▶" : "⌘";
    const label = file.kind === "audio" ? "AUDIO" : file.kind === "video" ? "VIDEO" : "BROWSER GAME";
    const buttonText = file.kind === "game" ? "↗" : "▶";
    const actionLabel = file.kind === "game" ? `Open ${title}` : `Play ${title}`;
    return `<article class="media-card" data-path="${escapeHtml(file.path)}" tabindex="0" aria-label="${escapeHtml(title)} — ${label}">
      <div class="cover ${file.kind}"><span class="cover-index">A / ${String(index + 1).padStart(2, "0")}</span><span class="cover-glyph">${symbol}</span><span class="cover-type">${label}</span>
        <button class="card-play" data-action="open" data-path="${escapeHtml(file.path)}" aria-label="${escapeHtml(actionLabel)}" title="${escapeHtml(actionLabel)}">${buttonText}</button></div>
      <div class="card-copy"><p class="card-title" title="${escapeHtml(file.path)}">${escapeHtml(title)}</p><div class="card-sub"><span class="kind-tag">${file.extension.toUpperCase()}</span><span class="separator">·</span><span>${bytesOf(file.size)}</span></div></div>
    </article>`;
  }

  function render() {
    renderCounts();
    const visible = filteredFiles();
    grid.innerHTML = visible.map(cardTemplate).join("");
    const empty = $("#empty-state");
    empty.hidden = visible.length > 0;
    if (visible.length) {
      banner.hidden = false;
      $("#empty-title").textContent = "Nothing in this section yet.";
      $("#empty-description").textContent = state.query ? "No files match that search. Try a different title or folder name." : "Try another filter or scan a repository with supported media files.";
    }
    $("#section-title").firstChild.textContent = state.kind === "all" ? "All files " : state.kind === "game" ? "Games & web " : `${state.kind[0].toUpperCase()}${state.kind.slice(1)} `;
    $("#crumb-category").textContent = state.kind === "all" ? "EVERYTHING" : state.kind.toUpperCase();
    document.querySelectorAll(".nav-link, .filter-chip").forEach((button) => {
      const active = button.dataset.kind === state.kind;
      button.classList.toggle(button.classList.contains("nav-link") ? "active" : "selected", active);
      if (button.hasAttribute("aria-selected")) button.setAttribute("aria-selected", String(active));
    });
    empty.hidden = state.files.length > 0 && visible.length > 0;
    if (!state.files.length) empty.hidden = true;
  }

  function showFeature() {
    const count = state.files.length;
    const audioCount = state.files.filter((file) => file.kind === "audio").length;
    const videoCount = state.files.filter((file) => file.kind === "video").length;
    const gameCount = state.files.filter((file) => file.kind === "game").length;
    const first = state.files.find((file) => file.kind === "video") || state.files[0];
    $("#feature-kind").textContent = `FROM ${state.repo.owner.toUpperCase()} / ${state.repo.repo.toUpperCase()}`;
    $("#feature-title").innerHTML = `${count} ${count === 1 ? "file" : "files"}<br />in your orbit.`;
    $("#feature-subtitle").textContent = `${audioCount} audio · ${videoCount} video · ${gameCount} games & web`;
    $("#feature-state").textContent = "LIBRARY CONNECTED";
    $("#feature-size").textContent = `${count} ITEMS · ${state.branch.toUpperCase()}`;
    $("#feature-caption").textContent = titleOf(first.path);
    $("#feature-description").textContent = `${first.kind === "video" ? "Featured from your video shelf." : first.kind === "audio" ? "A track from your collection." : "A browser page in your repository."} Choose play to open it.`;
    $("#feature-meta").textContent = `${state.repo.owner}/${state.repo.repo} · ${state.branch}`;
    $("#feature-play").hidden = false;
    $("#feature-play").dataset.path = first.path;
    $("#feature-play").setAttribute("aria-label", `Play ${titleOf(first.path)}`);
    $("#feature-action").textContent = "Explore library ↗";
    $("#feature-art").classList.remove("video-loaded");
    const oldVideo = $("#feature-art video");
    if (oldVideo) oldVideo.remove();
  }

  function showFeatureEmpty() {
    $("#feature-kind").textContent = "YOUR REPOSITORY";
    $("#feature-title").innerHTML = "The shelves<br />are waiting.";
    $("#feature-subtitle").textContent = "Add a few tracks, films or game pages.";
    $("#feature-state").textContent = "NO MEDIA YET";
    $("#feature-size").textContent = "PUBLIC GITHUB REPO";
    $("#feature-caption").textContent = "A little room for discovery.";
    $("#feature-description").textContent = "Drop supported media into your repository, then scan again to see it here.";
    $("#feature-meta").textContent = "MP3 · MP4 · WEBM · HTML GAMES";
    $("#feature-play").hidden = true;
  }

  function showFeatureError(message) {
    $("#feature-kind").textContent = "SOURCE NEEDS A LOOK";
    $("#feature-title").innerHTML = "Let’s get<br />reconnected.";
    $("#feature-subtitle").textContent = "Check the repository settings and try again.";
    $("#feature-state").textContent = "SCAN INTERRUPTED";
    $("#feature-size").textContent = "CHECK PUBLIC ACCESS";
    $("#feature-caption").textContent = "We couldn’t reach this repo.";
    $("#feature-description").textContent = message;
    $("#feature-meta").textContent = "GITHUB CONTENTS API";
    $("#feature-play").hidden = true;
  }

  function pagesUrl(file) {
    const path = file.path.split("/").map(encodeURIComponent).join("/");
    return `https://${encodeURIComponent(file.owner)}.github.io/${encodeURIComponent(file.repo)}/${path}`;
  }

  function findFile(path) {
    return state.files.find((file) => file.path === path);
  }

  function playFile(file) {
    if (!file) return;
    if (file.kind === "game") {
      showToast("Opening via GitHub Pages. This works when Pages is enabled for the repo.");
      window.open(pagesUrl(file), "_blank", "noopener,noreferrer");
      return;
    }
    if (!file.downloadUrl) {
      showToast("GitHub did not provide a direct media link for this file.");
      return;
    }
    $("#player-dock").hidden = false;
    $("#dock-title").textContent = titleOf(file.path);
    $("#dock-path").textContent = file.path;
    $("#dock-art").className = `dock-art ${file.kind}`;
    $("#dock-art").innerHTML = `<span>${file.kind === "audio" ? "♫" : "▶"}</span>`;
    $("#player-dock").classList.remove("is-playing");
    state.selected = file;
    const featureArt = $("#feature-art");
    let video = featureArt.querySelector("video");
    if (file.kind === "video") {
      if (!video) {
        video = document.createElement("video");
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";
        featureArt.append(video);
      }
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      video.src = file.downloadUrl;
      featureArt.classList.add("video-loaded");
      video.play().catch(() => showToast("Press play in the video controls to start playback."));
    } else {
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
        video.remove();
      }
      featureArt.classList.remove("video-loaded");
      audio.src = file.downloadUrl;
      audio.play().catch(() => showToast("Press play in the player controls to start playback."));
    }
    $("#feature-caption").textContent = titleOf(file.path);
    $("#feature-description").textContent = file.path;
    $("#feature-state").textContent = file.kind === "video" ? "NOW PLAYING · VIDEO" : "NOW PLAYING · AUDIO";
    $("#feature-size").textContent = bytesOf(file.size);
    $("#player-dock").scrollIntoView?.({ block: "nearest" });
  }

  function openSettings() {
    $("#repo-owner").value = state.repo.owner;
    $("#repo-name").value = state.repo.repo;
    $("#repo-branch").value = state.repo.branch || "";
    dialog.showModal();
  }

  function setKind(kind) {
    state.kind = kind;
    render();
    $("#library").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  document.querySelectorAll("[data-kind]").forEach((button) => button.addEventListener("click", () => setKind(button.dataset.kind)));
  $("#scan-button").addEventListener("click", scan);
  $("#empty-scan").addEventListener("click", scan);
  $("#open-settings").addEventListener("click", openSettings);
  $("#close-settings").addEventListener("click", () => dialog.close());
  $("#cancel-settings").addEventListener("click", () => dialog.close());
  $("#feature-action").addEventListener("click", () => $("#library").scrollIntoView({ behavior: "smooth" }));
  $("#feature-play").addEventListener("click", (event) => playFile(findFile(event.currentTarget.dataset.path)));
  $("#search").addEventListener("input", (event) => { state.query = event.target.value; render(); });
  $("#dock-close").addEventListener("click", () => {
    audio.pause();
    const video = $("#feature-art video");
    if (video) { video.pause(); video.removeAttribute("src"); video.load(); video.remove(); }
    $("#feature-art").classList.remove("video-loaded");
    $("#player-dock").hidden = true;
    state.selected = null;
  });
  $("#dock-play").addEventListener("click", () => {
    if (!state.selected) return;
    if (state.selected.kind === "video") {
      const video = $("#feature-art video");
      if (video) video.paused ? video.play() : video.pause();
    } else {
      audio.paused ? audio.play() : audio.pause();
    }
  });
  audio.addEventListener("play", () => $("#player-dock").classList.add("is-playing"));
  audio.addEventListener("pause", () => $("#player-dock").classList.remove("is-playing"));
  audio.addEventListener("ended", () => $("#player-dock").classList.remove("is-playing"));
  grid.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action='open']");
    const card = event.target.closest(".media-card");
    const path = action?.dataset.path || card?.dataset.path;
    if (path) playFile(findFile(path));
  });
  grid.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target.classList.contains("media-card")) {
      event.preventDefault();
      playFile(findFile(event.target.dataset.path));
    }
  });
  $("#settings-form").addEventListener("submit", (event) => {
    event.preventDefault();
    state.repo = {
      owner: $("#repo-owner").value.trim(),
      repo: $("#repo-name").value.trim(),
      branch: $("#repo-branch").value.trim(),
    };
    saveSettings();
    state.files = [];
    state.kind = "all";
    $("#source-name").textContent = `${state.repo.owner}/${state.repo.repo}`;
    dialog.close();
    render();
    scan();
  });
  $("#search").addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.target.value = ""; state.query = ""; render(); }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName) && !dialog.open) {
      event.preventDefault(); $("#search").focus();
    }
  });

  $("#source-name").textContent = `${state.repo.owner}/${state.repo.repo}`;
  render();
  scan();
})();
