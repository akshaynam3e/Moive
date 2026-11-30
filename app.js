(() => {
  const DEFAULTS = { owner: "akshaynam3e", repo: "Moive", branch: "" };
  const STORAGE_KEY = "side-a-repository-v1";
  const MAX_DIRECTORIES = 120, MAX_FILES = 5000, MAX_RECENT = 30;
  const AUDIO_EXT = new Set(["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "aif", "aiff", "wma"]);
  const VIDEO_EXT = new Set(["mp4", "webm", "ogv", "ogg", "mov", "m4v", "mkv", "avi"]);
  const GAME_HINT = /(^|[/_. -])(game|games|arcade|play|player)([/_. -]|$)/i;
  const $ = (s) => document.querySelector(s);
  const state = { repo: loadSettings(), files: [], branch: "", kind: "all", query: "", view: "library", selected: null, busy: false,
    liked: [], queue: [], recent: [], playOrder: [], playIndex: -1 };
  const audio = $("#audio-player"), video = $("#video-player"), grid = $("#media-grid"), banner = $("#status-banner");
  let toastTimer;

  function loadSettings() { try { const v = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); return v?.owner && v?.repo ? { ...DEFAULTS, ...v } : { ...DEFAULTS }; } catch { return { ...DEFAULTS }; } }
  function repoKey(type) { return `side-a-${type}:${state.repo.owner}/${state.repo.repo}`; }
  function readList(type) { try { const v = JSON.parse(localStorage.getItem(repoKey(type)) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }
  function saveList(type, values) { localStorage.setItem(repoKey(type), JSON.stringify(values)); }
  function escapeHtml(v) { return String(v).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]); }
  function extension(name) { return name.includes(".") ? name.split(".").pop().toLowerCase() : ""; }
  function classify(entry) {
    const ext = extension(entry.name);
    if (AUDIO_EXT.has(ext)) return "audio";
    if (VIDEO_EXT.has(ext)) return "video";
    if (["html", "htm"].includes(ext) && GAME_HINT.test(entry.path || entry.name)) return "game";
    return null;
  }
  function titleOf(path) { return path.split("/").pop().replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "); }
  function bytesOf(n) { if (!n) return ""; const u=["B","KB","MB","GB"],p=Math.min(Math.floor(Math.log(n)/Math.log(1024)),3); return `${(n/1024**p).toFixed(p?1:0)} ${u[p]}`; }
  function toast(text) { const el=$("#toast"); el.textContent=text; el.classList.add("visible"); clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove("visible"),2600); }
  function setStatus(text, mode="loading") { banner.className=`status-banner ${mode}`; banner.innerHTML=`<span class="loading-ring"></span><span>${escapeHtml(text)}</span>`; banner.hidden=false; }
  async function getJson(url) {
    const r=await fetch(url,{headers:{Accept:"application/vnd.github+json"}});
    if(!r.ok) throw new Error(r.status===403||r.status===429?"GitHub rate limit. Try later.":r.status===404?"Repo/branch not found. Check public access.":`GitHub error ${r.status}.`);
    return r.json();
  }
  async function scanRepository(owner,repo,chosenBranch) {
    const root=`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const meta=await getJson(root), branch=chosenBranch.trim()||meta.default_branch, folders=[""], seen=new Set(), files=[];
    while(folders.length) {
      const folder=folders.shift(); if(seen.has(folder))continue; seen.add(folder);
      if(seen.size>MAX_DIRECTORIES)throw new Error("Repo has too many folders to scan.");
      const suffix=folder?`/${folder.split("/").map(encodeURIComponent).join("/")}`:"";
      const items=await getJson(`${root}/contents${suffix}?ref=${encodeURIComponent(branch)}&per_page=1000`);
      if(!Array.isArray(items))continue;
      for(const item of items) {
        if(item.type==="dir"){if(!item.name.startsWith("."))folders.push(item.path);continue;}
        if(item.type!=="file")continue;
        const kind=classify(item); if(!kind)continue;
        files.push({name:item.name,path:item.path,size:item.size||0,kind,extension:extension(item.name),url:item.download_url||"",htmlUrl:item.html_url,owner,repo,branch});
        if(files.length>MAX_FILES)throw new Error("Too many media files. Try a smaller repo.");
      }
    }
    return {files:files.sort((a,b)=>a.path.localeCompare(b.path)),branch};
  }
  async function scan() {
    if(state.busy)return; state.busy=true; setStatus("Scanning…"); $("#scan-button").disabled=true;
    try {
      const result=await scanRepository(state.repo.owner,state.repo.repo,state.repo.branch||"");
      state.files=result.files; state.branch=result.branch;
      const valid=new Set(state.files.map(f=>f.path));
      state.liked=state.liked.filter(p=>valid.has(p)); state.queue=state.queue.filter(p=>valid.has(p)&&state.files.find(f=>f.path===p)?.kind==="audio"); state.recent=state.recent.filter(p=>valid.has(p));
      saveList("liked",state.liked);saveList("queue",state.queue);saveList("recent",state.recent);
      $("#source-name").textContent=`${state.repo.owner}/${state.repo.repo}`; $("#source-branch").textContent=result.branch;
      $("#repo-label").textContent=`${state.repo.owner}/${state.repo.repo}`; $("#last-scan").textContent=`${state.files.length} FILES`;
      render(); setStatus(state.files.length?"":"No supported media found.",state.files.length?"success":"");
    } catch(e) { setStatus(e.message||"Scan failed.","error"); }
    finally { state.busy=false; $("#scan-button").disabled=false; }
  }
  function find(path) { return state.files.find(f=>f.path===path); }
  function audioFiles() { return state.files.filter(f=>f.kind==="audio"); }
  function currentList() {
    let list=state.view==="liked"?state.liked.map(find).filter(Boolean):state.view==="recent"?state.recent.map(find).filter(Boolean):state.view==="queue"?state.queue.map(find).filter(Boolean):state.files;
    if(state.kind!=="all")list=list.filter(f=>f.kind===state.kind);
    const q=state.query.trim().toLowerCase(); if(q)list=list.filter(f=>`${f.name} ${f.path} ${f.kind}`.toLowerCase().includes(q));
    return list;
  }
  function renderCounts() {
    $("#liked-count").textContent=state.liked.length; $("#queue-count").textContent=state.queue.length; $("#dock-queue-count").textContent=state.queue.length;
    $("#count-video").textContent=state.files.filter(f=>f.kind==="video").length; $("#count-game").textContent=state.files.filter(f=>f.kind==="game").length;
  }
  function cardTemplate(file,index) {
    const liked=state.liked.includes(file.path), queued=state.queue.includes(file.path), title=titleOf(file.path);
    const symbol=file.kind==="audio"?"♫":file.kind==="video"?"▶":"⌘", label=file.kind.toUpperCase();
    const playLabel=file.kind==="game"?"↗":"▶";
    const likeButton=file.kind==="audio"?`<button data-action="like" data-path="${escapeHtml(file.path)}" class="card-action ${liked?"liked":""}" title="${liked?"Unlike":"Like"}" aria-label="${liked?"Unlike":"Like"}">${liked?"♥":"♡"}</button>`:"";
    const queueButton=file.kind==="audio"?(state.view==="queue"?`<button data-action="remove" data-path="${escapeHtml(file.path)}" class="card-action" title="Remove from queue" aria-label="Remove from queue">−</button>`:`<button data-action="queue" data-path="${escapeHtml(file.path)}" class="card-action ${queued?"queued":""}" title="Add to queue" aria-label="Add to queue">＋</button>`):"";
    return `<article class="media-card" data-path="${escapeHtml(file.path)}"><div class="cover ${file.kind}"><span class="cover-index">${String(index+1).padStart(2,"0")}</span><span class="cover-glyph">${symbol}</span><button class="card-play" data-action="play" data-path="${escapeHtml(file.path)}" title="Play">${playLabel}</button><div class="card-actions">${likeButton}${queueButton}</div><span class="cover-type">${label}</span></div><div class="card-copy"><p class="card-title" title="${escapeHtml(file.path)}">${escapeHtml(title)}</p><div class="card-sub">${file.extension.toUpperCase()} ${bytesOf(file.size)?`· ${bytesOf(file.size)}`:""}</div></div></article>`;
  }
  function render() {
    renderCounts(); const list=currentList(); grid.innerHTML=list.map(cardTemplate).join("");
    const titles={library:state.kind==="all"?"All music":state.kind==="audio"?"Audio":state.kind==="video"?"Video":"Games",liked:"Liked",recent:"Recently played",queue:"Queue"};
    $("#page-title").textContent=titles[state.view]||"All music";
    $("#quick-filters").hidden=state.view!=="library";
    $("#queue-clear").hidden=state.view!=="queue"||!state.queue.length;
    document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===state.view));
    document.querySelectorAll("[data-kind]").forEach(b=>{const active=b.dataset.kind===state.kind;b.classList.toggle(b.classList.contains("filter-chip")?"selected":"active",active);});
    const empty=list.length===0; $("#empty-state").hidden=!empty; grid.hidden=empty;
    $("#empty-title").textContent=state.view==="liked"?"No liked tracks":state.view==="recent"?"Nothing played yet":state.view==="queue"?"Queue is empty":"Nothing here";
    $("#empty-description").textContent=state.view==="queue"?"Add tracks with ＋":"Tap ♡ to save tracks here";
  }
  function persistRecent(file) { state.recent=[file.path,...state.recent.filter(p=>p!==file.path)].slice(0,MAX_RECENT);saveList("recent",state.recent); }
  function updatePlayOrder(file) { if(state.playOrder[state.playIndex]!==file.path){state.playOrder=state.playOrder.slice(0,state.playIndex+1);state.playOrder.push(file.path);state.playIndex=state.playOrder.length-1;} }
  function syncDock() {
    $("#player-dock").hidden=!state.selected;
    if(!state.selected)return;
    $("#dock-title").textContent=titleOf(state.selected.path);$("#dock-path").textContent=state.selected.kind==="audio"?state.selected.path:"Video";
    $("#dock-like").hidden=state.selected.kind!=="audio";
    $("#dock-like").textContent=state.liked.includes(state.selected.path)?"♥":"♡";
    $("#dock-like").classList.toggle("liked",state.liked.includes(state.selected.path));
    $("#dock-queue-count").textContent=state.queue.length;
    const paused=state.selected.kind==="audio"?audio.paused:video.paused;
    $("#dock-play").textContent=paused?"▶":"Ⅱ";
  }
  function playFile(file, record=true) {
    if(!file)return;
    if(file.kind==="game") { toast("Needs GitHub Pages enabled");window.open(`https://${file.owner}.github.io/${encodeURIComponent(file.repo)}/${file.path.split("/").map(encodeURIComponent).join("/")}`,"_blank","noopener,noreferrer");return; }
    if(!file.url){toast("No direct media link");return;}
    if(file.kind==="audio"&&state.queue.includes(file.path)){state.queue=state.queue.filter(p=>p!==file.path);saveList("queue",state.queue);}
    state.selected=file;if(record){persistRecent(file);updatePlayOrder(file);}
    if(file.kind==="audio") {video.pause();$("#video-stage").hidden=true;video.removeAttribute("src");audio.src=file.url;audio.play().catch(()=>{});}
    else {audio.pause();$("#video-title").textContent=titleOf(file.path);$("#video-stage").hidden=false;video.src=file.url;video.play().catch(()=>{});}
    syncDock();render();
  }
  function advanceNext() {
    if(!state.selected)return;
    let next;
    if(state.playIndex<state.playOrder.length-1){state.playIndex++;next=find(state.playOrder[state.playIndex]);}
    else if(state.selected.kind==="audio"&&state.queue.length){next=find(state.queue.shift());saveList("queue",state.queue);}
    else if(state.selected.kind==="audio"){const list=audioFiles(),i=list.findIndex(f=>f.path===state.selected.path);next=list[(i+1)%list.length];}
    else {const list=state.files.filter(f=>f.kind===state.selected.kind),i=list.findIndex(f=>f.path===state.selected.path);next=list[(i+1)%list.length];}
    if(next)playFile(next);
  }
  function previous() {
    if(state.selected?.kind==="audio"&&audio.currentTime>3){audio.currentTime=0;return;}
    if(state.playIndex>0){state.playIndex--;const f=find(state.playOrder[state.playIndex]);if(f)playFile(f,false);}
    else if(state.selected?.kind==="audio"){const list=audioFiles(),i=list.findIndex(f=>f.path===state.selected.path),f=list[(i-1+list.length)%list.length];if(f)playFile(f);}
  }
  function toggleLike(path) { const i=state.liked.indexOf(path);if(i<0)state.liked.unshift(path);else state.liked.splice(i,1);saveList("liked",state.liked);render();syncDock(); }
  function addQueue(path) { if(!state.queue.includes(path)){state.queue.push(path);saveList("queue",state.queue);toast("Added to queue");}else toast("Already in queue");render();syncDock(); }
  function openSettings() { $("#repo-owner").value=state.repo.owner;$("#repo-name").value=state.repo.repo;$("#repo-branch").value=state.repo.branch||"";$("#settings-dialog").showModal(); }
  document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>{state.view=b.dataset.view;state.kind="all";render();}));
  document.querySelectorAll("[data-kind]").forEach(b=>b.addEventListener("click",()=>{state.view="library";state.kind=b.dataset.kind;render();}));
  grid.addEventListener("click",e=>{const b=e.target.closest("[data-action]");if(!b)return;const f=find(b.dataset.path);if(b.dataset.action==="play")playFile(f);if(b.dataset.action==="like")toggleLike(b.dataset.path);if(b.dataset.action==="queue")addQueue(b.dataset.path);if(b.dataset.action==="remove"){state.queue=state.queue.filter(p=>p!==b.dataset.path);saveList("queue",state.queue);render();syncDock();}});
  $("#search").addEventListener("input",e=>{state.query=e.target.value;render();});$("#scan-button").addEventListener("click",scan);$("#empty-scan").addEventListener("click",scan);
  $("#open-settings").addEventListener("click",openSettings);$("#open-settings-mobile").addEventListener("click",openSettings);
  $("#close-settings").addEventListener("click",()=>$("#settings-dialog").close());$("#cancel-settings").addEventListener("click",()=>$("#settings-dialog").close());
  $("#settings-form").addEventListener("submit",e=>{e.preventDefault();state.repo={owner:$("#repo-owner").value.trim(),repo:$("#repo-name").value.trim(),branch:$("#repo-branch").value.trim()};localStorage.setItem(STORAGE_KEY,JSON.stringify(state.repo));state.liked=readList("liked");state.queue=readList("queue");state.recent=readList("recent");state.files=[];$("#settings-dialog").close();scan();});
  $("#dock-play").addEventListener("click",()=>{if(!state.selected)return;if(state.selected.kind==="audio"){audio.paused?audio.play():audio.pause();}else{video.paused?video.play():video.pause();}syncDock();});
  $("#previous-button").addEventListener("click",previous);$("#next-button").addEventListener("click",advanceNext);
  $("#dock-like").addEventListener("click",()=>state.selected&&toggleLike(state.selected.path));$("#dock-queue").addEventListener("click",()=>{state.view="queue";state.kind="all";render();});
  $("#queue-clear").addEventListener("click",()=>{state.queue=[];saveList("queue",state.queue);render();syncDock();});
  $("#shuffle-button").addEventListener("click",()=>{const tracks=audioFiles();if(!tracks.length)return toast("No audio tracks");const f=tracks[Math.floor(Math.random()*tracks.length)];playFile(f);});
  $("#video-close").addEventListener("click",()=>{video.pause();video.removeAttribute("src");video.load();$("#video-stage").hidden=true;state.selected=null;syncDock();});
  audio.addEventListener("play",syncDock);audio.addEventListener("pause",syncDock);audio.addEventListener("ended",advanceNext);video.addEventListener("play",syncDock);video.addEventListener("pause",syncDock);
  $("#dock-close").addEventListener("click",()=>{audio.pause();video.pause();state.selected=null;$("#video-stage").hidden=true;syncDock();});
  document.addEventListener("keydown",e=>{if(e.key==="/"&&!/INPUT|TEXTAREA/.test(document.activeElement.tagName)){e.preventDefault();$("#search").focus();}if(e.code==="Space"&&!/INPUT|TEXTAREA|BUTTON/.test(document.activeElement.tagName)&&state.selected){e.preventDefault();$("#dock-play").click();}});
  state.liked=readList("liked");state.queue=readList("queue");state.recent=readList("recent");
  $("#source-name").textContent=`${state.repo.owner}/${state.repo.repo}`;render();scan();
})();
