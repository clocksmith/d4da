import { withChoreography } from "../_shared/choreography.js";
import { synthesizeSchedule } from "../_shared/friday-synth-fallback.js";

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

function formatTime(iso) {
  const t = Date.parse(String(iso || ""));
  if (!Number.isFinite(t)) return "—";
  return new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function minutesBetween(aIso, bIso) {
  const a = Date.parse(String(aIso || ""));
  const b = Date.parse(String(bIso || ""));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 60000);
}

function statusLabel(outcomeEntry, noun) {
  if (!outcomeEntry) return `${noun}: pending`;
  if (outcomeEntry?.ok === false) return `${noun}: error`;
  return `${noun}: ok`;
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
    ...toVenueList(inputs?.venues),
    ...toVenueList(inputs?.selection)
  ];
  let restaurant = null;
  let movie = null;
  for (const row of all) {
    const hasRestaurantShape = !!(row?.restaurantId || row?.cuisine || row?.avgDinnerMinutes);
    const hasMovieShape = !!(row?.movieId || row?.showtimeIso || row?.theaterId || row?.runtimeMinutes);
    if (!restaurant && hasRestaurantShape) restaurant = row;
    if (!movie && hasMovieShape) movie = row;
  }
  if (!restaurant && all.length) restaurant = all[0];
  if (!movie) {
    const fallbackMovie = all.find((row) => row !== restaurant);
    movie = fallbackMovie || null;
  }
  return { restaurant, movie };
}

function resolvePlan(nodePlan, inputs) {
  const plan = asObj(nodePlan) || {};
  const { restaurant, movie } = resolveVenueInputs(inputs);
  const dinnerStartIso = String(plan?.dinnerStartIso || inputs?.dinner_time || "");
  const showtimeIso = String(
    plan?.showtimeIso
      || inputs?.movie_time
      || movie?.showtimeIso
      || inputs?.time
      || ""
  );
  const restaurantId = String(plan?.restaurantId || restaurant?.restaurantId || restaurant?.id || "");
  const movieId = String(plan?.movieId || movie?.movieId || movie?.id || "");
  return {
    ...plan,
    dinnerStartIso,
    showtimeIso,
    restaurantId,
    movieId
  };
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return { plan: resolvePlan(node?.params?.plan, inputs) };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Committed plan"));

    const card = el("section");
    card.style.display = "grid";
    card.style.gap = "10px";
    card.style.border = "1px solid rgba(233, 238, 247, 0.18)";
    card.style.borderRadius = "10px";
    card.style.padding = "12px";
    root.appendChild(card);

    const headline = el("div");
    headline.style.font = "600 16px/1.2 var(--font-a)";
    card.appendChild(headline);

    const subline = el("div");
    subline.style.fontFamily = "var(--font-b)";
    subline.style.fontSize = "12px";
    subline.style.opacity = "0.82";
    card.appendChild(subline);

    const timeline = el("ol");
    timeline.style.listStyle = "none";
    timeline.style.margin = "0";
    timeline.style.padding = "0";
    timeline.style.display = "grid";
    timeline.style.gap = "8px";
    card.appendChild(timeline);

    const status = el("div");
    status.style.display = "grid";
    status.style.gridTemplateColumns = "1fr";
    status.style.gap = "6px";
    card.appendChild(status);

    const persistStatus = el("div", "ui-row");
    const persistTitle = el("span", "ui-row-title", "Plan persisted");
    const persistMeta = el("span", "ui-row-meta");
    persistStatus.appendChild(persistTitle);
    persistStatus.appendChild(persistMeta);
    status.appendChild(persistStatus);

    const notifyStatus = el("div", "ui-row");
    const notifyTitle = el("span", "ui-row-title", "Reminder");
    const notifyMeta = el("span", "ui-row-meta");
    notifyStatus.appendChild(notifyTitle);
    notifyStatus.appendChild(notifyMeta);
    status.appendChild(notifyStatus);

    return {
      async update({ node, inputs, ctx }) {
        const plan = resolvePlan(node?.params?.plan, inputs);
        let dinnerStartIso = String(plan?.dinnerStartIso || "");
        let showtimeIso = String(plan?.showtimeIso || "");
        let usedSynthFallback = false;
        if (!dinnerStartIso || !showtimeIso) {
          const synth = synthesizeSchedule({ dinnerStartIso, movieStartIso: showtimeIso });
          dinnerStartIso = dinnerStartIso || synth.dinnerStartIso;
          showtimeIso = showtimeIso || synth.movieStartIso;
          usedSynthFallback = true;
        }
        const restaurantId = String(plan?.restaurantId || "");
        const movieId = String(plan?.movieId || "");
        const reminderReq = findEffectRequest(node, "Notify");
        const reminderAtIso = String(reminderReq?.args?.payload?.atIso || "");
        const leadMinutes = minutesBetween(reminderAtIso, dinnerStartIso);

        headline.textContent = usedSynthFallback ? "Friday plan (preview)" : "Friday plan committed";
        subline.textContent = `Dinner ${formatTime(dinnerStartIso)} → Movie ${formatTime(showtimeIso)}`;

        clearEl(timeline);
        const steps = [
          { label: "Dinner starts", value: formatTime(dinnerStartIso), detail: `restaurant ${restaurantId || "—"}` },
          { label: "Movie starts", value: formatTime(showtimeIso), detail: `movie ${movieId || "—"}` },
          { label: "Reminder", value: formatTime(reminderAtIso), detail: Number.isFinite(leadMinutes) ? `${leadMinutes} min before dinner` : "timing unavailable" }
        ];
        for (const step of steps) {
          const item = el("li");
          item.style.display = "grid";
          item.style.gridTemplateColumns = "120px 1fr";
          item.style.gap = "8px";
          item.style.padding = "8px";
          item.style.border = "1px solid rgba(233, 238, 247, 0.12)";
          item.style.borderRadius = "8px";

          const value = el("div");
          value.style.font = "600 14px/1.1 var(--font-a)";
          value.textContent = step.value;
          const detail = el("div");
          detail.style.display = "grid";
          detail.style.gap = "2px";
          const label = el("div", "ui-row-title", step.label);
          const meta = el("div", "ui-row-meta", step.detail);
          detail.appendChild(label);
          detail.appendChild(meta);

          item.appendChild(value);
          item.appendChild(detail);
          timeline.appendChild(item);
        }

        const writeReq = findEffectRequest(node, "Store.Write");
        const writeOutcome = writeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(writeReq.effectId) : null;
        const notifyOutcome = reminderReq?.effectId ? ctx?.outcomesByEffectId?.get?.(reminderReq.effectId) : null;
        persistMeta.textContent = statusLabel(writeOutcome, "write");
        notifyMeta.textContent = statusLabel(notifyOutcome, "notify");

        if (inputs && inputs.dinner_time && inputs.movie_time) {
          const buffer = minutesBetween(inputs.dinner_time, inputs.movie_time);
          if (Number.isFinite(buffer)) {
            subline.textContent += ` · ${buffer} min between dinner start and movie start`;
          }
        }
      }
    };
  }
};

export default withChoreography(bundle);
