const FEATURE_LABELS = {
  intensity: "Intensity",
  pitch: "Pitch",
  rhythm: "Rhythm",
  pause: "Pause",
  harshness: "Harshness",
  rise: "Rise",
  onsets: "Onsets",
  variability: "Variability",
  tone: "Tone Brightness",
};

const REASON_BASELINES = {
  hunger: 0.12,
  tired: 0.12,
  pain: 0.1,
  discomfort: 0.11,
  overstimulated: 0.1,
  burpNeeded: 0.09,
  boredom: 0.08,
};

const EVENT_RECOMMENDATIONS = {
  hunger: "Try feeding now if the last feed gap is already stretching.",
  tired: "Shift to a dimmer, lower-stimulation routine and shorten the awake window.",
  pain: "Check for fever, injury, trapped gas, or anything causing sudden discomfort.",
  discomfort: "Check diaper, temperature, clothing seams, and body position first.",
  overstimulated: "Reduce light, sound, motion, and transition to a calmer space.",
  burpNeeded: "Hold upright and try a burp break before the next feed continues.",
  boredom: "Try face-to-face interaction, movement, or a change of scenery.",
};

const TIP_CARDS = {
  hunger: [
    "Feed gap matters more when the cry is rhythmic and building.",
    "Rooting and hand-to-mouth cues raise the odds that this is hunger.",
  ],
  tired: [
    "Overtired crying tends to climb fast once the awake window is spent.",
    "Shorter soothing loops often work better than more stimulation here.",
  ],
  pain: [
    "A sharply rising, high-pitched cry deserves a faster caregiver check.",
    "Pain predictions should outweigh generic soothing if the pattern is unusual.",
  ],
  discomfort: [
    "Discomfort often improves fastest with a physical checklist first.",
    "Look for diaper, gas, temperature, or clothing pressure before deeper calming.",
  ],
  overstimulated: [
    "Recent clustered cries can point to too much input rather than one need.",
    "Calm light and reduced transitions help validate this category quickly.",
  ],
  burpNeeded: [
    "This score rises when crying appears soon after feeds.",
    "Burp-needed crying often comes in shorter, frustrated bursts.",
  ],
  boredom: [
    "Lower-intensity cries with long quiet stretches can lean social or engagement-based.",
    "A quick scenery change can help separate boredom from discomfort.",
  ],
};

const FRAME_SIZE = 1024;
const HOP_SIZE = 256;

export async function decodeAudioFromBlob(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
  const context = new AudioContextCtor();

  try {
    const audioBuffer = await context.decodeAudioData(arrayBuffer.slice(0));
    return audioBuffer;
  } finally {
    await context.close();
  }
}

export function analyzeCry(audioBuffer, context = {}) {
  const mono = mixToMono(audioBuffer);
  const waveform = normalizeSamples(mono);
  const rawFeatures = extractFeatures(mono, audioBuffer.sampleRate);
  const features = normalizeFeatureVector(rawFeatures);
  const soundTypeScores = scoreSoundTypes(features, rawFeatures);
  const soundType = topKey(soundTypeScores);
  const highPitchFlag =
    rawFeatures.pitch > (context.highPitchThreshold || 720) || features.pitch > 0.74;
  const reasonPredictions =
    soundType === "cry"
      ? scoreReasons(features, rawFeatures, {
          ...context,
          highPitchFlag,
          soundTypeScores,
        })
      : [];

  const primaryReason = reasonPredictions[0]?.key || null;
  const topConfidence =
    reasonPredictions[0]?.confidence || Math.max(...Object.values(soundTypeScores));
  const painAlert =
    soundType === "cry" && primaryReason === "pain" && topConfidence >= 0.62;
  const illnessFlag =
    soundType === "cry" &&
    rawFeatures.duration > 6 &&
    features.intensity < 0.45 &&
    features.tone < 0.32 &&
    features.pause > 0.45;

  return {
    duration: audioBuffer.duration,
    waveform,
    rawFeatures,
    features,
    soundTypeScores,
    soundType,
    highPitchFlag,
    painAlert,
    illnessFlag,
    reasonPredictions,
    primaryReason,
    topConfidence,
    recommendation: primaryReason
      ? EVENT_RECOMMENDATIONS[primaryReason]
      : "No cry reason to score.",
    tipCards: primaryReason ? TIP_CARDS[primaryReason] : [],
    explanation:
      soundType === "cry"
        ? buildCryExplanation(primaryReason, reasonPredictions, features, context)
        : buildSoundTypeExplanation(soundType, soundTypeScores, rawFeatures),
  };
}

export function classifyLiveFrame(samples, sampleRate, sensitivity = 0.58) {
  const rawRms = rms(samples);
  const db = 20 * Math.log10(rawRms + 1e-6) + 96;
  const pitch = estimatePitch(samples, sampleRate);
  const zcr = zeroCrossingRate(samples);
  const brightness = brightnessIndex(samples);
  const crest = crestFactor(samples, rawRms);

  const intensity = clamp(mapRange(db, 28, 86));
  const pitchNorm = clamp(mapRange(pitch || 0, 250, 950));
  const brightnessNorm = clamp(mapRange(brightness, 0.15, 0.9));
  const coughScore = clamp(
    0.34 * intensity +
      0.26 * brightnessNorm +
      0.2 * clamp(crest / 5) +
      0.2 * zcr * 3,
  );
  const sneezeScore = clamp(
    0.32 * intensity +
      0.28 * clamp(crest / 5.5) +
      0.24 * brightnessNorm +
      0.16 * clamp(mapRange(pitch || 0, 700, 1400)),
  );
  const cryScore = clamp(
    0.28 * intensity +
      0.22 * (pitch ? 1 : 0.2) +
      0.18 * clamp(1 - Math.abs(zcr - 0.08) / 0.1) +
      0.18 * clamp(1 - brightnessNorm * 0.4) +
      0.14 * sensitivity,
  );
  const backgroundScore = clamp(
    0.44 * (1 - intensity) +
      0.2 * (pitch ? 0.1 : 1) +
      0.18 * clamp(1 - cryScore) +
      0.18 * clamp(1 - coughScore),
  );

  const scores = softmax({
    cry: cryScore * 3.2,
    cough: coughScore * 2.7,
    sneeze: sneezeScore * 2.7,
    background: backgroundScore * 3.1,
  });

  return {
    db,
    pitch,
    intensity,
    soundType: topKey(scores),
    soundTypeScores: scores,
    highPitch: pitch > 720,
  };
}

export function getFeatureLabels() {
  return FEATURE_LABELS;
}

function scoreReasons(features, rawFeatures, context) {
  const scores = { ...REASON_BASELINES };
  const factors = {};
  Object.keys(scores).forEach((key) => {
    factors[key] = [];
  });

  addScore(scores, factors, "hunger", 0.34 * features.rhythm, "repetitive rhythm");
  addScore(
    scores,
    factors,
    "hunger",
    0.12 * moderate(features.intensity, 0.42, 0.34),
    "moderate intensity",
  );
  addScore(scores, factors, "hunger", 0.12 * clamp(features.rise), "rising intensity arc");
  addScore(
    scores,
    factors,
    "hunger",
    0.12 * moderate(features.pitch, 0.55, 0.28),
    "mid-high pitch",
  );

  addScore(scores, factors, "tired", 0.24 * features.pause, "more pauses");
  addScore(scores, factors, "tired", 0.18 * clamp(1 - features.intensity), "softer loudness");
  addScore(scores, factors, "tired", 0.1 * clamp(1 - features.harshness), "softer timbre");
  addScore(scores, factors, "tired", 0.13 * moderate(features.rhythm, 0.42, 0.28), "slower cadence");

  addScore(scores, factors, "pain", 0.24 * features.intensity, "high intensity");
  addScore(scores, factors, "pain", 0.22 * features.pitch, "high pitch");
  addScore(scores, factors, "pain", 0.18 * features.harshness, "sharp timbre");
  addScore(scores, factors, "pain", 0.14 * clamp(1 - features.pause), "few pauses");
  addScore(scores, factors, "pain", context.highPitchFlag ? 0.16 : 0, "high-pitched flag");

  addScore(
    scores,
    factors,
    "discomfort",
    0.2 * moderate(features.intensity, 0.56, 0.34),
    "mid-high loudness",
  );
  addScore(scores, factors, "discomfort", 0.16 * features.harshness, "roughness");
  addScore(
    scores,
    factors,
    "discomfort",
    0.14 * moderate(features.pause, 0.34, 0.28),
    "intermittent bursts",
  );
  addScore(scores, factors, "discomfort", 0.12 * features.onsets, "frequent restarts");

  addScore(scores, factors, "overstimulated", 0.22 * features.variability, "high variability");
  addScore(scores, factors, "overstimulated", 0.16 * features.tone, "brighter tone");
  addScore(
    scores,
    factors,
    "overstimulated",
    0.14 * moderate(features.intensity, 0.62, 0.28),
    "ramped intensity",
  );
  addScore(scores, factors, "overstimulated", 0.12 * clamp(1 - features.pause), "low pause time");

  addScore(scores, factors, "burpNeeded", 0.18 * features.onsets, "short reset bursts");
  addScore(
    scores,
    factors,
    "burpNeeded",
    0.16 * moderate(features.harshness, 0.42, 0.3),
    "frustrated edge",
  );
  addScore(
    scores,
    factors,
    "burpNeeded",
    0.13 * moderate(features.pause, 0.4, 0.28),
    "stop-start pattern",
  );
  addScore(
    scores,
    factors,
    "burpNeeded",
    0.12 * moderate(rawFeatures.duration / 10, 0.25, 0.2),
    "short cry session",
  );
  addScore(
    scores,
    factors,
    "burpNeeded",
    0.08 * moderate(features.pitch, 0.48, 0.25),
    "mid pitch frustration",
  );

  addScore(scores, factors, "boredom", 0.12 * clamp(1 - features.intensity), "lower intensity");
  addScore(scores, factors, "boredom", 0.08 * clamp(1 - features.harshness), "soft timbre");
  addScore(scores, factors, "boredom", 0.05 * clamp(1 - features.onsets), "low urgency");
  addScore(scores, factors, "boredom", 0.05 * clamp(1 - features.pitch), "lower pitch");

  Object.entries(context.reasonBias || {}).forEach(([reason, boost]) => {
    if (reason in scores) {
      addScore(scores, factors, reason, boost * 2, "context boost");
    }
  });

  Object.entries(context.confidenceOffsets || {}).forEach(([reason, delta]) => {
    if (reason in scores) {
      addScore(scores, factors, reason, delta, "feedback calibration");
    }
  });

  const normalized = softmax(
    Object.fromEntries(
      Object.entries(scores).map(([key, value]) => [key, value * 4.2]),
    ),
  );

  return Object.entries(normalized)
    .map(([key, confidence]) => ({
      key,
      confidence,
      factors: factors[key].sort((a, b) => b.weight - a.weight).slice(0, 3),
    }))
    .sort((a, b) => b.confidence - a.confidence);
}

function scoreSoundTypes(features, rawFeatures) {
  const durationNorm = clamp(mapRange(rawFeatures.duration, 0.6, 6));
  const shortNorm = clamp(1 - mapRange(rawFeatures.duration, 0.2, 1.6));

  const cry = clamp(
    0.36 * durationNorm +
      0.2 * features.rhythm +
      0.12 * features.intensity +
      0.16 * rawFeatures.voicedRatio +
      0.16 * clamp(1 - features.pause * 0.45),
  );

  const cough = clamp(
    0.28 * shortNorm +
      0.22 * features.harshness +
      0.18 * clamp(rawFeatures.crest / 5) +
      0.18 * features.onsets +
      0.14 * clamp(1 - rawFeatures.voicedRatio),
  );

  const sneeze = clamp(
    0.5 * shortNorm +
      0.22 * clamp(rawFeatures.crest / 5.5) +
      0.18 * features.pitch +
      0.1 * clamp(features.rise + 0.18),
  );

  const background = clamp(
    0.28 * clamp(1 - features.intensity) +
      0.26 * clamp(1 - rawFeatures.voicedRatio) +
      0.12 * shortNorm +
      0.16 * clamp(1 - features.rhythm) +
      0.12 * clamp(1 - features.onsets),
  );

  return softmax({
    cry: cry * 3.6,
    cough: cough * 3.2,
    sneeze: sneeze * 3.1,
    background: background * 3.4,
  });
}

function extractFeatures(samples, sampleRate) {
  const frameCount = Math.max(1, Math.floor((samples.length - FRAME_SIZE) / HOP_SIZE) + 1);
  const energyFrames = [];
  const pitchFrames = [];
  const brightnessFrames = [];
  const zcrFrames = [];
  let lowEnergyFrames = 0;
  let onsetCount = 0;
  let voicedFrames = 0;
  let lastEnergy = 0;
  let maxAttack = 0;
  let burstCount = 0;
  let inBurst = false;

  for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
    const start = frameIndex * HOP_SIZE;
    const frame = samples.subarray(start, Math.min(start + FRAME_SIZE, samples.length));
    const energy = rms(frame);
    const brightness = brightnessIndex(frame);
    const zcr = zeroCrossingRate(frame);
    const pitch = frameIndex % 2 === 0 ? estimatePitch(frame, sampleRate) : 0;

    energyFrames.push(energy);
    brightnessFrames.push(brightness);
    zcrFrames.push(zcr);

    if (pitch > 0) {
      pitchFrames.push(pitch);
      voicedFrames += 1;
    }

    if (energy < 0.02) {
      lowEnergyFrames += 1;
      inBurst = false;
    } else if (!inBurst) {
      burstCount += 1;
      inBurst = true;
    }

    if (frameIndex > 0) {
      const attack = energy - lastEnergy;
      maxAttack = Math.max(maxAttack, attack);
      if (attack > 0.025) {
        onsetCount += 1;
      }
    }

    lastEnergy = energy;
  }

  const duration = samples.length / sampleRate;
  const intensity = rms(samples);
  const meanEnergy = mean(energyFrames);
  const energyStd = standardDeviation(energyFrames, meanEnergy);
  const pitchMean = mean(pitchFrames);
  const pitchStd = standardDeviation(pitchFrames, pitchMean);
  const brightnessMean = mean(brightnessFrames);
  const zcrMean = mean(zcrFrames);
  const peak = peakAmplitude(samples);
  const crest = crestFactor(samples, intensity);

  return {
    duration,
    intensity,
    pitch: pitchMean || 0,
    rhythm: envelopeRegularity(energyFrames),
    pause: lowEnergyFrames / frameCount,
    harshness: clamp(
      (brightnessMean * 0.55 + zcrMean * 2.2 + maxAttack * 10 + clamp(crest / 5)) / 4,
    ),
    rise: energyRise(energyFrames),
    onsets: onsetCount / Math.max(duration, 0.001),
    variability: clamp((pitchStd / 220 + energyStd / Math.max(meanEnergy, 0.01)) / 2.4),
    tone: brightnessMean,
    voicedRatio: voicedFrames / Math.max(1, Math.ceil(frameCount / 2)),
    peak,
    crest,
    burstDensity: burstCount / Math.max(duration, 0.001),
  };
}

function normalizeFeatureVector(raw) {
  return {
    intensity: clamp(mapRange(raw.intensity, 0.004, 0.08)),
    pitch: clamp(mapRange(raw.pitch, 250, 950)),
    rhythm: clamp(raw.rhythm),
    pause: clamp(raw.pause),
    harshness: clamp(raw.harshness),
    rise: clamp((raw.rise + 1) / 2),
    onsets: clamp(mapRange(raw.onsets, 0.2, 8)),
    variability: clamp(raw.variability),
    tone: clamp(mapRange(raw.tone, 0.12, 0.95)),
  };
}

function buildCryExplanation(primaryReason, predictions, features, context) {
  const dominant = predictions.slice(0, 2).map((entry) => entry.key);
  const descriptors = [];

  if (features.rhythm > 0.62) descriptors.push("regular rhythm");
  if (features.pause > 0.58) descriptors.push("more pauses");
  if (features.harshness > 0.58) descriptors.push("sharper timbre");
  if (features.pitch > 0.62) descriptors.push("higher pitch");
  if (features.intensity > 0.65) descriptors.push("higher intensity");

  const contextNote = context.signals?.[0] ? ` ${context.signals[0]}.` : "";
  return `${capitalize(primaryReason)} leads over ${dominant[1] || "other causes"} with ${
    descriptors.slice(0, 3).join(", ") || "a mixed acoustic pattern"
  }.${contextNote}`;
}

function buildSoundTypeExplanation(soundType, scores, rawFeatures) {
  const confidence = Math.round((scores[soundType] || 0) * 100);
  return `${capitalize(soundType)} detected at ${confidence}% confidence over a ${rawFeatures.duration.toFixed(
    1,
  )}s event.`;
}

function mixToMono(audioBuffer) {
  const output = new Float32Array(audioBuffer.length);
  for (let channel = 0; channel < audioBuffer.numberOfChannels; channel += 1) {
    const data = audioBuffer.getChannelData(channel);
    for (let index = 0; index < audioBuffer.length; index += 1) {
      output[index] += data[index] / audioBuffer.numberOfChannels;
    }
  }
  return output;
}

function normalizeSamples(samples) {
  const peak = peakAmplitude(samples);
  if (peak === 0) {
    return samples.slice();
  }
  const normalized = new Float32Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    normalized[index] = samples[index] / peak;
  }
  return normalized;
}

function estimatePitch(frame, sampleRate) {
  const minLag = Math.floor(sampleRate / 950);
  const maxLag = Math.floor(sampleRate / 250);
  let bestLag = -1;
  let bestScore = 0;

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let correlation = 0;
    for (let index = 0; index < frame.length - lag; index += 1) {
      correlation += frame[index] * frame[index + lag];
    }
    if (correlation > bestScore) {
      bestScore = correlation;
      bestLag = lag;
    }
  }

  if (bestLag === -1 || bestScore < 0.001) {
    return 0;
  }

  return sampleRate / bestLag;
}

function brightnessIndex(frame) {
  let diffEnergy = 0;
  let amplitudeEnergy = 0;

  for (let index = 1; index < frame.length; index += 1) {
    diffEnergy += Math.abs(frame[index] - frame[index - 1]);
    amplitudeEnergy += Math.abs(frame[index]);
  }

  return amplitudeEnergy === 0 ? 0 : diffEnergy / amplitudeEnergy;
}

function zeroCrossingRate(frame) {
  let crossings = 0;

  for (let index = 1; index < frame.length; index += 1) {
    if (
      (frame[index - 1] >= 0 && frame[index] < 0) ||
      (frame[index - 1] < 0 && frame[index] >= 0)
    ) {
      crossings += 1;
    }
  }

  return crossings / Math.max(1, frame.length);
}

function envelopeRegularity(values) {
  if (values.length < 4) {
    return 0.5;
  }

  const avg = mean(values);
  const centered = values.map((value) => value - avg);
  let best = 0;

  for (let lag = 1; lag < Math.min(16, centered.length - 1); lag += 1) {
    let numerator = 0;
    let leftPower = 0;
    let rightPower = 0;

    for (let index = 0; index < centered.length - lag; index += 1) {
      numerator += centered[index] * centered[index + lag];
      leftPower += centered[index] ** 2;
      rightPower += centered[index + lag] ** 2;
    }

    if (leftPower && rightPower) {
      best = Math.max(best, numerator / Math.sqrt(leftPower * rightPower));
    }
  }

  return clamp((best + 1) / 2);
}

function energyRise(energyFrames) {
  const split = Math.floor(energyFrames.length / 2);
  if (split === 0) {
    return 0;
  }
  const firstHalf = mean(energyFrames.slice(0, split));
  const secondHalf = mean(energyFrames.slice(split));
  return clamp((secondHalf - firstHalf) / 0.08, -1, 1);
}

function rms(frame) {
  if (!frame.length) {
    return 0;
  }

  let sum = 0;
  for (let index = 0; index < frame.length; index += 1) {
    sum += frame[index] * frame[index];
  }
  return Math.sqrt(sum / frame.length);
}

function peakAmplitude(samples) {
  let peak = 0;
  for (let index = 0; index < samples.length; index += 1) {
    peak = Math.max(peak, Math.abs(samples[index]));
  }
  return peak;
}

function crestFactor(samples, rawRms) {
  return rawRms === 0 ? 0 : peakAmplitude(samples) / rawRms;
}

function moderate(value, center, width) {
  return clamp(1 - Math.abs(value - center) / width);
}

function softmax(input) {
  const entries = Object.entries(input);
  const max = Math.max(...entries.map(([, value]) => value));
  const exp = entries.map(([key, value]) => [key, Math.exp(value - max)]);
  const total = exp.reduce((sum, [, value]) => sum + value, 0);
  return Object.fromEntries(exp.map(([key, value]) => [key, value / total]));
}

function addScore(scores, factors, key, value, label) {
  if (!value) {
    return;
  }
  scores[key] += value;
  factors[key].push({ label, weight: value });
}

function topKey(scores) {
  return Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
}

function mean(values) {
  if (!values.length) {
    return 0;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function standardDeviation(values, average = mean(values)) {
  if (!values.length) {
    return 0;
  }
  const variance =
    values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function mapRange(value, min, max) {
  if (max === min) {
    return 0;
  }
  return (value - min) / (max - min);
}

function clamp(value, min = 0, max = 1) {
  return Math.min(Math.max(value, min), max);
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
