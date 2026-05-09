export const STORAGE_KEY = "baby-cry-translator-v2";

export const REASONS = [
  "hunger",
  "tired",
  "pain",
  "discomfort",
  "overstimulated",
  "burpNeeded",
  "boredom",
];

export const SOUND_TYPES = ["cry", "cough", "sneeze", "background"];

export function makeId(prefix = "id") {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createProfile(overrides = {}) {
  const now = new Date();
  const birthdate = new Date(now);
  birthdate.setMonth(birthdate.getMonth() - 2);

  return {
    id: makeId("baby"),
    name: "Baby",
    birthdate: birthdate.toISOString().slice(0, 10),
    feedingMethod: "breast",
    knownConditions: "",
    caregiverNames: ["Parent 1", "Parent 2"],
    language: "en",
    theme: "dark",
    quickActionsOpen: true,
    settings: {
      sensitivity: 0.58,
      escalationMinutes: 2,
      quietStopSeconds: 7,
      highPitchThreshold: 720,
      notifications: false,
      vibrateOnly: false,
      doNotDisturb: false,
      dndStart: "22:00",
      dndEnd: "06:00",
      painOnlyAlerts: false,
      backgroundListening: true,
      highContrast: false,
      sleepTrainingMode: false,
      vibrationEnabled: true,
      autoQuietNotice: true,
    },
    modelMemory: {
      reasonBias: {},
      confidenceOffsets: {},
      learnedPatterns: [],
      feedbackCount: 0,
    },
    logs: {
      detections: [],
      feeds: [],
      sleeps: [],
      diapers: [],
      symptoms: [],
      notes: [],
    },
    ...overrides,
  };
}

export function createDefaultState() {
  const profile = createProfile();
  return {
    activeProfileId: profile.id,
    selectedDate: new Date().toISOString().slice(0, 10),
    onboardingComplete: false,
    profiles: [profile],
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createDefaultState();
    }

    const parsed = JSON.parse(raw);
    return migrateState(parsed);
  } catch (error) {
    console.error("Failed to load local state", error);
    return createDefaultState();
  }
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function migrateState(input) {
  if (!input || typeof input !== "object") {
    return createDefaultState();
  }

  const base = createDefaultState();
  const profiles =
    Array.isArray(input.profiles) && input.profiles.length
      ? input.profiles.map((profile) => normalizeProfile(profile))
      : base.profiles;

  const activeProfileId =
    profiles.find((profile) => profile.id === input.activeProfileId)?.id || profiles[0].id;

  return {
    activeProfileId,
    selectedDate: input.selectedDate || base.selectedDate,
    onboardingComplete: Boolean(input.onboardingComplete),
    profiles,
  };
}

export function normalizeProfile(profile) {
  const base = createProfile();

  return {
    ...base,
    ...profile,
    settings: {
      ...base.settings,
      ...(profile.settings || {}),
    },
    modelMemory: {
      ...base.modelMemory,
      ...(profile.modelMemory || {}),
    },
    logs: {
      detections: Array.isArray(profile.logs?.detections) ? profile.logs.detections : [],
      feeds: Array.isArray(profile.logs?.feeds) ? profile.logs.feeds : [],
      sleeps: Array.isArray(profile.logs?.sleeps) ? profile.logs.sleeps : [],
      diapers: Array.isArray(profile.logs?.diapers) ? profile.logs.diapers : [],
      symptoms: Array.isArray(profile.logs?.symptoms) ? profile.logs.symptoms : [],
      notes: Array.isArray(profile.logs?.notes) ? profile.logs.notes : [],
    },
  };
}

export function getActiveProfile(state) {
  return state.profiles.find((profile) => profile.id === state.activeProfileId) || state.profiles[0];
}

export function updateProfile(state, profileId, updater) {
  state.profiles = state.profiles.map((profile) =>
    profile.id === profileId ? updater(normalizeProfile(profile)) : profile,
  );
}

export function addProfile(state, overrides = {}) {
  const profile = createProfile(overrides);
  state.profiles.push(profile);
  state.activeProfileId = profile.id;
  return profile;
}

export function addDetection(profile, detection) {
  profile.logs.detections.unshift({
    id: makeId("cry"),
    note: "",
    caregiver: "",
    response: "",
    feedback: "",
    correctedReason: "",
    ...detection,
  });
}

export function addFeedLog(profile, entry) {
  profile.logs.feeds.unshift({
    id: makeId("feed"),
    type: "bottle",
    durationMin: 15,
    volumeOz: "",
    nightFeed: false,
    time: new Date().toISOString(),
    ...entry,
  });
}

export function addSleepLog(profile, entry) {
  profile.logs.sleeps.unshift({
    id: makeId("sleep"),
    startAt: new Date().toISOString(),
    endAt: new Date().toISOString(),
    type: "nap",
    training: false,
    ...entry,
  });
}

export function addDiaperLog(profile, entry) {
  profile.logs.diapers.unshift({
    id: makeId("diaper"),
    time: new Date().toISOString(),
    kind: "wet",
    ...entry,
  });
}

export function addSymptomLog(profile, entry) {
  profile.logs.symptoms.unshift({
    id: makeId("symptom"),
    time: new Date().toISOString(),
    symptom: "congestion",
    note: "",
    ...entry,
  });
}

export function addNoteLog(profile, entry) {
  profile.logs.notes.unshift({
    id: makeId("note"),
    time: new Date().toISOString(),
    caregiver: "",
    note: "",
    ...entry,
  });
}

export function updateDetection(profile, detectionId, patch) {
  profile.logs.detections = profile.logs.detections.map((detection) =>
    detection.id === detectionId ? { ...detection, ...patch } : detection,
  );
}

export function removeProfile(state, profileId) {
  if (state.profiles.length === 1) {
    return;
  }

  state.profiles = state.profiles.filter((profile) => profile.id !== profileId);
  if (state.activeProfileId === profileId) {
    state.activeProfileId = state.profiles[0].id;
  }
}
