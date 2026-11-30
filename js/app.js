(function (global) {
  "use strict";

  const FORMAT_CATALOG = [
    {
      name: "MP3",
      extensions: [".mp3"],
      mimes: ["audio/mpeg", "audio/mp3"],
      tags: "ID3v2 title/artist/album, cover art, USLT lyrics",
    },
    {
      name: "WAV",
      extensions: [".wav", ".wave"],
      mimes: ["audio/wav", "audio/wave", "audio/x-wav"],
      tags: "PCM / ID3 tags + external .lrc/.txt lyrics",
    },
    {
      name: "FLAC",
      extensions: [".flac"],
      mimes: ["audio/flac", "audio/x-flac"],
      tags: "Vorbis comments, embedded cover art, LYRICS tag",
    },
    {
      name: "OGG Vorbis",
      extensions: [".ogg", ".oga"],
      mimes: ['audio/ogg; codecs="vorbis"', "audio/ogg"],
      tags: "Filename tags + external .lrc/.txt lyrics",
    },
    {
      name: "Opus",
      extensions: [".opus"],
      mimes: ['audio/ogg; codecs="opus"', "audio/opus", 'audio/webm; codecs="opus"'],
      tags: "Filename tags + external .lrc/.txt lyrics",
    },
    {
      name: "AAC / M4A",
      extensions: [".m4a", ".aac", ".mp4"],
      mimes: ['audio/mp4; codecs="mp4a.40.2"', "audio/mp4", "audio/aac", "audio/x-m4a"],
      tags: "MP4 atoms (title/artist/album/lyrics/cover)",
    },
    {
      name: "WebM Audio",
      extensions: [".webm"],
      mimes: ['audio/webm; codecs="opus"', 'audio/webm; codecs="vorbis"', "audio/webm"],
      tags: "Filename tags + external .lrc/.txt lyrics",
    },
    {
      name: "AIFF",
      extensions: [".aiff", ".aif"],
      mimes: ["audio/aiff", "audio/x-aiff"],
      tags: "ID3v2 / Filename tags (Safari & macOS native)",
    },
  ];

  const DECK_STYLES = [
    "vinyl-classic",
    "cassette-retro",
    "cassette-chrome",
    "cassette-deck",
    "modern-digital",
    "vu-meters",
    "cover",
  ];

  const AUDIO_EXTENSIONS = new Set(
    FORMAT_CATALOG.flatMap((f) => f.extensions).concat([".caf", ".wma", ".mka", ".mp2", ".3gp", ".amr"])
  );

  const LYRICS_EXTENSIONS = new Set([".lrc", ".txt"]);

  // While the Now Playing card is in the pop-out mini-player (js/layout.js), its elements live in
  // that window's document, so look there too.
  function $(id) {
    return (
      document.getElementById(id) ||
      (global.soundarisPipDocument ? global.soundarisPipDocument.getElementById(id) : null)
    );
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
      return hrs + ":" + String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
    }
    return mins + ":" + String(secs).padStart(2, "0");
  }

  function normalizeBaseName(filename) {
    return (filename || "").replace(/\.[^.]+$/, "").trim().toLowerCase();
  }

  const EXTENSION_MIME_MAP = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".wave": "audio/wav",
    ".flac": "audio/flac",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".opus": "audio/ogg",
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".aac": "audio/aac",
    ".webm": "audio/webm",
    ".aiff": "audio/aiff",
    ".aif": "audio/aiff",
  };

  function ensureAudioBlobMime(blob, filename) {
    if (!blob) return blob;
    const ext = getExtension(filename || blob.name || "");
    const targetMime = EXTENSION_MIME_MAP[ext];
    if (!targetMime) return blob;
    const curType = (blob.type || "").toLowerCase();
    if (!curType || curType === "application/octet-stream" || (ext === ".flac" && curType !== "audio/flac")) {
      return blob.slice(0, blob.size, targetMime);
    }
    return blob;
  }

  function getExtension(filename) {
    const m = (filename || "").toLowerCase().match(/(\.[^.]+)$/);
    return m ? m[1] : "";
  }

  function probeFormatSupport(audioEl) {
    return FORMAT_CATALOG.map((fmt) => {
      let best = "";
      for (const mime of fmt.mimes) {
        const res = audioEl.canPlayType(mime);
        if (res === "probably") {
          best = "probably";
          break;
        }
        if (res === "maybe" && best !== "probably") {
          best = "maybe";
        }
      }
      return Object.assign({}, fmt, { support: best || "no" });
    });
  }

  function createApp() {
    const audio = $("audioPlayer");
    const dsp = global.SoundArisDsp.createAudioDsp(audio);
    const visualizer = global.SoundArisVisualizer.createVisualizer($("visualizerCanvas"), audio, dsp);
    const formatSupport = probeFormatSupport(audio);

    const state = {
      tracks: [],
      trackMap: new Map(),
      playlists: [
        { id: "all", name: "All Tracks", system: true, trackIds: [] },
        { id: "favorites", name: "Favorites", system: true, trackIds: [] },
        { id: "history", name: "History", system: true, trackIds: [] },
      ],
      playHistory: [], // Array<{ trackId: string, playedAt: number }>
      lastHistoryLoggedKey: "",
      storyLoadingTrackId: null,
      activePlaylistId: "all",
      currentTrackId: null,
      isPlaying: false,
      shuffle: false,
      repeat: "off", // "off" | "all" | "one"
      volume: 0.85,
      muted: false,
      speed: 1,
      searchQuery: "",
      lyricsSearchQuery: "",
      lyricsMatchIndices: [],
      lyricsMatchPointer: -1,
      theme: "light",
      deckStyle: "vinyl-classic",
      mobileView: "player",
      lyricsVisible: true,
      lyricsMode: "synced", // "synced" | "plain"
      lyricsFontSize: "md", // "sm" | "md" | "lg"
      lyricsAutoScroll: true,
      lyricsShowTimestamps: false,
      activeLyricIndex: -1,
      playlistModalMode: null, // "create" | "rename"
      playlistModalTargetId: null,
      addToPlaylistTrackId: null,
      confirmAction: null,
      isSeeking: false,
      dragTrackId: null,
    };

    function showToast(message, isError, actionLabel, onAction) {
      const container = $("toastContainer");
      const toast = document.createElement("div");
      toast.className = "toast" + (isError ? " error" : "");
      const msgSpan = document.createElement("span");
      msgSpan.textContent = message;
      toast.appendChild(msgSpan);

      if (actionLabel && typeof onAction === "function") {
        const actionBtn = document.createElement("button");
        actionBtn.type = "button";
        actionBtn.className = "toast-action";
        actionBtn.textContent = actionLabel;
        actionBtn.addEventListener("click", () => {
          onAction();
          toast.remove();
        });
        toast.appendChild(actionBtn);
      }

      container.appendChild(toast);
      setTimeout(() => {
        if (toast.parentNode) toast.remove();
      }, actionLabel ? 6500 : 3200);
    }

    function openConfirmModal(opts) {
      $("confirmModalTitle").textContent = opts.title || "Confirm Action";
      $("confirmModalMessage").textContent = opts.message || "";
      $("btnConfirmModalAction").textContent = opts.confirmLabel || "Confirm";
      state.confirmAction = typeof opts.onConfirm === "function" ? opts.onConfirm : null;
      $("confirmModal").classList.remove("hidden");
    }

    function persistState() {
      global.SoundArisStorage.saveAppState({
        playlists: state.playlists.filter((p) => !p.system),
        allOrder: getPlaylist("all").trackIds,
        playHistory: state.playHistory.slice(0, 100),
        activePlaylistId: state.activePlaylistId,
        // A radio station is never restored at startup; remember the last song instead.
        currentTrackId:
          state.currentTrackId && String(state.currentTrackId).startsWith("radio:")
            ? state.lastSongId || null
            : state.currentTrackId,
        shuffle: state.shuffle,
        repeat: state.repeat,
        volume: state.volume,
        muted: state.muted,
        speed: state.speed,
        theme: state.theme,
        themeVersion: 2,
        deckStyle: state.deckStyle,
        lyricsVisible: state.lyricsVisible,
        lyricsMode: state.lyricsMode,
        lyricsFontSize: state.lyricsFontSize,
        lyricsAutoScroll: state.lyricsAutoScroll,
        lyricsShowTimestamps: state.lyricsShowTimestamps,
        dspSettings: dsp.getSettings(),
      });
    }

    function getPlaylist(id) {
      return state.playlists.find((p) => p.id === id) || state.playlists[0];
    }

    function getCurrentTrack() {
      return state.currentTrackId ? state.trackMap.get(state.currentTrackId) || null : null;
    }

    function getVisibleTracks() {
      return getListTracks(state.activePlaylistId, state.searchQuery);
    }

    // Songs of one list (a playlist, Favorites or History), narrowed by a search text
    function getListTracks(playlistId, searchQuery) {
      const playlist = getPlaylist(playlistId);
      let list;
      if (playlist.id === "favorites") {
        list = state.tracks.filter((t) => t.favorite);
      } else if (playlist.id === "history") {
        list = state.playHistory
          .map((entry) => {
            const tr = state.trackMap.get(entry.trackId);
            return tr ? Object.assign({}, tr, { _playedAt: entry.playedAt }) : null;
          })
          .filter(Boolean);
      } else {
        list = playlist.trackIds.map((id) => state.trackMap.get(id)).filter(Boolean);
      }

      const q = String(searchQuery || "").trim().toLowerCase();
      if (!q) return list;
      return list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          (t.album || "").toLowerCase().includes(q) ||
          t.format.toLowerCase().includes(q)
      );
    }

    function formatRelativePlayedAt(ts) {
      if (!ts) return "";
      const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
      if (diffSec < 60) return "Just now";
      const diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return diffMin + "m ago";
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return diffHr + "h ago";
      const d = new Date(ts);
      return d.toLocaleDateString();
    }

    function syncAllPlaylistOrder() {
      const allPl = getPlaylist("all");
      const existing = new Set(allPl.trackIds.filter((id) => state.trackMap.has(id)));
      for (const track of state.tracks) {
        existing.add(track.id);
      }
      allPl.trackIds = Array.from(existing);
    }

    function renderFormatSupport() {
      const tbody = $("formatsTableBody");
      tbody.innerHTML = "";
      for (const fmt of formatSupport) {
        const tr = document.createElement("tr");
        const statusText =
          fmt.support === "probably"
            ? "Supported"
            : fmt.support === "maybe"
              ? "Likely Supported"
              : "Not Supported";
        const statusClass =
          fmt.support === "probably" ? "status-ok" : fmt.support === "maybe" ? "status-maybe" : "status-no";
        tr.innerHTML =
          "<td><strong>" +
          escapeHtml(fmt.name) +
          "</strong></td>" +
          "<td><code>" +
          escapeHtml(fmt.extensions.join(", ")) +
          "</code></td>" +
          '<td class="' +
          statusClass +
          '">' +
          statusText +
          "</td>" +
          "<td>" +
          escapeHtml(fmt.tags) +
          "</td>";
        tbody.appendChild(tr);
      }
    }

    function escapeHtml(str) {
      return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function renderPlaylists() {
      syncAllPlaylistOrder();
      const container = $("playlistList");
      container.innerHTML = "";

      for (const pl of state.playlists) {
        let count;
        if (pl.id === "favorites") {
          count = state.tracks.filter((t) => t.favorite).length;
        } else if (pl.id === "history") {
          count = state.playHistory.filter((e) => state.trackMap.has(e.trackId)).length;
        } else {
          count = pl.trackIds.filter((id) => state.trackMap.has(id)).length;
        }

        const icon =
          pl.id === "favorites"
            ? "♥ "
            : pl.id === "history"
              ? "↺ "
              : pl.id === "all"
                ? "♫ "
                : "☰ ";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "playlist-item" + (pl.id === state.activePlaylistId ? " active" : "");
        btn.innerHTML =
          '<span class="playlist-item-name">' +
          icon +
          escapeHtml(pl.name) +
          "</span>" +
          '<span class="playlist-item-count">' +
          count +
          "</span>";
        btn.addEventListener("click", () => {
          state.activePlaylistId = pl.id;
          persistState();
          renderPlaylists();
          renderTrackList();
        });

        // Drop target for songs dragged from the track list
        const acceptsSongs = !pl.system || pl.id === "favorites";
        if (acceptsSongs) {
          btn.dataset.dropTarget = "1";
          btn.addEventListener("dragover", (e) => {
            if (!state.dragTrackId) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
            btn.classList.add("drop-target");
          });
          btn.addEventListener("dragleave", () => btn.classList.remove("drop-target"));
          btn.addEventListener("drop", (e) => {
            if (!state.dragTrackId) return;
            e.preventDefault();
            e.stopPropagation();
            btn.classList.remove("drop-target");
            dropSongOnPlaylist(state.dragTrackId, pl);
          });
        }
        container.appendChild(btn);
      }
    }

    function renderTrackList() {
      const pl = getPlaylist(state.activePlaylistId);
      $("activePlaylistTitle").textContent = pl.name;
      $("btnRenamePlaylist").classList.toggle("hidden", Boolean(pl.system));
      $("btnDeletePlaylist").classList.toggle("hidden", Boolean(pl.system));
      // Sample songs go into the library, so offer them only on All Tracks
      const clearBtn = $("btnClearPlaylist");
      if (pl.id === "all") {
        clearBtn.textContent = "Clear Library";
        clearBtn.title = "Remove every song from the player (files on your PC are not deleted)";
      } else if (pl.id === "favorites") {
        clearBtn.textContent = "Clear Favorites";
        clearBtn.title = "Un-favourite all songs";
      } else if (pl.id === "history") {
        clearBtn.textContent = "Clear History";
        clearBtn.title = "Forget the recently played list";
      } else {
        clearBtn.textContent = "Remove All Songs";
        clearBtn.title = "Take every song out of this playlist. The playlist and your songs in All Tracks stay";
      }

      const visible = getVisibleTracks();
      const totalSecs = visible.reduce((sum, t) => sum + (t.duration || 0), 0);
      const totalLabel = formatTotalDuration(totalSecs);
      $("activePlaylistCount").textContent =
        visible.length + (visible.length === 1 ? " song" : " songs") + (totalLabel ? " · " + totalLabel : "");

      // Save as Playlist: for built-in views and search results (custom playlists are already playlists)
      $("btnSaveAsPlaylist").classList.toggle("hidden", !(pl.system || state.searchQuery.trim()));
      $("btnSavePlaylistFile").disabled = visible.length === 0;

      // Songs can be dragged onto a sidebar playlist from any view; reordering only where order matters
      const canReorder = !state.searchQuery && pl.id !== "favorites" && pl.id !== "history";

      const listEl = $("trackList");
      const emptyEl = $("emptyTrackState");
      listEl.innerHTML = "";
      listEl.classList.toggle("can-reorder", canReorder);

      if (visible.length === 0) {
        emptyEl.classList.remove("hidden");
        return;
      }
      emptyEl.classList.add("hidden");

      visible.forEach((track, idx) => {
        const row = document.createElement("div");
        row.className = "track-row" + (track.id === state.currentTrackId ? " active" : "");
        row.setAttribute("role", "listitem");
        row.draggable = true;
        row.title = canReorder ? "Drag to reorder, or drop on a playlist in the sidebar" : "Drag onto a playlist in the sidebar to add it";
        row.dataset.trackId = track.id;

        const parsedLyrics = global.SoundArisLrc.parseLyrics(track.lyricsRaw || "");
        const lyricTag = parsedLyrics.lines.length > 0
          ? '<span class="mini-tag has-lyrics">' + (parsedLyrics.synced ? "LRC" : "TXT") + "</span>"
          : "";
        const historyTag =
          pl.id === "history" && track._playedAt
            ? '<span class="mini-tag">' + escapeHtml(formatRelativePlayedAt(track._playedAt)) + "</span>"
            : "";

        row.innerHTML =
          '<span class="track-index">' +
          (track.id === state.currentTrackId && state.isPlaying ? "▶" : idx + 1) +
          "</span>" +
          '<div class="track-main">' +
          '<div class="track-row-title">' +
          escapeHtml(track.title) +
          "</div>" +
          '<div class="track-row-sub">' +
          '<span class="track-row-artist">' + escapeHtml(track.artist) + "</span>" +
          (track.album ? '<span class="track-row-album"> · ' + escapeHtml(track.album) + "</span>" : "") +
          "</div>" +
          "</div>" +
          '<div class="track-tags">' +
          historyTag +
          '<span class="mini-tag">' +
          escapeHtml(track.format) +
          "</span>" +
          lyricTag +
          '<span class="track-duration">' +
          (track.duration ? formatTime(track.duration) : "--:--") +
          "</span>" +
          "</div>" +
          '<div class="track-row-actions"></div>';

        const actionsEl = row.querySelector(".track-row-actions");

        const favBtn = createRowActionButton(
          track.favorite ? "Remove from Favorites" : "Add to Favorites",
          track.favorite ? "track-action-btn fav" : "track-action-btn",
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
          () => toggleFavorite(track.id)
        );

        const addBtn = createRowActionButton(
          "Add to Playlist",
          "track-action-btn",
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
          () => openAddToPlaylistModal(track.id)
        );

        const rmBtn = createRowActionButton(
          pl.system && pl.id === "all" ? "Delete Track" : "Remove from Playlist",
          "track-action-btn track-remove-btn",
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>',
          () => removeTrackFromActiveView(track.id)
        );

        actionsEl.appendChild(favBtn);
        actionsEl.appendChild(addBtn);
        actionsEl.appendChild(rmBtn);

        row.addEventListener("click", (e) => {
          if (e.target.closest(".track-row-actions")) return;
          startQueueFromView();
          playTrackById(track.id, true);
        });

        // Drag: reorder inside the list (line shows where it lands) or drop on a sidebar playlist
        const clearDropMarks = () =>
          document.querySelectorAll(".drop-before, .drop-after, .drop-target").forEach((el) =>
            el.classList.remove("drop-before", "drop-after", "drop-target")
          );
        row.addEventListener("dragstart", (e) => {
          state.dragTrackId = track.id;
          row.classList.add("dragging");
          document.body.classList.add("is-dragging-song");
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = "copyMove";
            // Firefox only starts a drag when some data is set
            e.dataTransfer.setData("text/plain", track.title + " - " + track.artist);
          }
        });
        row.addEventListener("dragend", () => {
          state.dragTrackId = null;
          row.classList.remove("dragging");
          document.body.classList.remove("is-dragging-song");
          clearDropMarks();
        });
        row.addEventListener("dragover", (e) => {
          if (!canReorder || !state.dragTrackId || state.dragTrackId === track.id) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          const rect = row.getBoundingClientRect();
          const after = e.clientY > rect.top + rect.height / 2;
          row.classList.toggle("drop-after", after);
          row.classList.toggle("drop-before", !after);
        });
        row.addEventListener("dragleave", () => {
          row.classList.remove("drop-before", "drop-after");
        });
        row.addEventListener("drop", (e) => {
          if (!canReorder || !state.dragTrackId || state.dragTrackId === track.id) return;
          e.preventDefault();
          e.stopPropagation();
          const after = row.classList.contains("drop-after");
          clearDropMarks();
          reorderInActivePlaylist(state.dragTrackId, track.id, after);
        });

        listEl.appendChild(row);
      });
    }

    function createRowActionButton(title, className, svgMarkup, handler) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = className;
      btn.title = title;
      btn.innerHTML = svgMarkup;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        handler();
      });
      return btn;
    }

    // Move sourceId to just before (or after) targetId in the active playlist
    function reorderInActivePlaylist(sourceId, targetId, placeAfter) {
      const pl = getPlaylist(state.activePlaylistId);
      if (pl.id === "favorites" || pl.id === "history") return;
      const fromIdx = pl.trackIds.indexOf(sourceId);
      if (fromIdx < 0 || pl.trackIds.indexOf(targetId) < 0) return;
      pl.trackIds.splice(fromIdx, 1);
      const toIdx = pl.trackIds.indexOf(targetId) + (placeAfter ? 1 : 0);
      pl.trackIds.splice(toIdx, 0, sourceId);
      persistState();
      renderTrackList();
    }

    // Song dropped on a sidebar playlist: add it (custom) or favourite it (Favorites)
    function dropSongOnPlaylist(trackId, pl) {
      const track = state.trackMap.get(trackId);
      if (!track || !pl) return;
      if (pl.id === "favorites") {
        if (!track.favorite) toggleFavorite(trackId);
        showToast('"' + track.title + '" added to Favorites');
        return;
      }
      if (pl.system) return;
      if (pl.trackIds.includes(trackId)) {
        showToast('"' + track.title + '" is already in ' + pl.name);
        return;
      }
      pl.trackIds.push(trackId);
      persistState();
      renderPlaylists();
      if (state.activePlaylistId === pl.id) renderTrackList();
      showToast('Added "' + track.title + '" to ' + pl.name);
    }

    function applyDeckStyle(styleName) {
      if (!DECK_STYLES.includes(styleName)) styleName = "vinyl-classic";
      state.deckStyle = styleName;
      const stage = $("deckStage");
      DECK_STYLES.forEach((s) => stage.classList.remove("style-" + s));
      stage.classList.add("style-" + styleName);
      $("deckStyleSelect").value = styleName;
    }

    function updateCassetteTapePhysics(currentTime, duration) {
      const stage = $("deckStage");
      if (!stage) return;
      const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
      const leftScale = (0.94 - progress * 0.56).toFixed(3);
      const rightScale = (0.38 + progress * 0.56).toFixed(3);
      stage.style.setProperty("--tape-left", leftScale);
      stage.style.setProperty("--tape-right", rightScale);
    }

    // Phone layout (tabs at the bottom): narrow screens, and phones held sideways.
    // Keep in step with the same media query in styles.css.
    const PHONE_QUERY = "(max-width: 760px), (max-width: 1000px) and (max-height: 500px) and (pointer: coarse)";
    function isPhoneLayout() {
      return typeof global.matchMedia === "function"
        ? global.matchMedia(PHONE_QUERY).matches
        : global.innerWidth <= 760;
    }

    function setMobileView(view) {
      state.mobileView = view;
      document.body.setAttribute("data-mobile-view", view);
      document.querySelectorAll("#mobileNavBar .mobile-nav-btn").forEach((btn) => {
        const selected = btn.dataset.mobileView === view;
        btn.classList.toggle("active", selected);
        btn.setAttribute("aria-pressed", String(selected));
      });
    }

    function updateMediaSession(track) {
      if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
      try {
        if (!track) {
          navigator.mediaSession.metadata = null;
          return;
        }
        const artwork = [];
        if (track.coverUrl && !track.coverUrl.startsWith("blob:")) {
          artwork.push({ src: track.coverUrl, sizes: "320x320", type: "image/svg+xml" });
        } else {
          artwork.push({ src: "icons/icon-512.png", sizes: "512x512", type: "image/png" });
        }
        if (typeof global.MediaMetadata === "function") {
          navigator.mediaSession.metadata = new global.MediaMetadata({
            title: track.title,
            artist: track.artist || "Unknown Artist",
            album: track.album || "SoundAris",
            artwork,
          });
        }
        navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
      } catch (_err) {
        // Ignore browser MediaSession quirks
      }
    }

    function updateMediaSessionPosition() {
      if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
      if (typeof navigator.mediaSession.setPositionState !== "function") return;
      const dur = audio.duration;
      if (!Number.isFinite(dur) || dur <= 0) return;
      try {
        navigator.mediaSession.setPositionState({
          duration: dur,
          playbackRate: audio.playbackRate || 1,
          position: Math.min(dur, Math.max(0, audio.currentTime || 0)),
        });
      } catch (_err) {
        // Ignore invalid state errors during track switches
      }
    }

    function renderNowPlaying() {
      const track = getCurrentTrack();
      const card = $("nowPlayingCard");
      card.classList.toggle("playing", state.isPlaying && Boolean(track));
      const live = isRadioTrack(track);
      card.classList.toggle("is-live", live);
      $("speedSelect").disabled = live;
      // Live radio: the position bar is inert (kept visible, full, in its usual colour).
      $("seekBar").setAttribute("aria-disabled", String(live));
      $("seekBar").tabIndex = live ? -1 : 0;
      $("lyricsToolbar").classList.toggle("is-disabled", live);

      if (!track) {
        $("trackTitle").textContent = "No track selected";
        $("trackArtist").textContent = "Add MP3, WAV, FLAC, OGG, M4A, Opus, WebM, or AIFF files";
        $("trackAlbum").textContent = "";
        $("trackFormatBadge").textContent = "READY";
        $("trackMetaExtra").textContent = "Select or drop a track";
        $("miniTrackTitle").textContent = "No track selected";
        $("miniTrackArtist").textContent = "Tap to open player";
        $("cassetteLabelTitle").textContent = "SOUNDARIS MIX";
        $("cassetteLabelArtist").textContent = "SIDE A · 90 MIN";
        $("tapeCounter").textContent = "00:00";
        updateCassetteTapePhysics(0, 0);
        $("coverArtImg").classList.add("hidden");
        $("coverArtFallback").classList.remove("hidden");
        $("vinylCenterImg").classList.add("hidden");
        $("btnFavoriteCurrent").classList.remove("favorited");
        $("npStoryTeaser").textContent = "Select a track to explore its story & artist snippet.";
        $("currentTime").textContent = "0:00";
        $("totalTime").textContent = "0:00";
        $("seekBar").value = 0;
        updateMediaSession(null);
        renderPlayStateIcons();
        renderLyrics();
        renderStoryPanel();
        return;
      }

      if (live) {
        const st = track.station;
        const np = track.nowPlaying;
        const song = np && (np.title || np.artist) ? (np.artist ? np.artist + " — " : "") + (np.title || "") : "";
        $("trackTitle").textContent = st.name;
        $("trackArtist").textContent = song ? "Now playing: " + song : st.tagline;
        $("trackAlbum").textContent = st.location;
        $("trackFormatBadge").textContent = "LIVE";
        $("trackMetaExtra").textContent =
          st.codec + " · " + st.bitrate + " kbps" + (state.isPlaying && state.radioBuffering ? " · Connecting…" : "");
        $("miniTrackTitle").textContent = st.name;
        $("miniTrackArtist").textContent = song || st.tagline;
        $("cassetteLabelTitle").textContent = st.name;
        $("cassetteLabelArtist").textContent = "LIVE · " + st.codec + " " + st.bitrate + "K";
        $("npStoryTeaser").textContent = st.description;
        $("coverArtImg").src = track.coverUrl;
        $("coverArtImg").classList.remove("hidden");
        $("coverArtFallback").classList.add("hidden");
        $("vinylCenterImg").src = track.coverUrl;
        $("vinylCenterImg").classList.remove("hidden");
        $("btnFavoriteCurrent").classList.toggle("favorited", Boolean(track.favorite));
        if (!state.isPlaying || track._t0 == null) $("currentTime").textContent = formatTime(0);
        $("totalTime").textContent = "LIVE";
        $("seekBar").value = 1000;
        updateMediaSession({
          title: song && np.title ? np.title : st.name,
          artist: song ? (np.artist ? np.artist + " · " : "") + st.name : st.tagline,
          album: st.name,
          coverUrl: track.coverUrl,
        });
        renderPlayStateIcons();
        renderLyrics();
        renderStoryPanel();
        return;
      }

      $("trackTitle").textContent = track.title;
      $("trackArtist").textContent = track.artist || "Unknown Artist";
      $("trackAlbum").textContent = track.album || "";
      $("trackFormatBadge").textContent = track.format || "AUDIO";
      $("miniTrackTitle").textContent = track.title;
      $("miniTrackArtist").textContent = track.artist || "Unknown Artist";
      $("cassetteLabelTitle").textContent = track.title;
      $("cassetteLabelArtist").textContent = (track.artist || "Unknown") + " · " + (track.format || "TAPE");
      updateCassetteTapePhysics(audio.currentTime || 0, track.duration || audio.duration || 0);

      const parsedLyrics = global.SoundArisLrc.parseLyrics(track.lyricsRaw || "");
      $("trackMetaExtra").textContent = parsedLyrics.synced
        ? "Synced LRC Lyrics"
        : parsedLyrics.lines.length > 0
          ? "Plain Lyrics"
          : "No Lyrics Attached";

      const teaser =
        (track.story && (track.story.songSummary || track.story.artistSummary)) ||
        track.customNote ||
        "";
      $("npStoryTeaser").textContent = teaser
        ? teaser
        : "No liner notes yet — click Story & Info to find song & singer history.";

      if (track.coverUrl) {
        $("coverArtImg").src = track.coverUrl;
        $("coverArtImg").classList.remove("hidden");
        $("coverArtFallback").classList.add("hidden");
        $("vinylCenterImg").src = track.coverUrl;
        $("vinylCenterImg").classList.remove("hidden");
      } else {
        $("coverArtImg").classList.add("hidden");
        $("coverArtFallback").classList.remove("hidden");
        $("vinylCenterImg").classList.add("hidden");
      }

      $("btnFavoriteCurrent").classList.toggle("favorited", Boolean(track.favorite));
      updateMediaSession(track);
      renderPlayStateIcons();
      renderLyrics();
      renderStoryPanel();
    }

    function renderPlayStateIcons() {
      const playing = state.isPlaying && Boolean(getCurrentTrack());
      $("playIcon").classList.toggle("hidden", state.isPlaying);
      $("pauseIcon").classList.toggle("hidden", !state.isPlaying);
      $("miniPlayIcon").classList.toggle("hidden", state.isPlaying);
      $("miniPauseIcon").classList.toggle("hidden", !state.isPlaying);
      $("nowPlayingCard").classList.toggle("playing", playing);
      if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
        try {
          navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
        } catch (_err) {}
      }
      syncRadio();
    }

    function renderControlsState() {
      $("btnShuffle").classList.toggle("active", state.shuffle);
      $("btnRepeat").classList.toggle("active", state.repeat !== "off");
      $("repeatOneBadge").classList.toggle("hidden", state.repeat !== "one");
      $("btnRepeat").title =
        "Repeat Mode: " + (state.repeat === "off" ? "Off" : state.repeat === "all" ? "All" : "One") + " (R)";

      $("volumeSlider").value = state.muted ? 0 : state.volume;
      $("btnMute").classList.toggle("active", state.muted || state.volume === 0);
      $("speedSelect").value = String(state.speed);

      $("workspace").classList.toggle("lyrics-collapsed", !state.lyricsVisible);
      $("btnToggleLyrics").classList.toggle("active", state.lyricsVisible);
      $("btnLyricsModeSynced").classList.toggle("active", state.lyricsMode === "synced");
      $("btnLyricsModePlain").classList.toggle("active", state.lyricsMode === "plain");
      $("btnLyricsModeStory").classList.toggle("active", state.lyricsMode === "story");
      const selectedLyricsTab =
        state.lyricsMode === "plain"
          ? "btnLyricsModePlain"
          : state.lyricsMode === "story"
            ? "btnLyricsModeStory"
            : "btnLyricsModeSynced";
      ["btnLyricsModeSynced", "btnLyricsModePlain", "btnLyricsModeStory"].forEach((id) => {
        const tab = $(id);
        const selected = id === selectedLyricsTab;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
      });
      $("lyricsBody").setAttribute("aria-labelledby", selectedLyricsTab);

      const isStory = state.lyricsMode === "story";
      $("lyricsToolbar").classList.toggle("hidden", isStory);
      $("lyricsSearchBar").classList.toggle("hidden", isStory);
      $("lyricsBody").classList.toggle("hidden", isStory);
      $("storyBody").classList.toggle("hidden", !isStory);
      if (isStory) $("lyricsOptionsBar").classList.add("hidden");

      const body = $("lyricsBody");
      body.classList.remove("font-sm", "font-md", "font-lg");
      body.classList.add("font-" + state.lyricsFontSize);

      document.querySelectorAll("#lyricsFontSizeGroup .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.size === state.lyricsFontSize);
      });
      $("chkAutoScroll").checked = state.lyricsAutoScroll;
      $("chkShowTimestamps").checked = state.lyricsShowTimestamps;
    }

    function appendHighlightedText(parent, text, query) {
      if (!query) {
        parent.textContent = text;
        return false;
      }
      const lowerText = text.toLowerCase();
      const lowerQuery = query.toLowerCase();
      let pos = 0;
      let matched = false;
      while (pos < text.length) {
        const idx = lowerText.indexOf(lowerQuery, pos);
        if (idx === -1) {
          parent.appendChild(document.createTextNode(text.slice(pos)));
          break;
        }
        matched = true;
        if (idx > pos) {
          parent.appendChild(document.createTextNode(text.slice(pos, idx)));
        }
        const mark = document.createElement("mark");
        mark.className = "lyric-match-hl";
        mark.textContent = text.slice(idx, idx + query.length);
        parent.appendChild(mark);
        pos = idx + query.length;
      }
      return matched;
    }

    function updateLyricsSearchUI() {
      const countEl = $("lyricsSearchCount");
      const total = state.lyricsMatchIndices.length;
      if (!state.lyricsSearchQuery.trim()) {
        countEl.textContent = "0";
      } else if (total === 0) {
        countEl.textContent = "0/0";
      } else {
        const current = state.lyricsMatchPointer >= 0 ? state.lyricsMatchPointer + 1 : 1;
        countEl.textContent = current + "/" + total;
      }
    }

    function jumpToLyricsMatch(delta) {
      const total = state.lyricsMatchIndices.length;
      if (total === 0) return;
      if (state.lyricsMatchPointer < 0) state.lyricsMatchPointer = 0;
      else state.lyricsMatchPointer = (state.lyricsMatchPointer + delta + total) % total;

      const targetIdx = state.lyricsMatchIndices[state.lyricsMatchPointer];
      const nodes = $("lyricsBody").querySelectorAll("[data-match-idx]");
      nodes.forEach((el) => {
        const isCurr = Number(el.dataset.matchIdx) === targetIdx;
        el.classList.toggle("search-current", isCurr);
        if (isCurr) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
      updateLyricsSearchUI();
    }

    function renderLyrics() {
      const body = $("lyricsBody");
      const track = getCurrentTrack();
      state.activeLyricIndex = -1;
      state.lyricsMatchIndices = [];
      state.lyricsMatchPointer = -1;

      if (!track) {
        $("lyricsOffsetValue").textContent = "0.0s";
        updateLyricsSearchUI();
        body.innerHTML =
          '<div class="lyrics-empty"><p>Select a track to view or sync lyrics.</p></div>';
        return;
      }

      if (isRadioTrack(track)) {
        $("lyricsOffsetValue").textContent = "0.0s";
        updateLyricsSearchUI();
        const np = track.nowPlaying;
        const song = np && np.title ? (np.artist ? np.artist + " — " : "") + np.title : "";
        body.innerHTML =
          '<div class="lyrics-empty radio-lyrics-empty">' +
          "<p><strong>" + escapeHtml(track.station.name) + "</strong> is a live station.</p>" +
          "<p>Lyrics aren't available for live radio" +
          (song ? ". Now playing: <strong>" + escapeHtml(song) + "</strong>" : "") +
          ".</p></div>";
        return;
      }

      const offset = track.lyricsOffset || 0;
      $("lyricsOffsetValue").textContent = (offset >= 0 ? "+" : "") + offset.toFixed(1) + "s";

      const parsed = global.SoundArisLrc.parseLyrics(track.lyricsRaw || "");
      if (parsed.lines.length === 0) {
        updateLyricsSearchUI();
        body.innerHTML =
          '<div class="lyrics-empty">' +
          "<p>No lyrics loaded for <strong>" +
          escapeHtml(track.title) +
          "</strong>.</p>" +
          '<div class="empty-actions">' +
          '<button type="button" class="btn btn-xs btn-secondary" id="btnEmptyLoadLrc">Load .lrc / .txt</button>' +
          '<button type="button" class="btn btn-xs btn-primary" id="btnEmptySearchLrc">Find Lyrics</button>' +
          '<button type="button" class="btn btn-xs btn-secondary" id="btnEmptyEditLrc">Write / Sync</button>' +
          "</div>" +
          "</div>";
        const loadBtn = $("btnEmptyLoadLrc");
        const searchBtn = $("btnEmptySearchLrc");
        const editBtn = $("btnEmptyEditLrc");
        if (loadBtn) loadBtn.addEventListener("click", () => $("lyricsFileInput").click());
        if (searchBtn) searchBtn.addEventListener("click", openLyricsSearchModal);
        if (editBtn) editBtn.addEventListener("click", openLyricsEditorModal);
        return;
      }

      const query = state.lyricsSearchQuery.trim();

      if (state.lyricsMode === "plain" || !parsed.synced) {
        const plainLines = (parsed.plainText || track.lyricsRaw || "").split(/\r?\n/);
        body.innerHTML = "";
        const wrap = document.createElement("div");
        wrap.className = "lyrics-plain";
        plainLines.forEach((lineText, idx) => {
          const lineDiv = document.createElement("div");
          lineDiv.className = "lyrics-line";
          const matched = appendHighlightedText(lineDiv, lineText || " ", query);
          if (matched) {
            lineDiv.classList.add("search-match");
            lineDiv.dataset.matchIdx = String(idx);
            state.lyricsMatchIndices.push(idx);
          }
          wrap.appendChild(lineDiv);
        });
        body.appendChild(wrap);
        if (state.lyricsMatchIndices.length > 0) {
          state.lyricsMatchPointer = 0;
          const first = body.querySelector('[data-match-idx="' + state.lyricsMatchIndices[0] + '"]');
          if (first) first.classList.add("search-current");
        }
        updateLyricsSearchUI();
        return;
      }

      body.innerHTML = "";
      parsed.lines.forEach((line, idx) => {
        const div = document.createElement("div");
        div.className = "lyrics-line";
        div.dataset.index = String(idx);
        div.title = "Click to seek to " + global.SoundArisLrc.formatTimestamp(line.time);

        if (state.lyricsShowTimestamps) {
          const ts = document.createElement("span");
          ts.className = "lyric-ts";
          ts.textContent = "[" + global.SoundArisLrc.formatTimestamp(line.time) + "]";
          div.appendChild(ts);
        }

        const span = document.createElement("span");
        const matched = appendHighlightedText(span, line.text, query);
        if (matched) {
          div.classList.add("search-match");
          div.dataset.matchIdx = String(idx);
          state.lyricsMatchIndices.push(idx);
        }
        div.appendChild(span);

        div.addEventListener("click", () => {
          const targetTime = Math.max(0, line.time - (track.lyricsOffset || 0));
          audio.currentTime = targetTime;
          if (!state.isPlaying) {
            playCurrentAudio();
          }
          updateActiveLyricHighlight();
        });

        body.appendChild(div);
      });

      if (state.lyricsMatchIndices.length > 0) {
        state.lyricsMatchPointer = 0;
        const first = body.querySelector('[data-match-idx="' + state.lyricsMatchIndices[0] + '"]');
        if (first) first.classList.add("search-current");
      }
      updateLyricsSearchUI();
      updateActiveLyricHighlight();
    }

    function updateActiveLyricHighlight() {
      const track = getCurrentTrack();
      if (!track || state.lyricsMode !== "synced") return;
      const parsed = global.SoundArisLrc.parseLyrics(track.lyricsRaw || "");
      if (!parsed.synced) return;

      const idx = global.SoundArisLrc.findActiveLineIndex(
        parsed.lines,
        audio.currentTime || 0,
        track.lyricsOffset || 0
      );

      if (idx === state.activeLyricIndex) return;
      state.activeLyricIndex = idx;

      const lines = $("lyricsBody").querySelectorAll(".lyrics-line");
      lines.forEach((el, i) => {
        el.classList.toggle("active", i === idx);
        el.classList.toggle("past", idx >= 0 && i < idx);
      });

      if (idx >= 0 && state.lyricsAutoScroll && lines[idx]) {
        lines[idx].scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }

    const isSafari =
      typeof navigator !== "undefined" &&
      Boolean(navigator.userAgent) &&
      /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
    let sharedDecodeCtx = null;

    function isFlacTrack(track) {
      return Boolean(
        track && (track.format === "FLAC" || getExtension(track.filename) === ".flac")
      );
    }

    function decodeAudioDataCompat(ctx, arrayBuffer) {
      return new Promise((resolve, reject) => {
        try {
          const p = ctx.decodeAudioData(arrayBuffer, resolve, reject);
          if (p && typeof p.then === "function") {
            p.then(resolve, reject);
          }
        } catch (err) {
          reject(err);
        }
      });
    }

    // Browsers reset file permissions each session. Ask for the whole music folder (one prompt covers
    // every song in it), and only when the user acts (interactive), never silently at startup.
    async function getFileForTrack(track, interactive) {
      const fh = track && track.fileHandle;
      if (!fh) return null;
      try {
        if (typeof fh.queryPermission === "function") {
          let perm = await fh.queryPermission({ mode: "read" });
          if (perm !== "granted") {
            if (!interactive) return null;
            const scope = track.rootHandle || track.dirHandle || fh;
            perm = await scope.requestPermission({ mode: "read" });
            if (perm !== "granted") return null;
          }
        }
        return await fh.getFile();
      } catch (_err) {
        return null;
      }
    }

    async function resolveTrackArrayBuffer(track) {
      if (!track) return null;
      if (track.blob) return track.blob.arrayBuffer();
      if (track.fileHandle) {
        const f = await getFileForTrack(track, true);
        if (f) return f.arrayBuffer();
      }
      if (track.url && !track.url.startsWith("blob:")) {
        const resp = await fetch(track.url);
        if (resp.ok) return resp.arrayBuffer();
      }
      return null;
    }

    async function prepareDecodedWavForTrack(track) {
      if (!track) return null;
      if (track.decodedWavUrl) return track.decodedWavUrl;
      if (track._decodePromise) return track._decodePromise;

      track._decodePromise = (async () => {
        const buffer = await resolveTrackArrayBuffer(track);
        if (!buffer) return null;
        let wavBlob = null;

        // 1. Try browser AudioContext.decodeAudioData first (reuse one context for Safari's limit)
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (AudioCtx && global.SoundArisFlac) {
          try {
            if (!sharedDecodeCtx) sharedDecodeCtx = new AudioCtx();
            const audioBuf = await decodeAudioDataCompat(sharedDecodeCtx, buffer.slice(0));
            wavBlob = global.SoundArisFlac.audioBufferToWavBlob(audioBuf);
          } catch (_decodeErr) {
            wavBlob = null;
          }
        }

        // 2. Pure-JS FLAC decoder fallback
        if (!wavBlob && global.SoundArisFlac && isFlacTrack(track)) {
          wavBlob = global.SoundArisFlac.decodeFlacToWavBlob(buffer);
        }

        if (!wavBlob) return null;
        if (track.url && track.url.startsWith("blob:")) URL.revokeObjectURL(track.url);
        track.decodedWavUrl = URL.createObjectURL(wavBlob);
        track.url = track.decodedWavUrl;
        return track.decodedWavUrl;
      })();

      try {
        return await track._decodePromise;
      } finally {
        track._decodePromise = null;
      }
    }

    // ---- Online radio (stations come from js/radio.js) ----
    // A station plays as a temporary track ("radio:<id>"). It never enters the library, history or
    // play counts, and it is not restored at startup (so the app doesn't connect to a stream on launch).
    let hls = null;
    let radioRetry = 0;
    const isRadioTrack = (t) => Boolean(t && t.isRadio);

    function radioTrackFor(station) {
      const id = "radio:" + station.id;
      let t = state.trackMap.get(id);
      if (!t) {
        t = {
          id,
          isRadio: true,
          station,
          title: station.name,
          artist: station.tagline,
          album: station.location,
          format: "LIVE",
          duration: 0,
          url: station.url,
          coverUrl: global.soundarisRadio.art(station),
          lyricsRaw: "",
          lyricsOffset: 0,
          favorite: false,
          nowPlaying: null,
        };
        state.trackMap.set(id, t);
      }
      t.favorite = global.soundarisRadio.isFavorite(station.id);
      return t;
    }

    function detachRadioSource() {
      if (hls) {
        try {
          hls.destroy();
        } catch (_e) {}
        hls = null;
      }
    }

    // Connect to the station. A fresh connection always starts at the live point.
    async function attachRadioSource(track) {
      detachRadioSource();
      const st = track.station;
      // CORS mode, so the EQ, spatial FX and visualizer can process the stream.
      audio.crossOrigin = "anonymous";
      audio.playbackRate = 1;
      track._t0 = null;
      track._needsReconnect = false;
      state.radioBuffering = true;
      // HLS goes to the browser's own player where it has one, else to hls.js. Stations marked
      // hlsJs (TV-style streams, which Chrome's built-in HLS player can't parse in an <audio>
      // element) use hls.js wherever the browser supports it, and the built-in player otherwise.
      const nativeHls = !!audio.canPlayType("application/vnd.apple.mpegurl");
      let Hls = null;
      if (st.hls && (st.hlsJs || !nativeHls)) {
        Hls = await global.soundarisRadio.loadHls();
        if (!Hls.isSupported()) {
          if (!nativeHls) throw new Error("This browser can't play HLS streams");
          Hls = null;
        }
        if (state.currentTrackId !== track.id) return; // moved on while the library loaded
      }
      if (Hls) {
        hls = new Hls({ maxBufferLength: 30 });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data && data.fatal) handleRadioFailure(track);
        });
        hls.loadSource(st.url);
        hls.attachMedia(audio);
      } else {
        audio.src = st.url;
        audio.load();
      }
    }

    // Stop downloading while paused; Play reconnects to the live broadcast.
    function releaseRadioSource(track) {
      detachRadioSource();
      audio.removeAttribute("src");
      audio.load();
      track._needsReconnect = true;
      state.radioBuffering = false;
    }

    function handleRadioFailure(track) {
      if (!track || state.currentTrackId !== track.id) return;
      // One failure can arrive twice (the audio "error" event and the rejected play()): count it once.
      const now = Date.now();
      if (now - (track._lastFailAt || 0) < 1000) return;
      track._lastFailAt = now;
      if (radioRetry < 1) {
        radioRetry++;
        setTimeout(async () => {
          if (state.currentTrackId !== track.id) return;
          try {
            await attachRadioSource(track);
            if (track._wantPlay) await playCurrentAudio();
          } catch (_e) {
            handleRadioFailure(track);
          }
        }, 1500);
        return;
      }
      radioRetry = 0;
      track._wantPlay = false;
      state.isPlaying = false;
      state.radioBuffering = false;
      visualizer.setPlaying(false);
      releaseRadioSource(track);
      renderNowPlaying();
      showToast(track.title + " isn't reachable right now. Try again in a moment, or pick another station.", true);
    }

    async function playStation(stationId) {
      const station = global.soundarisRadio && global.soundarisRadio.get(stationId);
      if (!station) return;
      const track = radioTrackFor(station);
      radioRetry = 0;
      track._wantPlay = true;
      if (state.currentTrackId === track.id && !track._needsReconnect && audio.src) {
        await playCurrentAudio();
        return;
      }
      state.currentTrackId = null; // force a fresh connection
      await playTrackById(track.id, true);
    }

    let folderHintShown = false;
    function showFolderAccessHint() {
      if (folderHintShown) return;
      folderHintShown = true;
      showToast(
        "Your browser asks again each session before SoundAris can read your music folder. Press Play and choose " +
          "\u201cAllow on every visit\u201d (shown for installed apps) to stop being asked. The desktop app never asks."
      );
    }

    function setRadioNowPlaying(stationId, info) {
      const track = state.trackMap.get("radio:" + stationId);
      if (!track) return;
      const same =
        track.nowPlaying && info && track.nowPlaying.title === info.title && track.nowPlaying.artist === info.artist;
      track.nowPlaying = info;
      if (!same && state.currentTrackId === track.id) renderNowPlaying();
    }

    function syncRadio() {
      if (global.soundarisRadio) global.soundarisRadio.sync(state.currentTrackId, state.isPlaying, state.radioBuffering);
    }

    async function playTrackById(trackId, autoPlay) {
      const track = state.trackMap.get(trackId);
      if (!track) return;

      const switching = state.currentTrackId !== trackId;
      state.currentTrackId = trackId;
      let noFileAccess = false;

      if (!isRadioTrack(track)) state.lastSongId = trackId;

      if ((switching || !audio.src) && isRadioTrack(track)) {
        try {
          await attachRadioSource(track);
        } catch (_e) {
          handleRadioFailure(track);
        }
      } else if (switching || !audio.src) {
        detachRadioSource();
        audio.removeAttribute("crossorigin");
        // Safari cannot play raw FLAC blob: URLs via <audio>; pre-convert to WAV immediately
        if (isSafari && isFlacTrack(track) && !track.decodedWavUrl) {
          if (!autoPlay) {
            // Prepare in background while selected so Play starts instantaneously inside the user tap
            prepareDecodedWavForTrack(track)
              .then((wavUrl) => {
                if (wavUrl && state.currentTrackId === track.id && !state.isPlaying) {
                  audio.src = wavUrl;
                  audio.playbackRate = state.speed;
                  audio.load();
                }
              })
              .catch(() => {});
          }
        }

        if (track.decodedWavUrl) {
          track.url = track.decodedWavUrl;
        } else if (!track.url && track.localRoot && track.localRel) {
          track.url =
            "/api/local-file?root=" +
            encodeURIComponent(track.localRoot) +
            "&rel=" +
            encodeURIComponent(track.localRel);
        } else if (!track.url && track.fileHandle) {
          // At startup (no click yet) this only checks; Play asks for the folder if needed.
          const file = await getFileForTrack(track, Boolean(autoPlay));
          if (file) {
            track.url = URL.createObjectURL(ensureAudioBlobMime(file, track.filename));
          } else if (autoPlay) {
            noFileAccess = true; // declined: don't ask a second time from Play below
            showFolderAccessHint();
          }
        } else if (!track.url && track.blob) {
          track.url = URL.createObjectURL(ensureAudioBlobMime(track.blob, track.filename));
        }
        if (track.url) {
          audio.src = track.url;
          audio.playbackRate = state.speed;
          audio.load();
        } else {
          // Nothing readable yet (folder permission pending): leave the player empty, no error.
          audio.removeAttribute("src");
          audio.load();
        }
      }

      renderNowPlaying();
      renderTrackList();
      persistState();

      if (autoPlay && !noFileAccess) {
        await playCurrentAudio();
      }
      autoFetchTrackStoryIfNeeded(track);
    }

    async function tryFallbackAudioDecode(track) {
      if (!track || track._fallbackTried) return "failed";
      if (!track.blob && !track.fileHandle && !track.url) return "failed";
      track._fallbackTried = true;

      showToast("Decoding " + (track.format || "audio") + " for Safari playback...");
      try {
        const wavUrl = await prepareDecodedWavForTrack(track);
        if (!wavUrl) return "failed";

        audio.src = wavUrl;
        audio.playbackRate = state.speed;
        audio.load();
        try {
          await audio.play();
          state.isPlaying = true;
          recordPlayHistory(track.id);
          visualizer.setPlaying(true);
          renderPlayStateIcons();
          renderPlaylists();
          renderTrackList();
          if (state.lyricsMode === "story") renderStoryPanel();
          return "playing";
        } catch (playErr) {
          // Safari can block autoplay after async decode finishes; WAV is now cached for next tap!
          if (playErr && playErr.name === "NotAllowedError") {
            return "needs-tap";
          }
          return "failed";
        }
      } catch (err) {
        track._lastDecodeError = err && err.message ? err.message : "";
        return "failed";
      }
    }

    async function playCurrentAudio() {
      const track = getCurrentTrack();
      if (!track) {
        const visible = getVisibleTracks();
        if (visible.length > 0) {
          startQueueFromView();
          await playTrackById(visible[0].id, true);
        } else {
          showToast("Add or load a track to start playing");
        }
        return;
      }

      // A song from a linked folder whose permission reset with the new session: ask now (after a click).
      if (!isRadioTrack(track) && !track.url && track.fileHandle) {
        const file = await getFileForTrack(track, true);
        if (!file) {
          showFolderAccessHint();
          return;
        }
        track.url = URL.createObjectURL(ensureAudioBlobMime(file, track.filename));
        audio.src = track.url;
        audio.playbackRate = state.speed;
        audio.load();
      }

      if (isRadioTrack(track)) track._wantPlay = true;
      if (isRadioTrack(track) && (track._needsReconnect || !audio.src)) {
        try {
          await attachRadioSource(track);
        } catch (_e) {
          handleRadioFailure(track);
          return;
        }
      }

      // If Safari already finished decoding to WAV, ensure audio.src points to it before play()
      if (track.decodedWavUrl && audio.src !== track.decodedWavUrl) {
        audio.src = track.decodedWavUrl;
        audio.playbackRate = state.speed;
        audio.load();
      } else if (!audio.src && track.url && !isRadioTrack(track)) {
        audio.src = track.url;
      }

      visualizer.resume();
      try {
        await audio.play();
        state.isPlaying = true;
        recordPlayHistory(track.id);
        visualizer.setPlaying(true);
        renderPlayStateIcons();
        renderPlaylists();
        renderTrackList();
        if (state.lyricsMode === "story") renderStoryPanel();
      } catch (err) {
        if (isRadioTrack(track)) {
          if (err && err.name === "AbortError") return; // replaced by a newer connection
          handleRadioFailure(track);
          return;
        }
        const status = await tryFallbackAudioDecode(track);
        if (status === "playing") return;
        state.isPlaying = false;
        visualizer.setPlaying(false);
        renderPlayStateIcons();
        if (status === "needs-tap") {
          showToast("FLAC ready — tap Play to start");
          return;
        }
        const detail = track._lastDecodeError || (err && err.message ? err.message : "Unsupported codec");
        showToast("Could not play " + track.format + " in this browser: " + detail, true);
      }
    }

    function pauseAudio() {
      audio.pause();
      const current = getCurrentTrack();
      if (isRadioTrack(current)) {
        current._wantPlay = false;
        releaseRadioSource(current);
      }
      state.isPlaying = false;
      visualizer.setPlaying(false);
      renderPlayStateIcons();
      renderTrackList();
    }

    function togglePlayPause() {
      if (state.isPlaying) pauseAudio();
      else playCurrentAudio();
    }

    // ---- Play queue: the list a song was started from ----
    // Next / Previous walk the list you pressed play in, not whatever list is on screen now.
    // So opening another playlist or typing a search doesn't change what plays next, and
    // History (which moves each song to the top as it starts) can't bounce between two songs.
    let playQueue = null; // { playlistId, query, ids (History only: frozen order) }

    function uniqueTracks(list) {
      const seen = new Set();
      return list.filter((t) => t && !t.isRadio && !seen.has(t.id) && seen.add(t.id));
    }

    function startQueueFromView() {
      const playlistId = state.activePlaylistId;
      playQueue = {
        playlistId,
        query: state.searchQuery,
        // History reorders itself on every play, so its order is frozen when you press play
        ids: playlistId === "history" ? uniqueTracks(getVisibleTracks()).map((t) => t.id) : null,
      };
    }

    function getPlaybackQueue() {
      if (playQueue && state.playlists.some((p) => p.id === playQueue.playlistId)) {
        const list = playQueue.ids
          ? playQueue.ids.map((id) => state.trackMap.get(id)).filter(Boolean)
          : getListTracks(playQueue.playlistId, playQueue.query);
        const queue = uniqueTracks(list);
        if (queue.some((t) => t.id === state.currentTrackId)) return queue;
      }
      const visible = uniqueTracks(getVisibleTracks());
      if (visible.length > 0) return visible;
      return state.tracks;
    }

    function playNext(fromEnded) {
      const live = getCurrentTrack();
      if (isRadioTrack(live)) {
        if (fromEnded) {
          handleRadioFailure(live); // a live stream shouldn't end: reconnect
          return;
        }
        const nextStation = global.soundarisRadio.adjacent(live.station.id, 1);
        if (nextStation) playStation(nextStation.id);
        return;
      }
      const queue = getPlaybackQueue();
      if (queue.length === 0) return;

      if (fromEnded && state.repeat === "one") {
        audio.currentTime = 0;
        playCurrentAudio();
        return;
      }

      const currIdx = queue.findIndex((t) => t.id === state.currentTrackId);
      let nextIdx = 0;

      if (state.shuffle && queue.length > 1) {
        do {
          nextIdx = Math.floor(Math.random() * queue.length);
        } while (nextIdx === currIdx);
      } else {
        nextIdx = currIdx + 1;
        if (nextIdx >= queue.length) {
          if (fromEnded && state.repeat === "off") {
            pauseAudio();
            audio.currentTime = 0;
            return;
          }
          nextIdx = 0;
        }
      }

      playTrackById(queue[nextIdx].id, true);
    }

    function playPrev() {
      const live = getCurrentTrack();
      if (isRadioTrack(live)) {
        const prevStation = global.soundarisRadio.adjacent(live.station.id, -1);
        if (prevStation) playStation(prevStation.id);
        return;
      }
      if (audio.currentTime > 3) {
        audio.currentTime = 0;
        return;
      }
      const queue = getPlaybackQueue();
      if (queue.length === 0) return;
      const currIdx = queue.findIndex((t) => t.id === state.currentTrackId);
      const prevIdx = currIdx <= 0 ? queue.length - 1 : currIdx - 1;
      playTrackById(queue[prevIdx].id, true);
    }

    function toggleFavorite(trackId) {
      const track = state.trackMap.get(trackId);
      if (!track) return;
      if (isRadioTrack(track)) {
        track.favorite = global.soundarisRadio.toggleFavorite(track.station.id);
        renderNowPlaying();
        showToast(track.favorite ? track.title + " added to favourite stations" : track.title + " removed from favourite stations");
        return;
      }
      track.favorite = !track.favorite;
      saveTrackRecordSafe(track);
      renderPlaylists();
      renderTrackList();
      if (state.currentTrackId === trackId) renderNowPlaying();
    }

    function recordPlayHistory(trackId) {
      if (!trackId) return;
      const track = state.trackMap.get(trackId);
      if (!track || track.isRadio) return;
      const now = Date.now();
      const latest = state.playHistory[0];
      if (latest && latest.trackId === trackId && now - latest.playedAt < 15000) {
        return;
      }
      track.playCount = (track.playCount || 0) + 1;
      track.lastPlayedAt = now;
      state.playHistory.unshift({ trackId, playedAt: now });
      if (state.playHistory.length > 100) {
        state.playHistory.length = 100;
      }
      saveTrackRecordSafe(track);
      persistState();
    }

    // Strip "(Official Video)", "(Lyrics)", "[Remix]" and similar noise from a title
    function cleanSongTitle(t) {
      return String(t || "")
        .replace(/\((?:[^)]*?)(official|lyric|lyrics|video|audio|hd|remix|remaster|from\b)[^)]*\)/gi, " ")
        .replace(/\[[^\]]*\]/g, " ")
        .replace(/\s+-\s+(official|lyric|audio|video).*$/i, " ")
        .replace(/\s+/g, " ")
        .trim();
    }

    // "Title (From 'Film')" -> "Film"
    function filmFromTitle(t) {
      const m = String(t || "").match(/\(\s*from\s+["'\u201C\u201D\u2018\u2019]?([^"'\u201C\u201D\u2018\u2019)]+)/i);
      return m ? m[1].trim() : "";
    }

    function uniqueQueries(list) {
      return list.filter((x, i) => x && list.indexOf(x) === i);
    }

    // Letters and digits only, lower case: lets "Aradhana" match "Aradhana (1969 film)"
    function normKey(s) {
      return String(s || "").toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, "");
    }

    // True only when the text really contains the name we searched for
    function mentions(hay, needle) {
      const n = normKey(needle);
      return n.length >= 3 && normKey(hay).includes(n);
    }

    // Several exact titles in ONE request (missing pages simply come back empty, no 404s).
    // Returns the articles that exist, in the order asked, without disambiguation pages.
    async function fetchWikiPages(titles) {
      const list = uniqueQueries(titles).slice(0, 20);
      if (list.length === 0) return [];
      const url =
        "https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1" +
        "&prop=extracts|pageimages|pageprops&exintro=1&explaintext=1&pithumbsize=320&ppprop=disambiguation" +
        "&titles=" +
        encodeURIComponent(list.join("|"));
      const resp = await fetch(url);
      if (!resp.ok) return [];
      const q = ((await resp.json()) || {}).query || {};
      const hop = (arr) => new Map((arr || []).map((x) => [x.from, x.to]));
      const normalized = hop(q.normalized);
      const redirects = hop(q.redirects);
      const byTitle = new Map(Object.values(q.pages || {}).map((p) => [p.title, p]));
      const out = [];
      for (const t of list) {
        const t1 = normalized.get(t) || t;
        const p = byTitle.get(redirects.get(t1) || t1);
        if (!p || "missing" in p || !p.extract || (p.pageprops && "disambiguation" in p.pageprops)) continue;
        // First paragraph, like the article preview (a second one if the first is very short)
        const paras = p.extract.split(/\n+/).filter((x) => x.trim());
        let extract = paras[0] || "";
        if (extract.length < 160 && paras[1]) extract += " " + paras[1];
        // Plain-text extracts keep the shells of removed pronunciation guides: "Name (; born …)"
        extract = extract
          .replace(/\(\s*[;,]\s*/g, "(")
          .replace(/\s*\(\s*\)/g, "")
          .replace(/\s{2,}/g, " ")
          .trim();
        out.push({
          title: p.title,
          extract,
          url: "https://en.wikipedia.org/wiki/" + encodeURIComponent(p.title.replace(/ /g, "_")),
          thumbnail: p.thumbnail && p.thumbnail.source ? p.thumbnail.source : "",
        });
      }
      return out;
    }

    // First of these exact titles that exists and passes `accept` (or, when `prefer` is given,
    // the first accepted one that also passes `prefer`)
    async function fetchWikiByTitles(titles, accept, prefer) {
      const pages = (await fetchWikiPages(titles).catch(() => [])).filter((s) => !accept || accept(s));
      return (prefer && pages.find(prefer)) || pages[0] || null;
    }

    async function fetchFirstWikipediaSnippet(queries, check, accept) {
      for (const q of queries) {
        const hit = await fetchWikipediaSnippet(q, check, accept).catch(() => null);
        if (hit) return hit;
      }
      return null;
    }

    // Full-text search, then the top few results (not just the first) whose title passes
    // `check` and whose article text passes `accept`. Same-named songs and films are often
    // not the top hit, and a title alone can't tell two songs called "Tere Bina" apart.
    async function fetchWikipediaSnippet(query, check, accept) {
      const searchUrl =
        "https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=6&utf8=1&format=json&origin=*&srsearch=" +
        encodeURIComponent(query);
      const sResp = await fetch(searchUrl);
      if (!sResp.ok) return null;
      const sData = await sResp.json();
      const hits = ((sData && sData.query && sData.query.search) || []).filter(
        (h) => h && h.title && (!check || check(h))
      );
      return fetchWikiByTitles(
        hits.slice(0, 4).map((h) => h.title),
        accept
      );
    }

    // Indian film / music wording: SoundAris is mostly used for Indian songs, so when two
    // articles fit equally (Guru 2006 British documentary vs Guru 2007 Hindi film) prefer this.
    const INDIAN_RE =
      /\b(Indian|Hindi|Bollywood|Tamil|Telugu|Malayalam|Kannada|Marathi|Bengali|Punjabi|Gujarati|Bhojpuri|Odia|Assamese|Urdu|Pakistani)\b/i;

    // ---- Which Wikipedia article is really about this song / film / singer ----
    const MUSICIAN_RE =
      /\b(singer|musician|composer|band|rapper|vocalist|playback|lyricist|songwriter|music director|duo|group|DJ|record producer)\b/i;

    function findSongArticle(title, film, singer) {
      // When we know the film or singer, the article must name one of them: that is what
      // tells two songs with the same name apart.
      const accept = (s) =>
        mentions(s.title, title) && (!film && !singer ? true : mentions(s.extract, film) || mentions(s.extract, singer));
      return (async () =>
        (await fetchWikiByTitles([title + " (song)", film ? title + " (" + film + " song)" : ""], accept)) ||
        (await fetchFirstWikipediaSnippet(
          uniqueQueries([
            singer ? '"' + title + '" "' + singer + '" song' : "",
            film ? '"' + title + '" "' + film + '" song' : "",
            title + " song",
          ]),
          (h) => mentions(h.title, title),
          accept
        )))();
    }

    function findFilmArticle(film, year) {
      const fk = normKey(film);
      const accept = (s) =>
        !/^list of/i.test(s.title) && normKey(s.title).startsWith(fk) && /\b(film|movie)\b/i.test(s.extract);
      const y = Number(year) || 0;
      // Soundtracks often come out a year before or after the film
      const yearTitles = y ? [y, y + 1, y - 1].map((n) => film + " (" + n + " film)") : [];
      const indian = (s) => INDIAN_RE.test(s.extract);
      return (async () =>
        (await fetchWikiByTitles(
          yearTitles.concat([film + " (Indian film)", film + " (Hindi film)", film + " (film)"]),
          accept,
          indian
        )) ||
        (await fetchFirstWikipediaSnippet(
          uniqueQueries([y ? film + " " + y + " Indian film" : "", '"' + film + '" film', film + " Indian film"]),
          (h) => mentions(h.title, film) && !/^list of/i.test(h.title),
          accept
        )) ||
        (await fetchWikiByTitles([film], accept)))();
    }

    function findSingerArticle(name) {
      const accept = (s) => MUSICIAN_RE.test(s.extract);
      return (async () =>
        (await fetchWikiByTitles(
          [name, name + " (singer)", name + " (musician)", name + " (band)", name + " (composer)"],
          accept,
          (s) => INDIAN_RE.test(s.extract)
        )) ||
        (await fetchFirstWikipediaSnippet([name + " singer", name], (h) => mentions(h.title, name), accept)))();
    }

    async function imageUrlToDataUri(url) {
      if (!url) return "";
      try {
        const resp = await fetch(url);
        if (!resp.ok) return "";
        const blob = await resp.blob();
        return await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : "");
          reader.onerror = () => resolve("");
          reader.readAsDataURL(blob);
        });
      } catch (_err) {
        return "";
      }
    }

    async function syncStoryToLinkedFolder(track) {
      if (!track || !track.story) return false;
      const payload = JSON.stringify(
        {
          title: track.title,
          artist: track.artist,
          album: track.album,
          story: track.story,
          customNote: track.customNote || "",
        },
        null,
        2
      );
      if (track.localRoot && track.localRel) {
        const relSide = getLocalSidecarRel(track.localRel, ".story.json");
        const ok = await saveLocalApiFile(track.localRoot, relSide, payload);
        if (ok) return true;
      }
      if (!track.dirHandle) return false;
      try {
        if (typeof track.dirHandle.queryPermission === "function") {
          const perm = await track.dirHandle.queryPermission({ mode: "readwrite" });
          if (perm !== "granted") return false;
        }
        const filename = getLyricsFilename(track, ".story.json");
        const fileHandle = await track.dirHandle.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(payload);
        await writable.close();
        return true;
      } catch (_err) {
        return false;
      }
    }

    function autoFetchTrackStoryIfNeeded(track) {
      if (!track || track.isDemo || track.isRadio || track._storyAutoTried) return;
      if (track.story && track.story.fetchedAt) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      track._storyAutoTried = true;
      fetchSongAndArtistStory(track, true);
    }

    // "Aradhana (Original Motion Picture Soundtrack)" -> "Aradhana"
    function cleanFilmName(name) {
      return String(name || "")
        .replace(/\s*\((?:original\s+)?(?:motion picture\s+)?soundtrack[^)]*\)\s*$/i, "")
        .replace(/\s*-\s*(?:original\s+)?(?:motion picture\s+)?soundtrack.*$/i, "")
        .trim();
    }

    // Songs on iTunes (Indian store first: it has the film soundtracks), one entry per
    // song + singer + album, so same-named songs from different films are listed separately.
    async function searchItunesSongs(term, limit) {
      const url =
        "https://itunes.apple.com/search?country=IN&entity=song&limit=" +
        (limit || 25) +
        "&term=" +
        encodeURIComponent(term);
      const data = await fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      const list = data && Array.isArray(data.results) ? data.results : [];
      const seen = new Set();
      return list.filter((r) => {
        if (!r || !r.trackName) return false;
        const key = normKey(r.trackName) + "|" + normKey(r.artistName) + "|" + normKey(r.collectionName);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }

    // The bits of an iTunes result worth keeping with the story ("Matched to: …")
    function storyMatchFromItunes(r) {
      if (!r) return null;
      return {
        trackName: r.trackName || "",
        artistName: r.artistName || "",
        collectionName: r.collectionName || "",
        year: r.releaseDate ? String(r.releaseDate).slice(0, 4) : "",
        genre: r.primaryGenreName || "",
        artwork: r.artworkUrl100 || r.artworkUrl60 || "",
      };
    }

    // opts (all optional):
    //   string                     film name typed by the user (older callers)
    //   { title, artist, film }    what to search for instead of the file's own tags
    //   { pick }                   the exact song the user chose from the match list
    // Without opts, a previous choice saved with the story is reused, so Refresh keeps it.
    async function fetchSongAndArtistStory(track, silent, opts) {
      if (!track) return;
      if (state.storyLoadingTrackId === track.id) return;
      if (typeof opts === "string") opts = { film: opts };
      const prev = track.story || {};
      if (!opts && prev.query) opts = { ...prev.query, pick: prev.pinned ? prev.match : null };
      opts = opts || {};
      state.storyLoadingTrackId = track.id;
      if (state.currentTrackId === track.id && state.lyricsMode === "story") {
        renderStoryPanel();
      }

      const pick = opts.pick || null;
      const tagArtist = track.artist && track.artist !== "Unknown Artist" ? track.artist : "";
      const artist = (opts.artist || "").trim() || (pick && pick.artistName) || tagArtist;
      const cleanTitle =
        (opts.title || "").trim() || (pick && pick.trackName) || cleanSongTitle(track.title) || track.title;
      try {
        // Step 1: song name (+ singer) -> soundtrack (film) and singer, from iTunes
        let itunesItem = pick;
        let ambiguous = 0;
        if (!itunesItem) {
          let results = await searchItunesSongs(cleanTitle + (artist ? " " + artist : ""), 25);
          if (artist && results.length === 0) results = await searchItunesSongs(cleanTitle, 25);
          // Accept an iTunes match only when the title (and the singer, if known) really match
          const titleKey = normKey(cleanTitle);
          const matches = results.filter((r) => {
            const t = normKey(r.trackName);
            const titleOk = titleKey.length >= 3 && (artist ? t.includes(titleKey) : t === titleKey);
            const artistOk = !artist || normKey(r.artistName).includes(normKey(artist));
            return titleOk && artistOk;
          });
          const wantFilm = normKey(opts.film || filmFromTitle(track.title));
          const raw =
            (wantFilm && matches.find((r) => normKey(r.collectionName).includes(wantFilm))) || matches[0] || null;
          itunesItem = storyMatchFromItunes(raw);
          // Same name, different songs (other films / singers): say so, so the user can pick
          if (!artist && !wantFilm) {
            const distinct = new Set(matches.map((r) => normKey(r.artistName) + "|" + normKey(cleanFilmName(r.collectionName))));
            if (distinct.size > 1) ambiguous = distinct.size;
          }
        }

        // Film priority: typed by you > "(From 'X')" in the title > chosen/iTunes soundtrack > album tag
        const itunesFilm = itunesItem && itunesItem.collectionName ? cleanFilmName(itunesItem.collectionName) : "";
        const filmName =
          (opts.film || "").trim() ||
          filmFromTitle(track.title) ||
          itunesFilm ||
          (track.album && track.album !== "SoundAris" && track.album !== "Bharat Music Player" ? track.album : "");
        // Step 2: singer (typed / chosen / file tag first, else the singer found from the soundtrack)
        const singerName = artist || (itunesItem && itunesItem.artistName) || "";
        // "Lata Mangeshkar & Mohammed Rafi" -> look up the first singer
        const leadSinger = (singerName.split(/\s*(?:,|&|\band\b|\bfeat\.?|\bft\.?)\s*/i)[0] || singerName).trim();
        // Only a film/singer we are sure about may be used to tell same-named songs apart
        const sureSinger = artist || (itunesItem && (pick || !ambiguous) ? leadSinger : "");
        const sureFilm = (opts.film || "").trim() || filmFromTitle(track.title) || (pick || !ambiguous ? itunesFilm : "");

        const [songWiki, filmWiki, artistWiki] = await Promise.all([
          findSongArticle(cleanTitle, sureFilm, sureSinger ? leadSinger : "").catch(() => null),
          filmName ? findFilmArticle(filmName, itunesItem && itunesItem.year).catch(() => null) : Promise.resolve(null),
          leadSinger ? findSingerArticle(leadSinger).catch(() => null) : Promise.resolve(null),
        ]);

        const remoteThumb = (artistWiki && artistWiki.thumbnail) || "";
        const cachedThumb = remoteThumb && !remoteThumb.startsWith("data:")
          ? await imageUrlToDataUri(remoteThumb)
          : "";

        // Fresh results only: nothing verified means an honest "no info", not old text
        const nextStory = {
          songSummary: songWiki ? songWiki.extract : "",
          songUrl: songWiki ? songWiki.url : "",
          filmName: filmName || "",
          filmSummary: filmWiki ? filmWiki.extract : "",
          filmUrl: filmWiki ? filmWiki.url : "",
          filmSinger: (itunesItem && itunesItem.artistName) || "",
          singerName,
          artistSummary: artistWiki ? artistWiki.extract : "",
          artistUrl: artistWiki ? artistWiki.url : "",
          artistImage: cachedThumb || remoteThumb,
          genre: (itunesItem && itunesItem.genre) || "",
          releaseYear: (itunesItem && itunesItem.year) || "",
          match: itunesItem || null,
          // What the user asked for (kept so Refresh searches the same way)
          query: opts.title || opts.artist || opts.film || pick
            ? { title: opts.title || "", artist: opts.artist || "", film: opts.film || "" }
            : null,
          pinned: Boolean(pick),
          ambiguous,
          noInfo: !(songWiki || filmWiki || artistWiki || itunesItem),
          fetchedAt: Date.now(),
        };

        const old = prev;
        if (nextStory.noInfo && (old.songSummary || old.artistSummary || old.filmSummary)) {
          if (!silent) showToast("No new details found, so your saved story was kept");
          return;
        }
        track.story = nextStory;
        await saveTrackRecordSafe(track);
        await syncStoryToLinkedFolder(track);

        if (!silent) {
          if (!nextStory.songSummary && !nextStory.artistSummary && !nextStory.genre) {
            showToast("No story found — use Find the right song to search by singer or film");
          } else {
            showToast("Downloaded & saved song & singer info offline");
          }
        }
      } catch (_err) {
        if (!silent) {
          showToast("Could not reach online story service (offline?)", true);
        }
      } finally {
        state.storyLoadingTrackId = null;
        if (state.currentTrackId === track.id) {
          renderNowPlaying();
        }
      }
    }

    function exportStoryToTxt(track) {
      const story = (track && track.story) || {};
      const lines = [
        track.title + (track.artist ? " — " + track.artist : ""),
        track.album ? "Album: " + track.album : "",
        story.genre || story.releaseYear
          ? "Genre / Year: " + [story.genre, story.releaseYear].filter(Boolean).join(" · ")
          : "",
        "",
        "=== ABOUT THE SONG ===",
        story.songSummary || "No song summary saved.",
        story.songUrl ? "Source: " + story.songUrl : "",
        "",
        "=== ABOUT THE SINGER / ARTIST ===",
        story.artistSummary || "No artist bio saved.",
        story.artistUrl ? "Source: " + story.artistUrl : "",
      ];
      if (track.customNote) {
        lines.push("", "=== LINER NOTE ===", track.customNote);
      }
      return lines.filter((l, i, arr) => !(l === "" && arr[i - 1] === "")).join("\n").trim() + "\n";
    }

    // ---- "Find the right song": search by title / singer / film and pick the exact recording ----
    let storyFinder = null; // { trackId, title, artist, film, results, loading, searched }

    function openStoryFinder(track) {
      const story = track.story || {};
      const q = story.query || {};
      const tagArtist = track.artist && track.artist !== "Unknown Artist" ? track.artist : "";
      storyFinder = {
        trackId: track.id,
        title: q.title || cleanSongTitle(track.title) || track.title || "",
        artist: q.artist || tagArtist,
        film: q.film || filmFromTitle(track.title) || "",
        results: [],
        loading: false,
        searched: false,
      };
      renderStoryPanel();
      runStoryFinderSearch(track);
      // Bring the finder into view and put the cursor in the first box
      requestAnimationFrame(() => {
        const el = document.querySelector(".story-finder");
        if (el) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    }

    async function runStoryFinderSearch(track) {
      const f = storyFinder;
      if (!f || f.trackId !== track.id) return;
      const term = [f.title, f.artist, f.film].map((s) => s.trim()).filter(Boolean).join(" ");
      if (!term) {
        showToast("Type a song name, singer or film first", true);
        return;
      }
      f.loading = true;
      renderStoryPanel();
      let results = await searchItunesSongs(term, 40);
      // Nothing for title + singer + film together: try the title with each one on its own
      if (results.length === 0 && f.title.trim() && (f.artist.trim() || f.film.trim())) {
        const [a, b] = await Promise.all([
          f.artist.trim() ? searchItunesSongs(f.title + " " + f.artist, 25) : Promise.resolve([]),
          f.film.trim() ? searchItunesSongs(f.title + " " + f.film, 25) : Promise.resolve([]),
        ]);
        results = a.concat(b);
      }
      if (storyFinder !== f) return; // closed or reopened meanwhile
      // Songs whose title matches what was typed come first
      const tk = normKey(f.title);
      results.sort((x, y) => {
        const sx = tk && normKey(x.trackName).includes(tk) ? 0 : 1;
        const sy = tk && normKey(y.trackName).includes(tk) ? 0 : 1;
        return sx - sy;
      });
      f.results = results.slice(0, 30);
      f.loading = false;
      f.searched = true;
      if (state.currentTrackId === track.id) renderStoryPanel();
    }

    function buildStoryFinder(track) {
      const f = storyFinder;
      const box = document.createElement("div");
      box.className = "story-finder";
      box.innerHTML =
        '<div class="story-finder-head"><span class="story-card-label">Find the right song</span>' +
        '<button type="button" class="btn btn-xs btn-ghost" data-act="close">Close</button></div>' +
        '<div class="story-finder-fields">' +
        '<label><span>Song</span><input class="lyrics-search-input" data-k="title" type="text" placeholder="Song name" /></label>' +
        '<label><span>Singer</span><input class="lyrics-search-input" data-k="artist" type="text" placeholder="e.g. Kishore Kumar" /></label>' +
        '<label><span>Film / album</span><input class="lyrics-search-input" data-k="film" type="text" placeholder="e.g. Aradhana" /></label>' +
        "</div>" +
        '<div class="story-finder-actions">' +
        '<button type="button" class="btn btn-xs btn-primary" data-act="search">Search</button>' +
        '<button type="button" class="btn btn-xs btn-secondary" data-act="use" title="Look up the story with exactly what you typed, without picking a song from the list">Use what I typed</button>' +
        "</div>" +
        '<div class="story-finder-results" role="list"></div>';

      box.querySelectorAll("input[data-k]").forEach((inp) => {
        inp.value = f[inp.dataset.k] || "";
        inp.addEventListener("input", () => {
          f[inp.dataset.k] = inp.value;
        });
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") runStoryFinderSearch(track);
        });
      });
      box.querySelector('[data-act="close"]').addEventListener("click", () => {
        storyFinder = null;
        renderStoryPanel();
      });
      box.querySelector('[data-act="search"]').addEventListener("click", () => runStoryFinderSearch(track));
      box.querySelector('[data-act="use"]').addEventListener("click", () => {
        const opts = { title: f.title.trim(), artist: f.artist.trim(), film: f.film.trim() };
        if (!opts.title && !opts.artist && !opts.film) {
          showToast("Type a song name, singer or film first", true);
          return;
        }
        storyFinder = null;
        fetchSongAndArtistStory(track, false, opts);
      });

      const list = box.querySelector(".story-finder-results");
      if (f.loading) {
        list.innerHTML = '<p class="story-finder-note">Searching…</p>';
      } else if (f.searched && f.results.length === 0) {
        list.innerHTML =
          '<p class="story-finder-note">No songs found. Try fewer words, only the singer, or the film name — or press “Use what I typed”.</p>';
      } else {
        const current = (track.story && track.story.match) || null;
        f.results.forEach((r) => {
          const film = cleanFilmName(r.collectionName || "");
          const year = r.releaseDate ? String(r.releaseDate).slice(0, 4) : "";
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "story-finder-item";
          btn.setAttribute("role", "listitem");
          const isCurrent =
            current &&
            normKey(current.trackName) === normKey(r.trackName) &&
            normKey(current.artistName) === normKey(r.artistName) &&
            normKey(current.collectionName) === normKey(r.collectionName);
          if (isCurrent) btn.classList.add("is-current");
          const img = document.createElement("img");
          img.alt = "";
          img.loading = "lazy";
          img.width = 40;
          img.height = 40;
          if (r.artworkUrl60 || r.artworkUrl100) img.src = r.artworkUrl60 || r.artworkUrl100;
          const textWrap = document.createElement("span");
          textWrap.className = "story-finder-item-text";
          const t1 = document.createElement("span");
          t1.className = "story-finder-item-title";
          t1.textContent = r.trackName;
          // Film/album gets its own line: it is what tells same-named songs apart
          const t2 = document.createElement("span");
          t2.className = "story-finder-item-film";
          t2.textContent = [film, year].filter(Boolean).join(" · ");
          const t3 = document.createElement("span");
          t3.className = "story-finder-item-sub";
          t3.textContent = r.artistName;
          textWrap.append(t1, t2, t3);
          btn.append(img, textWrap);
          if (isCurrent) {
            const tag = document.createElement("span");
            tag.className = "mini-tag has-lyrics";
            tag.textContent = "Current";
            btn.appendChild(tag);
          }
          btn.addEventListener("click", () => {
            storyFinder = null;
            fetchSongAndArtistStory(track, false, { pick: storyMatchFromItunes(r) });
          });
          list.appendChild(btn);
        });
      }
      return box;
    }

    function renderStoryPanel() {
      const container = $("storyBody");
      const track = getCurrentTrack();
      if (!container) return;

      if (!track) {
        container.innerHTML =
          '<div class="lyrics-empty"><p>Select a track to explore its song &amp; singer story.</p></div>';
        return;
      }

      if (isRadioTrack(track)) {
        const st = track.station;
        container.innerHTML =
          '<div class="radio-story">' +
          '<img class="radio-story-art" alt="" width="88" height="88" />' +
          '<div class="radio-story-text"><h3></h3><p class="radio-story-meta"></p><p class="radio-story-desc"></p>' +
          '<a class="btn btn-xs btn-secondary" target="_blank" rel="noopener noreferrer">Visit station website</a></div></div>';
        container.querySelector(".radio-story-art").src = track.coverUrl;
        container.querySelector("h3").textContent = st.name;
        container.querySelector(".radio-story-meta").textContent =
          st.location + " · " + st.codec + " " + st.bitrate + " kbps · Live";
        container.querySelector(".radio-story-desc").textContent = st.description;
        const link = container.querySelector("a");
        if (st.homepage) link.href = st.homepage;
        else link.remove();
        return;
      }

      const story = track.story || {};
      const isLoading = state.storyLoadingTrackId === track.id;

      container.innerHTML = "";

      const bar = document.createElement("div");
      bar.className = "story-actions-bar";
      bar.innerHTML =
        '<button type="button" class="btn btn-xs btn-primary" id="btnFetchStory">' +
        (isLoading ? "Searching..." : story.fetchedAt ? "Refresh Story" : "Find Song & Singer Story") +
        "</button>" +
        '<button type="button" class="btn btn-xs btn-secondary" id="btnSaveStoryTxt">Save .txt</button>' +
        '<button type="button" class="btn btn-xs btn-secondary" id="btnStoryWeb">Search Web</button>' +
        '<button type="button" class="btn btn-xs btn-ghost" id="btnStoryViewHistory">History</button>' +
        (story.fetchedAt ? '<button type="button" class="btn btn-xs btn-ghost" id="btnClearStory">Clear story</button>' : "") +
        (story.fetchedAt ? '<span class="mini-tag has-lyrics">Saved offline ✓</span>' : "");
      container.appendChild(bar);

      // Which song the story was matched to, with a way to correct it
      if (!isLoading && story.fetchedAt && !story.cleared) {
        const m = story.match;
        const info = document.createElement("div");
        info.className = "story-match" + (story.ambiguous && !story.pinned ? " is-warning" : "");
        const text = document.createElement("p");
        text.className = "story-match-text";
        const describe = (x) =>
          x.trackName +
          " — " +
          x.artistName +
          (x.collectionName ? " · " + cleanFilmName(x.collectionName) : "") +
          (x.year ? " (" + x.year + ")" : "");
        if (story.ambiguous && !story.pinned) {
          text.textContent =
            story.ambiguous +
            " different songs share this name. Showing " +
            (m ? describe(m) : "one of them") +
            ". Is it the right one?";
        } else if (m) {
          text.textContent = (story.pinned ? "Your choice: " : "Matched to: ") + describe(m);
        } else {
          text.textContent = story.noInfo
            ? "No info found for this song."
            : "Not matched to a specific recording.";
        }
        info.appendChild(text);
        if (!storyFinder || storyFinder.trackId !== track.id) {
          const fix = document.createElement("button");
          fix.type = "button";
          fix.className = "btn btn-xs btn-secondary";
          fix.textContent = m || story.ambiguous ? "Wrong song? Find the right one" : "Find the right song";
          fix.addEventListener("click", () => openStoryFinder(track));
          info.appendChild(fix);
        }
        container.appendChild(info);
      }

      if (!isLoading && storyFinder && storyFinder.trackId === track.id) {
        container.appendChild(buildStoryFinder(track));
      } else if (!isLoading && !story.fetchedAt) {
        const findBtn = document.createElement("button");
        findBtn.type = "button";
        findBtn.className = "btn btn-xs btn-ghost story-finder-open";
        findBtn.textContent = "Search by singer or film instead";
        findBtn.addEventListener("click", () => openStoryFinder(track));
        container.appendChild(findBtn);
      }

      bar.querySelector("#btnFetchStory").disabled = isLoading;
      const clearBtn = bar.querySelector("#btnClearStory");
      if (clearBtn) {
        clearBtn.addEventListener("click", async () => {
          track.story = { fetchedAt: Date.now(), noInfo: true, cleared: true };
          await saveTrackRecordSafe(track);
          await syncStoryToLinkedFolder(track);
          renderStoryPanel();
          if (state.currentTrackId === track.id) renderNowPlaying();
          showToast("Story cleared");
        });
      }
      bar.querySelector("#btnFetchStory").addEventListener("click", () => fetchSongAndArtistStory(track, false));
      bar.querySelector("#btnSaveStoryTxt").addEventListener("click", async () => {
        const res = await saveLyricsFile(track, " - Info.txt", exportStoryToTxt(track), true);
        if (res.mode !== "cancelled") {
          showToast("Saved " + res.filename);
        }
      });
      bar.querySelector("#btnStoryWeb").addEventListener("click", () => {
        const q = (track.title + " " + (track.artist || "") + " song story meaning").trim();
        window.open("https://www.google.com/search?q=" + encodeURIComponent(q), "_blank", "noopener");
      });
      bar.querySelector("#btnStoryViewHistory").addEventListener("click", () => {
        state.activePlaylistId = "history";
        persistState();
        renderPlaylists();
        renderTrackList();
        if (isPhoneLayout()) setMobileView("library");
      });

      // About the Song Card
      const songCard = document.createElement("div");
      songCard.className = "story-card";
      songCard.innerHTML =
        '<span class="story-card-label">About the Song</span>' +
        '<h4 class="story-card-title">' +
        escapeHtml(track.title) +
        "</h4>" +
        '<p class="story-card-text">' +
        escapeHtml(
          story.songSummary ||
            (story.fetchedAt && !story.cleared
              ? "Wikipedia has no article about this particular song. The film and singer details are below."
              : "No song history fetched yet. Click Find Song & Singer Story to pull a snippet from Wikipedia.")
        ) +
        "</p>" +
        (story.songUrl
          ? '<a class="story-source-link" href="' +
            escapeHtml(story.songUrl) +
            '" target="_blank" rel="noopener">Read full article on Wikipedia ↗</a>'
          : "");
      container.appendChild(songCard);

      // About the Film Card (soundtrack found from the song name)
      if (story.filmName) {
        const filmCard = document.createElement("div");
        filmCard.className = "story-card";
        filmCard.innerHTML =
          '<span class="story-card-label">About the Film</span>' +
          '<h4 class="story-card-title">' + escapeHtml(story.filmName) + "</h4>" +
          '<p class="story-card-text">' +
          escapeHtml(story.filmSummary || "No film article found on Wikipedia yet. Type the film name below to try again.") +
          "</p>" +
          (story.filmUrl
            ? '<a class="story-source-link" href="' + escapeHtml(story.filmUrl) + '" target="_blank" rel="noopener">Read film article on Wikipedia ↗</a>'
            : "");
        container.appendChild(filmCard);
      }

      // About the Singer / Artist Card
      const artistCard = document.createElement("div");
      artistCard.className = "story-card";
      const thumbHtml = story.artistImage
        ? '<img class="story-artist-thumb" src="' + escapeHtml(story.artistImage) + '" alt="" />'
        : "";
      artistCard.innerHTML =
        '<span class="story-card-label">About the Singer / Artist</span>' +
        '<div class="story-artist-header">' +
        thumbHtml +
        '<h4 class="story-card-title">' +
        escapeHtml(story.singerName || track.artist || story.filmSinger || "Unknown Artist") +
        "</h4>" +
        "</div>" +
        '<p class="story-card-text">' +
        escapeHtml(
          story.artistSummary ||
            "No artist bio fetched yet. Click Find Song & Singer Story above to look up the singer."
        ) +
        "</p>" +
        (story.artistUrl
          ? '<a class="story-source-link" href="' +
            escapeHtml(story.artistUrl) +
            '" target="_blank" rel="noopener">Artist page on Wikipedia ↗</a>'
          : "");
      container.appendChild(artistCard);

      // Stats & History Card
      const statsCard = document.createElement("div");
      statsCard.className = "story-card";
      statsCard.innerHTML =
        '<span class="story-card-label">Track Details &amp; Play Stats</span>' +
        '<div class="story-meta-grid">' +
        '<div class="story-stat"><span class="story-stat-k">Album</span><span class="story-stat-v">' +
        escapeHtml(track.album || "—") +
        "</span></div>" +
        '<div class="story-stat"><span class="story-stat-k">Genre / Year</span><span class="story-stat-v">' +
        escapeHtml(
          [story.genre, story.releaseYear].filter(Boolean).join(" · ") || track.format || "—"
        ) +
        "</span></div>" +
        '<div class="story-stat"><span class="story-stat-k">Plays</span><span class="story-stat-v">' +
        (track.playCount || 0) +
        "</span></div>" +
        '<div class="story-stat"><span class="story-stat-k">Last Played</span><span class="story-stat-v">' +
        escapeHtml(track.lastPlayedAt ? formatRelativePlayedAt(track.lastPlayedAt) : "Not yet") +
        "</span></div>" +
        "</div>";
      container.appendChild(statsCard);

      // Personal Note / Liner Note Editor
      const noteCard = document.createElement("div");
      noteCard.className = "story-card";
      noteCard.innerHTML =
        '<span class="story-card-label">Your Liner Note / Memory</span>' +
        '<textarea class="story-note-textarea" placeholder="Add trivia, mood tags, or your own story about this track..."></textarea>' +
        '<div style="display:flex;justify-content:flex-end;">' +
        '<button type="button" class="btn btn-xs btn-secondary">Save Note</button>' +
        "</div>";
      const ta = noteCard.querySelector("textarea");
      ta.value = track.customNote || "";
      noteCard.querySelector("button").addEventListener("click", async () => {
        track.customNote = ta.value.trim();
        await saveTrackRecordSafe(track);
        const syncedFolder = await syncStoryToLinkedFolder(track);
        renderNowPlaying();
        showToast(syncedFolder ? "Liner note saved offline & in folder" : "Liner note saved offline");
      });
      container.appendChild(noteCard);
    }

    // Songs added with Add Files are stored inside the browser. Ask it to keep that storage
    // permanently, otherwise it may clear site data when the disk runs low.
    let persistAsked = false;
    async function requestPersistentStorage() {
      if (persistAsked || !navigator.storage || typeof navigator.storage.persist !== "function") return;
      persistAsked = true;
      try {
        if (!(await navigator.storage.persisted())) await navigator.storage.persist();
      } catch (e) {
        // Not supported or refused: the library still works, it just isn't protected.
      }
    }

    async function saveTrackRecordSafe(track) {
      if (!track || track.isRadio || track.isDemo) return; // stations are never stored in the library
      const hasDirectRef = Boolean(track.fileHandle || (track.localRoot && track.localRel));
      await global.SoundArisStorage.saveTrackRecord({
        id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        format: track.format,
        duration: track.duration,
        favorite: Boolean(track.favorite),
        lyricsRaw: track.lyricsRaw || "",
        lyricsOffset: track.lyricsOffset || 0,
        story: track.story || null,
        customNote: track.customNote || "",
        playCount: track.playCount || 0,
        lastPlayedAt: track.lastPlayedAt || 0,
        blob: hasDirectRef ? null : track.blob || null,
        coverBlob: track.coverBlob || null,
        filename: track.filename || "",
        fileSize: track.fileSize || (track.blob && track.blob.size) || 0,
        fileHandle: track.fileHandle || null,
        dirHandle: track.dirHandle || null,
        rootHandle: track.rootHandle || null,
        localRoot: track.localRoot || "",
        localRel: track.localRel || "",
      });
    }

    async function removeTrackFromActiveView(trackId) {
      const pl = getPlaylist(state.activePlaylistId);
      if (pl.id === "favorites") {
        toggleFavorite(trackId);
        return;
      }
      if (pl.id === "history") {
        state.playHistory = state.playHistory.filter((e) => e.trackId !== trackId);
        persistState();
        renderPlaylists();
        renderTrackList();
        return;
      }

      if (!pl.system) {
        pl.trackIds = pl.trackIds.filter((id) => id !== trackId);
        persistState();
        renderPlaylists();
        renderTrackList();
        return;
      }

      // Delete from library ("All Tracks") with Undo recovery
      const track = state.trackMap.get(trackId);
      if (!track) return;

      const allPl = getPlaylist("all");
      const allIndex = allPl.trackIds.indexOf(trackId);
      const memberPlaylists = state.playlists
        .filter((p) => !p.system && p.trackIds.includes(trackId))
        .map((p) => p.id);
      const removedSnapshot = {
        track: Object.assign({}, track),
        allIndex,
        memberPlaylists,
      };

      if (track.url && track.url.startsWith("blob:")) URL.revokeObjectURL(track.url);
      if (track.decodedWavUrl && track.decodedWavUrl.startsWith("blob:")) {
        URL.revokeObjectURL(track.decodedWavUrl);
      }
      if (track.coverUrl && track.coverUrl.startsWith("blob:")) URL.revokeObjectURL(track.coverUrl);

      state.tracks = state.tracks.filter((t) => t.id !== trackId);
      state.trackMap.delete(trackId);
      for (const p of state.playlists) {
        p.trackIds = p.trackIds.filter((id) => id !== trackId);
      }

      if (!track.isDemo) {
        await global.SoundArisStorage.deleteTrackRecord(trackId);
      }

      if (state.currentTrackId === trackId) {
        pauseAudio();
        audio.removeAttribute("src");
        state.currentTrackId = state.tracks[0] ? state.tracks[0].id : null;
        if (state.currentTrackId) {
          await playTrackById(state.currentTrackId, false);
        }
      }

      persistState();
      renderPlaylists();
      renderTrackList();
      renderNowPlaying();

      showToast('Removed "' + track.title + '"', false, "Undo", async () => {
        const snap = removedSnapshot.track;
        if (state.trackMap.has(snap.id)) return;
        snap.url = snap.blob ? URL.createObjectURL(ensureAudioBlobMime(snap.blob, snap.filename)) : snap.url;
        snap.decodedWavUrl = "";
        snap.coverUrl = snap.coverBlob ? URL.createObjectURL(snap.coverBlob) : snap.coverUrl;
        state.tracks.push(snap);
        state.trackMap.set(snap.id, snap);

        if (removedSnapshot.allIndex >= 0) {
          allPl.trackIds.splice(Math.min(removedSnapshot.allIndex, allPl.trackIds.length), 0, snap.id);
        } else {
          allPl.trackIds.push(snap.id);
        }
        for (const pid of removedSnapshot.memberPlaylists) {
          const targetPl = getPlaylist(pid);
          if (targetPl && !targetPl.trackIds.includes(snap.id)) {
            targetPl.trackIds.push(snap.id);
          }
        }
        await saveTrackRecordSafe(snap);
        persistState();
        renderPlaylists();
        renderTrackList();
        if (!state.currentTrackId) {
          await playTrackById(snap.id, false);
        }
      });
    }

    function isJunkImportFile(file) {
      if (!file || !file.name) return true;
      const name = file.name;
      if (name.startsWith("._") || name === ".DS_Store" || name === "Thumbs.db" || name === "desktop.ini") {
        return true;
      }
      if (typeof file.size === "number" && file.size === 0) return true;
      return false;
    }

    function getFolderNameFromItem(item) {
      if (item.folderName) return item.folderName;
      const rel = item.file && item.file.webkitRelativePath;
      if (!rel || typeof rel !== "string") return "";
      const parts = rel.split("/").filter(Boolean);
      if (parts.length >= 2) {
        return parts[parts.length - 2];
      }
      return "";
    }

    function createOrUpdateSavedPlaylist(name, trackIds) {
      const cleanName = (name || "").trim();
      if (!cleanName || !Array.isArray(trackIds) || trackIds.length === 0) return null;
      let pl = state.playlists.find(
        (p) => !p.system && p.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (!pl) {
        pl = {
          id: "pl-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
          name: cleanName,
          system: false,
          trackIds: [],
        };
        state.playlists.push(pl);
      }
      for (const id of trackIds) {
        if (!pl.trackIds.includes(id)) pl.trackIds.push(id);
      }
      return pl;
    }

    function findExistingTrackMatch(file) {
      const fSize = typeof file.size === "number" ? file.size : -1;
      return state.tracks.find((t) => {
        if (t.isDemo) return false;
        const tSize = t.blob && typeof t.blob.size === "number" ? t.blob.size : -1;
        return t.filename === file.name && (fSize < 0 || tSize < 0 || tSize === fSize);
      });
    }


    // ---- Playlist files (.m3u / .m3u8) ----
    // Reads plain and extended M3U: #PLAYLIST name, #EXTINF "Artist - Title", then the path line.
    function parseM3uEntries(text) {
      const lines = (text || "").replace(/^﻿/, "").split(/\r?\n/);
      const entries = [];
      let name = "";
      let pending = null;
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        if (/^#PLAYLIST:/i.test(line)) {
          name = line.slice(10).trim();
        } else if (/^#EXTINF:/i.test(line)) {
          const comma = line.indexOf(",");
          const label = comma >= 0 ? line.slice(comma + 1).trim() : "";
          const dash = label.indexOf(" - ");
          pending = {
            artist: dash > 0 ? label.slice(0, dash).trim() : "",
            title: dash > 0 ? label.slice(dash + 3).trim() : label,
          };
        } else if (!line.startsWith("#")) {
          const segs = line.replace(/\\/g, "/").split("/");
          let file = segs[segs.length - 1];
          try {
            file = decodeURIComponent(file);
          } catch (_e) {}
          entries.push({
            base: normalizeBaseName(file),
            title: pending ? pending.title : "",
            artist: pending ? pending.artist : "",
          });
          pending = null;
        }
      }
      return { name, entries };
    }

    // Match playlist entries to songs already in the library: file name first, then Artist + Title.
    function matchM3uEntries(entries) {
      const norm = (s) => (s || "").toLowerCase().replace(/\s+/g, " ").trim();
      const ids = [];
      const missing = [];
      for (const en of entries) {
        let tr = state.tracks.find((t) => t.filename && normalizeBaseName(t.filename) === en.base);
        if (!tr && en.title) {
          tr = state.tracks.find(
            (t) => norm(t.title) === norm(en.title) && (!en.artist || norm(t.artist) === norm(en.artist))
          );
        }
        if (!tr && en.base) tr = state.tracks.find((t) => normalizeBaseName(t.title) === en.base);
        if (tr) {
          if (!ids.includes(tr.id)) ids.push(tr.id);
        } else {
          missing.push(en.title || en.base);
        }
      }
      return { ids, missing };
    }

    // Create the playlist, or refresh an existing one of the same name, keeping the file's song order.
    // Create a playlist from a file, or update the one with the same name. An existing playlist is only
    // updated when the file keeps all of its songs; otherwise a new "Name (2)" is made, so nothing is lost.
    function upsertPlaylistInOrder(name, ids) {
      const clean = (name || "").trim() || "Opened Playlist";
      const unique = [...new Set(ids)];
      const custom = state.playlists.filter((p) => !p.system);
      const sameName = custom.find((p) => p.name.toLowerCase() === clean.toLowerCase());
      if (sameName && sameName.trackIds.every((id) => unique.includes(id))) {
        sameName.trackIds = unique;
        return sameName;
      }
      let finalName = clean;
      for (let n = 2; custom.some((p) => p.name.toLowerCase() === finalName.toLowerCase()); n++) {
        finalName = clean + " (" + n + ")";
      }
      const pl = {
        id: "pl-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        name: finalName,
        system: false,
        trackIds: unique,
      };
      state.playlists.push(pl);
      return pl;
    }

    function openPlaylistFromText(text, fileName, quiet) {
      const parsed = parseM3uEntries(text);
      if (parsed.entries.length === 0) {
        if (!quiet) showToast("That playlist file has no songs in it", true);
        return null;
      }
      const { ids, missing } = matchM3uEntries(parsed.entries);
      const fallbackName = (fileName || "").replace(/\.[^.]+$/, "");
      if (ids.length === 0) {
        if (!quiet) {
          showToast(
            "None of the " + parsed.entries.length + " songs in this playlist are in your library yet. " +
              "Add the folder with those songs, then open the playlist again.",
            true
          );
        }
        return null;
      }
      const pl = upsertPlaylistInOrder(parsed.name || fallbackName, ids);
      state.activePlaylistId = pl.id;
      persistState();
      renderPlaylists();
      renderTrackList();
      if (!quiet) {
        if (missing.length === 0) {
          showToast('Opened "' + pl.name + '" (' + ids.length + (ids.length === 1 ? " song)" : " songs)"));
        } else {
          showToast(
            'Opened "' + pl.name + '": ' + ids.length + " of " + parsed.entries.length +
              " songs found. Add the folder with the other " + missing.length +
              " to link them, then open the playlist again.",
            ids.length === 0
          );
        }
      }
      return pl;
    }

    async function openPlaylistFile() {
      if (typeof global.showOpenFilePicker === "function") {
        try {
          const [handle] = await global.showOpenFilePicker({
            multiple: false,
            types: [{ description: "Playlists (.m3u, .m3u8)", accept: { "audio/x-mpegurl": [".m3u", ".m3u8"] } }],
          });
          const file = await handle.getFile();
          openPlaylistFromText(await file.text(), file.name);
        } catch (err) {
          if (!err || err.name !== "AbortError") showToast("Could not open that playlist file", true);
        }
        return;
      }
      $("playlistFileInput").click();
    }

    function getPlaylistTracks(playlist) {
      if (playlist.id === "favorites") return state.tracks.filter((t) => t.favorite);
      if (playlist.id === "history") {
        return state.playHistory.map((h) => state.trackMap.get(h.trackId)).filter(Boolean);
      }
      return playlist.trackIds.map((id) => state.trackMap.get(id)).filter(Boolean);
    }

    // Save a playlist as a standard extended .m3u8 that VLC, Winamp, foobar2000, Poweramp, etc. open.
    //  1) Songs streamed from one PC folder: written into that folder with relative paths.
    //  2) Songs all from one folder added with Add Folder: written into that folder.
    //  3) Otherwise a Save dialog opens next to the first song; 4) or a download.
    async function savePlaylistToFile(playlist) {
      const tracks = getPlaylistTracks(playlist).filter((t) => !t.isDemo);
      if (tracks.length === 0) {
        showToast(
          getPlaylistTracks(playlist).length ? "Sample songs can't be saved to a playlist file" : "This playlist has no songs to save",
          true
        );
        return;
      }
      const filename = playlist.name.replace(/[\\/:*?"<>|]/g, "_") + ".m3u8";

      const root = tracks[0].localRoot;
      if (root && tracks.every((t) => t.localRoot === root && t.localRel)) {
        const content = exportPlaylistAsM3u8(playlist, (t) => t.localRel);
        if (content && (await saveLocalApiFile(root, filename, content))) {
          showToast('Saved "' + filename + '" in your music folder');
          return;
        }
      }

      const dir = tracks[0].dirHandle;
      if (dir && typeof dir.isSameEntry === "function") {
        let sameFolder = true;
        for (const t of tracks) {
          if (!t.dirHandle || !(await dir.isSameEntry(t.dirHandle).catch(() => false))) {
            sameFolder = false;
            break;
          }
        }
        if (sameFolder) {
          const content = exportPlaylistAsM3u8(playlist);
          if (content && (await writeFileToDirectoryHandle(dir, filename, content))) {
            showToast('Saved "' + filename + '" next to the songs');
            return;
          }
        }
      }

      const content = exportPlaylistAsM3u8(playlist);
      if (!content) return;
      if (typeof global.showSaveFilePicker === "function") {
        const startIn = tracks[0].fileHandle || tracks[0].dirHandle || "music";
        try {
          const handle = await global.showSaveFilePicker({
            suggestedName: filename,
            startIn,
            types: [{ description: "Playlist (.m3u8)", accept: { "audio/x-mpegurl": [".m3u8"] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(content);
          await writable.close();
          showToast('Saved "' + (handle.name || filename) + '". Open it anytime with Open in the sidebar');
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }
      downloadTextFile(filename, content);
      showToast("Downloaded " + filename);
    }

    // "Save as Playlist": turn what's on screen (All Tracks, Favorites, History, or search results) into a playlist
    function openSaveAsPlaylistModal() {
      const ids = [...new Set(getVisibleTracks().map((t) => t.id))]; // History lists a song once per play
      if (ids.length === 0) {
        showToast("Nothing to save. This view has no songs", true);
        return;
      }
      const pl = getPlaylist(state.activePlaylistId);
      const q = state.searchQuery.trim();
      openPlaylistModal("saveAs");
      $("playlistNameInput").value = q ? q.charAt(0).toUpperCase() + q.slice(1) : pl.id === "all" ? "My Mix" : pl.name + " Mix";
      $("playlistNameInput").select();
      state.saveAsTrackIds = ids;
    }

    function formatTotalDuration(seconds) {
      const s = Math.round(seconds || 0);
      if (s <= 0) return "";
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      if (h > 0) return h + " hr " + m + " min";
      if (m > 0) return m + " min";
      return s + " sec";
    }

    async function handleImportedFiles(fileList, sourceType) {
      const items = Array.from(fileList || []).map((file) => ({
        file,
        dirHandle: null,
        folderName: "",
      }));
      return handleImportedItems(items, sourceType || "files");
    }

    async function handleImportedItems(items, sourceType) {
      if (!items || items.length === 0) return;

      const audioItems = [];
      const lyricsItems = [];
      const m3uItems = [];
      const storyItems = [];

      for (const item of items) {
        const f = item && item.file;
        if (isJunkImportFile(f)) continue;
        const ext = getExtension(f.name);
        if (f.name.toLowerCase().endsWith(".story.json")) {
          storyItems.push(item);
        } else if (LYRICS_EXTENSIONS.has(ext)) {
          lyricsItems.push(item);
        } else if (ext === ".m3u" || ext === ".m3u8") {
          m3uItems.push(item);
        } else if (AUDIO_EXTENSIONS.has(ext) || (f.type && f.type.startsWith("audio/"))) {
          audioItems.push(item);
        }
      }

      // Only playlist files were added: open them against the current library
      if (m3uItems.length > 0 && audioItems.length === 0 && lyricsItems.length === 0 && storyItems.length === 0) {
        for (const mi of m3uItems) {
          try {
            openPlaylistFromText(await mi.file.text(), mi.file.name);
          } catch (_err) {
            showToast("Could not read " + mi.file.name, true);
          }
        }
        return;
      }

      // Read any lyrics and .story.json files first so we can auto-pair by basename
      const lyricsByBase = new Map();
      for (const li of lyricsItems) {
        try {
          const text = await li.file.text();
          lyricsByBase.set(normalizeBaseName(li.file.name), text);
        } catch (_err) {
          // Ignore unreadable text file
        }
      }
      const storiesByBase = new Map();
      for (const si of storyItems) {
        try {
          const parsedStory = JSON.parse(await si.file.text());
          const storyBase = si.file.name.replace(/\.story\.json$/i, "").trim().toLowerCase();
          if (storyBase && parsedStory) storiesByBase.set(storyBase, parsedStory);
        } catch (_err) {}
      }

      const addedTracks = [];
      const reusedTracks = [];
      const folderTrackGroups = new Map();
      let failedCount = 0;

      for (const ai of audioItems) {
        const af = ai.file;
        const folderName = getFolderNameFromItem(ai);
        const existing = findExistingTrackMatch(af);

        if (existing) {
          let changed = false;
          if (ai.fileHandle && !existing.fileHandle) {
            existing.fileHandle = ai.fileHandle;
            changed = true;
          }
          if (ai.dirHandle && !existing.dirHandle) {
            existing.dirHandle = ai.dirHandle;
            changed = true;
          }
          if (ai.rootHandle && !existing.rootHandle) {
            existing.rootHandle = ai.rootHandle;
            changed = true;
          }
          const base = normalizeBaseName(af.name);
          if (lyricsByBase.has(base) && !existing.lyricsRaw) {
            existing.lyricsRaw = lyricsByBase.get(base);
            changed = true;
          }
          if (storiesByBase.has(base) && !existing.story) {
            const sp = storiesByBase.get(base);
            if (sp && sp.story) {
              existing.story = sp.story;
              changed = true;
            }
            if (sp && sp.customNote && !existing.customNote) {
              existing.customNote = sp.customNote;
              changed = true;
            }
          }
          await applyPendingBackupToTrack(existing);
          if (changed) await saveTrackRecordSafe(existing);

          if (!getPlaylist(state.activePlaylistId).system) {
            const curPl = getPlaylist(state.activePlaylistId);
            if (!curPl.trackIds.includes(existing.id)) curPl.trackIds.push(existing.id);
          }
          if (folderName) {
            if (!folderTrackGroups.has(folderName)) folderTrackGroups.set(folderName, []);
            folderTrackGroups.get(folderName).push(existing.id);
          }
          reusedTracks.push(existing);
          continue;
        }

        try {
          const meta = await global.SoundArisMetadata.extractMetadata(af, af.name);
          const base = normalizeBaseName(af.name);
          const matchedLyrics = lyricsByBase.get(base) || meta.lyrics || "";
          const matchedStoryPack = storiesByBase.get(base) || null;
          const id = "trk-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
          const normalizedBlob = ensureAudioBlobMime(af, af.name);
          const url = URL.createObjectURL(normalizedBlob);
          const coverUrl = meta.coverBlob ? URL.createObjectURL(meta.coverBlob) : "";

          const track = {
            id,
            title: meta.title,
            artist: meta.artist,
            album: meta.album,
            format: meta.format,
            duration: 0,
            favorite: false,
            isDemo: false,
            filename: af.name,
            fileSize: typeof af.size === "number" ? af.size : 0,
            fileHandle: ai.fileHandle || null,
            dirHandle: ai.dirHandle || null,
            rootHandle: ai.rootHandle || null,
            blob: ai.fileHandle ? null : normalizedBlob,
            url,
            coverBlob: meta.coverBlob || null,
            coverUrl,
            lyricsRaw: matchedLyrics,
            lyricsOffset: 0,
            story: matchedStoryPack && matchedStoryPack.story ? matchedStoryPack.story : null,
            customNote: (matchedStoryPack && matchedStoryPack.customNote) || "",
          };

          state.tracks.push(track);
          state.trackMap.set(track.id, track);
          getPlaylist("all").trackIds.push(track.id);

          if (!getPlaylist(state.activePlaylistId).system) {
            getPlaylist(state.activePlaylistId).trackIds.push(track.id);
          }
          if (folderName) {
            if (!folderTrackGroups.has(folderName)) folderTrackGroups.set(folderName, []);
            folderTrackGroups.get(folderName).push(track.id);
          }

          await applyPendingBackupToTrack(track);
          await saveTrackRecordSafe(track);
          addedTracks.push(track);
        } catch (_err) {
          failedCount++;
        }
      }

      // Parse any imported .m3u / .m3u8 files into saved playlists
      const autoSavedPlaylists = [];
      for (const mi of m3uItems) {
        try {
          // Keep the playlist file's own name and song order
          const parsed = parseM3uEntries(await mi.file.text());
          const { ids } = matchM3uEntries(parsed.entries);
          if (ids.length > 0) {
            const name = parsed.name || mi.file.name.replace(/\.[^.]+$/, "") || "Imported Playlist";
            autoSavedPlaylists.push(upsertPlaylistInOrder(name, ids));
          }
        } catch (_err) {}
      }

      // Auto-create & save playlists for folder selections (like VLC / Poweramp / Foobar)
      const allBatchTracks = addedTracks.concat(reusedTracks);
      if (folderTrackGroups.size > 0) {
        for (const [folderName, ids] of folderTrackGroups.entries()) {
          const pl = createOrUpdateSavedPlaylist(folderName, ids);
          if (pl) autoSavedPlaylists.push(pl);
        }
      } else if (
        sourceType === "files" &&
        allBatchTracks.length >= 2 &&
        getPlaylist(state.activePlaylistId).system
      ) {
        // If multi-file selection shares an album tag, auto-save an album playlist
        const albums = new Set(
          allBatchTracks.map((t) => (t.album || "").trim()).filter(Boolean)
        );
        if (albums.size === 1) {
          const albumName = Array.from(albums)[0];
          const pl = createOrUpdateSavedPlaylist(
            albumName,
            allBatchTracks.map((t) => t.id)
          );
          if (pl) autoSavedPlaylists.push(pl);
        }
      }

      if (autoSavedPlaylists.length > 0) {
        state.activePlaylistId = autoSavedPlaylists[0].id;
      }

      // Attach any standalone dropped lyrics files to existing tracks with matching filename, or current track
      let pairedCount = 0;
      if (lyricsItems.length > 0 && audioItems.length === 0) {
        for (const li of lyricsItems) {
          const lf = li.file;
          const base = normalizeBaseName(lf.name);
          const text = lyricsByBase.get(base);
          if (!text) continue;

          const matched = state.tracks.find(
            (t) =>
              normalizeBaseName(t.filename || t.title) === base ||
              t.title.trim().toLowerCase() === base
          );
          const target = matched || (lyricsItems.length === 1 ? getCurrentTrack() : null);
          if (target) {
            target.lyricsRaw = text;
            await saveTrackRecordSafe(target);
            pairedCount++;
          }
        }
      }

      if (addedTracks.length > 0 || reusedTracks.length > 0 || autoSavedPlaylists.length > 0) {
        persistState();
        renderPlaylists();
        renderTrackList();

        if (addedTracks.length > 0) requestPersistentStorage();

        let msg = "";
        if (autoSavedPlaylists.length > 0) {
          msg =
            autoSavedPlaylists.length === 1
              ? 'Saved playlist "' + autoSavedPlaylists[0].name + '" (' + autoSavedPlaylists[0].trackIds.length + " tracks)"
              : "Saved " + autoSavedPlaylists.length + " folder playlists (" + allBatchTracks.length + " tracks)";
        } else if (addedTracks.length > 0) {
          msg = "Added " + addedTracks.length + (addedTracks.length === 1 ? " track" : " tracks");
          if (reusedTracks.length > 0) msg += " (" + reusedTracks.length + " already in library)";
        } else {
          msg = "All " + reusedTracks.length + " track(s) already in library";
        }
        if (failedCount > 0) msg += " · skipped " + failedCount + " unreadable";

        if (autoSavedPlaylists.length === 0 && allBatchTracks.length >= 2 && getPlaylist(state.activePlaylistId).system) {
          const batchIds = allBatchTracks.map((t) => t.id);
          showToast(msg, false, "Save as Playlist", () => {
            const name = "Selection " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            const pl = createOrUpdateSavedPlaylist(name, batchIds);
            if (pl) {
              state.activePlaylistId = pl.id;
              persistState();
              renderPlaylists();
              renderTrackList();
              showToast('Saved playlist "' + pl.name + '"');
            }
          });
        } else {
          showToast(msg);
        }

        if (!state.currentTrackId && addedTracks.length > 0) {
          await playTrackById(addedTracks[0].id, false);
        } else if (!state.currentTrackId && reusedTracks.length > 0) {
          await playTrackById(reusedTracks[0].id, false);
        } else {
          renderNowPlaying();
        }
        if (isSafari && addedTracks.length > 0) {
          (async () => {
            for (const tr of addedTracks) {
              if (isFlacTrack(tr) && !tr.decodedWavUrl) {
                try {
                  await prepareDecodedWavForTrack(tr);
                } catch (_e) {}
              }
            }
          })();
        }
      } else if (pairedCount > 0) {
        renderTrackList();
        renderNowPlaying();
        showToast("Loaded lyrics for " + pairedCount + (pairedCount === 1 ? " track" : " tracks"));
      } else {
        showToast("No supported audio, playlist (.m3u), or lyrics (.lrc/.txt) files found", true);
      }
    }

    // Playlist Modal Helpers
    function openPlaylistModal(mode, targetId) {
      state.playlistModalMode = mode;
      state.playlistModalTargetId = targetId || null;
      const input = $("playlistNameInput");
      if (mode === "rename" && targetId) {
        $("playlistModalTitle").textContent = "Rename Playlist";
        input.value = getPlaylist(targetId).name;
      } else if (mode === "saveAs") {
        $("playlistModalTitle").textContent = "Save as Playlist";
        input.value = "";
      } else {
        $("playlistModalTitle").textContent = "New Playlist";
        input.value = "";
      }
      $("playlistModal").classList.remove("hidden");
      setTimeout(() => input.focus(), 20);
    }

    function savePlaylistModal() {
      const name = $("playlistNameInput").value.trim();
      if (!name) {
        showToast("Please enter a playlist name", true);
        return;
      }
      if (state.playlistModalMode === "rename" && state.playlistModalTargetId) {
        const pl = getPlaylist(state.playlistModalTargetId);
        if (pl && !pl.system) pl.name = name;
      } else if (state.playlistModalMode === "saveAs") {
        const ids = state.saveAsTrackIds || [];
        const id = "pl-" + Date.now();
        state.playlists.push({ id, name, system: false, trackIds: ids.slice() });
        state.activePlaylistId = id;
        state.searchQuery = "";
        $("searchInput").value = "";
        state.saveAsTrackIds = null;
        showToast('Saved playlist "' + name + '" (' + ids.length + (ids.length === 1 ? " song)" : " songs)"));
      } else {
        const id = "pl-" + Date.now();
        state.playlists.push({ id, name, system: false, trackIds: [] });
        state.activePlaylistId = id;
      }
      $("playlistModal").classList.add("hidden");
      persistState();
      renderPlaylists();
      renderTrackList();
    }

    function openAddToPlaylistModal(trackId) {
      const track = state.trackMap.get(trackId);
      if (!track) return;
      state.addToPlaylistTrackId = trackId;
      $("addToPlaylistTrackName").textContent = track.title + " — " + track.artist;

      const list = $("addToPlaylistList");
      list.innerHTML = "";
      const customPlaylists = state.playlists.filter((p) => !p.system);
      if (customPlaylists.length === 0) {
        list.innerHTML =
          '<p class="modal-sub">No custom playlists yet. Click <strong>+ New</strong> in the sidebar to create one.</p>';
      } else {
        for (const pl of customPlaylists) {
          const has = pl.trackIds.includes(trackId);
          const row = document.createElement("label");
          row.className = "choice-row";
          row.innerHTML =
            "<span>" +
            escapeHtml(pl.name) +
            "</span>" +
            '<input type="checkbox" ' +
            (has ? "checked" : "") +
            " />";
          const chk = row.querySelector("input");
          chk.addEventListener("change", () => {
            if (chk.checked && !pl.trackIds.includes(trackId)) {
              pl.trackIds.push(trackId);
            } else if (!chk.checked) {
              pl.trackIds = pl.trackIds.filter((id) => id !== trackId);
            }
            persistState();
            renderPlaylists();
            renderTrackList();
          });
          list.appendChild(row);
        }
      }
      $("addToPlaylistModal").classList.remove("hidden");
    }

    function getLyricsFilename(track, ext) {
      const base =
        track && track.filename
          ? track.filename.replace(/\.[^.]+$/, "")
          : (track && track.title) || "lyrics";
      return base.replace(/[\\/:*?"<>|]/g, "_") + ext;
    }

    async function ensureDirWritePermission(dirHandle) {
      if (!dirHandle) return false;
      try {
        if (typeof dirHandle.queryPermission === "function") {
          const perm = await dirHandle.queryPermission({ mode: "readwrite" });
          if (perm === "granted") return true;
        }
        if (typeof dirHandle.requestPermission === "function") {
          const req = await dirHandle.requestPermission({ mode: "readwrite" });
          return req === "granted";
        }
        return true;
      } catch (_err) {
        return false;
      }
    }

    async function writeFileToDirectoryHandle(dirHandle, filename, content) {
      const granted = await ensureDirWritePermission(dirHandle);
      if (!granted) return false;
      try {
        const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(content);
        await writable.close();
        return true;
      } catch (_err) {
        return false;
      }
    }

    function getLocalSidecarRel(audioRel, ext) {
      return (audioRel || "").replace(/\.[^./\\]+$/, "") + ext;
    }

    async function saveLocalApiFile(root, rel, content) {
      try {
        const resp = await fetch("/api/local-save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ root, rel, content }),
        });
        return resp.ok;
      } catch (_err) {
        return false;
      }
    }

    async function saveLyricsFile(track, ext, content, allowPicker) {
      const filename = getLyricsFilename(track, ext);
      if (track && track.localRoot && track.localRel) {
        const relSide = getLocalSidecarRel(track.localRel, ext);
        const ok = await saveLocalApiFile(track.localRoot, relSide, content);
        if (ok) return { mode: "folder", filename };
      }
      if (track && track.dirHandle) {
        if (track.rootHandle) await ensureDirWritePermission(track.rootHandle);
        const wrote = await writeFileToDirectoryHandle(track.dirHandle, filename, content);
        if (wrote) {
          return { mode: "folder", filename };
        }
      }
      if (allowPicker && typeof global.showSaveFilePicker === "function") {
        try {
          const handle = await global.showSaveFilePicker({
            suggestedName: filename,
            types: [
              {
                description: ext === ".lrc" ? "Synced Lyrics (.lrc)" : "Plain Text Lyrics (.txt)",
                accept: { "text/plain": [ext] },
              },
            ],
          });
          const writable = await handle.createWritable();
          await writable.write(content);
          await writable.close();
          return { mode: "picker", filename: handle.name || filename };
        } catch (err) {
          if (err && err.name === "AbortError") {
            return { mode: "cancelled", filename };
          }
        }
      }
      downloadTextFile(filename, content);
      return { mode: "download", filename };
    }

    // Save searched lyrics as "<song file name>.lrc" in the song's own folder.
    // 1) Known folder (PC folder stream or a folder added with Add Folder): written silently.
    // 2) Only the audio file is known (Add Files / dropped file): the Save dialog opens
    //    already inside the song's folder with the matching name, so it's one click.
    // 3) Browser has no file access at all: lyrics stay saved inside the app.
    async function saveSearchedLyricsBesideSong(track) {
      const filename = getLyricsFilename(track, ".lrc");
      if (!track || !track.lyricsRaw) return { mode: "app", filename };
      if (await syncLrcToLinkedFolder(track)) return { mode: "folder", filename };
      if (track.fileHandle && typeof global.showSaveFilePicker === "function") {
        try {
          const handle = await global.showSaveFilePicker({
            suggestedName: filename,
            startIn: track.fileHandle,
            types: [{ description: "Synced Lyrics (.lrc)", accept: { "text/plain": [".lrc"] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(global.SoundArisLrc.exportToLrc(track, track.lyricsRaw));
          await writable.close();
          return { mode: "picker", filename: handle.name || filename };
        } catch (err) {
          if (err && err.name === "AbortError") return { mode: "cancelled", filename };
        }
      }
      return { mode: "app", filename };
    }

    async function syncLrcToLinkedFolder(track) {
      if (!track || !track.lyricsRaw) return false;
      const lrcContent = global.SoundArisLrc.exportToLrc(track, track.lyricsRaw);
      if (track.localRoot && track.localRel) {
        const relSide = getLocalSidecarRel(track.localRel, ".lrc");
        const ok = await saveLocalApiFile(track.localRoot, relSide, lrcContent);
        if (ok) return true;
      }
      if (!track.dirHandle) return false;
      if (track.rootHandle) await ensureDirWritePermission(track.rootHandle);
      const filename = getLyricsFilename(track, ".lrc");
      return writeFileToDirectoryHandle(track.dirHandle, filename, lrcContent);
    }

    // rootHandle: the folder the user picked. Asking permission for it once covers every song inside.
    async function collectFilesFromDirectoryHandle(dirHandle, depth, rootHandle) {
      const root = rootHandle || dirHandle;
      if (depth > 8) return [];
      const collected = [];
      for await (const entry of dirHandle.values()) {
        if (entry.kind === "file") {
          const ext = getExtension(entry.name);
          if (
            AUDIO_EXTENSIONS.has(ext) ||
            LYRICS_EXTENSIONS.has(ext) ||
            ext === ".m3u" ||
            ext === ".m3u8" ||
            entry.name.toLowerCase().endsWith(".story.json")
          ) {
            try {
              const file = await entry.getFile();
              collected.push({ file, fileHandle: entry, dirHandle, rootHandle: root, folderName: dirHandle.name });
            } catch (_err) {}
          }
        } else if (entry.kind === "directory") {
          const nested = await collectFilesFromDirectoryHandle(entry, depth + 1, root);
          collected.push.apply(collected, nested);
        }
      }
      return collected;
    }

    function readAllDirectoryEntries(dirReader) {
      return new Promise((resolve) => {
        const all = [];
        function nextBatch() {
          dirReader.readEntries(
            (entries) => {
              if (!entries || entries.length === 0) {
                resolve(all);
              } else {
                all.push.apply(all, entries);
                nextBatch();
              }
            },
            () => resolve(all)
          );
        }
        nextBatch();
      });
    }

    async function collectFilesFromWebkitEntry(entry, parentFolderName, depth) {
      if (!entry || depth > 8) return [];
      if (entry.isFile) {
        return new Promise((resolve) => {
          entry.file(
            (file) => resolve([{ file, dirHandle: null, folderName: parentFolderName || "" }]),
            () => resolve([])
          );
        });
      }
      if (entry.isDirectory) {
        const reader = entry.createReader();
        const children = await readAllDirectoryEntries(reader);
        const out = [];
        for (const child of children) {
          const nested = await collectFilesFromWebkitEntry(child, entry.name, depth + 1);
          out.push.apply(out, nested);
        }
        return out;
      }
      return [];
    }

    async function collectFilesFromDataTransfer(dataTransfer) {
      const items = dataTransfer && dataTransfer.items ? Array.from(dataTransfer.items) : [];
      if (items.length === 0) {
        return {
          items: Array.from((dataTransfer && dataTransfer.files) || []).map((file) => ({
            file,
            dirHandle: null,
            folderName: "",
          })),
          hasFolders: false,
        };
      }

      const collected = [];
      let hasFolders = false;

      // Prefer File System Access handles when supported (supports recursive folder + direct .lrc write)
      if (items[0] && typeof items[0].getAsFileSystemHandle === "function") {
        for (const item of items) {
          if (item.kind !== "file") continue;
          try {
            const handle = await item.getAsFileSystemHandle();
            if (!handle) continue;
            if (handle.kind === "directory") {
              hasFolders = true;
              const nested = await collectFilesFromDirectoryHandle(handle, 0);
              collected.push.apply(collected, nested);
            } else if (handle.kind === "file") {
              const file = await handle.getFile();
              collected.push({ file, fileHandle: handle, dirHandle: null, folderName: "" });
            }
          } catch (_err) {}
        }
        if (collected.length > 0) {
          return { items: collected, hasFolders };
        }
      }

      // Fallback to webkitGetAsEntry for Safari / Firefox folder drag-and-drop
      if (items[0] && typeof items[0].webkitGetAsEntry === "function") {
        for (const item of items) {
          if (item.kind !== "file") continue;
          const entry = item.webkitGetAsEntry();
          if (!entry) continue;
          if (entry.isDirectory) hasFolders = true;
          const nested = await collectFilesFromWebkitEntry(entry, "", 0);
          collected.push.apply(collected, nested);
        }
        if (collected.length > 0) {
          return { items: collected, hasFolders };
        }
      }

      return {
        items: Array.from((dataTransfer && dataTransfer.files) || []).map((file) => ({
          file,
          dirHandle: null,
          folderName: "",
        })),
        hasFolders: false,
      };
    }

    function downloadTextFile(filename, content) {
      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    async function runOnlineLyricsSearch() {
      const q = $("lyricsSearchQueryInput").value.trim();
      const statusEl = $("lyricsSearchStatus");
      const resultsEl = $("lyricsSearchResults");
      if (!q) {
        showToast("Enter a song title or artist to search", true);
        return;
      }
      statusEl.textContent = 'Searching LRCLIB for "' + q + '"...';
      resultsEl.innerHTML = "";
      try {
        let data = [];
        for (const attempt of uniqueQueries([q, cleanSongTitle(q)])) {
          const resp = await fetch("https://lrclib.net/api/search?q=" + encodeURIComponent(attempt));
          if (!resp.ok) throw new Error("HTTP " + resp.status);
          data = await resp.json();
          if (Array.isArray(data) && data.length) break;
        }
        if (!Array.isArray(data) || data.length === 0) {
          statusEl.textContent = "No lyrics found on LRCLIB. Try editing the query or click Web.";
          return;
        }
        const items = data.filter((r) => r && (r.syncedLyrics || r.plainLyrics)).slice(0, 12);
        statusEl.textContent = "Found " + items.length + " result(s). Click Apply to attach to current track:";
        items.forEach((item) => {
          const raw = item.syncedLyrics || item.plainLyrics || "";
          const isSynced = Boolean(item.syncedLyrics);
          const card = document.createElement("div");
          card.className = "lyrics-result-card";
          card.innerHTML =
            '<div class="lyrics-result-head">' +
            "<div>" +
            '<div class="lyrics-result-title">' + escapeHtml(item.trackName || item.name || "Untitled") + "</div>" +
            '<div class="lyrics-result-sub">' + escapeHtml(item.artistName || "Unknown Artist") + (item.albumName ? " · " + escapeHtml(item.albumName) : "") + "</div>" +
            "</div>" +
            '<div style="display:flex;align-items:center;gap:6px;">' +
            '<span class="mini-tag ' + (isSynced ? "has-lyrics" : "") + '">' + (isSynced ? "Synced LRC" : "Plain TXT") + "</span>" +
            '<button type="button" class="btn btn-xs btn-primary">Apply</button>' +
            "</div>" +
            "</div>" +
            '<p class="lyrics-result-preview">' + escapeHtml(raw.slice(0, 220)) + "</p>";
          card.querySelector("button").addEventListener("click", async () => {
            const track = getCurrentTrack();
            if (!track) {
              showToast("Select a track first", true);
              return;
            }
            track.lyricsRaw = raw;
            // Write the file first, while the click still counts as a user gesture
            // (browsers only show the folder-permission prompt during one).
            const saved = await saveSearchedLyricsBesideSong(track);
            await saveTrackRecordSafe(track);
            renderNowPlaying();
            renderTrackList();
            $("lyricsSearchModal").classList.add("hidden");
            if (saved.mode === "folder" || saved.mode === "picker") {
              showToast('Lyrics saved as "' + saved.filename + '" next to the song');
            } else if (saved.mode === "cancelled") {
              showToast("Lyrics applied. File not saved (save dialog cancelled)");
            } else {
              showToast(
                "Lyrics applied & saved in the app. This browser can't reach the song's folder.",
                false,
                "Download .lrc",
                () => downloadTextFile(saved.filename, global.SoundArisLrc.exportToLrc(track, track.lyricsRaw))
              );
            }
          });
          resultsEl.appendChild(card);
        });
      } catch (_err) {
        statusEl.textContent =
          "Could not reach online lyrics service (offline or blocked). Click Web to search in your browser.";
      }
    }

    function openLyricsSearchModal() {
      const track = getCurrentTrack();
      const defaultQ = track
        ? (cleanSongTitle(track.title) + (track.artist && track.artist !== "Unknown Artist" ? " " + track.artist : "")).trim()
        : "";
      $("lyricsSearchQueryInput").value = defaultQ;
      $("lyricsSearchStatus").textContent = defaultQ
        ? "Press Search to look up synced/plain lyrics."
        : "Enter a song title and artist.";
      $("lyricsSearchResults").innerHTML = "";
      $("lyricsSearchModal").classList.remove("hidden");
      setTimeout(() => $("lyricsSearchQueryInput").focus(), 20);
    }

    // Lyrics Editor Modal
    function openLyricsEditorModal() {
      const track = getCurrentTrack();
      if (!track) {
        showToast("Select a track first to edit lyrics", true);
        return;
      }
      $("lyricsEditorTrackLabel").textContent = track.title + " — " + track.artist;
      $("lyricsEditorTextarea").value = track.lyricsRaw || "";
      $("lyricsEditorModal").classList.remove("hidden");
      setTimeout(() => $("lyricsEditorTextarea").focus(), 20);
    }

    function stampTimestampAtCursor() {
      const ta = $("lyricsEditorTextarea");
      const text = ta.value;
      const pos = ta.selectionStart || 0;
      const lineStart = text.lastIndexOf("\n", pos - 1) + 1;
      const lineEndIdx = text.indexOf("\n", pos);
      const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
      const lineText = text.slice(lineStart, lineEnd);

      const stamp = "[" + global.SoundArisLrc.formatTimestamp(audio.currentTime || 0) + "]";
      const cleanedLine = lineText.replace(/^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]\s*/, "");
      const updated = text.slice(0, lineStart) + stamp + cleanedLine + text.slice(lineEnd);
      ta.value = updated;

      // Move cursor to next line for rapid live syncing
      const nextNewline = updated.indexOf("\n", lineStart + stamp.length);
      const nextPos = nextNewline === -1 ? updated.length : nextNewline + 1;
      ta.focus();
      ta.setSelectionRange(nextPos, nextPos);
    }

    function buildLibraryBackupPayload() {
      const exportedTracks = state.tracks.map((t) => ({
        filename: t.filename || "",
        fileSize: t.blob && typeof t.blob.size === "number" ? t.blob.size : 0,
        title: t.title || "",
        artist: t.artist || "",
        album: t.album || "",
        favorite: Boolean(t.favorite),
        lyricsRaw: t.lyricsRaw || "",
        lyricsOffset: t.lyricsOffset || 0,
        story: t.story || null,
        customNote: t.customNote || "",
        playCount: t.playCount || 0,
        lastPlayedAt: t.lastPlayedAt || 0,
        isDemo: Boolean(t.isDemo),
        demoId: t.isDemo ? t.id : "",
      }));

      const customPlaylists = state.playlists
        .filter((p) => !p.system)
        .map((p) => ({
          name: p.name,
          tracks: p.trackIds
            .map((id) => state.trackMap.get(id))
            .filter(Boolean)
            .map((t) => ({
              filename: t.filename || "",
              fileSize: t.blob && typeof t.blob.size === "number" ? t.blob.size : 0,
              title: t.title || "",
              artist: t.artist || "",
              demoId: t.isDemo ? t.id : "",
            })),
        }));

      const history = state.playHistory
        .map((h) => {
          const t = state.trackMap.get(h.trackId);
          if (!t) return null;
          return {
            playedAt: h.playedAt,
            filename: t.filename || "",
            title: t.title || "",
            artist: t.artist || "",
            demoId: t.isDemo ? t.id : "",
          };
        })
        .filter(Boolean);

      return {
        app: "SoundAris",
        version: 1,
        exportedAt: new Date().toISOString(),
        tracks: exportedTracks,
        playlists: customPlaylists,
        playHistory: history,
      };
    }

    function doesBackupEntryMatchTrack(entry, track) {
      if (!entry || !track) return false;
      if (entry.demoId && track.isDemo && entry.demoId === track.id) return true;
      if (entry.filename && track.filename) {
        if (entry.filename.toLowerCase() === track.filename.toLowerCase()) {
          const tSize = track.blob && typeof track.blob.size === "number" ? track.blob.size : 0;
          if (!entry.fileSize || !tSize || entry.fileSize === tSize) return true;
        }
        if (normalizeBaseName(entry.filename) === normalizeBaseName(track.filename)) return true;
      }
      if (
        entry.title &&
        track.title &&
        entry.title.trim().toLowerCase() === track.title.trim().toLowerCase()
      ) {
        const eArt = (entry.artist || "").trim().toLowerCase();
        const tArt = (track.artist || "").trim().toLowerCase();
        if (!eArt || !tArt || eArt === tArt) return true;
      }
      return false;
    }

    function mergeBackupEntryIntoTrack(entry, track) {
      if (typeof entry.favorite === "boolean") track.favorite = entry.favorite;
      if (entry.lyricsRaw && (!track.lyricsRaw || entry.lyricsRaw.length >= track.lyricsRaw.length)) {
        track.lyricsRaw = entry.lyricsRaw;
      }
      if (typeof entry.lyricsOffset === "number") track.lyricsOffset = entry.lyricsOffset;
      if (entry.story) {
        track.story = Object.assign({}, track.story || {}, entry.story);
      }
      if (entry.customNote && !track.customNote) track.customNote = entry.customNote;
      if (typeof entry.playCount === "number" && entry.playCount > (track.playCount || 0)) {
        track.playCount = entry.playCount;
      }
      if (typeof entry.lastPlayedAt === "number" && entry.lastPlayedAt > (track.lastPlayedAt || 0)) {
        track.lastPlayedAt = entry.lastPlayedAt;
      }
    }

    async function applyPendingBackupToTrack(track) {
      const pending = global.SoundArisStorage.loadPendingBackup();
      if (!pending) return;

      let changed = false;
      if (Array.isArray(pending.tracks)) {
        const remaining = [];
        for (const entry of pending.tracks) {
          if (doesBackupEntryMatchTrack(entry, track)) {
            mergeBackupEntryIntoTrack(entry, track);
            changed = true;
          } else {
            remaining.push(entry);
          }
        }
        pending.tracks = remaining;
      }

      if (Array.isArray(pending.playlists)) {
        for (const plSpec of pending.playlists) {
          if (!plSpec || !Array.isArray(plSpec.tracks)) continue;
          const match = plSpec.tracks.some((ref) => doesBackupEntryMatchTrack(ref, track));
          if (match) {
            createOrUpdateSavedPlaylist(plSpec.name, [track.id]);
            changed = true;
          }
        }
      }

      if (changed) {
        if (
          (!pending.tracks || pending.tracks.length === 0) &&
          (!pending.playlists || pending.playlists.length === 0)
        ) {
          global.SoundArisStorage.savePendingBackup(null);
        } else {
          global.SoundArisStorage.savePendingBackup(pending);
        }
      }
    }

    async function applyBackupPayload(payload) {
      if (!payload || typeof payload !== "object" || !Array.isArray(payload.tracks)) {
        throw new Error("Invalid SoundAris backup file");
      }

      let matchedTracks = 0;
      const unmatchedEntries = [];

      for (const entry of payload.tracks) {
        const found = state.tracks.find((t) => doesBackupEntryMatchTrack(entry, t));
        if (found) {
          mergeBackupEntryIntoTrack(entry, found);
          await saveTrackRecordSafe(found);
          matchedTracks++;
        } else if (!entry.isDemo) {
          unmatchedEntries.push(entry);
        }
      }

      let restoredPlaylists = 0;
      const pendingPlaylists = [];
      if (Array.isArray(payload.playlists)) {
        for (const plSpec of payload.playlists) {
          if (!plSpec || !plSpec.name || !Array.isArray(plSpec.tracks)) continue;
          const ids = [];
          const missingRefs = [];
          for (const ref of plSpec.tracks) {
            const tr = state.tracks.find((t) => doesBackupEntryMatchTrack(ref, t));
            if (tr && !ids.includes(tr.id)) ids.push(tr.id);
            else if (!tr && !ref.demoId) missingRefs.push(ref);
          }
          if (ids.length > 0) {
            createOrUpdateSavedPlaylist(plSpec.name, ids);
            restoredPlaylists++;
          }
          if (missingRefs.length > 0) {
            pendingPlaylists.push({ name: plSpec.name, tracks: missingRefs });
          }
        }
      }

      if (Array.isArray(payload.playHistory)) {
        for (const h of payload.playHistory) {
          const tr = state.tracks.find((t) => doesBackupEntryMatchTrack(h, t));
          if (tr && !state.playHistory.some((x) => x.trackId === tr.id && x.playedAt === h.playedAt)) {
            state.playHistory.push({ trackId: tr.id, playedAt: h.playedAt || Date.now() });
          }
        }
        state.playHistory.sort((a, b) => b.playedAt - a.playedAt);
        if (state.playHistory.length > 100) state.playHistory.length = 100;
      }

      if (unmatchedEntries.length > 0 || pendingPlaylists.length > 0) {
        global.SoundArisStorage.savePendingBackup({
          tracks: unmatchedEntries,
          playlists: pendingPlaylists,
        });
      } else {
        global.SoundArisStorage.savePendingBackup(null);
      }

      persistState();
      renderPlaylists();
      renderTrackList();
      renderNowPlaying();

      return {
        matchedTracks,
        unmatchedCount: unmatchedEntries.length,
        restoredPlaylists,
      };
    }

    // Extended M3U8 (UTF-8): #EXTM3U header, #PLAYLIST name, then per song
    // #EXTINF:<seconds>,<Artist> - <Title>, #EXTALB/#EXTART tags, and the file path.
    // pathFor(track) lets the caller write folder-relative paths; default is the file name.
    function exportPlaylistAsM3u8(playlist, pathFor) {
      const tracks = getPlaylistTracks(playlist).filter((t) => !t.isDemo);
      if (tracks.length === 0) {
        showToast("Current playlist is empty", true);
        return null;
      }
      const clean = (s) => String(s || "").replace(/[\r\n]+/g, " ").trim();
      const lines = ["#EXTM3U", "#PLAYLIST:" + clean(playlist.name)];
      for (const t of tracks) {
        const dur = t.duration ? Math.round(t.duration) : -1;
        lines.push("#EXTINF:" + dur + "," + clean(t.artist || "Unknown Artist") + " - " + clean(t.title || "Track"));
        if (t.album) lines.push("#EXTALB:" + clean(t.album));
        if (t.artist) lines.push("#EXTART:" + clean(t.artist));
        const path = (pathFor && pathFor(t)) || t.filename || clean(t.title) + "." + (t.format || "mp3").toLowerCase();
        lines.push(path);
      }
      return lines.join("\n") + "\n";
    }

    async function syncAllLibraryToFolder() {
      if (typeof global.showDirectoryPicker !== "function") {
        showToast("Direct folder sync requires Chrome, Edge, or Brave over HTTP/HTTPS", true);
        return;
      }
      try {
        const dirHandle = await global.showDirectoryPicker({ mode: "readwrite" });
        let wroteCount = 0;
        for (const t of state.tracks) {
          if (t.isDemo) continue;
          if (!t.dirHandle) t.dirHandle = dirHandle;
          if (t.lyricsRaw) {
            const lrcOk = await writeFileToDirectoryHandle(
              t.dirHandle,
              getLyricsFilename(t, ".lrc"),
              global.SoundArisLrc.exportToLrc(t, t.lyricsRaw)
            );
            if (lrcOk) wroteCount++;
          }
          if (t.story || t.customNote) {
            const storyOk = await writeFileToDirectoryHandle(
              t.dirHandle,
              getLyricsFilename(t, ".story.json"),
              JSON.stringify(
                {
                  title: t.title,
                  artist: t.artist,
                  album: t.album,
                  story: t.story || null,
                  customNote: t.customNote || "",
                },
                null,
                2
              )
            );
            if (storyOk) wroteCount++;
          }
          await saveTrackRecordSafe(t);
        }

        for (const pl of state.playlists.filter((p) => !p.system)) {
          const m3u = exportPlaylistAsM3u8(pl);
          if (m3u) {
            const m3uName = pl.name.replace(/[\\/:*?"<>|]/g, "_") + ".m3u8";
            const ok = await writeFileToDirectoryHandle(dirHandle, m3uName, m3u);
            if (ok) wroteCount++;
          }
        }
        showToast("Synced " + wroteCount + " lyrics, story, and playlist file(s) to folder");
      } catch (err) {
        if (err && err.name === "AbortError") return;
        showToast("Could not write to folder — try Export Backup (.soundaris.json) instead", true);
      }
    }

    function applyTheme(theme) {
      state.theme = theme === "dark" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", state.theme);
      syncThemeColor();
      visualizer.redraw();
    }

    // Browser / installed-app title bar colour follows the top bar of the active theme.
    function syncThemeColor() {
      const metaTheme = $("metaThemeColor");
      if (!metaTheme) return;
      const solid = (el) => {
        if (!el) return null;
        const c = getComputedStyle(el).backgroundColor;
        const m = /^rgba?\(([^)]+)\)$/.exec(c);
        if (!m) return null;
        const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        return parts.length > 3 && parts[3] < 0.95 ? null : c;
      };
      metaTheme.setAttribute(
        "content",
        solid(document.querySelector(".topbar")) ||
          solid(document.querySelector(".app-shell")) ||
          solid(document.body) ||
          (state.theme === "dark" ? "#141923" : "#f3f5f8")
      );
    }
    new MutationObserver(syncThemeColor).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-light-theme"],
    });

    function bindEvents() {
      // Feature-detect folder picking (directory picker or webkitdirectory)
      const folderTest = document.createElement("input");
      if (typeof global.showDirectoryPicker !== "function" && !("webkitdirectory" in folderTest)) {
        $("btnAddFolder").classList.add("hidden");
      }

      // Deck style selector
      $("deckStyleSelect").addEventListener("change", (e) => {
        applyDeckStyle(e.target.value);
        persistState();
      });
      $("btnCycleDeckStyle").addEventListener("click", () => {
        const nextIdx = (DECK_STYLES.indexOf(state.deckStyle) + 1) % DECK_STYLES.length;
        applyDeckStyle(DECK_STYLES[nextIdx]);
        persistState();
      });

      // Mobile navigation & mini-player (Android / <= 760px)
      document.querySelectorAll("#mobileNavBar .mobile-nav-btn").forEach((btn) => {
        btn.addEventListener("click", () => setMobileView(btn.dataset.mobileView));
      });
      $("mobileMiniTap").addEventListener("click", () => setMobileView("player"));
      $("topbarMore").addEventListener("click", (event) => {
        if (event.target instanceof Element && event.target.closest("button")) {
          $("topbarMore").open = false;
        }
      });
      $("btnMiniPlayPause").addEventListener("click", togglePlayPause);
      $("btnMiniPrev").addEventListener("click", playPrev);
      $("btnMiniNext").addEventListener("click", () => playNext(false));

      // Media Session controls (Android lock screen / notification / headset buttons)
      if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
        const handlers = {
          play: () => playCurrentAudio(),
          pause: () => pauseAudio(),
          previoustrack: () => playPrev(),
          nexttrack: () => playNext(false),
          seekbackward: (details) => {
            const offset = (details && details.seekOffset) || 10;
            audio.currentTime = Math.max(0, (audio.currentTime || 0) - offset);
            updateMediaSessionPosition();
          },
          seekforward: (details) => {
            const offset = (details && details.seekOffset) || 10;
            audio.currentTime = Math.min(audio.duration || 0, (audio.currentTime || 0) + offset);
            updateMediaSessionPosition();
          },
          seekto: (details) => {
            if (details && Number.isFinite(details.seekTime)) {
              audio.currentTime = details.seekTime;
              updateMediaSessionPosition();
            }
          },
        };
        for (const [action, fn] of Object.entries(handlers)) {
          try {
            navigator.mediaSession.setActionHandler(action, fn);
          } catch (_err) {}
        }
      }
      // File inputs (use File System Access API when supported to avoid "Upload files" prompts & avoid copying blobs)
      async function pickFilesDirectly() {
        if (typeof global.showOpenFilePicker === "function") {
          try {
            const handles = await global.showOpenFilePicker({
              multiple: true,
              types: [
                {
                  description: "Audio, Lyrics & Playlist Files",
                  accept: {
                    "audio/*": [".mp3", ".wav", ".flac", ".ogg", ".opus", ".m4a", ".aac", ".webm", ".aiff"],
                    "text/plain": [".lrc", ".txt", ".m3u", ".m3u8"],
                  },
                },
              ],
            });
            const items = [];
            for (const fh of handles) {
              const file = await fh.getFile();
              items.push({ file, fileHandle: fh, dirHandle: null, folderName: "" });
            }
            await handleImportedItems(items, "files");
            return;
          } catch (err) {
            if (err && err.name === "AbortError") return;
          }
        }
        $("fileInput").click();
      }

      $("btnAddFiles").addEventListener("click", pickFilesDirectly);
      $("btnEmptyAddFiles").addEventListener("click", pickFilesDirectly);
      $("btnAddFolder").addEventListener("click", async () => {
        // Desktop app: the Windows folder dialog, then songs stream straight from that folder
        // through the app's own local service (no copying, no browser permission prompts).
        const desktop = global.soundarisDesktop;
        if (desktop && typeof desktop.pickFolder === "function") {
          try {
            const folderPath = await desktop.pickFolder();
            if (folderPath) await loadPcFolderDirect(folderPath);
            return;
          } catch (_err) {
            // Older desktop build without the folder dialog: use the browser picker below
          }
        }
        if (typeof global.showDirectoryPicker === "function") {
          try {
            // Read-only here: adding music shouldn't ask to edit files. Edit permission is
            // requested later, only when something is saved into the folder (lyrics, playlists).
            const dirHandle = await global.showDirectoryPicker({ mode: "read" });
            const items = await collectFilesFromDirectoryHandle(dirHandle, 0);
            await handleImportedItems(items, "folder");
            return;
          } catch (err) {
            if (err && err.name === "AbortError") return;
            // Fall back to standard folder input if blocked (e.g., file:// origin)
          }
        }
        $("folderInput").click();
      });
      $("fileInput").addEventListener("change", (e) => {
        handleImportedFiles(e.target.files, "files");
        e.target.value = "";
      });
      $("folderInput").addEventListener("change", (e) => {
        handleImportedFiles(e.target.files, "folder");
        e.target.value = "";
      });

      $("lyricsFileInput").addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        if (!file) return;
        const track = getCurrentTrack();
        if (!track) {
          showToast("Select a track first before loading lyrics", true);
          return;
        }
        try {
          track.lyricsRaw = await file.text();
          await saveTrackRecordSafe(track);
          renderNowPlaying();
          renderTrackList();
          showToast("Loaded lyrics from " + file.name);
        } catch (_err) {
          showToast("Could not read lyrics file", true);
        }
      });

      // Global Drag & Drop for files
      let dragDepth = 0;
      window.addEventListener("dragenter", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
          dragDepth++;
          $("dropZoneOverlay").classList.remove("hidden");
        }
      });
      window.addEventListener("dragleave", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
          dragDepth = Math.max(0, dragDepth - 1);
          if (dragDepth === 0) $("dropZoneOverlay").classList.add("hidden");
        }
      });
      window.addEventListener("dragover", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
          e.preventDefault();
        }
      });
      window.addEventListener("drop", async (e) => {
        // Only real files from the PC; song rows dragged inside the app carry text, not files
        if (state.dragTrackId || !e.dataTransfer || !Array.from(e.dataTransfer.types).includes("Files")) return;
        if ((e.dataTransfer.items && e.dataTransfer.items.length > 0) || (e.dataTransfer.files && e.dataTransfer.files.length > 0)) {
          e.preventDefault();
          dragDepth = 0;
          $("dropZoneOverlay").classList.add("hidden");
          const result = await collectFilesFromDataTransfer(e.dataTransfer);
          await handleImportedItems(result.items, result.hasFolders ? "folder" : "files");
        }
      });

      // Topbar
      $("searchInput").addEventListener("input", (e) => {
        state.searchQuery = e.target.value;
        renderTrackList();
      });
      $("btnThemeToggle").addEventListener("click", () => {
        applyTheme(state.theme === "dark" ? "light" : "dark");
        persistState();
      });
      $("btnToggleLyrics").addEventListener("click", () => {
        state.lyricsVisible = !state.lyricsVisible;
        renderControlsState();
        persistState();
      });
      $("btnCloseLyrics").addEventListener("click", () => {
        state.lyricsVisible = false;
        renderControlsState();
        persistState();
      });
      $("btnFormatsInfo").addEventListener("click", () => $("formatsModal").classList.remove("hidden"));
      $("btnCloseFormatsModal").addEventListener("click", () => $("formatsModal").classList.add("hidden"));

      // Desktop app folders: songs stream straight from disk through the app's local service
      // (nothing is copied). Lyrics and stories are saved back into the same folder.
      async function loadPcFolderDirect(dirPath) {
        showToast("Reading folder…");
        try {
          const resp = await fetch("/api/local-scan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ dir: dirPath }),
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || "Could not scan folder");

          const files = Array.isArray(data.files) ? data.files : [];
          const audioEntries = files.filter((f) => f.isAudio);
          if (audioEntries.length === 0) {
            showToast("No songs found in that folder", true);
            return;
          }

          const lyricsByBase = new Map();
          const storiesByBase = new Map();
          for (const f of files) {
            if (f.isAudio) continue;
            const lower = f.name.toLowerCase();
            if (lower.endsWith(".story.json")) {
              try {
                const s = await fetch(f.url).then((r) => (r.ok ? r.json() : null));
                const base = f.name.replace(/\.story\.json$/i, "").trim().toLowerCase();
                if (s && base) storiesByBase.set(base, s);
              } catch (_e) {}
            } else if (LYRICS_EXTENSIONS.has(getExtension(f.name))) {
              try {
                const txt = await fetch(f.url).then((r) => (r.ok ? r.text() : ""));
                if (txt) lyricsByBase.set(normalizeBaseName(f.name), txt);
              } catch (_e) {}
            }
          }

          const folderGroups = new Map();
          let addedCount = 0;
          let firstTrackId = null;

          for (const entry of audioEntries) {
            const existing = state.tracks.find(
              (t) =>
                !t.isDemo &&
                ((t.localRoot === data.root && t.localRel === entry.rel) ||
                  (t.filename === entry.name && (t.fileSize === entry.size || !t.fileSize)))
            );
            if (existing) {
              existing.localRoot = data.root;
              existing.localRel = entry.rel;
              existing.url = entry.url;
              existing.fileSize = entry.size;
              await saveTrackRecordSafe(existing);
              if (!firstTrackId) firstTrackId = existing.id;
              const grp = entry.folderName || data.folderName || "PC Music";
              if (!folderGroups.has(grp)) folderGroups.set(grp, []);
              folderGroups.get(grp).push(existing.id);
              continue;
            }

            let meta = global.SoundArisMetadata.parseFilenameMetadata(entry.name);
            try {
              const headResp = await fetch(entry.url, { headers: { Range: "bytes=0-262143" } });
              if (headResp.ok) {
                const headBlob = await headResp.blob();
                meta = await global.SoundArisMetadata.extractMetadata(headBlob, entry.name);
              }
            } catch (_e) {}

            const base = normalizeBaseName(entry.name);
            const matchedStoryPack = storiesByBase.get(base) || null;
            const id = "trk-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
            const track = {
              id,
              title: meta.title,
              artist: meta.artist,
              album: meta.album,
              format: meta.format,
              duration: 0,
              favorite: false,
              isDemo: false,
              filename: entry.name,
              fileSize: entry.size,
              localRoot: data.root,
              localRel: entry.rel,
              url: entry.url,
              blob: null,
              fileHandle: null,
              dirHandle: null,
              coverBlob: meta.coverBlob || null,
              coverUrl: meta.coverBlob ? URL.createObjectURL(meta.coverBlob) : "",
              lyricsRaw: lyricsByBase.get(base) || meta.lyrics || "",
              lyricsOffset: 0,
              story: matchedStoryPack && matchedStoryPack.story ? matchedStoryPack.story : null,
              customNote: (matchedStoryPack && matchedStoryPack.customNote) || "",
            };
            await applyPendingBackupToTrack(track);
            state.tracks.push(track);
            state.trackMap.set(track.id, track);
            getPlaylist("all").trackIds.push(track.id);
            await saveTrackRecordSafe(track);
            addedCount++;
            if (!firstTrackId) firstTrackId = track.id;

            const grp = entry.folderName || data.folderName || "PC Music";
            if (!folderGroups.has(grp)) folderGroups.set(grp, []);
            folderGroups.get(grp).push(track.id);
          }

          const savedPls = [];
          for (const [grp, ids] of folderGroups.entries()) {
            const pl = createOrUpdateSavedPlaylist(grp, ids);
            if (pl) savedPls.push(pl);
          }
          if (savedPls.length > 0) state.activePlaylistId = savedPls[0].id;

          persistState();
          renderPlaylists();
          renderTrackList();
          showToast('Added folder "' + data.folderName + '" (' + audioEntries.length + " songs, playing from disk)");
          if (!state.currentTrackId && firstTrackId) {
            await playTrackById(firstTrackId, false);
          }
        } catch (err) {
          showToast(err && err.message ? err.message : "Could not read that folder", true);
        }
      }

      $("btnBackupModal").addEventListener("click", () => $("backupModal").classList.remove("hidden"));
      $("btnEqModal").addEventListener("click", () => {
        renderEqStudio();
        $("eqModal").classList.remove("hidden");
      });
      $("btnCloseEqModal").addEventListener("click", () => $("eqModal").classList.add("hidden"));

      function formatDb(val) {
        const n = Math.round(Number(val) || 0);
        return (n > 0 ? "+" : "") + n + " dB";
      }

      function renderEqStudio() {
        const s = dsp.getSettings();
        $("chkDspEnabled").checked = s.enabled;
        $("spatialPresetSelect").value = s.spatialPreset;
        $("sliderSurround").value = s.surround;
        $("valSurround").textContent = s.surround + "%";
        $("sliderAmbience").value = s.ambience;
        $("valAmbience").textContent = s.ambience + "%";
        $("sliderSubBass").value = s.subBass;
        $("valSubBass").textContent = s.subBass + "%";
        $("sliderClarity").value = s.clarity;
        $("valClarity").textContent = s.clarity + "%";
        $("chkVolumeLeveler").checked = s.leveler;
        $("eqPresetSelect").value = s.eqPreset;

        const hasFx =
          s.enabled &&
          (s.spatialPreset !== "off" ||
            s.eqPreset !== "flat" ||
            s.surround > 0 ||
            s.ambience > 0 ||
            s.subBass > 0 ||
            s.clarity > 0 ||
            s.leveler ||
            s.bands.some((b) => Math.abs(b) > 0.05));
        $("btnEqModal").classList.toggle("active", hasFx);

        const container = $("eqBandsContainer");
        if (container.children.length === 0) {
          global.SoundArisDsp.EQ_LABELS.forEach((label, idx) => {
            const band = document.createElement("div");
            band.className = "eq-band";
            band.innerHTML =
              '<span class="eq-band-val" id="eqBandVal-' + idx + '">' + formatDb(s.bands[idx]) + "</span>" +
              '<div class="eq-slider-wrap">' +
              '<input type="range" class="eq-slider" min="-12" max="12" step="0.5" value="' + s.bands[idx] + '" aria-label="' + label + ' Hz band" />' +
              "</div>" +
              '<span class="eq-band-freq">' + label + "</span>";
            const slider = band.querySelector("input");
            slider.addEventListener("input", () => {
              const cur = dsp.getSettings();
              cur.bands[idx] = Number(slider.value);
              cur.eqPreset = "custom";
              cur.enabled = true;
              dsp.applySettings(cur);
              if (state.isPlaying) dsp.resume();
              $("eqBandVal-" + idx).textContent = formatDb(slider.value);
              $("eqPresetSelect").value = "custom";
              $("chkDspEnabled").checked = true;
              $("btnEqModal").classList.add("active");
              persistState();
            });
            container.appendChild(band);
          });
        } else {
          const sliders = container.querySelectorAll("input.eq-slider");
          sliders.forEach((sl, idx) => {
            sl.value = s.bands[idx];
            const valEl = $("eqBandVal-" + idx);
            if (valEl) valEl.textContent = formatDb(s.bands[idx]);
          });
        }
      }

      $("chkDspEnabled").addEventListener("change", (e) => {
        dsp.applySettings({ enabled: e.target.checked });
        if (e.target.checked && state.isPlaying) dsp.resume();
        renderEqStudio();
        persistState();
      });

      $("spatialPresetSelect").addEventListener("change", (e) => {
        const key = e.target.value;
        const preset = global.SoundArisDsp.SPATIAL_PRESETS[key];
        if (preset) {
          dsp.applySettings({
            enabled: true,
            spatialPreset: key,
            surround: preset.surround,
            ambience: preset.ambience,
            subBass: preset.subBass,
            clarity: preset.clarity,
            leveler: preset.leveler,
          });
          if (state.isPlaying) dsp.resume();
          renderEqStudio();
          persistState();
        }
      });

      $("eqPresetSelect").addEventListener("change", (e) => {
        const key = e.target.value;
        const preset = global.SoundArisDsp.EQ_PRESETS[key];
        if (preset) {
          dsp.applySettings({
            enabled: true,
            eqPreset: key,
            bands: preset.bands.slice(),
          });
          if (state.isPlaying) dsp.resume();
          renderEqStudio();
          persistState();
        }
      });

      function bindSpatialSlider(sliderId, field) {
        $(sliderId).addEventListener("input", (e) => {
          const val = Number(e.target.value) || 0;
          const patch = { enabled: true, spatialPreset: "custom" };
          patch[field] = val;
          dsp.applySettings(patch);
          if (state.isPlaying) dsp.resume();
          renderEqStudio();
          persistState();
        });
      }
      bindSpatialSlider("sliderSurround", "surround");
      bindSpatialSlider("sliderAmbience", "ambience");
      bindSpatialSlider("sliderSubBass", "subBass");
      bindSpatialSlider("sliderClarity", "clarity");

      $("chkVolumeLeveler").addEventListener("change", (e) => {
        dsp.applySettings({
          enabled: true,
          spatialPreset: "custom",
          leveler: e.target.checked,
        });
        if (state.isPlaying) dsp.resume();
        renderEqStudio();
        persistState();
      });

      $("btnResetEq").addEventListener("click", () => {
        dsp.applySettings({
          eqPreset: "flat",
          bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
          spatialPreset: "off",
          surround: 0,
          ambience: 0,
          subBass: 0,
          clarity: 0,
          leveler: false,
        });
        renderEqStudio();
        persistState();
        showToast("EQ & Spatial Effects reset to Flat");
      });
      $("btnCloseBackupModal").addEventListener("click", () => $("backupModal").classList.add("hidden"));
      $("btnExportBackup").addEventListener("click", () => {
        const payload = buildLibraryBackupPayload();
        const dateTag = new Date().toISOString().slice(0, 10);
        const filename = "soundaris-backup-" + dateTag + ".soundaris.json";
        downloadTextFile(filename, JSON.stringify(payload, null, 2));
        showToast(
          "Exported " +
            payload.tracks.length +
            " track(s) & " +
            payload.playlists.length +
            " playlist(s) to " +
            filename
        );
      });
      $("btnImportBackup").addEventListener("click", () => $("backupFileInput").click());
      $("backupFileInput").addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        if (!file) return;
        try {
          const payload = JSON.parse(await file.text());
          const res = await applyBackupPayload(payload);
          $("backupModal").classList.add("hidden");
          if (res.unmatchedCount > 0) {
            showToast(
              "Restored " +
                res.matchedTracks +
                " track(s). " +
                res.unmatchedCount +
                " pending track(s) will auto-restore when you add their audio files."
            );
          } else {
            showToast(
              "Restored " +
                res.matchedTracks +
                " track(s) & " +
                res.restoredPlaylists +
                " playlist(s)"
            );
          }
        } catch (_err) {
          showToast("Invalid or corrupted backup file", true);
        }
      });
      $("btnExportM3u").addEventListener("click", () =>
        savePlaylistToFile(getPlaylist(state.activePlaylistId))
      );
      $("btnSyncAllToFolder").addEventListener("click", syncAllLibraryToFolder);

      // Playlists
      $("btnNewPlaylist").addEventListener("click", () => openPlaylistModal("create"));
      $("btnOpenPlaylist").addEventListener("click", openPlaylistFile);
      $("playlistFileInput").addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        if (!file) return;
        try {
          openPlaylistFromText(await file.text(), file.name);
        } catch (_err) {
          showToast("Could not open that playlist file", true);
        }
      });
      $("btnSavePlaylistFile").addEventListener("click", () =>
        savePlaylistToFile(getPlaylist(state.activePlaylistId))
      );
      $("btnSaveAsPlaylist").addEventListener("click", openSaveAsPlaylistModal);
      $("btnRenamePlaylist").addEventListener("click", () =>
        openPlaylistModal("rename", state.activePlaylistId)
      );
      $("btnDeletePlaylist").addEventListener("click", () => {
        const pl = getPlaylist(state.activePlaylistId);
        if (pl.system) return;
        openConfirmModal({
          title: "Delete Playlist",
          message: 'Delete playlist "' + pl.name + '"? Your audio files will remain in All Tracks.',
          confirmLabel: "Delete Playlist",
          onConfirm: () => {
            state.playlists = state.playlists.filter((p) => p.id !== pl.id);
            state.activePlaylistId = "all";
            persistState();
            renderPlaylists();
            renderTrackList();
            showToast('Deleted playlist "' + pl.name + '"');
          },
        });
      });
      $("btnClearPlaylist").addEventListener("click", () => {
        const pl = getPlaylist(state.activePlaylistId);
        if (pl.id === "favorites") {
          const favCount = state.tracks.filter((t) => t.favorite).length;
          if (favCount === 0) return;
          openConfirmModal({
            title: "Clear Favorites",
            message: "Unfavorite all " + favCount + " favorite track(s)?",
            confirmLabel: "Clear Favorites",
            onConfirm: () => {
              state.tracks.forEach((t) => {
                t.favorite = false;
                saveTrackRecordSafe(t);
              });
              persistState();
              renderPlaylists();
              renderTrackList();
              renderNowPlaying();
            },
          });
        } else if (pl.id === "history") {
          if (state.playHistory.length === 0) return;
          openConfirmModal({
            title: "Clear Play History",
            message: "Clear all recently played history entries?",
            confirmLabel: "Clear History",
            onConfirm: () => {
              state.playHistory = [];
              persistState();
              renderPlaylists();
              renderTrackList();
            },
          });
        } else if (!pl.system) {
          if (pl.trackIds.length === 0) return;
          openConfirmModal({
            title: "Remove All Songs",
            message: 'Remove all tracks from "' + pl.name + '"? Tracks remain in All Tracks.',
            confirmLabel: "Remove All Songs",
            onConfirm: () => {
              pl.trackIds = [];
              persistState();
              renderPlaylists();
              renderTrackList();
            },
          });
        } else {
          if (state.tracks.length === 0) return;
          openConfirmModal({
            title: "Clear Entire Library",
            message:
              "Remove all " +
              state.tracks.length +
              " tracks from your library and offline storage? This cannot be undone.",
            confirmLabel: "Clear Library",
            onConfirm: async () => {
              pauseAudio();
              audio.removeAttribute("src");
              for (const t of state.tracks) {
                if (t.url && t.url.startsWith("blob:")) URL.revokeObjectURL(t.url);
                if (t.decodedWavUrl && t.decodedWavUrl.startsWith("blob:")) {
                  URL.revokeObjectURL(t.decodedWavUrl);
                }
              }
              state.tracks = [];
              state.trackMap.clear();
              state.currentTrackId = null;
              state.playHistory = [];
              pl.trackIds = [];
              await global.SoundArisStorage.clearTrackRecords();
              persistState();
              renderPlaylists();
              renderTrackList();
              renderNowPlaying();
              showToast("Library cleared");
            },
          });
        }
      });

      // Confirm Modal Actions
      $("btnCancelConfirmModal").addEventListener("click", () => {
        state.confirmAction = null;
        $("confirmModal").classList.add("hidden");
      });
      $("btnConfirmModalAction").addEventListener("click", async () => {
        const fn = state.confirmAction;
        state.confirmAction = null;
        $("confirmModal").classList.add("hidden");
        if (fn) await fn();
      });

      // Empty library: jump to Online Radio (the Playlists tab on phones)
      $("btnEmptyRadio").addEventListener("click", () => {
        if (isPhoneLayout()) setMobileView("radio");
        const radio = document.querySelector(".radio-section");
        if (radio) radio.scrollIntoView({ behavior: "smooth", block: "start" });
        const first = document.querySelector(".radio-item");
        if (first) first.focus({ preventScroll: true });
      });

      // Phones hide the deck picker: tapping the deck switches its style instead.
      $("deckStage").addEventListener("click", (e) => {
        if (!isPhoneLayout() || e.target.closest("button, a, input, select")) return;
        $("btnCycleDeckStyle").click();
      });

      // Playlist Modal
      $("btnCancelPlaylistModal").addEventListener("click", () =>
        $("playlistModal").classList.add("hidden")
      );
      $("btnSavePlaylistModal").addEventListener("click", savePlaylistModal);
      $("playlistNameInput").addEventListener("keydown", (e) => {
        if (e.key === "Enter") savePlaylistModal();
        if (e.key === "Escape") $("playlistModal").classList.add("hidden");
      });
      $("btnCloseAddToPlaylistModal").addEventListener("click", () =>
        $("addToPlaylistModal").classList.add("hidden")
      );

      // Transport Controls
      $("btnPlayPause").addEventListener("click", togglePlayPause);
      $("btnNext").addEventListener("click", () => playNext(false));
      $("btnPrev").addEventListener("click", playPrev);
      $("btnShuffle").addEventListener("click", () => {
        state.shuffle = !state.shuffle;
        renderControlsState();
        persistState();
      });
      $("btnRepeat").addEventListener("click", () => {
        const order = ["off", "all", "one"];
        state.repeat = order[(order.indexOf(state.repeat) + 1) % order.length];
        renderControlsState();
        persistState();
      });
      $("btnFavoriteCurrent").addEventListener("click", () => {
        if (state.currentTrackId) toggleFavorite(state.currentTrackId);
      });

      // Seek, Volume, Speed, Visualizer
      $("seekBar").addEventListener("input", () => {
        if (isRadioTrack(getCurrentTrack())) {
          $("seekBar").value = 1000; // live: nothing to seek
          return;
        }
        state.isSeeking = true;
        const dur = audio.duration || (getCurrentTrack() && getCurrentTrack().duration) || 0;
        const target = (Number($("seekBar").value) / 1000) * dur;
        $("currentTime").textContent = formatTime(target);
      });
      $("seekBar").addEventListener("change", () => {
        if (isRadioTrack(getCurrentTrack())) {
          state.isSeeking = false;
          return;
        }
        const dur = audio.duration || 0;
        if (dur > 0) {
          audio.currentTime = (Number($("seekBar").value) / 1000) * dur;
          updateActiveLyricHighlight();
        }
        state.isSeeking = false;
      });

      $("volumeSlider").addEventListener("input", (e) => {
        state.volume = Number(e.target.value);
        state.muted = state.volume === 0;
        audio.volume = state.volume;
        audio.muted = state.muted;
        renderControlsState();
        persistState();
      });
      $("btnMute").addEventListener("click", () => {
        state.muted = !state.muted;
        audio.muted = state.muted;
        renderControlsState();
        persistState();
      });
      $("speedSelect").addEventListener("change", (e) => {
        state.speed = Number(e.target.value) || 1;
        if (!isRadioTrack(getCurrentTrack())) audio.playbackRate = state.speed;
        persistState();
      });

      // Visualizer style: remembered between visits
      const vizSelect = $("visualizerModeSelect");
      let savedViz = "bars";
      try {
        savedViz = localStorage.getItem("visualizerMode") || "bars";
      } catch (_e) {}
      visualizer.setMode(savedViz);
      vizSelect.value = visualizer.getMode();
      vizSelect.addEventListener("change", () => {
        visualizer.setMode(vizSelect.value);
        try {
          localStorage.setItem("visualizerMode", visualizer.getMode());
        } catch (_e) {}
      });

      // Lyrics & Story Mode Tabs
      $("btnLyricsModeSynced").addEventListener("click", () => {
        state.lyricsMode = "synced";
        renderControlsState();
        renderLyrics();
        persistState();
      });
      $("btnLyricsModePlain").addEventListener("click", () => {
        state.lyricsMode = "plain";
        renderControlsState();
        renderLyrics();
        persistState();
      });
      $("btnLyricsModeStory").addEventListener("click", () => {
        state.lyricsMode = "story";
        renderControlsState();
        renderStoryPanel();
        persistState();
      });
      $("lyricsModeTabs").addEventListener("keydown", (event) => {
        const tabs = ["btnLyricsModeSynced", "btnLyricsModePlain", "btnLyricsModeStory"].map($);
        const focusedIndex = tabs.indexOf(document.activeElement);
        if (focusedIndex < 0) return;

        let nextIndex;
        if (event.key === "ArrowRight") nextIndex = (focusedIndex + 1) % tabs.length;
        else if (event.key === "ArrowLeft") nextIndex = (focusedIndex - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = tabs.length - 1;
        else return;

        event.preventDefault();
        tabs[nextIndex].focus();
        tabs[nextIndex].click();
      });
      $("btnOpenStoryTab").addEventListener("click", () => {
        state.lyricsVisible = true;
        state.lyricsMode = "story";
        renderControlsState();
        renderStoryPanel();
        persistState();
        if (isPhoneLayout()) setMobileView("lyrics");
      });
      $("btnLyricsOptionsToggle").addEventListener("click", () => {
        $("lyricsOptionsBar").classList.toggle("hidden");
      });
      document.querySelectorAll("#lyricsFontSizeGroup .seg-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.lyricsFontSize = btn.dataset.size;
          renderControlsState();
          persistState();
        });
      });
      $("chkAutoScroll").addEventListener("change", (e) => {
        state.lyricsAutoScroll = e.target.checked;
        persistState();
      });
      $("chkShowTimestamps").addEventListener("change", (e) => {
        state.lyricsShowTimestamps = e.target.checked;
        renderLyrics();
        persistState();
      });

      function adjustLyricsOffset(delta) {
        const track = getCurrentTrack();
        if (!track) return;
        track.lyricsOffset =
          delta === null ? 0 : Math.round(((track.lyricsOffset || 0) + delta) * 10) / 10;
        saveTrackRecordSafe(track);
        renderLyrics();
      }

      $("btnOffsetMinus").addEventListener("click", () => adjustLyricsOffset(-0.5));
      $("btnOffsetPlus").addEventListener("click", () => adjustLyricsOffset(0.5));
      $("btnOffsetReset").addEventListener("click", () => adjustLyricsOffset(null));

      $("btnLoadLyricsFile").addEventListener("click", () => $("lyricsFileInput").click());
      $("btnEditLyrics").addEventListener("click", openLyricsEditorModal);
      $("btnOpenLyricsSearch").addEventListener("click", openLyricsSearchModal);
      $("btnCloseLyricsSearchModal").addEventListener("click", () =>
        $("lyricsSearchModal").classList.add("hidden")
      );
      $("btnRunLyricsSearch").addEventListener("click", runOnlineLyricsSearch);
      $("lyricsSearchQueryInput").addEventListener("keydown", (e) => {
        if (e.key === "Enter") runOnlineLyricsSearch();
      });
      $("btnWebFallbackSearch").addEventListener("click", () => {
        const q = $("lyricsSearchQueryInput").value.trim() || "song lyrics";
        window.open("https://www.google.com/search?q=" + encodeURIComponent(q + " lyrics"), "_blank", "noopener");
      });

      $("lyricsSearchInput").addEventListener("input", (e) => {
        state.lyricsSearchQuery = e.target.value;
        renderLyrics();
      });
      $("lyricsSearchInput").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          jumpToLyricsMatch(e.shiftKey ? -1 : 1);
        }
      });
      $("btnLyricsSearchPrev").addEventListener("click", () => jumpToLyricsMatch(-1));
      $("btnLyricsSearchNext").addEventListener("click", () => jumpToLyricsMatch(1));

      $("btnExportLrc").addEventListener("click", async () => {
        const track = getCurrentTrack();
        if (!track || !track.lyricsRaw) {
          showToast("No lyrics to save for the current track", true);
          return;
        }
        await saveTrackRecordSafe(track);
        const lrcContent = global.SoundArisLrc.exportToLrc(track, track.lyricsRaw);
        const res = await saveLyricsFile(track, ".lrc", lrcContent, true);
        if (res.mode === "folder") {
          showToast("Saved " + res.filename + " in the same folder & offline library");
        } else if (res.mode === "picker") {
          showToast("Saved " + res.filename + " & offline library");
        } else if (res.mode === "download") {
          showToast("Saved offline in app & downloaded " + res.filename);
        }
      });

      $("btnExportTxt").addEventListener("click", async () => {
        const track = getCurrentTrack();
        if (!track || !track.lyricsRaw) {
          showToast("No lyrics to save for the current track", true);
          return;
        }
        await saveTrackRecordSafe(track);
        const txtContent = global.SoundArisLrc.exportToTxt(track, track.lyricsRaw);
        const res = await saveLyricsFile(track, ".txt", txtContent, true);
        if (res.mode === "folder") {
          showToast("Saved " + res.filename + " in the same folder & offline library");
        } else if (res.mode === "picker") {
          showToast("Saved " + res.filename + " & offline library");
        } else if (res.mode === "download") {
          showToast("Saved offline in app & downloaded " + res.filename);
        }
      });

      $("btnEditorDownloadTxt").addEventListener("click", async () => {
        const track = getCurrentTrack();
        const raw = $("lyricsEditorTextarea").value.trim();
        if (!raw) {
          showToast("Lyrics editor is empty", true);
          return;
        }
        const txtContent = global.SoundArisLrc.exportToTxt(track, raw);
        const res = await saveLyricsFile(track, ".txt", txtContent, true);
        if (res.mode !== "cancelled") {
          showToast("Saved " + res.filename);
        }
      });

      // Lyrics Editor Modal
      $("btnStampTimestamp").addEventListener("click", stampTimestampAtCursor);
      $("btnSortTimestamps").addEventListener("click", () => {
        $("lyricsEditorTextarea").value = global.SoundArisLrc.sortLrcText(
          $("lyricsEditorTextarea").value
        );
      });
      $("btnClearLyricsEditor").addEventListener("click", () => {
        $("lyricsEditorTextarea").value = "";
      });
      $("btnCancelLyricsEditor").addEventListener("click", () => {
        $("lyricsEditorModal").classList.add("hidden");
      });
      $("btnSaveLyricsEditor").addEventListener("click", async () => {
        const track = getCurrentTrack();
        if (track) {
          track.lyricsRaw = $("lyricsEditorTextarea").value.trim();
          await saveTrackRecordSafe(track);
          const syncedToDir = await syncLrcToLinkedFolder(track);
          renderNowPlaying();
          renderTrackList();
          showToast(
            syncedToDir
              ? "Lyrics saved offline & updated in folder"
              : "Lyrics saved offline"
          );
        }
        $("lyricsEditorModal").classList.add("hidden");
      });

      // Audio element lifecycle events
      audio.addEventListener("loadedmetadata", () => {
        const track = getCurrentTrack();
        if (isRadioTrack(track)) return;
        if (track && Number.isFinite(audio.duration) && audio.duration > 0) {
          if (Math.abs((track.duration || 0) - audio.duration) > 0.5) {
            track.duration = audio.duration;
            saveTrackRecordSafe(track);
            renderTrackList();
          }
          $("totalTime").textContent = formatTime(audio.duration);
        }
      });

      audio.addEventListener("timeupdate", () => {
        const liveTrack = getCurrentTrack();
        if (isRadioTrack(liveTrack)) {
          // Show how long you've been listening; there's no song position on live radio.
          if (liveTrack._t0 == null) liveTrack._t0 = audio.currentTime || 0;
          const listened = Math.max(0, (audio.currentTime || 0) - liveTrack._t0);
          $("currentTime").textContent = formatTime(listened);
          $("totalTime").textContent = "LIVE";
          $("tapeCounter").textContent =
            String(Math.floor(listened / 60) % 100).padStart(2, "0") + ":" + String(Math.floor(listened % 60)).padStart(2, "0");
          return;
        }
        const dur = audio.duration || 0;
        const formattedCur = formatTime(audio.currentTime);
        if (!state.isSeeking) {
          $("currentTime").textContent = formattedCur;
          $("totalTime").textContent = formatTime(dur);
          $("seekBar").value = dur > 0 ? Math.round((audio.currentTime / dur) * 1000) : 0;
        }
        const mm = String(Math.floor((audio.currentTime || 0) / 60)).padStart(2, "0");
        const ss = String(Math.floor((audio.currentTime || 0) % 60)).padStart(2, "0");
        $("tapeCounter").textContent = mm + ":" + ss;
        updateCassetteTapePhysics(audio.currentTime || 0, dur);
        updateActiveLyricHighlight();
        updateMediaSessionPosition();
      });

      audio.addEventListener("ended", () => playNext(true));

      // Lets decorations react to playback (the heart in the credit line beats while music plays).
      const markPlaying = () => document.documentElement.classList.toggle("is-playing", !audio.paused && !audio.ended);
      ["play", "playing", "pause", "ended", "emptied"].forEach((ev) => audio.addEventListener(ev, markPlaying));
      // Live radio: show "Connecting…" while the stream buffers.
      audio.addEventListener("waiting", () => {
        if (!isRadioTrack(getCurrentTrack())) return;
        state.radioBuffering = true;
        renderNowPlaying();
      });
      audio.addEventListener("playing", () => {
        if (!isRadioTrack(getCurrentTrack())) return;
        radioRetry = 0;
        state.radioBuffering = false;
        renderNowPlaying();
      });

      audio.addEventListener("error", async () => {
        if (!audio.src) return;
        const track = getCurrentTrack();
        if (isRadioTrack(track)) {
          if (!hls) handleRadioFailure(track); // hls.js reports its own errors
          return;
        }
        if (track && !track._fallbackTried && state.isPlaying) {
          const status = await tryFallbackAudioDecode(track);
          if (status === "playing") return;
          if (status === "needs-tap") {
            state.isPlaying = false;
            visualizer.setPlaying(false);
            renderPlayStateIcons();
            showToast("FLAC ready — tap Play to start");
            return;
          }
        }
        state.isPlaying = false;
        visualizer.setPlaying(false);
        renderPlayStateIcons();
      });

      // Close modals on backdrop click
      document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
        backdrop.addEventListener("click", (e) => {
          if (e.target === backdrop) backdrop.classList.add("hidden");
        });
      });

      // Keyboard Shortcuts
      document.addEventListener("keydown", (e) => {
        const tag = (e.target && e.target.tagName) || "";
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

        if (e.code === "Space") {
          e.preventDefault();
          togglePlayPause();
        } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && isRadioTrack(getCurrentTrack())) {
          e.preventDefault(); // live radio can't seek
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          audio.currentTime = Math.min(audio.duration || 0, (audio.currentTime || 0) + 5);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          audio.currentTime = Math.max(0, (audio.currentTime || 0) - 5);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          state.volume = Math.min(1, Math.round((state.volume + 0.05) * 100) / 100);
          state.muted = false;
          audio.volume = state.volume;
          audio.muted = false;
          renderControlsState();
          persistState();
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          state.volume = Math.max(0, Math.round((state.volume - 0.05) * 100) / 100);
          audio.volume = state.volume;
          renderControlsState();
          persistState();
        } else if (e.key.toLowerCase() === "m") {
          $("btnMute").click();
        } else if (e.key.toLowerCase() === "l") {
          $("btnToggleLyrics").click();
        } else if (e.key.toLowerCase() === "n") {
          playNext(false);
        } else if (e.key.toLowerCase() === "p") {
          playPrev();
        } else if (e.key.toLowerCase() === "s") {
          $("btnShuffle").click();
        } else if (e.key.toLowerCase() === "r") {
          $("btnRepeat").click();
        }
      });
    }

    // Lets the View menu (js/layout.js) show or hide lyrics per layout. Saving waits until the
    // library has loaded, so an early call can't overwrite the saved song order.
    let appReady = false;
    global.soundarisLyrics = {
      isVisible: () => state.lyricsVisible,
      setVisible(visible) {
        if (state.lyricsVisible === Boolean(visible)) return;
        state.lyricsVisible = Boolean(visible);
        renderControlsState();
        if (appReady) persistState();
      },
    };

    async function init() {
      renderFormatSupport();
      bindEvents();

      const saved = global.SoundArisStorage.loadAppState();
      if (saved) {
        if (Array.isArray(saved.playlists)) {
          for (const p of saved.playlists) {
            if (p && p.id && !p.system) state.playlists.push(p);
          }
        }
        if (Array.isArray(saved.playHistory)) {
          state.playHistory = saved.playHistory;
        }
        if (saved.activePlaylistId) state.activePlaylistId = saved.activePlaylistId;
        state.shuffle = Boolean(saved.shuffle);
        // "Repeat one" is for the current listen only: a fresh start always moves on to the next song
        if (saved.repeat) state.repeat = saved.repeat === "one" ? "off" : saved.repeat;
        if (typeof saved.volume === "number") state.volume = saved.volume;
        state.muted = Boolean(saved.muted);
        if (typeof saved.speed === "number") state.speed = saved.speed;
        if (saved.themeVersion === 2 && saved.theme) state.theme = saved.theme;
        if (saved.deckStyle) state.deckStyle = saved.deckStyle;
        if (typeof saved.lyricsVisible === "boolean") state.lyricsVisible = saved.lyricsVisible;
        if (saved.lyricsMode) state.lyricsMode = saved.lyricsMode;
        if (saved.lyricsFontSize) state.lyricsFontSize = saved.lyricsFontSize;
        if (typeof saved.lyricsAutoScroll === "boolean") state.lyricsAutoScroll = saved.lyricsAutoScroll;
        if (typeof saved.lyricsShowTimestamps === "boolean") {
          state.lyricsShowTimestamps = saved.lyricsShowTimestamps;
        }
        if (saved.dspSettings) {
          dsp.applySettings(saved.dspSettings);
        }
      }

      const initDsp = dsp.getSettings();
      const hasInitFx =
        initDsp.enabled &&
        (initDsp.spatialPreset !== "off" ||
          initDsp.eqPreset !== "flat" ||
          initDsp.surround > 0 ||
          initDsp.ambience > 0 ||
          initDsp.subBass > 0 ||
          initDsp.clarity > 0 ||
          initDsp.leveler ||
          initDsp.bands.some((b) => Math.abs(b) > 0.05));
      $("btnEqModal").classList.toggle("active", hasInitFx);

      applyTheme(state.theme);
      applyDeckStyle(state.deckStyle);
      setMobileView("player");
      audio.volume = state.volume;
      audio.muted = state.muted;
      audio.playbackRate = state.speed;

      // Load user-saved tracks from IndexedDB (supports direct fileHandle, PC stream, or stored Blob)
      const storedTracks = await global.SoundArisStorage.loadAllTrackRecords();
      const localRootsToVerify = new Set();
      for (const rec of storedTracks) {
        if (!rec || (!rec.blob && !rec.fileHandle && !(rec.localRoot && rec.localRel))) continue;
        const normalizedBlob = rec.blob ? ensureAudioBlobMime(rec.blob, rec.filename) : null;
        let url = "";
        if (rec.localRoot && rec.localRel) {
          localRootsToVerify.add(rec.localRoot);
          url =
            "/api/local-file?root=" +
            encodeURIComponent(rec.localRoot) +
            "&rel=" +
            encodeURIComponent(rec.localRel);
        } else if (normalizedBlob) {
          url = URL.createObjectURL(normalizedBlob);
        }
        const track = {
          id: rec.id,
          title: rec.title,
          artist: rec.artist,
          album: rec.album || "",
          format: rec.format || "AUDIO",
          duration: rec.duration || 0,
          favorite: Boolean(rec.favorite),
          isDemo: false,
          filename: rec.filename || "",
          fileSize: rec.fileSize || (normalizedBlob && normalizedBlob.size) || 0,
          fileHandle: rec.fileHandle || null,
          dirHandle: rec.dirHandle || null,
          rootHandle: rec.rootHandle || null,
          localRoot: rec.localRoot || "",
          localRel: rec.localRel || "",
          blob: normalizedBlob,
          url,
          coverBlob: rec.coverBlob || null,
          coverUrl: rec.coverBlob ? URL.createObjectURL(rec.coverBlob) : "",
          lyricsRaw: rec.lyricsRaw || "",
          lyricsOffset: rec.lyricsOffset || 0,
          story: rec.story || null,
          customNote: rec.customNote || "",
          playCount: rec.playCount || 0,
          lastPlayedAt: rec.lastPlayedAt || 0,
        };
        state.tracks.push(track);
        state.trackMap.set(track.id, track);
      }

      // The local service forgets which folders it may read when the app restarts: re-allow
      // them before anything plays, or the first song from a saved folder would be refused.
      if (localRootsToVerify.size > 0) {
        await Promise.all(
          Array.from(localRootsToVerify).map((lr) =>
            fetch("/api/local-scan", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ dir: lr }),
            }).catch(() => {})
          )
        );
      }

      if (saved && Array.isArray(saved.allOrder)) {
        getPlaylist("all").trackIds = saved.allOrder.filter((id) => state.trackMap.has(id));
      }

      syncAllPlaylistOrder();

      if (!state.playlists.some((p) => p.id === state.activePlaylistId)) {
        state.activePlaylistId = "all";
      }

      renderControlsState();
      renderPlaylists();
      renderTrackList();

      const preferredTrackId =
        saved && saved.currentTrackId && state.trackMap.has(saved.currentTrackId)
          ? saved.currentTrackId
          : state.tracks[0]
            ? state.tracks[0].id
            : null;

      if (preferredTrackId) {
        await playTrackById(preferredTrackId, false);
      } else {
        renderNowPlaying();
      }
      appReady = true;

      // Installed as an app: Chrome grants permanent storage without asking.
      if (state.tracks.some((t) => !t.isDemo) && global.matchMedia && global.matchMedia("(display-mode: standalone)").matches) {
        requestPersistentStorage();
      }

      // Register Service Worker for Android PWA offline/installability when served over HTTP(S)
      if (
        typeof navigator !== "undefined" &&
        "serviceWorker" in navigator &&
        global.location &&
        (global.location.protocol === "http:" || global.location.protocol === "https:")
      ) {
        navigator.serviceWorker.register("sw.js").catch(() => {});
      }
    }

    // Hooks for the Online Radio section (js/radio.js)
    global.soundarisPlayer = { playStation, togglePlayPause, setRadioNowPlaying };

    init();
  }

  document.addEventListener("DOMContentLoaded", createApp);
})(window);
