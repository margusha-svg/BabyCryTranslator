import { analyzeCry, classifyLiveFrame, decodeAudioFromBlob } from "./analyzer.js";
import {
  buildHandoffSummary,
  buildInsights,
  buildPediatricianReport,
  buildPredictiveContext,
  formatClock,
  formatDuration,
  getAgeProfile,
  getDailySeries,
  getDetectionsForDate,
  getReasonCounts,
  renderCalendarHtml,
  renderDonutSvg,
  renderHeatmapSvg,
  renderLineChartSvg,
  renderSleepChartSvg,
  renderTimelineSvg,
  exportDetectionsCsv,
} from "./analytics.js";
import { reasonLabel, soundLabel, t } from "./i18n.js";
import {
  addDetection,
  addDiaperLog,
  addFeedLog,
  addProfile,
  addSleepLog,
  addSymptomLog,
  getActiveProfile,
  loadState,
  saveState,
  updateDetection,
  updateProfile,
} from "./storage.js";

const elements = {
  appShell: document.getElementById("appShell"),
  brandTag: document.getElementById("brandTag"),
  brandTitle: document.getElementById("brandTitle"),
  profileSelect: document.getElementById("profileSelect"),
  addProfileButton: document.getElementById("addProfileButton"),
  datePicker: document.getElementById("datePicker"),
  languageSelect: document.getElementById("languageSelect"),
  themeSelect: document.getElementById("themeSelect"),
  monitorStatus: document.getElementById("monitorStatus"),
  monitorButton: document.getElementById("monitorButton"),
  notifyButton: document.getElementById("notifyButton"),
  fileInput: document.getElementById("fileInput"),
  manualAnalyzeButton: document.getElementById("manualAnalyzeButton"),
  liveWaveformCanvas: document.getElementById("liveWaveformCanvas"),
  liveSoundType: document.getElementById("liveSoundType"),
  dbValue: document.getElementById("dbValue"),
  durationValue: document.getElementById("durationValue"),
  pitchValue: document.getElementById("pitchValue"),
  intensityFill: document.getElementById("intensityFill"),
  soundTypeBars: document.getElementById("soundTypeBars"),
  alertList: document.getElementById("alertList"),
  sensitivityInput: document.getElementById("sensitivityInput"),
  escalationInput: document.getElementById("escalationInput"),
  quietInput: document.getElementById("quietInput"),
  highPitchInput: document.getElementById("highPitchInput"),
  notificationsToggle: document.getElementById("notificationsToggle"),
  vibrateToggle: document.getElementById("vibrateToggle"),
  dndToggle: document.getElementById("dndToggle"),
  backgroundToggle: document.getElementById("backgroundToggle"),
  confidenceRing: document.getElementById("confidenceRing"),
  confidenceValue: document.getElementById("confidenceValue"),
  primarySummaryCard: document.getElementById("primarySummaryCard"),
  primaryLabel: document.getElementById("primaryLabel"),
  primarySummary: document.getElementById("primarySummary"),
  highPitchFlag: document.getElementById("highPitchFlag"),
  painFlag: document.getElementById("painFlag"),
  illnessFlag: document.getElementById("illnessFlag"),
  reasonBars: document.getElementById("reasonBars"),
  recommendationText: document.getElementById("recommendationText"),
  tipCards: document.getElementById("tipCards"),
  contextSignals: document.getElementById("contextSignals"),
  profileForm: document.getElementById("profileForm"),
  babyNameInput: document.getElementById("babyNameInput"),
  birthdateInput: document.getElementById("birthdateInput"),
  feedingMethodInput: document.getElementById("feedingMethodInput"),
  caregiverInput: document.getElementById("caregiverInput"),
  conditionsInput: document.getElementById("conditionsInput"),
  feedForm: document.getElementById("feedForm"),
  feedTimeInput: document.getElementById("feedTimeInput"),
  feedDurationInput: document.getElementById("feedDurationInput"),
  feedTypeInput: document.getElementById("feedTypeInput"),
  feedVolumeInput: document.getElementById("feedVolumeInput"),
  nightFeedInput: document.getElementById("nightFeedInput"),
  sleepForm: document.getElementById("sleepForm"),
  sleepStartInput: document.getElementById("sleepStartInput"),
  sleepEndInput: document.getElementById("sleepEndInput"),
  sleepTypeInput: document.getElementById("sleepTypeInput"),
  sleepTrainingInput: document.getElementById("sleepTrainingInput"),
  diaperForm: document.getElementById("diaperForm"),
  diaperTimeInput: document.getElementById("diaperTimeInput"),
  diaperKindInput: document.getElementById("diaperKindInput"),
  symptomForm: document.getElementById("symptomForm"),
  symptomTimeInput: document.getElementById("symptomTimeInput"),
  symptomTypeInput: document.getElementById("symptomTypeInput"),
  symptomNoteInput: document.getElementById("symptomNoteInput"),
  summaryCards: document.getElementById("summaryCards"),
  timelineChart: document.getElementById("timelineChart"),
  reasonDonut: document.getElementById("reasonDonut"),
  reasonLegend: document.getElementById("reasonLegend"),
  heatmapChart: document.getElementById("heatmapChart"),
  trendChart: document.getElementById("trendChart"),
  sleepChart: document.getElementById("sleepChart"),
  calendarGrid: document.getElementById("calendarGrid"),
  weeklySummaryText: document.getElementById("weeklySummaryText"),
  correlationList: document.getElementById("correlationList"),
  historyList: document.getElementById("historyList"),
  exportCsvButton: document.getElementById("exportCsvButton"),
  printButton: document.getElementById("printButton"),
  handoffSummaryText: document.getElementById("handoffSummaryText"),
  handoffFeed: document.getElementById("handoffFeed"),
  watchList: document.getElementById("watchList"),
  reportButton: document.getElementById("reportButton"),
  audioPlayer: document.getElementById("audioPlayer"),
};

const live = {
  isMonitoring: false,
  stream: null,
  audioContext: null,
  analyser: null,
  source: null,
  animationFrame: 0,
  wakeLock: null,
  candidateSince: 0,
  candidateType: "background",
  eventActive: false,
  eventStartedAt: 0,
  lastSignalAt: 0,
  eventRecorder: null,
  eventChunks: [],
  eventFrameStats: [],
  activeBlob: null,
  activeObjectUrl: "",
  manualFileName: "",
  manualReport: null,
  currentSoundTypeScores: {
    cry: 0,
    cough: 0,
    sneeze: 0,
    background: 1,
  },
  notifiedEscalation: false,
  notifiedHighPitch: false,
  notifiedIntensityTrend: false,
  lastReport: null,
};

let state = loadState();

bootstrap();

function bootstrap() {
  bindEvents();
  seedDefaultDateTimes();
  renderApp();
  drawIdleWaveform();
}

function bindEvents() {
  elements.addProfileButton.addEventListener("click", handleAddProfile);
  elements.profileSelect.addEventListener("change", handleProfileChange);
  elements.datePicker.addEventListener("change", handleDateChange);
  elements.languageSelect.addEventListener("change", handleLanguageChange);
  elements.themeSelect.addEventListener("change", handleThemeChange);
  elements.monitorButton.addEventListener("click", toggleMonitoring);
  elements.notifyButton.addEventListener("click", requestNotificationPermission);
  elements.fileInput.addEventListener("change", handleAudioUpload);
  elements.manualAnalyzeButton.addEventListener("click", handleManualAnalyze);
  elements.profileForm.addEventListener("submit", handleProfileSave);
  elements.feedForm.addEventListener("submit", handleFeedSubmit);
  elements.sleepForm.addEventListener("submit", handleSleepSubmit);
  elements.diaperForm.addEventListener("submit", handleDiaperSubmit);
  elements.symptomForm.addEventListener("submit", handleSymptomSubmit);
  elements.exportCsvButton.addEventListener("click", handleExportCsv);
  elements.printButton.addEventListener("click", handlePrint);
  elements.reportButton.addEventListener("click", handlePediatricianReport);
  document.addEventListener("click", handleDocumentClick);
  elements.historyList.addEventListener("change", handleHistoryChange);
  elements.historyList.addEventListener("input", handleHistoryInput);

  [
    elements.sensitivityInput,
    elements.escalationInput,
    elements.quietInput,
    elements.highPitchInput,
    elements.notificationsToggle,
    elements.vibrateToggle,
    elements.dndToggle,
    elements.backgroundToggle,
  ].forEach((element) => {
    element.addEventListener("change", handleSettingsChange);
  });

  document.addEventListener("visibilitychange", () => {
    if (live.isMonitoring && document.visibilityState === "visible") {
      acquireWakeLock().catch(() => {});
    }
  });
}

function renderApp() {
  const profile = getProfile();
  const language = profile.language;
  const dayInsights = buildInsights(profile, state.selectedDate);
  const dayEvents = getDetectionsForDate(profile, state.selectedDate);
  const weeklySeries = getDailySeries(profile, state.selectedDate, 7);
  const age = getAgeProfile(profile.birthdate);

  applyTheme(profile);
  syncChrome(profile);
  syncSettings(profile);
  syncProfileForm(profile);
  renderSummary(dayInsights.daySummary, profile.language);
  renderCharts(profile, dayEvents, weeklySeries, age.ageMonths);
  renderInsights(dayInsights, language);
  renderHistory(profile, dayEvents, language);
  renderHandoff(profile, dayInsights, language);

  if (live.isMonitoring) {
    setLiveStatus(t(language, "liveListening"));
  } else if (!live.lastReport) {
    setLiveStatus(t(language, "monitoringReady"));
  }
}

function syncChrome(profile) {
  const language = profile.language;

  elements.brandTag.textContent = t(language, "brandTag");
  elements.brandTitle.textContent = t(language, "brand");
  elements.monitorButton.textContent = live.isMonitoring
    ? t(language, "stopMonitoring")
    : t(language, "startMonitoring");
  elements.notifyButton.textContent = t(language, "requestNotifications");
  elements.manualAnalyzeButton.textContent = t(language, "manualAnalyze");
  elements.exportCsvButton.textContent = t(language, "exportCsv");
  elements.printButton.textContent = t(language, "exportPdf");
  elements.reportButton.textContent = t(language, "pediatricianReport");
  elements.profileSelect.innerHTML = state.profiles
    .map(
      (entry) =>
        `<option value="${entry.id}" ${entry.id === state.activeProfileId ? "selected" : ""}>${entry.name}</option>`,
    )
    .join("");
  elements.datePicker.value = state.selectedDate;
  elements.languageSelect.value = profile.language;
  elements.themeSelect.value = profile.theme;
}

function syncSettings(profile) {
  elements.sensitivityInput.value = String(profile.settings.sensitivity);
  elements.escalationInput.value = String(profile.settings.escalationMinutes);
  elements.quietInput.value = String(profile.settings.quietStopSeconds);
  elements.highPitchInput.value = String(profile.settings.highPitchThreshold);
  elements.notificationsToggle.checked = profile.settings.notifications;
  elements.vibrateToggle.checked = profile.settings.vibrateOnly;
  elements.dndToggle.checked = profile.settings.doNotDisturb;
  elements.backgroundToggle.checked = profile.settings.backgroundListening;
}

function syncProfileForm(profile) {
  elements.babyNameInput.value = profile.name;
  elements.birthdateInput.value = profile.birthdate;
  elements.feedingMethodInput.value = profile.feedingMethod;
  elements.caregiverInput.value = profile.caregiverNames.join(", ");
  elements.conditionsInput.value = profile.knownConditions;
}

function renderSummary(summary, language) {
  const profile = getProfile();
  const commonReasonText = summary.cryCount ? reasonLabel(language, summary.commonReason) : "--";
  const age = getAgeProfile(profile.birthdate).label;

  const cards = [
    { label: "Age", value: age },
    { label: "Cry Time", value: formatDuration(summary.totalCryMs) },
    { label: "Top Reason", value: commonReasonText },
    { label: "Longest Quiet", value: formatDuration(summary.longestQuietMs) },
    { label: "Sleep", value: formatDuration(summary.totalSleepMs) },
  ];

  elements.summaryCards.innerHTML = cards
    .map(
      (card) => `
        <article class="summary-card">
          <p class="eyebrow">${card.label}</p>
          <strong>${card.value}</strong>
        </article>
      `,
    )
    .join("");
}

function renderCharts(profile, dayEvents, weeklySeries, ageMonths) {
  elements.timelineChart.innerHTML = renderTimelineSvg(dayEvents, state.selectedDate);
  const reasonCounts = getReasonCounts(profile, state.selectedDate);
  elements.reasonDonut.innerHTML = renderDonutSvg(reasonCounts);
  elements.reasonLegend.innerHTML = Object.entries(reasonCounts)
    .map(([reason, count]) => {
      const total = Object.values(reasonCounts).reduce((sum, value) => sum + value, 0) || 1;
      const percent = Math.round((count / total) * 100);
      const swatchColor = reasonColor(reason);
      return `
        <div class="legend-item">
          <span class="legend-swatch" style="background:${swatchColor}"></span>
          <span>${reasonLabel(profile.language, reason)}</span>
          <strong>${percent}%</strong>
        </div>
      `;
    })
    .join("");
  elements.heatmapChart.innerHTML = renderHeatmapSvg(profile, state.selectedDate);
  elements.trendChart.innerHTML = renderLineChartSvg(weeklySeries, "cryCount");
  elements.sleepChart.innerHTML = renderSleepChartSvg(weeklySeries, ageMonths);
  elements.calendarGrid.innerHTML = renderCalendarHtml(profile, state.selectedDate);
}

function renderInsights(insights, language) {
  elements.weeklySummaryText.textContent = insights.weeklySummary;
  elements.correlationList.innerHTML = insights.correlations
    .map((item) => `<li>${item}</li>`)
    .join("");

  const watchItems = [];
  if (insights.regression) watchItems.push(insights.regression);
  if (insights.colicFlag) watchItems.push("3-day pattern is consistent with a colic-style cry load.");
  if (insights.overtiredFlag) watchItems.push("Current age-adjusted awake window is running long.");
  if (insights.growthSpurtFlag) watchItems.push("Age aligns with a common growth-spurt window.");
  if (insights.dehydrationFlag)
    watchItems.push("Cry volume dipped sharply versus yesterday; do a wellness check.");
  if (!watchItems.length) watchItems.push(t(language, "allGood"));

  elements.watchList.innerHTML = watchItems.map((item) => `<li>${item}</li>`).join("");
}

function renderHistory(profile, dayEvents, language) {
  if (!dayEvents.length) {
    elements.historyList.innerHTML = `<article class="history-card"><p>${t(language, "noEvents")}</p></article>`;
    return;
  }

  const caregivers = profile.caregiverNames;
  elements.historyList.innerHTML = dayEvents
    .slice()
    .reverse()
    .map((entry) => {
      const topReason = entry.primaryReason
        ? reasonLabel(language, entry.primaryReason)
        : soundLabel(language, entry.soundType);
      const confidence = Math.round((entry.topConfidence || 0) * 100);
      return `
        <article class="history-card" data-detection-id="${entry.id}">
          <div class="history-top">
            <div>
              <div class="history-title">
                <span class="chip">${topReason}</span>
                <strong>${confidence}%</strong>
              </div>
              <p class="history-meta">${formatClock(entry.startAt)} · ${formatDuration(
                entry.durationMs || 0,
              )} · ${soundLabel(language, entry.soundType)}</p>
              <p class="history-note">${entry.explanation || ""}</p>
            </div>
            <div class="chip-row">
              ${entry.highPitchFlag ? '<span class="flag-chip">High Pitch</span>' : ""}
              ${entry.painAlert ? '<span class="flag-chip">Pain</span>' : ""}
            </div>
          </div>

          <div class="history-grid">
            <div><span class="eyebrow">Peak dB</span><strong>${Math.round(entry.dbPeak || 0)}</strong></div>
            <div><span class="eyebrow">Avg dB</span><strong>${Math.round(entry.dbAvg || 0)}</strong></div>
            <div><span class="eyebrow">Duration</span><strong>${Math.round((entry.durationMs || 0) / 1000)}s</strong></div>
            <div><span class="eyebrow">Action</span><strong>${entry.response || "--"}</strong></div>
          </div>

          <div class="history-form">
            <label class="field">
              <span>Caregiver</span>
              <select data-field="caregiver">
                <option value="">--</option>
                ${caregivers
                  .map(
                    (name) =>
                      `<option value="${name}" ${entry.caregiver === name ? "selected" : ""}>${name}</option>`,
                  )
                  .join("")}
              </select>
            </label>
            <label class="field">
              <span>Worked</span>
              <select data-field="response">
                ${responseOptions(entry.response)}
              </select>
            </label>
            <label class="field">
              <span>Feedback</span>
              <select data-field="feedback">
                ${feedbackOptions(entry.feedback)}
              </select>
            </label>
            <label class="field">
              <span>Corrected Reason</span>
              <select data-field="correctedReason">
                <option value="">--</option>
                ${Object.keys(reasonCountsTemplate())
                  .map(
                    (reason) =>
                      `<option value="${reason}" ${entry.correctedReason === reason ? "selected" : ""}>${reasonLabel(
                        language,
                        reason,
                      )}</option>`,
                  )
                  .join("")}
              </select>
            </label>
            <label class="field">
              <span>Note</span>
              <input data-field="note" type="text" value="${escapeHtml(entry.note || "")}" />
            </label>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderHandoff(profile, insights, language) {
  const handoff = buildHandoffSummary(profile);
  elements.handoffSummaryText.textContent = handoff.summary;
  elements.handoffFeed.innerHTML = [
    ...handoff.feeds
      .slice(0, 2)
      .map((entry) => `<span class="chip">Feed ${formatClock(entry.time)}</span>`),
    ...handoff.sleeps
      .slice(0, 2)
      .map((entry) => `<span class="chip">Sleep ${formatClock(entry.endAt)}</span>`),
  ].join("");

  if (!elements.handoffFeed.innerHTML) {
    elements.handoffFeed.innerHTML = `<span class="chip">${t(language, "noData")}</span>`;
  }
}

async function toggleMonitoring() {
  if (live.isMonitoring) {
    await stopMonitoring();
    return;
  }

  await startMonitoring();
}

async function startMonitoring() {
  const profile = getProfile();
  if (!navigator.mediaDevices?.getUserMedia) {
    setLiveStatus("Microphone unavailable");
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    const audioContext = new AudioContextCtor();
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.82;
    source.connect(analyser);

    live.stream = stream;
    live.audioContext = audioContext;
    live.source = source;
    live.analyser = analyser;
    live.isMonitoring = true;
    live.candidateSince = 0;
    live.candidateType = "background";
    live.eventActive = false;
    live.lastReport = null;
    live.notifiedEscalation = false;
    live.notifiedHighPitch = false;
    live.notifiedIntensityTrend = false;

    await acquireWakeLock();
    elements.monitorButton.textContent = t(profile.language, "stopMonitoring");
    setLiveStatus(t(profile.language, "liveListening"));
    tickMonitoring();
  } catch (error) {
    console.error(error);
    setLiveStatus("Microphone blocked");
  }
}

async function stopMonitoring() {
  if (live.eventActive) {
    await stopLiveEvent();
  }

  live.isMonitoring = false;
  cancelAnimationFrame(live.animationFrame);
  live.source?.disconnect?.();
  live.stream?.getTracks().forEach((track) => track.stop());
  if (live.audioContext && live.audioContext.state !== "closed") {
    await live.audioContext.close();
  }
  live.stream = null;
  live.source = null;
  live.analyser = null;
  live.audioContext = null;
  live.currentSoundTypeScores = { cry: 0, cough: 0, sneeze: 0, background: 1 };
  releaseWakeLock();
  setLiveStatus(t(getProfile().language, "monitoringReady"));
  elements.monitorButton.textContent = t(getProfile().language, "startMonitoring");
  drawIdleWaveform();
}

function tickMonitoring() {
  if (!live.isMonitoring || !live.analyser || !live.audioContext) {
    return;
  }

  const buffer = new Float32Array(live.analyser.fftSize);
  live.analyser.getFloatTimeDomainData(buffer);
  drawLiveWaveform(buffer);

  const profile = getProfile();
  const frame = classifyLiveFrame(
    buffer,
    live.audioContext.sampleRate,
    profile.settings.sensitivity,
  );
  live.currentSoundTypeScores = frame.soundTypeScores;
  updateLiveMeters(frame);

  const activeSignal =
    frame.soundType !== "background" &&
    frame.soundTypeScores[frame.soundType] > 0.46 &&
    frame.db > 42 + (1 - profile.settings.sensitivity) * 8;

  if (activeSignal) {
    live.lastSignalAt = Date.now();
    if (live.candidateType !== frame.soundType) {
      live.candidateType = frame.soundType;
      live.candidateSince = Date.now();
    } else if (!live.eventActive && Date.now() - live.candidateSince > 550) {
      startLiveEvent(frame.soundType);
    }
  } else {
    live.candidateSince = 0;
    live.candidateType = "background";
  }

  if (live.eventActive) {
    live.eventFrameStats.push({
      at: Date.now(),
      db: frame.db,
      pitch: frame.pitch,
      soundType: frame.soundType,
    });
    updateLiveTimer();
    maybeSendEventAlerts(frame);

    if (Date.now() - live.lastSignalAt > profile.settings.quietStopSeconds * 1000) {
      stopLiveEvent();
    }
  }

  live.animationFrame = requestAnimationFrame(() => tickMonitoring());
}

function startLiveEvent(initialSoundType) {
  if (!live.stream || live.eventActive) {
    return;
  }

  live.eventActive = true;
  live.eventStartedAt = Date.now();
  live.lastSignalAt = Date.now();
  live.eventChunks = [];
  live.eventFrameStats = [];
  live.notifiedEscalation = false;
  live.notifiedHighPitch = false;
  live.notifiedIntensityTrend = false;

  const recorder = new MediaRecorder(live.stream, getRecorderOptions());
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data.size > 0) {
      live.eventChunks.push(event.data);
    }
  });
  recorder.addEventListener("stop", async () => {
    const blob = new Blob(live.eventChunks, { type: recorder.mimeType || "audio/webm" });
    await finalizeLiveEvent(blob, initialSoundType);
  });

  live.eventRecorder = recorder;
  recorder.start(250);
  sendNotification("Cry event started", `Detected ${initialSoundType} audio.`, getProfile());
}

async function stopLiveEvent() {
  if (!live.eventActive) {
    return;
  }

  live.eventActive = false;
  const recorder = live.eventRecorder;
  live.eventRecorder = null;

  if (recorder && recorder.state !== "inactive") {
    recorder.stop();
  }
}

async function finalizeLiveEvent(blob, initialSoundType) {
  if (!blob || !blob.size) {
    return;
  }

  try {
    const profile = getProfile();
    const context = buildPredictiveContext(profile);
    const audioBuffer = await decodeAudioFromBlob(blob);
    const report = analyzeCry(audioBuffer, context);
    const startedAt = new Date(live.eventStartedAt).toISOString();
    const endedAt = new Date().toISOString();
    const stats = summarizeFrameStats(live.eventFrameStats);

    const detection = {
      startAt: startedAt,
      endAt: endedAt,
      durationMs: audioBuffer.duration * 1000,
      soundType: report.soundType || initialSoundType,
      soundTypeScores: report.soundTypeScores,
      primaryReason: report.primaryReason,
      topConfidence: report.topConfidence,
      reasonScores: report.reasonPredictions,
      highPitchFlag: report.highPitchFlag,
      painAlert: report.painAlert,
      illnessFlag: report.illnessFlag,
      dbPeak: stats.peakDb,
      dbAvg: stats.avgDb,
      pitchPeak: stats.peakPitch,
      explanation: report.explanation,
      recommendation: report.recommendation,
      tipCards: report.tipCards,
      contextSignals: context.signals,
    };

    addDetection(profile, detection);
    rebuildModelMemory(profile);
    save();
    live.lastReport = { ...report, detection };
    renderLatestReport(report, detection);
    renderApp();
    drawStaticWaveform(report.waveform);
    if (profile.settings.autoQuietNotice) {
      sendNotification(
        "Cry stopped",
        `Quiet detected after ${Math.round(audioBuffer.duration)} seconds.`,
        profile,
      );
    }
  } catch (error) {
    console.error(error);
    setLiveStatus("Analysis error");
  }
}

async function handleAudioUpload(event) {
  const [file] = event.target.files || [];
  if (!file) {
    return;
  }

  live.activeBlob = file;
  live.manualFileName = file.name;
  elements.manualAnalyzeButton.disabled = false;

  if (live.activeObjectUrl) {
    URL.revokeObjectURL(live.activeObjectUrl);
  }

  live.activeObjectUrl = URL.createObjectURL(file);
  elements.audioPlayer.src = live.activeObjectUrl;
  elements.audioPlayer.load();
  setLiveStatus("Clip loaded");
}

async function handleManualAnalyze() {
  if (!live.activeBlob) {
    return;
  }

  try {
    const profile = getProfile();
    const context = buildPredictiveContext(profile);
    const audioBuffer = await decodeAudioFromBlob(live.activeBlob);
    const report = analyzeCry(audioBuffer, context);
    live.manualReport = report;
    live.lastReport = report;
    renderLatestReport(report);
    drawStaticWaveform(report.waveform);
    setLiveStatus("Clip analyzed");
  } catch (error) {
    console.error(error);
    setLiveStatus("Could not analyze clip");
  }
}

function renderLatestReport(report, detection = null) {
  const profile = getProfile();
  const language = profile.language;
  const primaryLabel =
    report.soundType === "cry"
      ? reasonLabel(language, report.primaryReason || "hunger")
      : soundLabel(language, report.soundType);

  elements.primaryLabel.textContent = primaryLabel;
  elements.primarySummary.textContent = report.explanation;
  elements.recommendationText.textContent = report.recommendation;
  elements.tipCards.innerHTML = (report.tipCards || [])
    .map((tip) => `<span class="chip">${tip}</span>`)
    .join("");
  elements.contextSignals.innerHTML = (
    detection?.contextSignals || buildPredictiveContext(profile).signals
  )
    .map((signal) => `<span class="chip">${signal}</span>`)
    .join("");
  elements.reasonBars.innerHTML =
    report.soundType === "cry"
      ? report.reasonPredictions
          .map((entry) => barRow(reasonLabel(language, entry.key), entry.confidence))
          .join("")
      : Object.entries(report.soundTypeScores)
          .map(([key, value]) => barRow(soundLabel(language, key), value))
          .join("");

  elements.confidenceValue.textContent = `${Math.round((report.topConfidence || 0) * 100)}%`;
  elements.confidenceRing.style.setProperty(
    "--percent",
    `${((report.topConfidence || 0) * 100).toFixed(1)}`,
  );
  elements.primarySummaryCard.className = `hero-card tone-${report.primaryReason || "idle"}`;

  toggleFlag(elements.highPitchFlag, report.highPitchFlag);
  toggleFlag(elements.painFlag, report.painAlert);
  toggleFlag(elements.illnessFlag, report.illnessFlag);
}

function updateLiveMeters(frame) {
  const profile = getProfile();
  elements.dbValue.textContent = `${Math.round(frame.db)} dB`;
  elements.pitchValue.textContent = frame.pitch ? `${Math.round(frame.pitch)} Hz` : "--";
  elements.liveSoundType.textContent = soundLabel(profile.language, frame.soundType);
  elements.intensityFill.style.width = `${Math.round(frame.intensity * 100)}%`;
  elements.soundTypeBars.innerHTML = Object.entries(frame.soundTypeScores)
    .map(([key, value]) => barRow(soundLabel(profile.language, key), value))
    .join("");
}

function updateLiveTimer() {
  const elapsed = Date.now() - live.eventStartedAt;
  elements.durationValue.textContent = formatShortDuration(elapsed);
}

function handleAddProfile() {
  const next = addProfile(state, { name: `Baby ${state.profiles.length + 1}` });
  state.selectedDate = new Date().toISOString().slice(0, 10);
  save();
  renderApp();
  syncProfileForm(next);
}

function handleProfileChange(event) {
  state.activeProfileId = event.target.value;
  save();
  renderApp();
}

function handleDateChange(event) {
  state.selectedDate = event.target.value;
  save();
  renderApp();
}

function handleLanguageChange(event) {
  updateActiveProfile((profile) => {
    profile.language = event.target.value;
  });
}

function handleThemeChange(event) {
  updateActiveProfile((profile) => {
    profile.theme = event.target.value;
  });
}

function handleProfileSave(event) {
  event.preventDefault();
  updateActiveProfile((profile) => {
    profile.name = elements.babyNameInput.value.trim() || "Baby";
    profile.birthdate = elements.birthdateInput.value;
    profile.feedingMethod = elements.feedingMethodInput.value;
    profile.caregiverNames = elements.caregiverInput.value
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
    profile.knownConditions = elements.conditionsInput.value.trim();
  });
}

function handleFeedSubmit(event) {
  event.preventDefault();
  updateActiveProfile((profile) => {
    addFeedLog(profile, {
      time: toIso(elements.feedTimeInput.value),
      durationMin: Number(elements.feedDurationInput.value || 15),
      type: elements.feedTypeInput.value,
      volumeOz: elements.feedVolumeInput.value,
      nightFeed: elements.nightFeedInput.checked,
    });
  });
  seedDefaultDateTimes();
}

function handleSleepSubmit(event) {
  event.preventDefault();
  updateActiveProfile((profile) => {
    addSleepLog(profile, {
      startAt: toIso(elements.sleepStartInput.value),
      endAt: toIso(elements.sleepEndInput.value),
      type: elements.sleepTypeInput.value,
      training: elements.sleepTrainingInput.checked,
    });
  });
  seedDefaultDateTimes();
}

function handleDiaperSubmit(event) {
  event.preventDefault();
  updateActiveProfile((profile) => {
    addDiaperLog(profile, {
      time: toIso(elements.diaperTimeInput.value),
      kind: elements.diaperKindInput.value,
    });
  });
  seedDefaultDateTimes();
}

function handleSymptomSubmit(event) {
  event.preventDefault();
  updateActiveProfile((profile) => {
    addSymptomLog(profile, {
      time: toIso(elements.symptomTimeInput.value),
      symptom: elements.symptomTypeInput.value,
      note: elements.symptomNoteInput.value.trim(),
    });
  });
  seedDefaultDateTimes();
}

function handleSettingsChange() {
  updateActiveProfile((profile) => {
    profile.settings.sensitivity = Number(elements.sensitivityInput.value);
    profile.settings.escalationMinutes = Number(elements.escalationInput.value);
    profile.settings.quietStopSeconds = Number(elements.quietInput.value);
    profile.settings.highPitchThreshold = Number(elements.highPitchInput.value);
    profile.settings.notifications = elements.notificationsToggle.checked;
    profile.settings.vibrateOnly = elements.vibrateToggle.checked;
    profile.settings.doNotDisturb = elements.dndToggle.checked;
    profile.settings.backgroundListening = elements.backgroundToggle.checked;
  });
}

function handleDocumentClick(event) {
  const nowTarget = event.target.closest("[data-now-target]");
  if (nowTarget) {
    const target = document.getElementById(nowTarget.dataset.nowTarget);
    if (target) {
      target.value = toDateTimeLocal(new Date());
    }
  }

  const calendarDay = event.target.closest(".calendar-day");
  if (calendarDay) {
    state.selectedDate = calendarDay.dataset.date;
    save();
    renderApp();
  }
}

function handleHistoryChange(event) {
  const card = event.target.closest("[data-detection-id]");
  if (!card) {
    return;
  }

  const field = event.target.dataset.field;
  if (!field) {
    return;
  }

  updateActiveProfile((profile) => {
    updateDetection(profile, card.dataset.detectionId, { [field]: event.target.value });
    rebuildModelMemory(profile);
  });
}

function handleHistoryInput(event) {
  const card = event.target.closest("[data-detection-id]");
  if (!card || event.target.dataset.field !== "note") {
    return;
  }

  updateActiveProfile((profile) => {
    updateDetection(profile, card.dataset.detectionId, { note: event.target.value });
  });
}

function handleExportCsv() {
  const profile = getProfile();
  const csv = exportDetectionsCsv(profile);
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${profile.name}-cry-log.csv`);
}

function handlePrint() {
  const profile = getProfile();
  const report = buildPediatricianReport(profile, state.selectedDate);
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) {
    return;
  }
  win.document.write(
    `<pre style="font:16px/1.5 Inter, sans-serif; padding:24px;">${escapeHtml(report)}</pre>`,
  );
  win.document.close();
  win.focus();
  win.print();
}

function handlePediatricianReport() {
  const profile = getProfile();
  const report = buildPediatricianReport(profile, state.selectedDate);
  const win = window.open("", "_blank", "width=960,height=760");
  if (!win) {
    return;
  }

  win.document.write(`
    <html>
      <head><title>${profile.name} report</title></head>
      <body style="font-family: Inter, sans-serif; padding: 24px; background:#0c1020; color:white;">
        <pre style="white-space: pre-wrap; line-height:1.55;">${escapeHtml(report)}</pre>
      </body>
    </html>
  `);
  win.document.close();
}

async function requestNotificationPermission() {
  if (!("Notification" in window)) {
    return;
  }

  const permission = await Notification.requestPermission();
  if (permission === "granted") {
    updateActiveProfile((profile) => {
      profile.settings.notifications = true;
    });
  }
}

function maybeSendEventAlerts(frame) {
  const profile = getProfile();
  const elapsedMinutes = (Date.now() - live.eventStartedAt) / 60000;
  const recentWindow = live.eventFrameStats.slice(-20);
  const dbTrend =
    recentWindow.length >= 6
      ? recentWindow[recentWindow.length - 1].db - recentWindow[0].db
      : 0;

  if (!live.notifiedEscalation && elapsedMinutes >= profile.settings.escalationMinutes) {
    live.notifiedEscalation = true;
    sendNotification("Escalation alert", "Crying has lasted past the alert threshold.", profile);
  }

  if (!live.notifiedHighPitch && frame.highPitch) {
    live.notifiedHighPitch = true;
    sendNotification(
      "High-pitched cry flag",
      "Pitch crossed the configured high-pitch threshold.",
      profile,
    );
  }

  if (!live.notifiedIntensityTrend && dbTrend >= 8) {
    live.notifiedIntensityTrend = true;
    sendNotification(
      "Intensity rising",
      "Volume is trending upward during the same event.",
      profile,
      true,
    );
  }
}

function sendNotification(title, body, profile, oncePerTick = false) {
  if (
    profile.settings.doNotDisturb &&
    isWithinQuietHours(profile.settings.dndStart, profile.settings.dndEnd)
  ) {
    return;
  }

  if (profile.settings.vibrationEnabled && navigator.vibrate) {
    navigator.vibrate(profile.settings.vibrateOnly ? 180 : [120, 100, 120]);
  }

  if (profile.settings.notifications && Notification.permission === "granted") {
    if (oncePerTick && document.visibilityState === "visible") {
      return;
    }

    new Notification(title, { body });
  }
}

function applyTheme(profile) {
  const theme =
    profile.theme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "contrast"
      : profile.theme;
  elements.appShell.dataset.theme = theme;
}

function updateActiveProfile(mutator) {
  updateProfile(state, state.activeProfileId, (profile) => {
    mutator(profile);
    return profile;
  });
  save();
  renderApp();
}

function save() {
  saveState(state);
}

function getProfile() {
  return getActiveProfile(state);
}

function seedDefaultDateTimes() {
  const now = new Date();
  const minusHour = new Date(now.getTime() - 60 * 60 * 1000);
  const minusTwenty = new Date(now.getTime() - 20 * 60 * 1000);
  const minusTen = new Date(now.getTime() - 10 * 60 * 1000);

  if (!elements.feedTimeInput.value) elements.feedTimeInput.value = toDateTimeLocal(minusHour);
  if (!elements.sleepStartInput.value) elements.sleepStartInput.value = toDateTimeLocal(minusHour);
  if (!elements.sleepEndInput.value) elements.sleepEndInput.value = toDateTimeLocal(minusTwenty);
  if (!elements.diaperTimeInput.value) elements.diaperTimeInput.value = toDateTimeLocal(minusTen);
  if (!elements.symptomTimeInput.value) elements.symptomTimeInput.value = toDateTimeLocal(now);
  if (!elements.feedDurationInput.value) elements.feedDurationInput.value = "15";
}

function drawIdleWaveform() {
  const context = elements.liveWaveformCanvas.getContext("2d");
  const { width, height } = elements.liveWaveformCanvas;

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#09101f";
  context.fillRect(0, 0, width, height);

  const gradient = context.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, "rgba(127,199,255,0.14)");
  gradient.addColorStop(1, "rgba(113,231,194,0.14)");
  context.fillStyle = gradient;

  for (let x = 0; x < width; x += 16) {
    const waveHeight = 18 + 16 * Math.sin(x / 48);
    context.fillRect(x, height / 2 - waveHeight / 2, 8, waveHeight);
  }
}

function drawLiveWaveform(samples) {
  const context = elements.liveWaveformCanvas.getContext("2d");
  const { width, height } = elements.liveWaveformCanvas;

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#09101f";
  context.fillRect(0, 0, width, height);

  context.strokeStyle = "rgba(255,255,255,0.08)";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, height / 2);
  context.lineTo(width, height / 2);
  context.stroke();

  const gradient = context.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, "#8fd5ff");
  gradient.addColorStop(1, "#79e7c5");
  context.strokeStyle = gradient;
  context.lineWidth = 2;
  context.beginPath();

  const step = Math.max(1, Math.floor(samples.length / width));
  for (let x = 0; x < width; x += 1) {
    const index = x * step;
    const value = samples[index] || 0;
    const y = height / 2 + value * (height * 0.32);
    if (x === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  }

  context.stroke();
}

function drawStaticWaveform(samples) {
  if (!samples) {
    return;
  }

  const context = elements.liveWaveformCanvas.getContext("2d");
  const { width, height } = elements.liveWaveformCanvas;

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#09101f";
  context.fillRect(0, 0, width, height);

  const step = Math.ceil(samples.length / width);
  const gradient = context.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, "#ffbd6f");
  gradient.addColorStop(1, "#87b7ff");
  context.strokeStyle = gradient;
  context.lineWidth = 2;
  context.beginPath();

  for (let x = 0; x < width; x += 1) {
    const start = x * step;
    const end = Math.min(start + step, samples.length);
    let min = 1;
    let max = -1;

    for (let index = start; index < end; index += 1) {
      min = Math.min(min, samples[index]);
      max = Math.max(max, samples[index]);
    }

    context.moveTo(x, ((1 - max) * height) / 2);
    context.lineTo(x, ((1 - min) * height) / 2);
  }

  context.stroke();
}

function setLiveStatus(text) {
  elements.monitorStatus.textContent = text;
}

function summarizeFrameStats(frames) {
  if (!frames.length) {
    return { peakDb: 0, avgDb: 0, peakPitch: 0 };
  }

  const peakDb = Math.max(...frames.map((frame) => frame.db || 0));
  const avgDb = frames.reduce((sum, frame) => sum + (frame.db || 0), 0) / frames.length;
  const peakPitch = Math.max(...frames.map((frame) => frame.pitch || 0));

  return { peakDb, avgDb, peakPitch };
}

function reasonCountsTemplate() {
  return {
    hunger: 0,
    tired: 0,
    pain: 0,
    discomfort: 0,
    overstimulated: 0,
    burpNeeded: 0,
    boredom: 0,
  };
}

function rebuildModelMemory(profile) {
  const bias = {};
  const offsets = {};

  profile.logs.detections.forEach((entry) => {
    if (entry.feedback === "right" && entry.primaryReason) {
      offsets[entry.primaryReason] = (offsets[entry.primaryReason] || 0) + 0.01;
    }

    if (entry.feedback === "wrong") {
      if (entry.primaryReason) {
        offsets[entry.primaryReason] = (offsets[entry.primaryReason] || 0) - 0.03;
      }

      if (entry.correctedReason) {
        bias[entry.correctedReason] = (bias[entry.correctedReason] || 0) + 0.03;
      }
    }

    if (entry.response === "feed") {
      bias.hunger = (bias.hunger || 0) + 0.005;
    }
    if (entry.response === "burp") {
      bias.burpNeeded = (bias.burpNeeded || 0) + 0.01;
    }
    if (entry.response === "diaper") {
      bias.discomfort = (bias.discomfort || 0) + 0.008;
    }
    if (entry.response === "dark-room") {
      bias.tired = (bias.tired || 0) + 0.008;
    }
  });

  profile.modelMemory.reasonBias = bias;
  profile.modelMemory.confidenceOffsets = offsets;
  profile.modelMemory.feedbackCount = profile.logs.detections.filter(
    (entry) => entry.feedback,
  ).length;
}

function barRow(label, value) {
  return `
    <div class="bar-row">
      <span class="bar-label">${label}</span>
      <div class="bar-track" aria-hidden="true"><span style="width:${Math.round(
        value * 100,
      )}%; background:linear-gradient(90deg, #87b7ff, #79e7c5);"></span></div>
      <span class="bar-value">${Math.round(value * 100)}%</span>
    </div>
  `;
}

function toggleFlag(element, visible) {
  element.classList.toggle("is-hidden", !visible);
}

function toIso(value) {
  return new Date(value).toISOString();
}

function toDateTimeLocal(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function responseOptions(selectedValue) {
  const options = [
    ["", "--"],
    ["feed", "Feed"],
    ["burp", "Burp"],
    ["diaper", "Diaper"],
    ["rock", "Rock"],
    ["hold", "Hold"],
    ["pacifier", "Pacifier"],
    ["dark-room", "Dark room"],
    ["medicine", "Medicine"],
  ];

  return options
    .map(
      ([value, label]) =>
        `<option value="${value}" ${selectedValue === value ? "selected" : ""}>${label}</option>`,
    )
    .join("");
}

function feedbackOptions(selectedValue) {
  const options = [
    ["", "--"],
    ["right", "Right"],
    ["close", "Close"],
    ["wrong", "Wrong"],
  ];

  return options
    .map(
      ([value, label]) =>
        `<option value="${value}" ${selectedValue === value ? "selected" : ""}>${label}</option>`,
    )
    .join("");
}

function formatShortDuration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function reasonColor(reason) {
  return {
    hunger: "#ffbd6f",
    tired: "#87b7ff",
    pain: "#ff7f9f",
    discomfort: "#8ce3c1",
    overstimulated: "#cf91ff",
    burpNeeded: "#74e2d4",
    boredom: "#b6c4e0",
  }[reason];
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function getRecorderOptions() {
  const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  const mimeType = mimeTypes.find((type) => MediaRecorder.isTypeSupported(type));
  return mimeType ? { mimeType } : {};
}

async function acquireWakeLock() {
  if (!("wakeLock" in navigator) || !getProfile().settings.backgroundListening) {
    return;
  }

  try {
    live.wakeLock = await navigator.wakeLock.request("screen");
  } catch (error) {
    console.warn("Wake lock unavailable", error);
  }
}

function releaseWakeLock() {
  live.wakeLock?.release?.().catch(() => {});
  live.wakeLock = null;
}

function isWithinQuietHours(start, end) {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const [startHour, startMinute] = start.split(":").map(Number);
  const [endHour, endMinute] = end.split(":").map(Number);
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;

  if (startMinutes <= endMinutes) {
    return nowMinutes >= startMinutes && nowMinutes <= endMinutes;
  }

  return nowMinutes >= startMinutes || nowMinutes <= endMinutes;
}
