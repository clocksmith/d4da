import { withChoreography } from "../_shared/choreography.js";
import { synthesizeRoute } from "../_shared/friday-synth-fallback.js";

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function findEffectRequest(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function parseRoutes(outcomeEntry) {
  const providerRoutes = Array.isArray(outcomeEntry?.outcome?.routes) ? outcomeEntry.outcome.routes : null;
  if (providerRoutes) {
    return providerRoutes.filter((row) => row && typeof row === "object");
  }

  const text = String(outcomeEntry?.outcome?.text || "");
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed?.routes)) {
      return parsed.routes.map((route) => {
        const minutes = Number.isFinite(Number(route?.minutes))
          ? Number(route.minutes)
          : Math.round((Number(route?.duration) || 0) / 60);
        const distanceKm = Number.isFinite(Number(route?.distanceKm))
          ? Number(route.distanceKm)
          : Number(((Number(route?.distance) || 0) / 1000).toFixed(1));
        return {
          from: route?.from || "restaurant",
          to: route?.to || "theater",
          mode: route?.mode || "drive",
          minutes,
          distanceKm
        };
      });
    }
    if (Array.isArray(parsed)) return parsed;
    return [];
  } catch {
    return [];
  }
}

function routeSummary(route) {
  if (!route || typeof route !== "object") return "No route data";
  const mode = String(route.mode || "route");
  const minutes = Number(route.minutes);
  const distance = Number(route.distanceKm);
  const mins = Number.isFinite(minutes) ? `${minutes} min` : "time unknown";
  const km = Number.isFinite(distance) ? `${distance.toFixed(1)} km` : "distance unknown";
  return `${mode} · ${mins} · ${km}`;
}

function asObj(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function toVenueList(value) {
  if (Array.isArray(value)) return value.map(asObj).filter(Boolean);
  const one = asObj(value);
  return one ? [one] : [];
}

function resolveVenueInputs(inputs) {
  const all = [
    ...toVenueList(inputs?.restaurant),
    ...toVenueList(inputs?.movie),
    ...toVenueList(inputs?.venues)
  ];
  let restaurant = null;
  let movie = null;
  for (const row of all) {
    if (!restaurant && (row?.restaurantId || row?.cuisine || row?.avgDinnerMinutes)) {
      restaurant = row;
    }
    if (!movie && (row?.movieId || row?.showtimeIso || row?.theaterId || row?.runtimeMinutes)) {
      movie = row;
    }
  }
  if (!restaurant && all.length) restaurant = all[0];
  if (!movie) {
    const fallbackMovie = all.find((row) => row !== restaurant);
    movie = fallbackMovie || null;
  }
  return { restaurant, movie };
}

const bundle = {
  async deriveOutputs({ node, ctx }) {
    const providerReq = findEffectRequest(node, "Provider.Read");
    const fetchReq = findEffectRequest(node, "Net.Fetch");
    const outcomeEntry = providerReq?.effectId
      ? ctx?.outcomesByEffectId?.get?.(providerReq.effectId)
      : (fetchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(fetchReq.effectId) : null);
    const routes = parseRoutes(outcomeEntry);
    return { route: routes[0] || null };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Route status"));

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

    const strip = el("div");
    strip.style.display = "flex";
    strip.style.gap = "8px";
    strip.style.flexWrap = "wrap";
    card.appendChild(strip);

    const routeChip = el("span");
    routeChip.style.display = "inline-flex";
    routeChip.style.alignItems = "center";
    routeChip.style.padding = "4px 8px";
    routeChip.style.border = "1px solid rgba(233, 238, 247, 0.2)";
    routeChip.style.borderRadius = "999px";
    routeChip.style.fontFamily = "var(--font-b)";
    routeChip.style.fontSize = "11px";
    strip.appendChild(routeChip);

    const fetchChip = el("span");
    fetchChip.style.display = "inline-flex";
    fetchChip.style.alignItems = "center";
    fetchChip.style.padding = "4px 8px";
    fetchChip.style.border = "1px solid rgba(233, 238, 247, 0.2)";
    fetchChip.style.borderRadius = "999px";
    fetchChip.style.fontFamily = "var(--font-b)";
    fetchChip.style.fontSize = "11px";
    strip.appendChild(fetchChip);

    const list = el("div");
    list.style.display = "grid";
    list.style.gap = "6px";
    card.appendChild(list);

    return {
      async update({ node, inputs, ctx }) {
        const providerReq = findEffectRequest(node, "Provider.Read");
        const fetchReq = findEffectRequest(node, "Net.Fetch");
        const fetchOutcomeEntry = providerReq?.effectId
          ? ctx?.outcomesByEffectId?.get?.(providerReq.effectId)
          : (fetchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(fetchReq.effectId) : null);
        let routes = parseRoutes(fetchOutcomeEntry);
        let usedSynthFallback = false;
        if (!routes.length) {
          const synth = synthesizeRoute({});
          routes = [{ minutes: synth.etaMinutes, distanceKm: synth.distanceKm, mode: synth.mode }];
          usedSynthFallback = true;
        }
        const topRoute = routes[0] || null;
        const { restaurant, movie } = resolveVenueInputs(inputs);

        title.textContent = Number.isFinite(topRoute?.minutes)
          ? `ETA ${topRoute.minutes} min`
          : "Route pending";
        subtitle.textContent = routeSummary(topRoute);
        routeChip.textContent = `Route: ${routes.length ? routes.length : 0} option(s)`;

        if (usedSynthFallback) fetchChip.textContent = "fetch: synth";
        else if (!fetchOutcomeEntry) fetchChip.textContent = "fetch: pending";
        else if (fetchOutcomeEntry?.ok === false) fetchChip.textContent = "fetch: error";
        else fetchChip.textContent = `fetch: ${Number(fetchOutcomeEntry?.outcome?.status) || "ok"}`;

        list.textContent = "";
        const from = restaurant?.restaurantId || restaurant?.id || "restaurant";
        const to = movie?.movieId || movie?.id || "theater";
        const leg = el("div", "ui-row");
        const legTitle = el("span", "ui-row-title", "Leg");
        const legMeta = el("span", "ui-row-meta", `${from} -> ${to}`);
        leg.appendChild(legTitle);
        leg.appendChild(legMeta);
        list.appendChild(leg);

        if (topRoute) {
          const detail = el("div", "ui-row");
          const detailTitle = el("span", "ui-row-title", "Mode");
          const detailMeta = el("span", "ui-row-meta", routeSummary(topRoute));
          detail.appendChild(detailTitle);
          detail.appendChild(detailMeta);
          list.appendChild(detail);
        }
      }
    };
  }
};

export default withChoreography(bundle);
