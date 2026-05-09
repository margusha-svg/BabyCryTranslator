import { REASONS } from "./storage.js";

const REASON_COLORS = {
  hunger: "#ffbd6f",
  tired: "#87b7ff",
  pain: "#ff7f9f",
  discomfort: "#8ce3c1",
  overstimulated: "#cf91ff",
  burpNeeded: "#74e2d4",
  boredom: "#b6c4e0",
};

export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }

  return `${seconds}s`;
}

export function formatClock(iso) {
  return new Date(iso).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function startOfDay(dateString) {
  return new Date(`${dateString}T00:00:00`);
}

export function endOfDay(dateString) {
  return new Date(`${dateString}T23:59:59.999`);
}

export function getAgeProfile(birthdate) {
  const now = new Date();
  const birth = new Date(`${birthdate}T00:00:00`);
  const ageMs = Math.max(0, now - birth);
  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  const ageWeeks = ageDays / 7;
  const ageMonths = ageDays / 30.4;

  return {
    ageDays,
    ageWeeks,
    ageMonths,
    label: ageWeeks < 12 ? `${Math.round(ageWeeks)}w` : `${Math.round(ageMonths)}m`,
  };
}

export function expectedAwakeWindowMinutes(ageMonths) {
  if (ageMonths < 1) return 55;
  if (ageMonths < 2) return 75;
  if (ageMonths < 4) return 100;
  if (ageMonths < 6) return 145;
  if (ageMonths < 9) return 180;
  return 210;
}

export function getDetectionsForDate(profile, dateString) {
  const start = startOfDay(dateString);
  const end = endOfDay(dateString);
  return profile.logs.detections
    .filter((entry) => {
      const started = new Date(entry.startAt || entry.createdAt || Date.now());
      return started >= start && started <= end;
    })
    .sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
}

export function getCryDetectionsForDate(profile, dateString) {
  return getDetectionsForDate(profile, dateString).filter((entry) => entry.soundType === "cry");
}

export function summarizeDay(profile, dateString) {
  const events = getCryDetectionsForDate(profile, dateString);
  const allEvents = getDetectionsForDate(profile, dateString);
  const totalCryMs = events.reduce((sum, entry) => sum + (entry.durationMs || 0), 0);
  const totalSleepMs = sumSleepForDate(profile, dateString);
  const counts = countReasons(events);
  const commonReason =
    Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || "hunger";
  const longestQuietMs = calculateLongestQuiet(events, dateString);
  const nightFeeds = profile.logs.feeds.filter((entry) => {
    if (!entry.nightFeed) return false;
    return entry.time.slice(0, 10) === dateString;
  }).length;

  return {
    totalCryMs,
    cryCount: events.length,
    eventCount: allEvents.length,
    commonReason,
    longestQuietMs,
    highPitchCount: allEvents.filter((entry) => entry.highPitchFlag).length,
    painAlerts: allEvents.filter((entry) => entry.painAlert).length,
    totalSleepMs,
    nightFeeds,
  };
}

export function getDailySeries(profile, selectedDate, days = 7) {
  const series = [];
  const selected = startOfDay(selectedDate);

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(selected);
    date.setDate(date.getDate() - offset);
    const dateString = date.toISOString().slice(0, 10);
    const summary = summarizeDay(profile, dateString);
    series.push({
      date: dateString,
      label: date.toLocaleDateString([], { weekday: "short" }),
      ...summary,
    });
  }

  return series;
}

export function summarizeWeek(profile, selectedDate) {
  const series = getDailySeries(profile, selectedDate, 7);
  const cryMinutes = series.reduce((sum, day) => sum + day.totalCryMs, 0) / 60000;
  const totalEvents = series.reduce((sum, day) => sum + day.cryCount, 0);
  const reasonCounts = countReasons(
    profile.logs.detections.filter((entry) => {
      const date = entry.startAt?.slice(0, 10);
      return series.some((day) => day.date === date) && entry.soundType === "cry";
    }),
  );

  return {
    series,
    cryMinutes,
    totalEvents,
    reasonCounts,
  };
}

export function countReasons(events) {
  const counts = REASONS.reduce((accumulator, key) => {
    accumulator[key] = 0;
    return accumulator;
  }, {});

  return events.reduce((accumulator, entry) => {
    if (entry.primaryReason && entry.primaryReason in accumulator) {
      accumulator[entry.primaryReason] += 1;
    }
    return accumulator;
  }, counts);
}

export function getReasonCounts(profile, selectedDate) {
  const week = summarizeWeek(profile, selectedDate);
  return week.reasonCounts;
}

export function buildPredictiveContext(profile, atIso = new Date().toISOString()) {
  const now = new Date(atIso);
  const age = getAgeProfile(profile.birthdate);
  const awakeTargetMinutes = expectedAwakeWindowMinutes(age.ageMonths);
  const lastFeed = [...profile.logs.feeds]
    .sort((a, b) => new Date(b.time) - new Date(a.time))
    .find((entry) => new Date(entry.time) <= now);
  const lastSleep = [...profile.logs.sleeps]
    .sort((a, b) => new Date(b.endAt) - new Date(a.endAt))
    .find((entry) => new Date(entry.endAt) <= now);
  const lastDiaper = [...profile.logs.diapers]
    .sort((a, b) => new Date(b.time) - new Date(a.time))
    .find((entry) => new Date(entry.time) <= now);
  const recentCries = profile.logs.detections.filter((entry) => {
    const started = new Date(entry.startAt || entry.createdAt || Date.now());
    return now - started <= 4 * 60 * 60 * 1000;
  });

  const feedGapMinutes = lastFeed ? Math.round((now - new Date(lastFeed.time)) / 60000) : null;
  const awakeMinutes = lastSleep ? Math.round((now - new Date(lastSleep.endAt)) / 60000) : null;
  const diaperGapMinutes = lastDiaper
    ? Math.round((now - new Date(lastDiaper.time)) / 60000)
    : null;

  const reasonBias = { ...profile.modelMemory.reasonBias };
  const signals = [];

  if (feedGapMinutes !== null && feedGapMinutes >= 150) {
    reasonBias.hunger = (reasonBias.hunger || 0) + 0.12;
    signals.push(`Last feed ${feedGapMinutes}m ago`);
  }

  if (awakeMinutes !== null && awakeMinutes >= awakeTargetMinutes * 0.92) {
    reasonBias.tired = (reasonBias.tired || 0) + 0.14;
    signals.push(`Awake ${awakeMinutes}m of ~${awakeTargetMinutes}m window`);
  }

  if (diaperGapMinutes !== null && diaperGapMinutes >= 150) {
    reasonBias.discomfort = (reasonBias.discomfort || 0) + 0.08;
    signals.push(`Diaper gap ${diaperGapMinutes}m`);
  }

  if (recentCries.length >= 3) {
    reasonBias.overstimulated = (reasonBias.overstimulated || 0) + 0.1;
    signals.push("Clustered recent cries");
  }

  if (feedGapMinutes !== null && feedGapMinutes >= 15 && feedGapMinutes <= 60) {
    reasonBias.burpNeeded = (reasonBias.burpNeeded || 0) + 0.1;
  }

  if (isGrowthSpurtWindow(age.ageWeeks)) {
    reasonBias.hunger = (reasonBias.hunger || 0) + 0.05;
    signals.push("Growth spurt window");
  }

  const burpPattern = hasRepeatedPattern(profile, "burpNeeded", 15, 60);
  if (burpPattern) {
    reasonBias.burpNeeded = (reasonBias.burpNeeded || 0) + 0.09;
    signals.push("Burp-needed pattern after feeds");
  }

  return {
    age,
    feedGapMinutes,
    awakeMinutes,
    awakeTargetMinutes,
    diaperGapMinutes,
    recentCryCount: recentCries.length,
    reasonBias,
    confidenceOffsets: profile.modelMemory.confidenceOffsets || {},
    signals,
    highPitchThreshold: profile.settings.highPitchThreshold,
    painOnlyAlerts: profile.settings.painOnlyAlerts,
  };
}

export function buildInsights(profile, selectedDate) {
  const daySummary = summarizeDay(profile, selectedDate);
  const weekly = summarizeWeek(profile, selectedDate);
  const latestContext = buildPredictiveContext(profile, `${selectedDate}T12:00:00`);
  const correlations = [];

  if (latestContext.feedGapMinutes !== null && latestContext.feedGapMinutes >= 150) {
    correlations.push("Long feed gaps are lining up with current hunger-weighted predictions.");
  }

  if (
    latestContext.awakeMinutes !== null &&
    latestContext.awakeMinutes >= latestContext.awakeTargetMinutes * 0.9
  ) {
    correlations.push("Current awake window is near the upper expected limit for this age.");
  }

  if (hasRepeatedPattern(profile, "burpNeeded", 15, 60)) {
    correlations.push("Burp-needed detections repeatedly appear within an hour after feeds.");
  }

  if (eveningCluster(profile, selectedDate)) {
    correlations.push("Evening cry clusters suggest a possible witching-hour pattern.");
  }

  if (!correlations.length) {
    correlations.push("More logged care context will sharpen the pattern memory over time.");
  }

  return {
    daySummary,
    weekly,
    weeklySummary: generateWeeklySummary(weekly),
    correlations,
    regression: detectRegression(profile, selectedDate),
    colicFlag: detectColic(profile, selectedDate),
    overtiredFlag:
      latestContext.awakeMinutes !== null &&
      latestContext.awakeMinutes > latestContext.awakeTargetMinutes,
    growthSpurtFlag: isGrowthSpurtWindow(latestContext.age.ageWeeks),
    dehydrationFlag: detectDehydration(profile, selectedDate),
  };
}

export function buildHandoffSummary(profile) {
  const cutoff = Date.now() - 4 * 60 * 60 * 1000;
  const recentDetections = profile.logs.detections.filter(
    (entry) => new Date(entry.startAt || entry.createdAt || Date.now()).getTime() >= cutoff,
  );
  const recentFeeds = profile.logs.feeds.filter((entry) => new Date(entry.time).getTime() >= cutoff);
  const recentSleeps = profile.logs.sleeps.filter(
    (entry) => new Date(entry.endAt).getTime() >= cutoff || new Date(entry.startAt).getTime() >= cutoff,
  );

  return {
    detections: recentDetections,
    feeds: recentFeeds,
    sleeps: recentSleeps,
    summary: recentDetections.length
      ? `${recentDetections.length} detections, ${recentFeeds.length} feeds, ${recentSleeps.length} sleep updates in the last 4h.`
      : "No recent cry events in the last 4h.",
  };
}

export function buildPediatricianReport(profile, selectedDate) {
  const weekly = summarizeWeek(profile, selectedDate);
  const insights = buildInsights(profile, selectedDate);
  const topReason =
    weekly.totalEvents > 0
      ? Object.entries(weekly.reasonCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "hunger"
      : "no dominant reason yet";

  return [
    `${profile.name} pediatrician summary`,
    `Birthdate: ${profile.birthdate}`,
    `7-day cry events: ${weekly.totalEvents}`,
    `7-day total cry time: ${Math.round(weekly.cryMinutes)} minutes`,
    `Most frequent reason: ${topReason}`,
    `Longest quiet stretch today: ${formatDuration(insights.daySummary.longestQuietMs)}`,
    `Correlations: ${insights.correlations.join(" ")}`,
    `Weekly AI summary: ${insights.weeklySummary}`,
  ].join("\n");
}

export function exportDetectionsCsv(profile) {
  const header = [
    "timestamp",
    "soundType",
    "reason",
    "confidence",
    "durationSeconds",
    "peakDb",
    "highPitch",
    "caregiver",
    "response",
    "feedback",
    "note",
  ];

  const rows = profile.logs.detections.map((entry) => [
    entry.startAt,
    entry.soundType,
    entry.primaryReason || "",
    Math.round((entry.topConfidence || 0) * 100),
    Math.round((entry.durationMs || 0) / 1000),
    Math.round(entry.dbPeak || 0),
    entry.highPitchFlag ? "yes" : "no",
    entry.caregiver || "",
    entry.response || "",
    entry.feedback || "",
    sanitizeCsv(entry.note || ""),
  ]);

  return [header, ...rows].map((row) => row.join(",")).join("\n");
}

export function renderTimelineSvg(events, dateString) {
  const width = 860;
  const height = 110;
  const baseY = 48;
  const bars = events
    .map((entry, index) => {
      const start = new Date(entry.startAt || dateString);
      const end = new Date(entry.endAt || entry.startAt || dateString);
      const startMinutes = start.getHours() * 60 + start.getMinutes();
      const endMinutes = end.getHours() * 60 + end.getMinutes() + end.getSeconds() / 60;
      const x = 40 + (startMinutes / 1440) * 780;
      const w = Math.max(6, ((endMinutes - startMinutes) / 1440) * 780);
      const color = REASON_COLORS[entry.primaryReason] || "#7fc7ff";
      const y = baseY + (index % 3) * 16;
      return `<rect x="${x}" y="${y}" width="${w}" height="10" rx="5" fill="${color}" opacity="0.9"></rect>`;
    })
    .join("");

  const ticks = [0, 6, 12, 18, 24]
    .map((hour) => {
      const x = 40 + (hour / 24) * 780;
      const label = hour === 24 ? "24" : hour.toString().padStart(2, "0");
      return `<g>
        <line x1="${x}" y1="28" x2="${x}" y2="92" stroke="rgba(255,255,255,0.12)" />
        <text x="${x}" y="20" fill="rgba(255,255,255,0.7)" font-size="12" text-anchor="middle">${label}</text>
      </g>`;
    })
    .join("");

  return `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily cry timeline">
      <rect x="0" y="0" width="${width}" height="${height}" rx="8" fill="rgba(255,255,255,0.02)"></rect>
      ${ticks}
      <line x1="40" y1="${baseY}" x2="820" y2="${baseY}" stroke="rgba(255,255,255,0.12)" />
      ${bars}
    </svg>
  `;
}

export function renderHeatmapSvg(profile, selectedDate) {
  const selected = startOfDay(selectedDate);
  const days = [];

  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(selected);
    day.setDate(day.getDate() - offset);
    const dateString = day.toISOString().slice(0, 10);
    days.push({
      label: day.toLocaleDateString([], { weekday: "short" }),
      counts: Array.from({ length: 24 }, (_, hour) =>
        profile.logs.detections.filter((entry) => {
          const started = new Date(entry.startAt || Date.now());
          return (
            started.toISOString().slice(0, 10) === dateString && started.getHours() === hour
          );
        }).length,
      ),
    });
  }

  const max = Math.max(1, ...days.flatMap((day) => day.counts));
  const cells = days
    .map(
      (day, row) =>
        day.counts
          .map((count, column) => {
            const alpha = 0.12 + (count / max) * 0.88;
            return `<rect x="${44 + column * 28}" y="${14 + row * 24}" width="20" height="16" rx="4" fill="rgba(127,199,255,${alpha})"></rect>`;
          })
          .join("") +
        `<text x="6" y="${26 + row * 24}" fill="rgba(255,255,255,0.7)" font-size="12">${day.label}</text>`,
    )
    .join("");

  const hourLabels = Array.from({ length: 6 }, (_, index) => {
    const hour = index * 4;
    return `<text x="${44 + hour * 7}" y="116" fill="rgba(255,255,255,0.55)" font-size="12">${hour}</text>`;
  }).join("");

  return `
    <svg viewBox="0 0 760 124" role="img" aria-label="Weekly cry heatmap">
      ${cells}
      ${hourLabels}
    </svg>
  `;
}

export function renderLineChartSvg(series, key = "cryCount") {
  const width = 420;
  const height = 180;
  const values = series.map((day) => day[key]);
  const max = Math.max(1, ...values);
  const points = values
    .map((value, index) => {
      const x = 28 + (index / Math.max(1, series.length - 1)) * 360;
      const y = 140 - (value / max) * 96;
      return `${x},${y}`;
    })
    .join(" ");

  const circles = values
    .map((value, index) => {
      const x = 28 + (index / Math.max(1, series.length - 1)) * 360;
      const y = 140 - (value / max) * 96;
      return `<circle cx="${x}" cy="${y}" r="4" fill="#77e8c0"></circle>`;
    })
    .join("");

  const labels = series
    .map((day, index) => {
      const x = 28 + (index / Math.max(1, series.length - 1)) * 360;
      return `<text x="${x}" y="164" text-anchor="middle" fill="rgba(255,255,255,0.65)" font-size="12">${day.label}</text>`;
    })
    .join("");

  return `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Cry frequency trend">
      <line x1="28" y1="20" x2="28" y2="140" stroke="rgba(255,255,255,0.12)"></line>
      <line x1="28" y1="140" x2="390" y2="140" stroke="rgba(255,255,255,0.12)"></line>
      <polyline fill="none" stroke="#87b7ff" stroke-width="3" points="${points}"></polyline>
      ${circles}
      ${labels}
    </svg>
  `;
}

export function renderSleepChartSvg(series, ageMonths) {
  const targetHours = ageMonths < 3 ? 15 : ageMonths < 6 ? 14 : 13;
  const width = 420;
  const height = 180;
  const bars = series
    .map((day, index) => {
      const hours = day.totalSleepMs / 3600000;
      const barHeight = Math.min(110, (hours / Math.max(targetHours + 2, 16)) * 110);
      const x = 30 + index * 50;
      const y = 130 - barHeight;
      return `
        <rect x="${x}" y="${y}" width="28" height="${barHeight}" rx="6" fill="rgba(127,199,255,0.85)"></rect>
        <text x="${x + 14}" y="154" text-anchor="middle" fill="rgba(255,255,255,0.65)" font-size="12">${day.label}</text>
      `;
    })
    .join("");

  const targetY = 130 - (targetHours / Math.max(targetHours + 2, 16)) * 110;

  return `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Sleep total chart">
      <line x1="20" y1="${targetY}" x2="390" y2="${targetY}" stroke="#ffbd6f" stroke-dasharray="6 6"></line>
      ${bars}
    </svg>
  `;
}

export function renderDonutSvg(reasonCounts) {
  const total = Math.max(1, Object.values(reasonCounts).reduce((sum, value) => sum + value, 0));
  const actualTotal = Object.values(reasonCounts).reduce((sum, value) => sum + value, 0);
  let angle = -90;

  const arcs = Object.entries(reasonCounts)
    .filter(([, value]) => value > 0)
    .map(([reason, value]) => {
      const slice = (value / total) * 360;
      const largeArc = slice > 180 ? 1 : 0;
      const start = polarToCartesian(100, 100, 72, angle);
      const end = polarToCartesian(100, 100, 72, angle + slice);
      const path = [
        `M ${start.x} ${start.y}`,
        `A 72 72 0 ${largeArc} 1 ${end.x} ${end.y}`,
      ].join(" ");
      angle += slice;
      return `<path d="${path}" stroke="${REASON_COLORS[reason]}" stroke-width="26" fill="none" stroke-linecap="round"></path>`;
    })
    .join("");

  return `
    <svg viewBox="0 0 200 200" role="img" aria-label="Reason breakdown donut">
      ${arcs}
      <circle cx="100" cy="100" r="48" fill="rgba(12,16,34,0.95)"></circle>
      <text x="100" y="96" fill="white" font-size="12" text-anchor="middle">7d mix</text>
      <text x="100" y="116" fill="white" font-size="22" font-weight="700" text-anchor="middle">${actualTotal}</text>
    </svg>
  `;
}

export function renderCalendarHtml(profile, selectedDate) {
  const focus = startOfDay(selectedDate);
  const monthStart = new Date(focus.getFullYear(), focus.getMonth(), 1);
  const calendarStart = new Date(monthStart);
  calendarStart.setDate(monthStart.getDate() - monthStart.getDay());

  const days = Array.from({ length: 35 }, (_, index) => {
    const date = new Date(calendarStart);
    date.setDate(calendarStart.getDate() + index);
    const dateString = date.toISOString().slice(0, 10);
    const summary = summarizeDay(profile, dateString);
    const active = dateString === selectedDate;
    const inMonth = date.getMonth() === focus.getMonth();
    const alpha = Math.min(1, summary.totalCryMs / (30 * 60 * 1000));
    return `
      <button class="calendar-day ${active ? "is-active" : ""} ${inMonth ? "" : "is-muted"}" data-date="${dateString}" type="button">
        <span>${date.getDate()}</span>
        <strong style="opacity:${0.22 + alpha * 0.78}">${summary.cryCount}</strong>
      </button>
    `;
  }).join("");

  return days;
}

function calculateLongestQuiet(events, dateString) {
  const start = startOfDay(dateString).getTime();
  const end = endOfDay(dateString).getTime();
  if (!events.length) {
    return end - start;
  }

  let longest = events[0].startAt ? new Date(events[0].startAt).getTime() - start : 0;

  for (let index = 1; index < events.length; index += 1) {
    const prevEnd = new Date(events[index - 1].endAt || events[index - 1].startAt).getTime();
    const currentStart = new Date(events[index].startAt).getTime();
    longest = Math.max(longest, currentStart - prevEnd);
  }

  const tail =
    end - new Date(events[events.length - 1].endAt || events[events.length - 1].startAt).getTime();
  return Math.max(longest, tail);
}

function sumSleepForDate(profile, dateString) {
  const start = startOfDay(dateString).getTime();
  const end = endOfDay(dateString).getTime();

  return profile.logs.sleeps.reduce((sum, entry) => {
    const sleepStart = new Date(entry.startAt).getTime();
    const sleepEnd = new Date(entry.endAt).getTime();
    const overlap = Math.max(0, Math.min(end, sleepEnd) - Math.max(start, sleepStart));
    return sum + overlap;
  }, 0);
}

function hasRepeatedPattern(profile, reason, minMinutes, maxMinutes) {
  const matches = profile.logs.detections.filter((entry) => {
    if (entry.primaryReason !== reason) {
      return false;
    }

    const feedBefore = profile.logs.feeds.find((feed) => {
      const feedTime = new Date(feed.time).getTime();
      const cryTime = new Date(entry.startAt).getTime();
      const diffMinutes = (cryTime - feedTime) / 60000;
      return diffMinutes >= minMinutes && diffMinutes <= maxMinutes;
    });

    return Boolean(feedBefore);
  });

  return matches.length >= 2;
}

function eveningCluster(profile, selectedDate) {
  const events = getCryDetectionsForDate(profile, selectedDate);
  return (
    events.filter((entry) => {
      const hour = new Date(entry.startAt).getHours();
      return hour >= 17 && hour <= 20;
    }).length >= 2
  );
}

function detectRegression(profile, selectedDate) {
  const recent = getDailySeries(profile, selectedDate, 3);
  const previousEnd = new Date(startOfDay(selectedDate));
  previousEnd.setDate(previousEnd.getDate() - 3);
  const previous = getDailySeries(profile, previousEnd.toISOString().slice(0, 10), 3);

  const recentCount = recent.reduce((sum, day) => sum + day.cryCount, 0);
  const previousCount = previous.reduce((sum, day) => sum + day.cryCount, 0);

  if (previousCount && recentCount > previousCount * 1.45) {
    return "Cry frequency is meaningfully higher than the prior 3-day window.";
  }

  return "";
}

function detectColic(profile, selectedDate) {
  const week = getDailySeries(profile, selectedDate, 3);
  return week.every((day) => day.totalCryMs >= 3 * 60 * 60 * 1000);
}

function detectDehydration(profile, selectedDate) {
  const series = getDailySeries(profile, selectedDate, 2);
  if (series.length < 2) return false;
  const [yesterday, today] = series;
  return yesterday.cryCount > today.cryCount * 2 && today.totalCryMs < yesterday.totalCryMs * 0.5;
}

function generateWeeklySummary(weekly) {
  const topReason = Object.entries(weekly.reasonCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!topReason || weekly.totalEvents === 0) {
    return "Once the app logs more cry events, the weekly summary will surface timing and care-response patterns.";
  }

  const busiestDay = [...weekly.series].sort((a, b) => b.cryCount - a.cryCount)[0];
  return `This week logged ${weekly.totalEvents} cry detections over roughly ${Math.round(
    weekly.cryMinutes,
  )} minutes. ${capitalize(topReason)} appeared most often, with ${busiestDay.label} showing the heaviest cluster. Tracking feed, sleep, and diaper context is now shaping the model toward more personalized recommendations.`;
}

function isGrowthSpurtWindow(ageWeeks) {
  const milestones = [3, 6, 12, 24];
  return milestones.some((week) => Math.abs(ageWeeks - week) <= 0.8);
}

function polarToCartesian(cx, cy, radius, angleInDegrees) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(angleInRadians),
    y: cy + radius * Math.sin(angleInRadians),
  };
}

function sanitizeCsv(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
