(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const LS_KEY = "musicdl_library_v1";
  const LS_MODE = "musicdl_play_mode";
  const LS_SOURCES = "musicdl_sources";
  const MODES = ["sequential", "shuffle", "repeat-one", "repeat-all"];
  const MODE_LABEL = {
    sequential: "顺序播放",
    shuffle: "随机播放",
    "repeat-one": "单曲循环",
    "repeat-all": "列表循环",
  };

  const state = {
    sources: [],
    searchTracks: new Map(),
    searching: false,
    es: null,
    page: "search",
    activePlaylistId: null,
    menuTrack: null,
    addPlTrack: null,
    queue: [],
    queueIndex: -1,
    mode: localStorage.getItem(LS_MODE) || "sequential",
    seeking: false,
    recovering: false,
    nowLocal: false,
    skipLocalOnce: false,
    shuffleOrder: [],
    room: null,
    roomPoll: null,
    roomApplying: false,
    homeTracks: [],
    homeMode: null,
    homeMood: "",
    moodTracks: [],
    moodActive: "",
    moodLoading: false,
    lyricLines: [],
    lyricActive: -1,
    lyricLoading: false,
    taste: loadTaste(),
    mineView: "overview",
    profile: loadProfile(),
  };

  const library = loadLibrary();

  const MOODS = {
    emo: { label: "emo 时刻", query: "emo 情绪歌曲", hint: "容易让人 emo 的歌，都在这一页" },
    game: { label: "游戏时刻", query: "游戏BGM 游戏背景音乐", hint: "打游戏时燃起来的那些 BGM" },
    calm: { label: "轻音乐", query: "轻音乐 纯音乐", hint: "轻一点，慢一点" },
    noise: { label: "白噪音", query: "白噪音 雨声 海浪", hint: "雨声、海浪和风声，陪你安静下来" },
    focus: { label: "专注听", query: "学习专注音乐", hint: "陪你把手头的事做完" },
    chill: { label: "放松一下", query: "lofi 放松音乐", hint: "松口气，不赶时间" },
  };
  function loadProfile() {
    try { return JSON.parse(localStorage.getItem("musicdl_profile_v1") || "{}"); } catch (_) { return {}; }
  }
  function saveProfile() {
    try { localStorage.setItem("musicdl_profile_v1", JSON.stringify(state.profile)); } catch (_) {}
    renderProfileAvatar();
    if (state.room) {
      fetch(`/api/rooms/${encodeURIComponent(state.room.code)}/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Room-Token": state.room.token },
        body: JSON.stringify({ profile: roomProfilePayload() }),
      }).catch(() => {});
    }
  }
  function roomProfilePayload() {
    return { nickname: String(state.profile.nickname || "").trim().slice(0, 24), avatar: state.profile.avatar || "" };
  }
  function renderProfileAvatar() {
    const img = $("#mine-avatar");
    const placeholder = $("#mine-avatar-placeholder");
    const tabAvatar = $("#tab-avatar");
    const src = state.profile.avatar || "";
    if (img) { img.src = src; img.hidden = !src; }
    if (placeholder) placeholder.hidden = !!src;
    if (tabAvatar) {
      tabAvatar.innerHTML = src ? `<img src="${src}" alt="" />` : "♪";
      tabAvatar.classList.toggle("has-avatar", !!src);
    }
    const nickname = $("#mine-nickname");
    if (nickname && document.activeElement !== nickname) nickname.value = state.profile.nickname || "";
    const role = state.room && state.room.role;
    if (role) {
      const avatar = $(`#room-avatar-${role}`);
      const name = $(`#room-name-${role}`);
      if (avatar) avatar.innerHTML = src ? `<img src="${src}" alt="" />` : (role === "host" ? "♪" : "♫");
      if (name) name.textContent = state.profile.nickname || "你";
    }
  }
  function renderMinePage() {
    state.mineView = "overview";
    $("#mine-fav-count").textContent = `${library.favorites.length} 首`;
    renderProfileAvatar();
    renderMinePlaylists();
  }
  function renderMinePlaylists() {
    const grid = $("#mine-playlist-grid");
    if (!grid) return;
    grid.innerHTML = "";
    if (!library.playlists.length) {
      grid.innerHTML = `<div class="mine-empty">还没有自建歌单，点「新建」开始整理喜欢的音乐。</div>`;
      return;
    }
    for (const pl of library.playlists) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "mine-collection";
      card.innerHTML = `<span class="mine-collection-cover mine-playlist-cover">♫</span><span class="mine-collection-copy"><strong class="mine-pl-name"></strong><small>${(pl.tracks || []).length} 首</small></span><span class="mine-arrow">›</span>`;
      card.querySelector(".mine-pl-name").textContent = pl.name;
      card.addEventListener("click", () => { state.activePlaylistId = pl.id; showPage("playlist-detail", { title: pl.name }); });
      grid.appendChild(card);
    }
  }

  function loadTaste() {
    try { return JSON.parse(localStorage.getItem("musicdl_taste_v1") || "{}"); } catch (_) { return {}; }
  }
  function saveTaste() {
    try { localStorage.setItem("musicdl_taste_v1", JSON.stringify(state.taste)); } catch (_) {}
    const subtitle = $("#daily-subtitle");
    if (subtitle) subtitle.textContent = Object.keys(state.taste).length ? "按你常听完的风格优先组合" : "听完喜欢的分类，推荐会慢慢更合你心意";
  }
  function rankMoods() {
    return Object.keys(MOODS).sort((a, b) => (state.taste[b] || 0) - (state.taste[a] || 0));
  }
  function renderDailyTracks() {
    const box = $("#daily-list");
    const section = $("#daily-results");
    if (!box || !section) return;
    section.hidden = false;
    const tracks = state.homeTracks.slice(0, 30);
    const title = $("#daily-title");
    if (title) title.textContent = state.homeMode === "mood" && MOODS[state.homeMood] ? MOODS[state.homeMood].label : "今日歌单";
    $("#daily-count").textContent = `${tracks.length} / 30 首`;
    const emptyMsg = state.searching && state.homeMode ? "正在搜索，歌曲会陆续出现…" : "还没有搜到歌曲，试试其他音乐来源";
    renderTrackList(box, tracks, emptyMsg);
  }
  function renderMoodTracks() {
    const box = $("#mood-list");
    if (!box) return;
    const tracks = state.moodTracks.slice(0, 50);
    const count = $("#mood-count");
    if (count) count.textContent = tracks.length ? `${tracks.length} 首` : "";
    const emptyMsg = state.searching || state.moodLoading ? "正在搜索，歌曲会陆续出现…" : "还没有搜到歌曲，换个心情试试";
    renderTrackList(box, tracks, emptyMsg);
  }
  async function openMoodPage(mood) {
    const item = MOODS[mood];
    if (!item) return;
    state.taste[mood] = (state.taste[mood] || 0) + 1;
    saveTaste();
    state.moodActive = mood;
    state.moodLoading = true;
    state.moodTracks = [];
    $("#mood-title").textContent = item.label;
    $("#mood-subtitle").textContent = item.hint || "";
    showPage("mood", { title: item.label });
    renderMoodTracks();
    // 先拿服务端预热好的歌单秒开，点进去就能听
    try {
      const res = await fetch(`/api/moods/${encodeURIComponent(mood)}`);
      if (res.ok) {
        const data = await res.json();
        if (state.moodActive === mood && Array.isArray(data.tracks) && data.tracks.length) {
          state.moodTracks = data.tracks.slice(0, 50);
          renderMoodTracks();
        }
      }
    } catch (_) {}
    if (state.moodActive !== mood) return;
    // 再在后台实时搜索，把没见过的新歌陆续补进来
    const seen = new Set(state.moodTracks.map((t) => `${(t.song_name || "").toLocaleLowerCase()}|${(t.singers || "").toLocaleLowerCase()}`));
    search(item.query, { moodPage: true, mood, seen });
    renderMoodTracks();
  }
  async function buildDailyMix() {
    state.homeMode = "daily";
    state.homeMood = "";
    state.homeTracks = [];
    const seen = new Set();
    $("#daily-results").hidden = false;
    renderDailyTracks();
    toast("正在按你的常听风格组合每日歌单…");
    const genres = rankMoods();
    for (const mood of genres) {
      if (state.homeTracks.length >= 30) break;
      await new Promise((resolve) => {
        search(MOODS[mood].query, { home: true, mood, done: resolve, seen });
      });
    }
    state.homeMode = null;
    state.homeTracks = sortByQuality(state.homeTracks).slice(0, 30);
    renderDailyTracks();
    toast(state.homeTracks.length === 30 ? "今日 30 首已准备好" : `找到 ${state.homeTracks.length} 首；当前音源没有凑满 30 首`);
  }

  const els = {
    pageTitle: $("#page-title"),
    form: $("#search-form"),
    q: $("#q"),
    sources: $("#sources"),
    searchResults: $("#search-results"),
    searchEmpty: $("#search-empty"),
    metaBar: $("#meta-bar"),
    metaText: $("#meta-text"),
    sourceChips: $("#source-chips"),
    resultCount: $("#result-count"),
    searchActions: $("#search-actions"),
    favList: $("#fav-list"),
    favCount: $("#fav-count"),
    playlistGrid: $("#playlist-grid"),
    plDetailTitle: $("#pl-detail-title"),
    plDetailCount: $("#pl-detail-count"),
    plDetailList: $("#pl-detail-list"),
    audio: $("#audio"),
    nowBar: $("#now-bar"),
    coverMini: $("#cover-mini"),
    coverMiniPh: $("#cover-mini-ph"),
    cover: $("#cover"),
    coverPh: $("#cover-ph"),
    nowTitle: $("#now-title"),
    nowArtist: $("#now-artist"),
    sheetTitle: $("#sheet-title"),
    sheetArtist: $("#sheet-artist"),
    btnPlay: $("#btn-play"),
    btnPlayBig: $("#btn-play-big"),
    knobMini: $("#progress-knob"),
    knobBig: $("#progress-knob-big"),
    dlStatus: $("#dl-status"),
    playerSheet: $("#player-sheet"),
    progressFill: $("#progress-fill"),
    progressFillBig: $("#progress-fill-big"),
    progressTrack: $("#progress-track"),
    progressTrackBig: $("#progress-track-big"),
    timeCurBig: $("#time-cur-big"),
    timeDurBig: $("#time-dur-big"),
    toast: $("#toast"),
    sourcesDialog: $("#sources-dialog"),
    filesDialog: $("#files-dialog"),
    addPlDialog: $("#add-pl-dialog"),
    addPlList: $("#add-pl-list"),
    trackMenu: $("#track-menu"),
    trackMenuTitle: $("#track-menu-title"),
    trackMenuActions: $("#track-menu-actions"),
    filesList: $("#files-list"),
    filesDir: $("#files-dir"),
    btnFavNow: $("#btn-fav-now"),
    btnMode: $("#btn-mode"),
    roomEntry: $("#room-entry"),
  };

  function uid() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  function loadLibrary() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        return {
          favorites: Array.isArray(d.favorites) ? d.favorites : [],
          playlists: Array.isArray(d.playlists) ? d.playlists : [],
        };
      }
    } catch (_) {}
    return { favorites: [], playlists: [] };
  }

  function saveLibrary() {
    localStorage.setItem(
      LS_KEY,
      JSON.stringify({
        favorites: library.favorites,
        playlists: library.playlists,
        updated: Date.now(),
      })
    );
    if (state.page === "mine") renderMinePage();
    // best-effort server sync
    fetch("/api/library", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        favorites: library.favorites,
        playlists: library.playlists,
      }),
    }).catch(() => {});
  }

  function trackKey(t) {
    return (
      (t.token || "") +
      "|" +
      (t.source_id || t.source || "") +
      "|" +
      (t.song_name || "") +
      "|" +
      (t.singers || "")
    );
  }

  function sameTrack(a, b) {
    if (!a || !b) return false;
    if (a.token && b.token && a.token === b.token) return true;
    return (
      (a.song_name || "") === (b.song_name || "") &&
      (a.singers || "") === (b.singers || "") &&
      (a.source_id || a.source || "") === (b.source_id || b.source || "")
    );
  }

  function cloneTrack(t) {
    return {
      token: t.token,
      source: t.source,
      source_id: t.source_id,
      source_label: t.source_label,
      song_name: t.song_name,
      singers: t.singers,
      album: t.album || "",
      ext: t.ext || "",
      file_size: t.file_size || "",
      duration: t.duration || "",
      cover_url: t.cover_url || "",
      has_lyric: !!t.has_lyric,
      lossless: !!t.lossless,
      has_url: t.has_url !== false,
      saved_at: Date.now(),
      _mood: t._mood || "",
    };
  }

  function isFav(t) {
    return library.favorites.some((x) => sameTrack(x, t));
  }

  function toggleFav(t) {
    const i = library.favorites.findIndex((x) => sameTrack(x, t));
    if (i >= 0) {
      library.favorites.splice(i, 1);
      toast("已取消收藏");
      dropCachedTrack(t);
    } else {
      library.favorites.unshift(cloneTrack(t));
      toast("已加入收藏");
      cacheFavoriteTrack(t);
    }
    saveLibrary();
    updateFavButton();
    if (state.page === "fav") renderFavPage();
    if (state.page === "mine") renderMinePage();
    refreshVisibleRows();
  }

  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      els.toast.hidden = true;
    }, 1800);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    return m + ":" + String(s % 60).padStart(2, "0");
  }

  function fmtBytes(n) {
    if (!n || n <= 0) return "";
    const u = ["B", "KB", "MB", "GB"];
    let i = 0, v = n;
    while (v >= 1024 && i < u.length - 1) {
      v /= 1024;
      i++;
    }
    return v.toFixed(i ? 1 : 0) + " " + u[i];
  }

  function coverSrc(t) {
    if (!t) return "";
    if (t.cover_url && t.token) return `/api/cover/${t.token}`;
    return "";
  }

  function qualityScore(t) {
    if (!t) return 0;
    const ext = String(t.ext || "").toLowerCase();
    let score = 0;
    if (t.lossless || ["flac", "wav", "ape", "alac"].includes(ext)) score += 1_000_000;
    else if (ext === "m4a" || ext === "aac") score += 450_000;
    else if (ext === "opus" || ext === "ogg") score += 400_000;
    else if (ext === "mp3") score += 300_000;
    else if (ext) score += 200_000;
    const br = Number(t.bitrate) || 0;
    score += br * 100;
    const sz = Number(t.file_size_bytes) || 0;
    score += Math.min(sz, 80_000_000) / 1000;
    return score;
  }

  function formatSize(t) {
    if (t && t.file_size) return String(t.file_size);
    const n = Number(t && t.file_size_bytes) || 0;
    return n ? fmtBytes(n) : "";
  }

  function qualityParts(t) {
    if (!t) return [];
    const parts = [];
    const ext = String(t.ext || "").toUpperCase();
    if (t.lossless || ["FLAC", "WAV", "APE", "ALAC"].includes(ext)) {
      parts.push(ext || "无损");
    } else if (ext) {
      parts.push(ext);
    }
    const br = Number(t.bitrate) || 0;
    if (br) parts.push(br + "kbps");
    const sz = formatSize(t);
    if (sz) parts.push(sz);
    return parts;
  }

  function qualityLabel(t) {
    return qualityParts(t).join(" · ");
  }

  function sortByQuality(list) {
    return [...list].sort((a, b) => qualityScore(b) - qualityScore(a));
  }

  /* ---------- pages ---------- */
  function showPage(name, opts = {}) {
    state.page = name;
    $$(".page").forEach((p) => {
      p.hidden = p.dataset.page !== name;
    });
    $$(".tab").forEach((t) => t.classList.toggle("on", t.dataset.tab === name || ((name === "fav" || name === "playlists" || name === "playlist-detail") && t.dataset.tab === "mine") || ((name === "mood" || name === "results") && t.dataset.tab === "search")));
    const titles = {
      search: "发现",
      fav: "我喜欢的",
      playlists: "我的歌单",
      "playlist-detail": opts.title || "歌单",
      mood: opts.title || "心情歌单",
      results: "搜索结果",
      mine: "我的",
      room: "一起听",
    };
    els.pageTitle.textContent = titles[name] || "音乐";
    if (name === "results") renderRecentSearches();
    if (name === "fav") renderFavPage();
    if (name === "mine") renderMinePage();
    if (name === "playlists") renderPlaylistsPage();
    if (name === "playlist-detail") renderPlaylistDetail();
  }

  /* ---------- track row ---------- */
  function renderRow(t, opts = {}) {
    const row = document.createElement("div");
    row.className = "row";
    row.dataset.key = trackKey(t);
    const current = state.queue[state.queueIndex];
    if (current && sameTrack(current, t)) row.classList.add("active");
    const csrc = coverSrc(t);
    const fav = isFav(t);
    const qParts = qualityParts(t);
    const qBadge = qParts.length
      ? `<span class="q-tag${t.lossless ? " lossless" : ""}">${escapeHtml(qParts.join(" · "))}</span>`
      : "";
    row.innerHTML = `
      ${csrc ? `<img class="thumb" src="${csrc}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='grid'" /><div class="thumb-ph" style="display:none">♪</div>` : `<div class="thumb-ph">♪</div>`}
      <div class="info">
        <div class="t"></div>
        <div class="a"></div>
        <div class="qline">${qBadge}</div>
      </div>
      <div class="side">
        <span class="tag">${escapeHtml(t.source || "")}</span>
        <button type="button" class="icon-mini fav-btn ${fav ? "on" : ""}" data-act="fav" aria-label="收藏">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="${fav ? "#1db954" : "none"}" stroke="${fav ? "#1db954" : "currentColor"}" stroke-width="2"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>
        </button>
        <button type="button" class="icon-mini" data-act="more" aria-label="更多">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg>
        </button>
      </div>`;
    row.querySelector(".t").textContent = t.song_name || "未知曲目";
    const sub = [t.singers || "未知艺人"];
    if (t.duration) sub.push(t.duration);
    row.querySelector(".a").textContent = sub.join(" · ");

    row.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]");
      if (act) {
        e.stopPropagation();
        if (act.dataset.act === "fav") toggleFav(t);
        if (act.dataset.act === "more") openTrackMenu(t, opts);
        return;
      }
      let list = opts.list;
      if (typeof opts.getList === "function") list = opts.getList();
      if (!list || !list.length) list = [t];
      const idx = Math.max(0, list.findIndex((x) => sameTrack(x, t)));
      playFromList(list, idx < 0 ? 0 : idx);
    });
    return row;
  }

  function refreshVisibleRows() {
    // lightweight: re-render current page lists
    if (state.page === "search") {
      // update fav icons only
      $$("#search-results .row").forEach((row) => {
        const token = [...state.searchTracks.values()].find((t) => trackKey(t) === row.dataset.key);
        if (!token) return;
        const btn = row.querySelector(".fav-btn");
        if (!btn) return;
        const fav = isFav(token);
        btn.classList.toggle("on", fav);
        const svg = btn.querySelector("svg");
        if (svg) {
          svg.setAttribute("fill", fav ? "#1db954" : "none");
          svg.setAttribute("stroke", fav ? "#1db954" : "currentColor");
        }
      });
    }
  }

  function renderTrackList(container, tracks, emptyMsg) {
    container.innerHTML = "";
    if (!tracks.length) {
      container.innerHTML = `<div class="empty-state"><div class="empty-icon">♪</div><p>${escapeHtml(emptyMsg)}</p></div>`;
      return;
    }
    const list = tracks;
    for (const t of list) {
      container.appendChild(renderRow(t, { list, getList: () => list }));
    }
  }

  /* ---------- search ---------- */
  function selectedSources() {
    const checked = $$("#sources input:checked").map((i) => i.value);
    if (checked.length) {
      localStorage.setItem(LS_SOURCES, JSON.stringify(checked));
      return checked;
    }
    return state.sources.filter((s) => s.default).map((s) => s.id);
  }

  async function loadSources() {
    const res = await fetch("/api/sources");
    state.sources = await res.json();
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(LS_SOURCES) || "null");
    } catch (_) {}
    els.sources.innerHTML = "";
    for (const s of state.sources) {
      const on = saved ? saved.includes(s.id) : s.default;
      const label = document.createElement("label");
      label.className = "source-chip" + (on ? " on" : "");
      label.innerHTML = `<input type="checkbox" value="${s.id}" ${on ? "checked" : ""} /><span>${s.label}</span>`;
      label.querySelector("input").addEventListener("change", (e) => {
        label.classList.toggle("on", e.target.checked);
        selectedSources();
      });
      els.sources.appendChild(label);
    }
  }

  function ensureChip(sourceId, label) {
    let el = els.sourceChips.querySelector(`[data-s="${sourceId}"]`);
    if (!el) {
      el = document.createElement("span");
      el.className = "chip wait";
      el.dataset.s = sourceId;
      el.textContent = label || sourceId;
      els.sourceChips.appendChild(el);
    }
    return el;
  }

  function sourceLabel(id) {
    const s = state.sources.find((x) => x.id === id);
    return s ? s.label : id;
  }

  const LS_RECENT = "musicdl_recent_v1";
  function loadRecent() {
    try { return JSON.parse(localStorage.getItem(LS_RECENT) || "[]"); } catch (_) { return []; }
  }
  function recordRecent(q) {
    const list = loadRecent().filter((x) => x !== q);
    list.unshift(q);
    try { localStorage.setItem(LS_RECENT, JSON.stringify(list.slice(0, 10))); } catch (_) {}
    renderRecentSearches();
  }
  function renderRecentSearches() {
    const box = $("#recent-searches");
    const chips = $("#recent-chips");
    if (!box || !chips) return;
    const list = loadRecent();
    box.hidden = !list.length;
    chips.innerHTML = "";
    for (const term of list) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "recent-chip";
      b.textContent = term;
      b.addEventListener("click", () => runSearch(term));
      chips.appendChild(b);
    }
  }
  function runSearch(q) {
    els.q.value = q;
    recordRecent(q);
    showPage("results");
    search(q);
  }

  function search(q, opts = {}) {
    if (state.searching && state.es) {
      try { state.es.close(); } catch (_) {}
    }
    const sources = selectedSources();
    if (!sources.length) {
      toast("请先选择音源");
      els.sourcesDialog.showModal();
      return;
    }
    state.searching = true;
    const quiet = !!(opts.home || opts.moodPage);
    if (!quiet) {
      state.homeMode = null;
      $("#daily-results").hidden = true;
      els.searchResults.hidden = false;
    }
    state.searchTracks.clear();
    els.searchActions.hidden = quiet;
    els.resultCount.textContent = "";
    els.metaBar.hidden = quiet;
    els.searchResults.hidden = quiet;
    els.metaText.textContent = `正在搜索「${q}」…`;
    els.sourceChips.innerHTML = "";
    if (!quiet) els.searchResults.innerHTML = `<div class="empty-state"><div class="empty-icon">♪</div><p>搜索中，结果会陆续出现…</p></div>`;

    const url = `/api/search?q=${encodeURIComponent(q)}&sources=${encodeURIComponent(sources.join(","))}`;
    const es = new EventSource(url);
    state.es = es;

    es.addEventListener("source_start", (ev) => {
      const d = JSON.parse(ev.data);
      ensureChip(d.source, d.label).className = "chip wait";
    });
    let searchRenderTimer = null;
    const flushSearchRender = () => {
      searchRenderTimer = null;
      const list = sortByQuality([...state.searchTracks.values()]);
      renderTrackList(els.searchResults, list, "没有找到结果，换个关键词或音源试试");
      els.resultCount.textContent = list.length ? `${list.length} 首` : "";
    };
    const scheduleSearchRender = () => {
      if (searchRenderTimer) return;
      searchRenderTimer = setTimeout(flushSearchRender, 180);
    };

    es.addEventListener("result", (ev) => {
      const t = JSON.parse(ev.data);
      if (state.searchTracks.has(t.token)) return;
      state.searchTracks.set(t.token, t);
      if (opts.home || opts.moodPage) {
        t._mood = opts.mood || "";
        const key = `${(t.song_name || "").toLocaleLowerCase()}|${(t.singers || "").toLocaleLowerCase()}`;
        if (!opts.seen || !opts.seen.has(key)) {
          if (opts.seen) opts.seen.add(key);
          if (opts.moodPage) {
            if (opts.mood !== state.moodActive) return;
            if (state.moodTracks.length < 50) state.moodTracks.push(t);
            renderMoodTracks();
          } else {
            if (state.homeTracks.length < 30) state.homeTracks.push(t);
            renderDailyTracks();
          }
        }
      } else scheduleSearchRender();
      els.resultCount.textContent = `${state.searchTracks.size} 首`;
    });
    es.addEventListener("source_done", (ev) => {
      const d = JSON.parse(ev.data);
      const chip = ensureChip(d.source);
      chip.className = "chip " + (d.timed_out ? "wait" : "ok");
      chip.textContent = `${sourceLabel(d.source)} · ${d.count}${d.timed_out ? " (超时)" : ""}`;
    });
    es.addEventListener("source_error", (ev) => {
      const d = JSON.parse(ev.data);
      const chip = ensureChip(d.source);
      chip.className = "chip err";
      chip.title = d.message || "";
      chip.textContent = `${sourceLabel(d.source)} · 失败`;
    });
    es.addEventListener("done", (ev) => {
      const d = JSON.parse(ev.data);
      state.searching = false;
      es.close();
      state.es = null;
      if (searchRenderTimer) {
        clearTimeout(searchRenderTimer);
        searchRenderTimer = null;
      }
      const list = sortByQuality([...state.searchTracks.values()]);
      if (opts.moodPage) {
        if (opts.mood === state.moodActive) {
          state.moodLoading = false;
          state.moodTracks = sortByQuality(state.moodTracks).slice(0, 50);
        }
        renderMoodTracks();
      }
      else if (!opts.home) renderTrackList(els.searchResults, list, "没有找到结果，换个关键词或音源试试");
      else {
        const ranked = sortByQuality(state.homeTracks);
        state.homeTracks = ranked.slice(0, 30);
        renderDailyTracks();
      }
      els.metaText.textContent = `搜索完成，共 ${d.count} 首（按音质排序）`;
      els.resultCount.textContent = list.length ? `${list.length} 首` : "";
      if (opts.home && typeof opts.done === "function") opts.done();
    });
    es.onerror = () => {
      if (!state.searching) return;
      state.searching = false;
      es.close();
      state.es = null;
      els.metaText.textContent = "连接中断，已显示收到的结果";
      const list = sortByQuality([...state.searchTracks.values()]);
      if (opts.moodPage) {
        if (opts.mood === state.moodActive) state.moodLoading = false;
        renderMoodTracks();
        return;
      }
      if (opts.home) {
        els.metaText.textContent = "推荐搜索已结束；结果可能不完整";
        if (typeof opts.done === "function") opts.done();
        return;
      }
      if (!list.length) {
        els.searchResults.innerHTML = `<div class="empty-state"><div class="empty-icon">♪</div><p>搜索失败，请稍后重试</p></div>`;
      } else {
        renderTrackList(els.searchResults, list, "");
      }
    };
  }

  /* ---------- favorites / playlists ---------- */
  function renderFavPage() {
    els.favCount.textContent = `${library.favorites.length} 首`;
    renderTrackList(els.favList, library.favorites, "还没有收藏，去搜索里点 ♥ 吧");
  }

  function renderPlaylistsPage() {
    els.playlistGrid.innerHTML = "";
    if (!library.playlists.length) {
      els.playlistGrid.innerHTML = `<div class="empty-state"><div class="empty-icon">♪</div><p>还没有歌单</p><p class="muted small">点上方「新建歌单」，或从搜索结果加入</p></div>`;
      return;
    }
    for (const pl of library.playlists) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "pl-card";
      card.innerHTML = `
        <div class="pl-cover">♫</div>
        <div class="pl-info">
          <div class="pl-name"></div>
          <div class="pl-meta">${(pl.tracks || []).length} 首</div>
        </div>`;
      card.querySelector(".pl-name").textContent = pl.name;
      card.addEventListener("click", () => {
        state.activePlaylistId = pl.id;
        showPage("playlist-detail", { title: pl.name });
      });
      els.playlistGrid.appendChild(card);
    }
  }

  function getActivePlaylist() {
    return library.playlists.find((p) => p.id === state.activePlaylistId);
  }

  function renderPlaylistDetail() {
    const pl = getActivePlaylist();
    if (!pl) {
      showPage("playlists");
      return;
    }
    els.plDetailTitle.textContent = pl.name;
    els.plDetailCount.textContent = `${(pl.tracks || []).length} 首`;
    renderTrackList(els.plDetailList, pl.tracks || [], "歌单是空的，从搜索结果加入歌曲");
  }

  function createPlaylist(name) {
    const pl = { id: uid(), name: name || "新建歌单", tracks: [], created: Date.now() };
    library.playlists.unshift(pl);
    saveLibrary();
    return pl;
  }

  function addToPlaylist(plId, track) {
    const pl = library.playlists.find((p) => p.id === plId);
    if (!pl) return;
    pl.tracks = pl.tracks || [];
    if (pl.tracks.some((x) => sameTrack(x, track))) {
      toast("歌单里已有此曲");
      return;
    }
    pl.tracks.push(cloneTrack(track));
    saveLibrary();
    toast(`已加入「${pl.name}」`);
  }

  function openAddPlaylist(track) {
    state.addPlTrack = track;
    els.addPlList.innerHTML = "";
    if (!library.playlists.length) {
      els.addPlList.innerHTML = `<p class="muted small">还没有歌单，点下方新建</p>`;
    }
    for (const pl of library.playlists) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "add-pl-item";
      btn.textContent = `${pl.name}（${(pl.tracks || []).length}）`;
      btn.addEventListener("click", () => {
        addToPlaylist(pl.id, track);
        els.addPlDialog.close();
      });
      els.addPlList.appendChild(btn);
    }
    els.addPlDialog.showModal();
  }

  function openTrackMenu(t, opts = {}) {
    state.menuTrack = t;
    els.trackMenuTitle.textContent = t.song_name || "曲目";
    els.trackMenuActions.innerHTML = "";
    const items = [
      { label: isFav(t) ? "取消收藏" : "加入收藏", fn: () => toggleFav(t) },
      { label: "加入歌单", fn: () => openAddPlaylist(t) },
      { label: "下一首播放", fn: () => queueNext(t) },
      { label: "下载", fn: () => downloadToken(t.token) },
    ];
    if (opts.list === library.favorites) {
      items.push({
        label: "从收藏移除",
        fn: () => {
          library.favorites = library.favorites.filter((x) => !sameTrack(x, t));
          saveLibrary();
          renderFavPage();
          toast("已移除");
        },
      });
    }
    const pl = getActivePlaylist();
    if (state.page === "playlist-detail" && pl) {
      items.push({
        label: "从歌单移除",
        fn: () => {
          pl.tracks = (pl.tracks || []).filter((x) => !sameTrack(x, t));
          saveLibrary();
          renderPlaylistDetail();
          toast("已移除");
        },
      });
    }
    for (const it of items) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "menu-item";
      b.textContent = it.label;
      b.addEventListener("click", () => {
        els.trackMenu.close();
        it.fn();
      });
      els.trackMenuActions.appendChild(b);
    }
    els.trackMenu.showModal();
  }

  function queueNext(t) {
    if (!state.queue.length) {
      playFromList([t], 0);
      return;
    }
    state.queue.splice(state.queueIndex + 1, 0, cloneTrack(t));
    toast("已加入下一首");
  }


  /* ---------- Media Session (lock screen / Control Center) ---------- */
  function absoluteUrl(path) {
    if (!path) return "";
    try {
      return new URL(path, location.href).href;
    } catch (_) {
      return path;
    }
  }

  function updateMediaSession(t) {
    if (!("mediaSession" in navigator) || !t) return;
    const artwork = [];
    const csrc = coverSrc(t);
    if (csrc) {
      artwork.push(
        { src: absoluteUrl(csrc), sizes: "512x512", type: "image/jpeg" },
        { src: absoluteUrl(csrc), sizes: "256x256", type: "image/jpeg" }
      );
    } else {
      artwork.push({
        src: absoluteUrl("/static/icon-192.png"),
        sizes: "192x192",
        type: "image/png",
      });
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.song_name || "未知曲目",
        artist: t.singers || "未知艺人",
        album: t.album || t.source_label || t.source || "音乐",
        artwork,
      });
    } catch (_) {}
    updatePositionState();
  }

  function updatePositionState() {
    if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
    const a = els.audio;
    const dur = a.duration;
    if (!dur || !isFinite(dur) || dur <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: a.playbackRate || 1,
        position: Math.min(Math.max(0, a.currentTime || 0), dur),
      });
    } catch (_) {}
  }

  function setupMediaSession() {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const bind = (action, handler) => {
      try {
        ms.setActionHandler(action, handler);
      } catch (_) {}
    };
    bind("play", () => {
      els.audio.play().catch(() => {});
    });
    bind("pause", () => {
      els.audio.pause();
    });
    bind("previoustrack", () => playPrev());
    bind("nexttrack", () => playNext(true));
    bind("seekto", (details) => {
      if (details && details.seekTime != null && isFinite(details.seekTime)) {
        els.audio.currentTime = details.seekTime;
        updatePositionState();
      }
    });
    bind("seekbackward", (details) => {
      const off = (details && details.seekOffset) || 10;
      els.audio.currentTime = Math.max(0, (els.audio.currentTime || 0) - off);
      updatePositionState();
    });
    bind("seekforward", (details) => {
      const off = (details && details.seekOffset) || 10;
      const dur = els.audio.duration || 0;
      els.audio.currentTime = Math.min(dur || Infinity, (els.audio.currentTime || 0) + off);
      updatePositionState();
    });
  }

  /* ---------- playback ---------- */
  function setPlayingUI(playing) {
    // Single toggle button: CSS .is-playing swaps ▶ / ⏸ in the same slot.
    for (const btn of [els.btnPlay, els.btnPlayBig]) {
      if (!btn) continue;
      btn.classList.toggle("is-playing", !!playing);
      btn.setAttribute("aria-label", playing ? "暂停" : "播放");
      btn.title = playing ? "暂停" : "播放";
    }
    document.body.classList.toggle("is-playing", !!playing);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
    }
  }

  function updateModeUI() {
    const m = state.mode;
    const map = {
      sequential: ".mode-seq",
      shuffle: ".mode-shuffle",
      "repeat-one": ".mode-one",
      "repeat-all": ".mode-all",
    };
    $$("#btn-mode svg").forEach((s) => (s.hidden = true));
    const sel = map[m] || ".mode-seq";
    const el = $(sel, els.btnMode);
    if (el) el.hidden = false;
    els.btnMode.title = MODE_LABEL[m] || m;
  }

  function cycleMode() {
    const i = MODES.indexOf(state.mode);
    state.mode = MODES[(i + 1) % MODES.length];
    localStorage.setItem(LS_MODE, state.mode);
    updateModeUI();
    toast(MODE_LABEL[state.mode]);
    if (state.mode === "shuffle") rebuildShuffle();
  }

  function rebuildShuffle() {
    const n = state.queue.length;
    state.shuffleOrder = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [state.shuffleOrder[i], state.shuffleOrder[j]] = [state.shuffleOrder[j], state.shuffleOrder[i]];
    }
    // keep current near front
    if (state.queueIndex >= 0) {
      const idx = state.shuffleOrder.indexOf(state.queueIndex);
      if (idx > 0) {
        state.shuffleOrder.splice(idx, 1);
        state.shuffleOrder.unshift(state.queueIndex);
      }
    }
  }

  async function roomRequest(path, method = "GET", body = undefined) {
    if (!state.room) throw new Error("还没加入听歌房");
    const res = await fetch(`/api/rooms/${encodeURIComponent(state.room.code)}${path}`, {
      method,
      headers: { "Content-Type": "application/json", "X-Room-Token": state.room.token },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "听歌房请求失败");
    return data;
  }

  async function updateRoomProfile() {
    if (!state.room) return;
    const data = await roomRequest("/profile", "PATCH", { profile: roomProfilePayload() });
    renderRoomPresence(data);
  }

  function setRoomStatus(text) {
    const el = $("#room-status");
    if (el) el.textContent = text;
  }

  function renderRoomPresence(data) {
    const panel = $("#room-presence");
    if (!panel || !state.room) return;
    panel.hidden = false;
    const statuses = Object.fromEntries((data.member_status || []).map((m) => [m.role, m.connected]));
    const events = data.events || [];
    const profiles = Object.fromEntries((data.member_profiles || []).map((m) => [m.role, m]));
    for (const role of ["host", "guest"]) {
      const avatar = $(`#room-avatar-${role}`);
      const bubble = $(`#room-bubble-${role}`);
      if (!avatar || !bubble) continue;
      const connected = statuses[role] === true;
      const member = profiles[role] || {};
      const name = $(`#room-name-${role}`);
      if (name) name.textContent = member.nickname || (role === state.room.role ? (state.profile.nickname || "你") : (role === "host" ? "房主" : "好友"));
      const avatarSrc = member.avatar || (role === state.room.role ? state.profile.avatar : "");
      avatar.replaceChildren();
      if (avatarSrc && /^data:image\/(jpeg|png|webp);base64,/i.test(avatarSrc)) {
        const image = document.createElement("img");
        image.alt = "";
        image.src = avatarSrc;
        avatar.appendChild(image);
      } else {
        avatar.textContent = role === "host" ? "♪" : "♫";
      }
      avatar.classList.toggle("offline", !connected);
      const lastEvent = [...events].reverse().find((event) => event.role === role);
      if (!connected) {
        bubble.textContent = data.members < 2 && role === "guest" ? "等待好友加入" : "正在连接…";
      } else if (lastEvent) {
        bubble.textContent = lastEvent.text;
      } else {
        bubble.textContent = "连接成功";
      }
      bubble.classList.toggle("host", role === "host");
      bubble.classList.toggle("guest", role === "guest");
      avatar.title = connected ? "连接成功" : "正在连接";
    }
  }

  async function roomPollOnce() {
    if (!state.room || state.roomApplying) return;
    try {
      const data = await roomRequest("");
      renderRoomPresence(data);
      const oldRevision = state.room.revision;
      state.room.revision = data.revision;
      state.room.phase = data.phase;
      if (data.you) state.room.role = data.you;
      if (data.members === 2 && !data.track && state.queue[state.queueIndex] && !state.room.autoStarting) {
        state.room.autoStarting = true;
        roomSelectTrack(state.queue[state.queueIndex], true).finally(() => { state.room && (state.room.autoStarting = false); });
      }
      if (data.revision !== oldRevision && data.track && data.track.token) {
        await roomLoadTrack(data);
        return;
      }
      if (data.phase === "starting" && data.start_at_ms) {
        if (Number.isFinite(Number(data.position))) els.audio.currentTime = Number(data.position);
        if (Date.now() >= data.start_at_ms && els.audio.paused && state.room.playingRevision !== data.revision) {
          state.room.playingRevision = data.revision;
          state.roomApplying = true;
          try { await els.audio.play(); } catch (_) { setRoomStatus("已到共同起播点；点播放允许浏览器播放音频"); }
          finally { state.roomApplying = false; }
          return;
        }
        setRoomStatus("双方已准备，马上一起播放…");
        return;
      }
      if (data.phase === "paused") {
        if (!els.audio.paused) els.audio.pause();
        if (Number.isFinite(Number(data.position))) els.audio.currentTime = Number(data.position);
        state.room.playingRevision = null;
        setRoomStatus("房间已暂停；任一方点播放即可让双方恢复");
      } else if (data.phase === "playing") {
        if (els.audio.paused && state.room.playingRevision !== data.revision) {
          state.room.playingRevision = data.revision;
          els.audio.currentTime = Number(data.position) || 0;
          state.roomApplying = true;
          try { await els.audio.play(); } catch (_) { setRoomStatus("房间已开始；点播放允许浏览器播放音频"); }
          finally { state.roomApplying = false; }
        }
        setRoomStatus("两人同步播放中");
      } else if (data.phase === "waiting_end") {
        setRoomStatus(`${data.ended}/2 人已听完，等待另一位`);
      } else if (data.phase === "waiting_track") {
        setRoomStatus("双方已听完，可以选下一首");
      } else if (data.phase === "loading") {
        setRoomStatus(`${data.ready}/2 人已加载，等待另一位加载完成`);
      } else if (data.phase === "waiting") {
        setRoomStatus("房间等待另一位加入");
      }
    } catch (err) {
      setRoomStatus(err.message);
    }
  }

  async function roomLoadTrack(roomState) {
    const track = roomState.track;
    if (!track || !track.token) return;
    state.roomApplying = true;
    if (Array.isArray(roomState.queue) && roomState.queue.length) {
      state.queue = roomState.queue.map(cloneTrack);
      state.queueIndex = Math.max(0, Math.min(Number(roomState.queue_index) || 0, state.queue.length - 1));
      if (!state.queue.some((item) => item.token === track.token)) state.queue[state.queueIndex] = cloneTrack(track);
    } else {
      state.queue = [cloneTrack(track)];
      state.queueIndex = 0;
    }
    const t = state.queue[state.queueIndex];
    els.nowBar.hidden = false;
    document.body.classList.add("has-now");
    els.btnPlay.disabled = false;
    els.btnPlayBig.disabled = false;
    els.nowTitle.textContent = t.song_name || "未知曲目";
    els.nowArtist.textContent = t.singers || "未知艺人";
    els.sheetTitle.textContent = t.song_name || "未知曲目";
    els.sheetArtist.textContent = t.singers || "未知艺人";
    updateFavButton();
    els.audio.pause();
    els.audio.src = `/api/stream/${encodeURIComponent(t.token)}`;
    els.audio.load();
    setRoomStatus("正在加载歌曲，等待双方就绪…");
    const onReady = async () => {
      els.audio.removeEventListener("canplay", onReady);
      try {
        const ready = await roomRequest("/ready", "POST", { revision: roomState.revision, loaded: true });
        state.room.revision = ready.revision;
        if (ready.phase === "starting") setRoomStatus("双方已加载，马上一起播放…");
        else setRoomStatus("你已加载，等待另一位加载完成");
      } catch (err) { setRoomStatus(err.message); }
      finally { state.roomApplying = false; }
    };
    els.audio.addEventListener("canplay", onReady, { once: true });
    els.audio.addEventListener("error", () => { state.roomApplying = false; setRoomStatus("这首歌加载失败；请重新搜索或换一首"); }, { once: true });
  }

  async function roomSelectTrack(track, manual) {
    try {
      const data = await roomRequest("/track", "POST", { track: cloneTrack(track), manual, queue: state.queue.map(cloneTrack), queue_index: state.queueIndex });
      state.room.revision = data.revision;
      await roomLoadTrack(data);
      // Room sync continues in the shared topbar; never force a modal. 
    } catch (err) { toast(err.message); }
  }

  async function roomEnded() {
    if (!state.room) return false;
    try {
      els.audio.pause();
      const data = await roomRequest("/ended", "POST", { revision: state.room.revision });
      state.room.phase = data.phase;
      setRoomStatus(data.phase === "waiting_track" ? "双方都听完了，可以选下一首" : "你听完了，已停住等另一位");
    } catch (err) { setRoomStatus(err.message); }
    return true;
  }

  async function createRoom() {
    const res = await fetch("/api/rooms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile: roomProfilePayload() }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "创建房间失败");
    state.room = { code: data.code, token: data.member_token, revision: data.revision, phase: data.phase, role: data.you || "host" };
    afterJoinRoom();
    if (data.track) roomLoadTrack(data);
  }

  async function joinRoom(code) {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile: roomProfilePayload() }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "加入房间失败");
    state.room = { code: data.code, token: data.member_token, revision: data.revision, phase: data.phase, role: data.you || "guest" };
    afterJoinRoom();
    if (data.track) roomLoadTrack(data);
  }

  function afterJoinRoom() {
    localStorage.setItem("musicdl_room", JSON.stringify(state.room));
    $("#room-code-display").textContent = state.room.code;
    $("#room-controls").hidden = false;
    $("#room-presence").hidden = false;
    $("#room-entry").hidden = true;
    renderRoomPresence({ members: 1, member_status: [{ role: state.room.role || "host", connected: true }], member_profiles: [{ role: state.room.role || "host", ...(roomProfilePayload()) }], events: [] });
    showPage("room");
    if (state.roomPoll) clearInterval(state.roomPoll);
    state.roomPoll = setInterval(roomPollOnce, 500);
    roomPollOnce();
  }

  function leaveRoom() {
    if (state.room) roomRequest("/leave", "POST").catch(() => {});
    if (state.roomPoll) clearInterval(state.roomPoll);
    state.roomPoll = null;
    state.room = null;
    localStorage.removeItem("musicdl_room");
    showPage("room");
    $("#room-controls").hidden = true;
    $("#room-presence").hidden = true;
    $("#room-entry").hidden = false;
    setRoomStatus("未加入听歌房");
  }

  function playFromList(list, index) {
    if (!list || !list.length) return;
    state.queue = list.map(cloneTrack);
    state.queueIndex = Math.max(0, Math.min(index, state.queue.length - 1));
    if (state.mode === "shuffle") rebuildShuffle();
    playCurrent();
  }

  function playCurrent() {
    const t = state.queue[state.queueIndex];
    if (state.room && t && !state.roomApplying) { roomSelectTrack(t, true); return; }
    if (!t || !t.token) {
      toast("曲目无效，请重新搜索");
      return;
    }
    els.nowBar.hidden = false;
    document.body.classList.add("has-now");
    els.btnPlay.disabled = false;
    els.btnPlayBig.disabled = false;

    const title = t.song_name || "未知曲目";
    const artist = `${t.singers || "未知艺人"}${t.source_label || t.source ? " · " + (t.source_label || t.source) : ""}`;
    els.nowTitle.textContent = title;
    els.nowArtist.textContent = artist;
    els.sheetTitle.textContent = title;
    els.sheetArtist.textContent = artist;

    const csrc = coverSrc(t);
    if (csrc) {
      els.cover.src = csrc;
      els.cover.hidden = false;
      els.coverPh.hidden = true;
      els.coverMini.src = csrc;
      els.coverMini.hidden = false;
      els.coverMiniPh.hidden = true;
    } else {
      els.cover.hidden = true;
      els.coverPh.hidden = false;
      els.coverMini.hidden = true;
      els.coverMiniPh.hidden = false;
    }

    updateFavButton();
    updateMediaSession(t);
    const localUrl = (state.room || state.skipLocalOnce) ? "" : (cacheUrls.get(cacheKey(t)) || "");
    state.skipLocalOnce = false;
    state.nowLocal = !!localUrl;
    els.audio.src = localUrl || `/api/stream/${t.token}`;
    els.audio.play().catch((err) => {
      if (err && err.name === "NotAllowedError") { setPlayingUI(false); return; }
      handlePlayFailure();
    });
    setPlayingUI(true);
    if (localUrl) maybeUpgradeQuality(t);
    else if (!state.room && isFav(t)) cacheFavoriteTrack(t);

    setSheetView("player");
    state.lyricLines = [];
    state.lyricActive = -1;
    state.lyricLoading = true;
    renderLyrics();
    fetch(`/api/lyric/${t.token}`)
      .then((r) => r.json())
      .then((d) => {
        state.lyricLoading = false;
        state.lyricLines = parseLrc(d.lyric || "");
        renderLyrics();
        syncLyrics();
      })
      .catch(() => {
        state.lyricLoading = false;
        state.lyricLines = [];
        renderLyrics();
      });
  }

  function parseLrc(text) {
    const out = [];
    for (const raw of String(text || "").split(/\r?\n/)) {
      const m = raw.match(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/);
      if (!m) continue;
      const frac = m[3] ? +m[3] / (m[3].length === 3 ? 1000 : 100) : 0;
      const t = (+m[1]) * 60 + (+m[2]) + frac;
      const txt = raw.replace(/\[[^\]]*\]/g, "").trim();
      if (txt) out.push({ t, text: txt });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  function renderLyrics() {
    const lines = state.lyricLines;
    state.lyricActive = -1;
    const tickerInner = $("#lyric-ticker-inner");
    if (tickerInner) {
      tickerInner.innerHTML = "";
      const texts = state.lyricLoading ? ["加载歌词…"] : (lines.length ? lines.map((l) => l.text) : ["暂无歌词"]);
      for (const txt of texts) {
        const d = document.createElement("div");
        d.className = "ticker-line";
        d.textContent = txt;
        tickerInner.appendChild(d);
      }
      tickerInner.style.transform = "translateY(0px)";
    }
    const full = $("#lyrics-full");
    if (full) {
      full.innerHTML = "";
      if (state.lyricLoading) {
        full.innerHTML = `<div class="lrc-empty">加载歌词…</div>`;
      } else if (!lines.length) {
        full.innerHTML = `<div class="lrc-empty">暂无歌词</div>`;
      } else {
        lines.forEach((ln) => {
          const d = document.createElement("div");
          d.className = "lrc-line";
          d.textContent = ln.text;
          d.addEventListener("click", () => { els.audio.currentTime = ln.t + 0.01; });
          full.appendChild(d);
        });
      }
    }
  }

  function syncLyrics() {
    const lines = state.lyricLines;
    if (!lines.length) return;
    const cur = els.audio.currentTime || 0;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].t <= cur) idx = i; else break;
    }
    if (idx === state.lyricActive) return;
    state.lyricActive = idx;
    const tickerInner = $("#lyric-ticker-inner");
    if (tickerInner) {
      [...tickerInner.children].forEach((el, i) => el.classList.toggle("on", i === idx));
      tickerInner.style.transform = `translateY(${-(Math.max(idx, 0)) * 22}px)`;
    }
    const full = $("#lyrics-full");
    if (full && full.children.length) {
      [...full.children].forEach((el, i) => el.classList.toggle("on", i === idx));
      const view = $("#sheet-view-lyrics");
      const active = full.children[idx];
      if (active && view && !view.hidden) active.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  function setSheetView(view) {
    const isLyrics = view === "lyrics";
    const player = $("#sheet-view-player");
    const lyrics = $("#sheet-view-lyrics");
    if (player) player.hidden = isLyrics;
    if (lyrics) lyrics.hidden = !isLyrics;
    const tp = $("#sheet-tab-player");
    const tl = $("#sheet-tab-lyrics");
    if (tp) tp.classList.toggle("on", !isLyrics);
    if (tl) tl.classList.toggle("on", isLyrics);
    if (isLyrics) {
      const full = $("#lyrics-full");
      const active = full && full.children[state.lyricActive];
      if (active) active.scrollIntoView({ block: "center" });
    }
  }

  /* ---------- 失效自动换源 ----------
     收藏/歌单里的 token 会随服务重启失效，原音源（如 QQ）也会超时。
     播放失败时按歌名+歌手重新搜索，挑最像的候选逐个试播，成功后
     把收藏和歌单里存的那条也换成新 token，下次直接能播。 */
  function handlePlayFailure() {
    const t = state.queue[state.queueIndex];
    if (state.nowLocal && t && !state.room) {
      state.nowLocal = false;
      els.audio.src = `/api/stream/${t.token}`;
      els.audio.play().catch(() => handlePlayFailure());
      return;
    }
    const src = els.audio.src || "";
    if (state.room || !t || !t.token || !src.includes(`/api/stream/${t.token}`)) {
      if (!state.recovering) toast("播放出错，试试下一首或重新搜索");
      return;
    }
    if (state.recovering) return;
    if (t._recovered) {
      toast("无法播放，可能已过期，请重新搜索");
      return;
    }
    state.recovering = true;
    toast("音源失效，正在自动换源…");
    recoverTrack(t)
      .then((ok) => { if (!ok) toast("自动换源失败，请重新搜索这首歌"); })
      .catch(() => toast("自动换源失败，请重新搜索这首歌"))
      .finally(() => { state.recovering = false; });
  }

  function normText(s) {
    return String(s || "").toLowerCase().replace(/[\s\-_·・'"“”‘’()（）\[\]【】]/g, "");
  }
  function baseTitle(s) {
    return normText(String(s || "").replace(/[（(【\[][^）)】\]]*[）)】\]]/g, ""));
  }
  function rankCandidates(t, list) {
    const tt = normText(t.song_name);
    const tb = baseTitle(t.song_name);
    const ts = normText(t.singers);
    const scored = [];
    for (const c of list) {
      let score = 0;
      const ct = normText(c.song_name);
      const cb = baseTitle(c.song_name);
      const cs = normText(c.singers);
      if (ct && ct === tt) score += 4;
      else if (cb && tb && cb === tb) score += 3;
      else if (ct && tb && (ct.includes(tb) || tb.includes(ct))) score += 1.5;
      if (cs && ts && (cs === ts || cs.includes(ts) || ts.includes(cs))) score += 2;
      if ((c.source_id || c.source) !== (t.source_id || t.source)) score += 0.5;
      if (c.lossless) score += 0.2;
      if (score >= 3) scored.push({ c, score });
    }
    scored.sort((a, b) => b.score - a.score);
    const seen = new Set();
    const out = [];
    for (const { c } of scored) {
      const k = `${normText(c.song_name)}|${c.source_id || c.source}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(c);
    }
    return out;
  }

  function collectCandidates(t) {
    return new Promise((resolve) => {
      const q = `${t.song_name || ""} ${t.singers || ""}`.trim();
      const found = [];
      let settled = false;
      const es = new EventSource(`/api/search?q=${encodeURIComponent(q)}`);
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { es.close(); } catch (_) {}
        resolve(rankCandidates(t, found));
      };
      const timer = setTimeout(finish, 15000);
      es.addEventListener("result", (ev) => {
        try {
          const c = JSON.parse(ev.data);
          if (c && c.token && c.token !== t.token) found.push(c);
        } catch (_) {}
        if (found.length >= 12) finish();
      });
      es.addEventListener("done", finish);
    });
  }

  function waitPlayable(ms) {
    return new Promise((resolve) => {
      const a = els.audio;
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        a.removeEventListener("canplay", onOk);
        a.removeEventListener("error", onErr);
        clearTimeout(timer);
        resolve(ok);
      };
      const onOk = () => { a.play().catch(() => {}); finish(true); };
      const onErr = () => finish(false);
      const timer = setTimeout(() => finish(a.readyState >= 2), ms);
      a.addEventListener("canplay", onOk);
      a.addEventListener("error", onErr);
      if (a.readyState >= 3) finish(true);
    });
  }

  function patchStoredTrack(oldT, newT) {
    let changed = false;
    const patch = (arr) => {
      if (!Array.isArray(arr)) return;
      arr.forEach((x, i) => {
        if (sameTrack(x, oldT)) { arr[i] = cloneTrack(newT); changed = true; }
      });
    };
    patch(library.favorites);
    (library.playlists || []).forEach((pl) => patch(pl.tracks));
    if (changed) saveLibrary();
  }

  async function recoverTrack(t) {
    const candidates = await collectCandidates(t);
    for (const cand of candidates.slice(0, 3)) {
      if (state.queue[state.queueIndex] !== t) return false;
      const oldIdentity = cloneTrack(t);
      const mood = t._mood;
      Object.assign(t, cloneTrack(cand));
      t._mood = mood;
      t._recovered = true;
      patchStoredTrack(oldIdentity, t);
      playCurrent();
      const ok = await waitPlayable(9000);
      if (ok) {
        toast(`原音源失效，已自动换到 ${t.source_label || t.source || "其他音源"}`);
        return true;
      }
    }
    return false;
  }

  /* ---------- 收藏本地缓存 ----------
     收藏时自动把这首歌下载一份普通音质存到手机本地（IndexedDB）。
     之后播放收藏先播本地这份（秒开、不怕音源超时）；同时后台搜索，
     找到更高音质且探活成功的音源后，在原进度无缝切换过去。
     取消收藏时同步删掉本地这份。 */
  const cacheUrls = new Map();
  const cachingKeys = new Set();
  const cacheDB = {
    db: null,
    open() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((resolve, reject) => {
        const req = indexedDB.open("musicdl-cache", 1);
        req.onupgradeneeded = () => { req.result.createObjectStore("songs"); };
        req.onsuccess = () => { this.db = req.result; resolve(this.db); };
        req.onerror = () => reject(req.error);
      });
    },
    async get(k) {
      try {
        const db = await this.open();
        return await new Promise((resolve) => {
          const rq = db.transaction("songs").objectStore("songs").get(k);
          rq.onsuccess = () => resolve(rq.result || null);
          rq.onerror = () => resolve(null);
        });
      } catch (_) { return null; }
    },
    async put(k, blob) {
      try {
        const db = await this.open();
        await new Promise((resolve) => {
          const tx = db.transaction("songs", "readwrite");
          tx.objectStore("songs").put(blob, k);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      } catch (_) {}
    },
    async del(k) {
      try {
        const db = await this.open();
        await new Promise((resolve) => {
          const tx = db.transaction("songs", "readwrite");
          tx.objectStore("songs").delete(k);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      } catch (_) {}
    },
  };
  function cacheKey(t) {
    if (!t) return "";
    return `${normText(t.song_name)}|${normText(t.singers)}|${t.source_id || t.source || ""}`;
  }
  async function preloadCache() {
    for (const fav of library.favorites) {
      const k = cacheKey(fav);
      if (!k || cacheUrls.has(k)) continue;
      const blob = await cacheDB.get(k);
      if (blob) cacheUrls.set(k, URL.createObjectURL(blob));
    }
  }
  function downloadBlob(token) {
    if (!token) return Promise.resolve(null);
    return fetch("/api/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!d.download_id) throw new Error("no download id");
        return new Promise((resolve, reject) => {
          const es = new EventSource(`/api/download/${d.download_id}/progress`);
          const timer = setTimeout(() => { try { es.close(); } catch (_) {} reject(new Error("timeout")); }, 120000);
          es.addEventListener("progress", (ev) => {
            let p;
            try { p = JSON.parse(ev.data); } catch (_) { return; }
            if (p.status === "error") {
              clearTimeout(timer);
              try { es.close(); } catch (_) {}
              reject(new Error(p.message || "download error"));
            } else if (p.status === "done") {
              clearTimeout(timer);
              try { es.close(); } catch (_) {}
              fetch(`/api/file/${d.download_id}`).then((r) => r.blob()).then(resolve).catch(reject);
            }
          });
        });
      });
  }
  async function cacheFavoriteTrack(t) {
    const k = cacheKey(t);
    if (!k || cachingKeys.has(k) || cacheUrls.has(k)) return;
    cachingKeys.add(k);
    try {
      const existing = await cacheDB.get(k);
      if (existing) {
        cacheUrls.set(k, URL.createObjectURL(existing));
        return;
      }
      let blob = await downloadBlob(t.token).catch(() => null);
      if (!blob) {
        const cands = await collectCandidates(t).catch(() => []);
        if (cands.length) blob = await downloadBlob(cands[0].token).catch(() => null);
      }
      if (blob) {
        await cacheDB.put(k, blob);
        cacheUrls.set(k, URL.createObjectURL(blob));
        toast(`《${t.song_name || "歌曲"}》已缓存到本地，收藏里可直接播`);
      }
    } finally {
      cachingKeys.delete(k);
    }
  }
  function dropCachedTrack(t) {
    const k = cacheKey(t);
    if (!k) return;
    if (cacheUrls.has(k)) {
      URL.revokeObjectURL(cacheUrls.get(k));
      cacheUrls.delete(k);
    }
    cacheDB.del(k);
  }
  function maybeUpgradeQuality(t) {
    if (t._upgraded) return;
    t._upgraded = true;
    collectCandidates(t)
      .then(async (cands) => {
        if (!cands.length) return;
        if (state.room || !state.nowLocal || state.queue[state.queueIndex] !== t) return;
        const best = sortByQuality(cands.slice())[0];
        if (!best || !best.token || best.token === t.token) return;
        try {
          const probe = await fetch(`/api/stream/${best.token}`, { headers: { Range: "bytes=0-1" } });
          if (!probe.ok && probe.status !== 206) return;
          if (probe.body) probe.body.cancel().catch(() => {});
        } catch (_) { return; }
        if (state.room || !state.nowLocal || state.queue[state.queueIndex] !== t) return;
        const pos = els.audio.currentTime || 0;
        const wasPlaying = !els.audio.paused;
        const oldIdentity = cloneTrack(t);
        const mood = t._mood;
        Object.assign(t, cloneTrack(best));
        t._mood = mood;
        t._upgraded = true;
        patchStoredTrack(oldIdentity, t);
        const oldK = cacheKey(oldIdentity);
        const newK = cacheKey(t);
        if (oldK !== newK) {
          const blob = await cacheDB.get(oldK);
          if (blob) {
            await cacheDB.put(newK, blob);
            await cacheDB.del(oldK);
            const u = cacheUrls.get(oldK);
            if (u) { cacheUrls.delete(oldK); cacheUrls.set(newK, u); }
          }
        }
        state.nowLocal = false;
        state.skipLocalOnce = true;
        playCurrent();
        const seekBack = () => {
          try { els.audio.currentTime = pos; } catch (_) {}
          if (wasPlaying) els.audio.play().catch(() => {});
        };
        if (els.audio.readyState >= 1) seekBack();
        else els.audio.addEventListener("loadedmetadata", seekBack, { once: true });
        toast(`已切换到更高音质：${t.source_label || t.source || "其他音源"}`);
      })
      .catch(() => {});
  }

  /* ---------- 添加到主屏幕引导 ---------- */
  let deferredInstallPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    setupInstallCard();
  });
  window.addEventListener("appinstalled", () => {
    const card = $("#install-card");
    if (card) card.hidden = true;
    try { localStorage.setItem("musicdl_install_dismissed", "1"); } catch (_) {}
  });
  function setupInstallCard() {
    const card = $("#install-card");
    if (!card) return;
    const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    if (standalone) { card.hidden = true; return; }
    let dismissed = false;
    try { dismissed = !!localStorage.getItem("musicdl_install_dismissed"); } catch (_) {}
    if (dismissed) { card.hidden = true; return; }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent || "");
    const iosText = $("#install-text-ios");
    const installBtn = $("#btn-install-app");
    if (deferredInstallPrompt) {
      if (iosText) iosText.hidden = true;
      if (installBtn) installBtn.hidden = false;
      card.hidden = false;
    } else if (ios) {
      if (iosText) iosText.hidden = false;
      if (installBtn) installBtn.hidden = true;
      card.hidden = false;
    } else {
      card.hidden = true;
    }
  }

  function updateFavButton() {
    const t = state.queue[state.queueIndex];
    const on = t && isFav(t);
    const off = els.btnFavNow.querySelector(".heart-off");
    const onEl = els.btnFavNow.querySelector(".heart-on");
    if (off) off.hidden = !!on;
    if (onEl) onEl.hidden = !on;
  }

  function nextIndex(dir) {
    const n = state.queue.length;
    if (!n) return -1;
    if (state.mode === "repeat-one" && dir === 1 && !arguments[1]) {
      // used on ended; for manual next we skip
    }
    if (state.mode === "shuffle") {
      const pos = state.shuffleOrder.indexOf(state.queueIndex);
      let nextPos = pos + dir;
      if (state.mode === "shuffle") {
        if (nextPos >= n) nextPos = 0;
        if (nextPos < 0) nextPos = n - 1;
        return state.shuffleOrder[nextPos];
      }
    }
    let i = state.queueIndex + dir;
    if (state.mode === "repeat-all" || state.mode === "shuffle") {
      if (i >= n) i = 0;
      if (i < 0) i = n - 1;
      return i;
    }
    // sequential
    if (i >= n || i < 0) return -1;
    return i;
  }

  function playNext(manual = false) {
    if (!state.queue.length) return;
    if (state.room) { const i = manual ? nextIndex(1) : nextIndex(1); if (i >= 0) roomSelectTrack(state.queue[i], true); else toast("当前队列没有下一首"); return; }
    if (!manual && state.mode === "repeat-one") {
      els.audio.currentTime = 0;
      els.audio.play().catch(() => {});
      return;
    }
    const i = (() => {
      const n = state.queue.length;
      if (state.mode === "shuffle") {
        if (!state.shuffleOrder.length) rebuildShuffle();
        const pos = state.shuffleOrder.indexOf(state.queueIndex);
        let nextPos = pos + 1;
        if (nextPos >= n) {
          if (manual || state.mode === "shuffle") {
            rebuildShuffle();
            nextPos = state.shuffleOrder[0] === state.queueIndex && n > 1 ? 1 : 0;
            // after rebuild, pick first that isn't current if possible
            for (let k = 0; k < n; k++) {
              if (state.shuffleOrder[k] !== state.queueIndex) return state.shuffleOrder[k];
            }
            return state.shuffleOrder[0];
          }
          return -1;
        }
        return state.shuffleOrder[nextPos];
      }
      let i = state.queueIndex + 1;
      if (i >= n) {
        if (state.mode === "repeat-all" || manual) return 0;
        return -1;
      }
      return i;
    })();
    if (i < 0) {
      setPlayingUI(false);
      return;
    }
    state.queueIndex = i;
    playCurrent();
  }

  function playPrev() {
    if (!state.queue.length) return;
    if (state.room) { const i = nextIndex(-1); if (i >= 0) { state.queueIndex = i; roomSelectTrack(state.queue[i], true); } return; }
    if (els.audio.currentTime > 3) {
      els.audio.currentTime = 0;
      return;
    }
    const n = state.queue.length;
    let i;
    if (state.mode === "shuffle") {
      if (!state.shuffleOrder.length) rebuildShuffle();
      const pos = state.shuffleOrder.indexOf(state.queueIndex);
      const prevPos = pos <= 0 ? n - 1 : pos - 1;
      i = state.shuffleOrder[prevPos];
    } else {
      i = state.queueIndex - 1;
      if (i < 0) i = state.mode === "repeat-all" ? n - 1 : 0;
    }
    state.queueIndex = i;
    playCurrent();
  }

  function togglePlay() {
    const a = els.audio;
    if (state.room) {
      if (!a.paused) { a.pause(); roomRequest("/pause", "POST", { position: a.currentTime }).then((d) => { state.room.phase = d.phase; state.room.playingRevision = null; setRoomStatus("已暂停；另一位也需准备恢复"); }).catch((e) => setRoomStatus(e.message)); }
      else if (state.room.phase === "paused") { roomRequest("/resume-ready", "POST", { revision: state.room.revision }).then((d) => { state.room.phase = d.phase; setRoomStatus("已发起共同恢复，马上继续播放"); }).catch((e) => setRoomStatus(e.message)); }
      else if (state.room.phase === "playing") { a.play().catch(() => {}); }
      return;
    }
    if (!a.src) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  }

  function paintProgress(ratio, curOverride) {
    const pct = (ratio * 100).toFixed(3) + "%";
    els.progressFill.style.width = pct;
    els.progressFillBig.style.width = pct;
    if (els.knobMini) els.knobMini.style.left = pct;
    if (els.knobBig) els.knobBig.style.left = pct;
    const a = els.audio;
    const dur = a.duration || 0;
    els.timeCurBig.textContent = fmtTime(curOverride != null ? curOverride : (a.currentTime || 0));
    els.timeDurBig.textContent = fmtTime(dur);
  }

  function updateProgress() {
    if (state.seeking) return;
    const a = els.audio;
    const dur = a.duration || 0;
    paintProgress(dur ? (a.currentTime || 0) / dur : 0);
  }

  function bindSeek(trackEl) {
    let dragRatio = null;
    const ratioFromEvent = (ev) => {
      const rect = trackEl.getBoundingClientRect();
      const x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
      return Math.min(1, Math.max(0, x / rect.width));
    };
    trackEl.addEventListener("pointerdown", (ev) => {
      if (!els.audio.duration) return;
      state.seeking = true;
      dragRatio = ratioFromEvent(ev);
      paintProgress(dragRatio, dragRatio * els.audio.duration);
      trackEl.classList.add("seeking");
      if (trackEl.setPointerCapture && ev.pointerId != null) {
        try { trackEl.setPointerCapture(ev.pointerId); } catch (_) {}
      }
      ev.preventDefault();
    });
    trackEl.addEventListener("pointermove", (ev) => {
      if (!state.seeking || dragRatio === null) return;
      dragRatio = ratioFromEvent(ev);
      paintProgress(dragRatio, dragRatio * els.audio.duration);
    });
    const end = () => {
      if (!state.seeking || dragRatio === null) return;
      state.seeking = false;
      trackEl.classList.remove("seeking");
      if (els.audio.duration) els.audio.currentTime = dragRatio * els.audio.duration;
      dragRatio = null;
      updateProgress();
    };
    trackEl.addEventListener("pointerup", end);
    trackEl.addEventListener("pointercancel", end);
  }

  /* ---------- download ---------- */
  function downloadToken(token) {
    if (!token) {
      toast("无法下载：请重新搜索此曲");
      return Promise.resolve();
    }
    return fetch("/api/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        watchDownload(d.download_id);
        els.playerSheet.hidden = false;
      })
      .catch((e) => {
        toast("下载失败：" + e.message);
      });
  }

  function watchDownload(downloadId) {
    els.dlStatus.innerHTML = `下载中…<div class="bar"><i></i></div>`;
    const bar = els.dlStatus.querySelector("i");
    const es = new EventSource(`/api/download/${downloadId}/progress`);
    es.addEventListener("progress", (ev) => {
      const d = JSON.parse(ev.data);
      if (d.status === "error") {
        els.dlStatus.textContent = "下载失败：" + (d.message || "");
        es.close();
        return;
      }
      const pct = d.total ? Math.min(100, Math.round((d.downloaded / d.total) * 100)) : 0;
      if (bar) bar.style.width = (d.total ? pct : 50) + "%";
      els.dlStatus.childNodes[0].textContent =
        `${d.status === "done" ? "已完成" : "下载中"}：${d.name || ""} ${d.total ? pct + "%" : ""}`;
      if (d.status === "done") {
        if (bar) bar.style.width = "100%";
        const a = document.createElement("a");
        a.href = `/api/file/${downloadId}`;
        a.textContent = " 打开文件";
        a.style.marginLeft = "8px";
        els.dlStatus.appendChild(a);
        toast("下载完成");
        es.close();
      }
    });
    es.onerror = () => es.close();
  }

  async function loadFiles() {
    const res = await fetch("/api/downloads");
    const data = await res.json();
    els.filesDir.textContent = "目录：" + data.dir;
    els.filesList.innerHTML = "";
    if (!data.files.length) {
      els.filesList.innerHTML = "<li class='muted'>还没有下载文件</li>";
      return;
    }
    for (const f of data.files) {
      const li = document.createElement("li");
      const when = new Date(f.mtime * 1000).toLocaleString("zh-CN", { hour12: false });
      li.innerHTML = `<div><div>${escapeHtml(f.rel)}</div><div class="muted small">${fmtBytes(f.size)} · ${when}</div></div>
        <a href="/api/downloads/file?rel=${encodeURIComponent(f.rel)}" download>下载</a>`;
      els.filesList.appendChild(li);
    }
  }

  /* ---------- events ---------- */
  els.audio.addEventListener("play", () => {
    setPlayingUI(true);
    updatePositionState();
  });
  els.audio.addEventListener("pause", () => {
    setPlayingUI(false);
    updatePositionState();
  });
  els.audio.addEventListener("timeupdate", () => {
    updateProgress();
    syncLyrics();
    if (!state._posTick) {
      state._posTick = true;
      requestAnimationFrame(() => {
        state._posTick = false;
        updatePositionState();
      });
    }
  });
  els.audio.addEventListener("loadedmetadata", () => {
    updateProgress();
    updatePositionState();
  });
  els.audio.addEventListener("ended", () => {
    const current = state.queue[state.queueIndex];
    if (current && current._mood) { state.taste[current._mood] = (state.taste[current._mood] || 0) + 3; saveTaste(); }
    if (state.room) roomEnded(); else playNext(false);
  });
  els.audio.addEventListener("error", () => {
    handlePlayFailure();
  });

  $("#btn-room").addEventListener("click", () => showPage("room"));
  $("#btn-daily").addEventListener("click", buildDailyMix);
  $$(".mood-card").forEach((card) => card.addEventListener("click", () => openMoodPage(card.dataset.mood)));
  $("#btn-back-mood").addEventListener("click", () => showPage("search"));
  $("#btn-back-results").addEventListener("click", () => showPage("search"));
  $("#btn-clear-recent").addEventListener("click", () => { try { localStorage.removeItem(LS_RECENT); } catch (_) {} renderRecentSearches(); });
  $("#btn-play-all-mood").addEventListener("click", () => {
    if (!state.moodTracks.length) return toast("歌单还是空的");
    playFromList(sortByQuality(state.moodTracks), 0);
  });
  $("#btn-room-create").addEventListener("click", async () => { try { await createRoom(); } catch (e) { toast(e.message); } });
  $("#btn-room-join").addEventListener("click", async () => { try { await joinRoom($("#room-code-input").value.trim().toUpperCase()); } catch (e) { toast(e.message); } });
  $("#btn-room-leave").addEventListener("click", leaveRoom);

  const savedRoom = (() => { try { return JSON.parse(localStorage.getItem("musicdl_room") || "null"); } catch (_) { return null; } })();
  if (savedRoom && savedRoom.code && savedRoom.token) {
    state.room = { code: savedRoom.code, token: savedRoom.token, revision: -1, phase: "waiting", role: savedRoom.role || "host" };
    afterJoinRoom();
  }

  bindSeek(els.progressTrack);
  bindSeek(els.progressTrackBig);
  preloadCache();
  setupInstallCard();
  $("#sheet-tab-player").addEventListener("click", () => setSheetView("player"));
  $("#sheet-tab-lyrics").addEventListener("click", () => setSheetView("lyrics"));
  $("#btn-install-close").addEventListener("click", () => {
    $("#install-card").hidden = true;
    try { localStorage.setItem("musicdl_install_dismissed", "1"); } catch (_) {}
  });
  $("#btn-install-app").addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch (_) {}
    deferredInstallPrompt = null;
    $("#install-card").hidden = true;
  });
  updateModeUI();

  els.form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = els.q.value.trim();
    if (!q) {
      toast("请输入歌名或歌手");
      els.q.focus();
      return;
    }
    runSearch(q);
  });

  $$(".tab").forEach((tab) => {
    tab.addEventListener("click", () => showPage(tab.dataset.tab));
  });
  $("#mine-nickname").addEventListener("change", (e) => {
    state.profile.nickname = String(e.target.value || "").trim().slice(0, 24);
    saveProfile();
    toast(state.profile.nickname ? "昵称已更新" : "昵称已清空");
  });
  $("#mine-nickname").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); e.target.blur(); }
  });
  $("#mine-favorites").addEventListener("click", () => showPage("fav"));
  $("#mine-create-playlist").addEventListener("click", () => {
    const name = prompt("歌单名称", "我的歌单");
    if (name === null) return;
    const pl = createPlaylist(name.trim() || "我的歌单");
    renderMinePlaylists();
    toast(`已创建「${pl.name}」`);
  });
  $("#mine-avatar-input").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast("请选择图片文件"); e.target.value = ""; return; }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, 64 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        state.profile.avatar = canvas.toDataURL("image/jpeg", 0.38);
        try { saveProfile(); toast("头像已更新"); }
        catch (_) { toast("头像保存失败，请换张图片试试"); }
        e.target.value = "";
      };
      image.onerror = () => { toast("头像图片无法读取"); e.target.value = ""; };
      image.src = String(reader.result || "");
    };
    reader.onerror = () => { toast("头像读取失败"); e.target.value = ""; };
    reader.readAsDataURL(file);
  });


  $("#btn-play-all-search").addEventListener("click", () => {
    const list = sortByQuality([...state.searchTracks.values()]);
    if (!list.length) return toast("没有可播放的歌曲");
    playFromList(list, 0);
  });
  $("#btn-play-all-fav").addEventListener("click", () => {
    if (!library.favorites.length) return toast("收藏是空的");
    playFromList(library.favorites, 0);
  });
  $("#btn-play-all-pl").addEventListener("click", () => {
    const pl = getActivePlaylist();
    if (!pl || !(pl.tracks || []).length) return toast("歌单是空的");
    playFromList(pl.tracks, 0);
  });

  $("#btn-new-playlist").addEventListener("click", () => {
    const name = prompt("歌单名称", "我的歌单");
    if (name === null) return;
    const pl = createPlaylist(name.trim() || "我的歌单");
    toast(`已创建「${pl.name}」`);
    renderPlaylistsPage();
  });
  $("#btn-back-playlists").addEventListener("click", () => showPage("mine"));
  $("#btn-back-mine-fav").addEventListener("click", () => showPage("mine"));
  $("#btn-rename-pl").addEventListener("click", () => {
    const pl = getActivePlaylist();
    if (!pl) return;
    const name = prompt("重命名歌单", pl.name);
    if (name === null) return;
    pl.name = name.trim() || pl.name;
    saveLibrary();
    els.plDetailTitle.textContent = pl.name;
    els.pageTitle.textContent = pl.name;
    toast("已重命名");
  });
  $("#btn-delete-pl").addEventListener("click", () => {
    const pl = getActivePlaylist();
    if (!pl) return;
    if (!confirm(`删除歌单「${pl.name}」？`)) return;
    library.playlists = library.playlists.filter((p) => p.id !== pl.id);
    saveLibrary();
    state.activePlaylistId = null;
    showPage("mine");
    toast("已删除");
  });

  $("#btn-add-pl-create").addEventListener("click", () => {
    const name = prompt("新歌单名称", "我的歌单");
    if (name === null) return;
    const pl = createPlaylist(name.trim() || "我的歌单");
    if (state.addPlTrack) addToPlaylist(pl.id, state.addPlTrack);
    els.addPlDialog.close();
  });

  els.btnPlay.addEventListener("click", (e) => {
    e.stopPropagation();
    togglePlay();
  });
  els.btnPlayBig.addEventListener("click", togglePlay);
  $("#btn-prev-mini").addEventListener("click", (e) => {
    e.stopPropagation();
    playPrev();
  });
  $("#btn-next-mini").addEventListener("click", (e) => {
    e.stopPropagation();
    playNext(true);
  });
  $("#btn-prev").addEventListener("click", playPrev);
  $("#btn-next").addEventListener("click", () => playNext(true));
  els.btnMode.addEventListener("click", cycleMode);
  els.btnFavNow.addEventListener("click", () => {
    const t = state.queue[state.queueIndex];
    if (t) toggleFav(t);
  });
  $("#btn-add-pl-now").addEventListener("click", () => {
    const t = state.queue[state.queueIndex];
    if (t) openAddPlaylist(t);
  });
  $("#btn-dl-sheet").addEventListener("click", () => {
    const t = state.queue[state.queueIndex];
    if (t) downloadToken(t.token);
  });
  $("#btn-expand").addEventListener("click", () => {
    if (state.queueIndex >= 0) els.playerSheet.hidden = false;
  });
  $("#btn-expand-info").addEventListener("click", () => {
    if (state.queueIndex >= 0) els.playerSheet.hidden = false;
  });
  $("#btn-collapse").addEventListener("click", () => {
    els.playerSheet.hidden = true;
  });

  $("#btn-sources").addEventListener("click", () => els.sourcesDialog.showModal());
  $("#btn-files").addEventListener("click", async () => {
    await loadFiles();
    els.filesDialog.showModal();
  });

  // Try merge server library if local empty
  fetch("/api/library")
    .then((r) => r.json())
    .then((d) => {
      if (!library.favorites.length && Array.isArray(d.favorites) && d.favorites.length) {
        library.favorites = d.favorites;
      }
      if (!library.playlists.length && Array.isArray(d.playlists) && d.playlists.length) {
        library.playlists = d.playlists;
      }
      saveLibrary();
    })
    .catch(() => {});

  setupMediaSession();
  renderProfileAvatar();

  loadSources().catch((e) => {
    console.error(e);
    toast("音源加载失败");
  });

  // autofocus search on load for mobile clarity
  setTimeout(() => {
    if (state.page === "search") els.q.focus();
  }, 300);
})();
