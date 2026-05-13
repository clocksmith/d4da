import { withChoreography } from "../_shared/choreography.js";
import { synthesizeMovies } from "../_shared/friday-synth-fallback.js";

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function findEffectRequest(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function parseMovies(outcomeEntry) {
  const providerMovies = Array.isArray(outcomeEntry?.outcome?.items) ? outcomeEntry.outcome.items : null;
  if (providerMovies) {
    return {
      movies: providerMovies.map((row, idx) => ({
        id: String(row?.id || row?.movieId || `movie_${idx + 1}`),
        title: String(row?.title || row?.name || `Movie ${idx + 1}`),
        runtimeMinutes: Number(row?.runtimeMinutes),
        genres: Array.isArray(row?.genres) ? row.genres.map((g) => String(g)) : [],
        rating: Number(row?.rating),
        theaterId: String(row?.theaterId || "t_city_center"),
        showtimeIso: String(row?.showtimeIso || "")
      })),
      theaters: Array.isArray(outcomeEntry?.outcome?.theaters)
        ? outcomeEntry.outcome.theaters.map((row) => ({
          id: String(row?.id || ""),
          name: String(row?.name || "")
        }))
        : [{ id: "t_city_center", name: "city center cinema" }]
    };
  }

  const text = String(outcomeEntry?.outcome?.text || "");
  if (!text) return { movies: [], theaters: [] };
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed?.results)) {
      return {
        movies: parsed.results.map((row, idx) => ({
          id: String(row?.trackId || row?.collectionId || `movie_${idx + 1}`),
          title: String(row?.trackName || row?.collectionName || `Movie ${idx + 1}`),
          runtimeMinutes: Number((Number(row?.trackTimeMillis) || 7200000) / 60000),
          genres: [String(row?.primaryGenreName || "movie")],
          rating: 4.0,
          theaterId: "t_city_center",
          showtimeIso: new Date(Date.now() + ((idx + 1) * 30 * 60 * 1000)).toISOString()
        })),
        theaters: [{ id: "t_city_center", name: "city center cinema" }]
      };
    }
    return {
      movies: Array.isArray(parsed?.movies) ? parsed.movies : [],
      theaters: Array.isArray(parsed?.theaters) ? parsed.theaters : []
    };
  } catch {
    return { movies: [], theaters: [] };
  }
}

function formatTime(iso) {
  const t = Date.parse(String(iso || ""));
  if (!Number.isFinite(t)) return "—";
  return new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function statusLabel(outcomeEntry, noun) {
  if (!outcomeEntry) return `${noun}: pending`;
  if (outcomeEntry?.ok === false) return `${noun}: error`;
  const status = Number(outcomeEntry?.outcome?.status);
  if (Number.isFinite(status)) return `${noun}: ${status}`;
  return `${noun}: ok`;
}

function setChip(container, label, value) {
  const chip = el("span");
  chip.style.display = "inline-flex";
  chip.style.alignItems = "center";
  chip.style.gap = "6px";
  chip.style.padding = "4px 8px";
  chip.style.border = "1px solid rgba(233, 238, 247, 0.2)";
  chip.style.borderRadius = "999px";
  chip.style.fontFamily = "var(--font-b)";
  chip.style.fontSize = "11px";
  chip.style.lineHeight = "1";
  chip.textContent = `${label}: ${value}`;
  container.appendChild(chip);
}

const bundle = {
  async deriveOutputs({ node, ctx }) {
    const selection = node?.params?.selection ?? {};
    const movieId = String(selection?.movieId || "");
    const providerReq = findEffectRequest(node, "Provider.Read");
    const fetchReq = findEffectRequest(node, "Net.Fetch");
    const outcomeEntry = providerReq?.effectId
      ? ctx?.outcomesByEffectId?.get?.(providerReq.effectId)
      : (fetchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(fetchReq.effectId) : null);
    const loaded = parseMovies(outcomeEntry);
    const movie = loaded.movies.find((m) => String(m?.id || "") === movieId) || loaded.movies[0] || null;
    const resolvedSelection = movie
      ? {
        ...selection,
        movieId: String(movie?.id || movieId || ""),
        theaterId: String(movie?.theaterId || selection?.theaterId || "t_city_center"),
        showtimeIso: String(movie?.showtimeIso || selection?.showtimeIso || "")
      }
      : (selection || null);
    return {
      selection: resolvedSelection,
      time: resolvedSelection?.showtimeIso ?? null
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Movie selection"));

    const card = el("section");
    card.style.display = "grid";
    card.style.gap = "10px";
    card.style.border = "1px solid rgba(233, 238, 247, 0.18)";
    card.style.borderRadius = "10px";
    card.style.padding = "12px";
    root.appendChild(card);

    const title = el("div");
    title.style.font = "600 16px/1.2 var(--font-a)";
    card.appendChild(title);

    const subtitle = el("div");
    subtitle.style.fontFamily = "var(--font-b)";
    subtitle.style.fontSize = "12px";
    subtitle.style.opacity = "0.82";
    card.appendChild(subtitle);

    const chips = el("div");
    chips.style.display = "flex";
    chips.style.flexWrap = "wrap";
    chips.style.gap = "8px";
    card.appendChild(chips);

    const status = el("div");
    status.style.display = "grid";
    status.style.gridTemplateColumns = "1fr";
    status.style.gap = "6px";
    card.appendChild(status);

    const fetchStatus = el("div", "ui-row");
    const fetchTitle = el("span", "ui-row-title", "Showtimes fetch");
    const fetchMeta = el("span", "ui-row-meta");
    fetchStatus.appendChild(fetchTitle);
    fetchStatus.appendChild(fetchMeta);
    status.appendChild(fetchStatus);

    const saveStatus = el("div", "ui-row");
    const saveTitle = el("span", "ui-row-title", "Selection persist");
    const saveMeta = el("span", "ui-row-meta");
    saveStatus.appendChild(saveTitle);
    saveStatus.appendChild(saveMeta);
    status.appendChild(saveStatus);

    return {
      async update({ node, ctx }) {
        const selection = node?.params?.selection ?? {};
        const movieId = String(selection?.movieId || "");
        const theaterId = String(selection?.theaterId || "");
        const showtimeIso = String(selection?.showtimeIso || "");

        const providerReq = findEffectRequest(node, "Provider.Read");
        const fetchReq = findEffectRequest(node, "Net.Fetch");
        const saveReq = findEffectRequest(node, "Store.Write");
        const fetchOutcomeEntry = providerReq?.effectId
          ? ctx?.outcomesByEffectId?.get?.(providerReq.effectId)
          : (fetchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(fetchReq.effectId) : null);
        const saveOutcomeEntry = saveReq?.effectId ? ctx?.outcomesByEffectId?.get?.(saveReq.effectId) : null;
        // Consume intent signals: density biases list size, viewScope
        // biases how much we display per row, mood biases tone (subtitle
        // color, heading weight). Falls back to defaults when signals
        // are absent (legacy CGs without intentSignals).
        const signals = node?.params?.intentSignals || null;
        const density = String(signals?.density || "normal");
        const viewMode = String(signals?.viewScope?.mode || "default");
        const moods = Array.isArray(signals?.mood) ? signals.mood : [];
        const synthLimit = density === "dense" ? 10 : (density === "sparse" ? 4 : (viewMode === "compact" ? 5 : 8));
        // Visible mood → tone application. Cozy/peaceful warm the
        // subtitle; epic/vibrant emphasize the title; austere/eerie
        // mute the whole tile slightly.
        const isWarm = moods.includes("cozy") || moods.includes("peaceful") || moods.includes("magical");
        const isBold = moods.includes("epic") || moods.includes("vibrant") || moods.includes("energetic");
        const isMuted = moods.includes("austere") || moods.includes("eerie") || moods.includes("ancient");
        if (isWarm) subtitle.style.color = "var(--accent-warm, #f0a060)";
        else if (isMuted) subtitle.style.color = "var(--text-muted, #708090)";
        else subtitle.style.color = "";
        if (isBold) {
          title.style.font = "700 18px/1.2 var(--font-a)";
        } else {
          title.style.font = "600 16px/1.2 var(--font-a)";
        }
        if (isMuted) card.style.opacity = "0.78";
        else card.style.opacity = "1";
        let loaded = parseMovies(fetchOutcomeEntry);
        let usedSynthFallback = false;
        if (!loaded.movies.length) {
          loaded = synthesizeMovies({ seed: String(node?.nodeId || node?.componentId || "movie"), limit: synthLimit });
          usedSynthFallback = true;
        }
        const movie = loaded.movies.find((m) => String(m?.id || "") === movieId) || loaded.movies[0] || null;
        const resolvedMovieId = String(movie?.id || movieId || "");
        const resolvedShowtimeIso = String(movie?.showtimeIso || showtimeIso || "");
        const resolvedTheaterId = String(movie?.theaterId || theaterId || "t_city_center");
        const theater = loaded.theaters.find((t) => String(t?.id || "") === resolvedTheaterId) || null;

        title.textContent = movie?.title || (resolvedMovieId ? `Movie ${resolvedMovieId}` : "Movie not selected");
        subtitle.textContent = movie
          ? `${formatTime(resolvedShowtimeIso)} · ${movie.runtimeMinutes || "?"} min · ${theater?.name || resolvedTheaterId || "theater"}`
          : "Waiting for selected movie details";

        clearEl(chips);
        setChip(chips, "ID", resolvedMovieId || "—");
        setChip(chips, "Genre", Array.isArray(movie?.genres) && movie.genres.length ? movie.genres[0] : "—");
        setChip(chips, "Rating", Number.isFinite(movie?.rating) ? String(movie.rating) : "—");
        setChip(chips, "Showtime", formatTime(resolvedShowtimeIso));

        fetchMeta.textContent = usedSynthFallback ? "fetch: synth" : statusLabel(fetchOutcomeEntry, "fetch");
        saveMeta.textContent = statusLabel(saveOutcomeEntry, "save");
      }
    };
  }
};

export default withChoreography(bundle);
