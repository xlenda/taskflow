const {
  JOURNEY_CATEGORIES,
  JOURNEY_SUITE_VERSION,
  createPersonalContentSuite,
} = require('./personalContentSuite');
const { createPersonalContentSuite: createFirstLocalSuite } = require('./personalContentSuiteV1');
const { createPersonalContentSuite: createSecondLocalSuite } = require('./personalContentSuiteV2');

// The local generator a manifestation's suite was born with: 1 = released until 21/10 (frozen), 2 = released until
// 30/11 (frozen, with the future frame), 3 = the current banks (1.0.3, no frame). Existing people keep the texts they
// know and the image briefs their paid images are keyed on.
const LOCAL_SUITE_GENERATORS = { 1: createFirstLocalSuite, 2: createSecondLocalSuite, 3: createPersonalContentSuite };
const LOCAL_SUITE_VERSION = 3;

const JOURNEY_KINDS = Object.freeze(['vision', 'affirmation']);
const CATEGORY_ACCENTS = Object.freeze({
  Love: 0,
  Wealth: 1,
  Career: 2,
  Health: 3,
  Confidence: 4,
  Peace: 5,
});

const clean = (value, max) =>
  typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
    : '';

const sourceObject = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

const itemKey = (kind, category) => `${kind}:${category}`;

const isDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

function normalizeItems(value, fallbackItems, kind) {
  const source = Array.isArray(value) ? value : [];
  const byCategory = new Map(
    source
      .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      .map((item) => [item.category, item])
  );

  return JOURNEY_CATEGORIES.map((category, index) => {
    const fallback = fallbackItems[index];
    const raw = byCategory.get(category) || {};
    if (kind === 'vision') {
      return {
        key: itemKey(kind, category),
        category,
        title: clean(raw.title, 120) || fallback.title,
        story: clean(raw.story, 2400) || fallback.story,
        visualBrief: clean(raw.visualBrief, 420) || fallback.visualBrief,
      };
    }
    return {
      key: itemKey(kind, category),
      category,
      text: clean(raw.text, 500) || fallback.text,
      visualBrief: clean(raw.visualBrief, 420) || fallback.visualBrief,
    };
  });
}

function normalizePersonalJourneySuite(value, fallback) {
  const safeFallback = sourceObject(fallback);
  const source = sourceObject(value);
  // 2 = the long, frameless AI texts (1.0.3); 1 = everything before them and every local suite
  const contentFormat = source.source === 'remote' && source.contentFormat === 2 ? 2 : 1;
  return {
    version: contentFormat === 2 ? 'celeste-journey-suite-v2' : JOURNEY_SUITE_VERSION,
    contentFormat,
    source: source.source === 'remote' ? 'remote' : 'local',
    visions: normalizeItems(source.visions, safeFallback.visions || [], 'vision'),
    affirmations: normalizeItems(
      source.affirmations,
      safeFallback.affirmations || [],
      'affirmation'
    ),
  };
}

// `category` is the area of the desire (the manifestation's category): the local suite places her desire there.
function buildPersonalJourneySuites({ desire, profile, stored, originLang, category } = {}) {
  const source = sourceObject(stored);
  const sourceLang = source.originLang === 'en' || source.originLang === 'pt'
    ? source.originLang
    : originLang === 'en'
    ? 'en'
    : 'pt';
  // A suite saved before the versions existed was built by the first generator; a new manifestation (nothing
  // stored yet) gets the current one.
  const localVersion = LOCAL_SUITE_GENERATORS[source.localVersion]
    ? source.localVersion
    : Object.keys(source).length
    ? 1
    : LOCAL_SUITE_VERSION;
  const fallbackFor = (lang) => LOCAL_SUITE_GENERATORS[localVersion]({
    desire: lang === sourceLang ? desire : '',
    profile: lang === sourceLang ? profile : {},
    lang,
    category,
  });
  const ptFallback = fallbackFor('pt');
  const enFallback = fallbackFor('en');
  const preserved = (value) => {
    const candidate = sourceObject(value);
    return candidate.source === 'remote' ? candidate : null;
  };
  return {
    originLang: sourceLang,
    localVersion,
    // the day a paid suite was last asked (the first one or the format-2 upgrade): at most one a day, whatever happened
    ...(isDay(source.suiteUpgradeTriedOn) ? { suiteUpgradeTriedOn: source.suiteUpgradeTriedOn } : {}),
    // Local suites are deterministic fallbacks and are rebuilt when their
    // contract changes. Remote suites are paid personal content and must never
    // be discarded while repairing the alternate-language fallback.
    pt: normalizePersonalJourneySuite(preserved(source.pt), ptFallback),
    en: normalizePersonalJourneySuite(preserved(source.en), enFallback),
  };
}

function journeyVisualStatusKey(manifestationId, journeyKey) {
  return `journey:${clean(manifestationId, 120)}:${clean(journeyKey, 80)}`;
}

function anchorManifestationForState(state) {
  const manifestations = Array.isArray(state && state.manifestations)
    ? state.manifestations
    : [];
  return (
    manifestations.find((item) => item && item.id === state.anchorSceneId) ||
    manifestations.find((item) => item && item.origin === 'onboarding-anchor') ||
    manifestations[manifestations.length - 1] ||
    null
  );
}

function personalJourneyItemsForState(state, kind, requestedLang) {
  if (!JOURNEY_KINDS.includes(kind)) return [];
  const anchor = anchorManifestationForState(state);
  if (!anchor) return [];
  const lang = requestedLang === 'en' || requestedLang === 'pt'
    ? requestedLang
    : state && state.lang === 'en'
    ? 'en'
    : 'pt';
  const suites = sourceObject(anchor.journeySuiteByLang);
  const suite = sourceObject(suites[lang]);
  const source = kind === 'vision' ? suite.visions : suite.affirmations;
  const visuals = sourceObject(anchor.journeyVisuals);
  const storyEdits = sourceObject(sourceObject(anchor.journeyStoryEditsByLang)[lang]);

  return (Array.isArray(source) ? source : []).map((entry) => {
    const key = itemKey(kind, entry.category);
    const generatedStory = kind === 'vision' ? clean(entry.story, 2400) : '';
    return {
      ...entry,
      ...(kind === 'vision' ? { generatedStory } : {}),
      ...(kind === 'vision' && clean(storyEdits[key], 2400)
        ? { story: clean(storyEdits[key], 2400), userEdited: true }
        : {}),
      key,
      id: `${anchor.id}:${key}`,
      manifestationId: anchor.id,
      sourceTitle: anchor.title,
      lang,
      speechLang: lang,
      accent: CATEGORY_ACCENTS[entry.category] ?? 0,
      visualKey: visuals[key] && visuals[key].cacheKey,
      secondaryVisualKey:
        kind === 'vision' && visuals[`${key}:secondary`]
          ? visuals[`${key}:secondary`].cacheKey
          : undefined,
      visualStatusKey: journeyVisualStatusKey(anchor.id, key),
      secondaryVisualStatusKey:
        kind === 'vision'
          ? journeyVisualStatusKey(anchor.id, `${key}:secondary`)
          : undefined,
      personalized: true,
      source: kind,
    };
  });
}

function personalVisionOptionsForState(state, requestedLang) {
  const visions = personalJourneyItemsForState(state, 'vision', requestedLang);
  const anchor = anchorManifestationForState(state);
  if (!anchor) return visions;
  const story = clean(anchor.story, 1200);
  const manifestationId = clean(anchor.id, 120);
  if (!story || !manifestationId) return visions;
  const lang = requestedLang === 'en' || requestedLang === 'pt'
    ? requestedLang
    : state && state.lang === 'en'
    ? 'en'
    : 'pt';
  const sourceTitle = clean(anchor.title, 120);
  const label = lang === 'en' ? 'Anchor Scene' : 'Cena-Âncora';
  const anchorOption = {
    id: `anchor:${manifestationId}`,
    key: 'anchor-scene',
    manifestationId,
    category: anchor.category || 'Personal',
    title: sourceTitle ? `${label}: ${sourceTitle}` : label,
    story,
    generatedStory: story,
    sourceTitle,
    lang,
    speechLang: lang,
    accent: CATEGORY_ACCENTS[anchor.category] ?? 0,
    visualKey: clean(sourceObject(anchor.visual).cacheKey, 180) || undefined,
    personalized: true,
    source: 'anchor',
  };
  return [...visions, anchorOption];
}

function validPersonalJourneyIds(state, kind) {
  return new Set(personalJourneyItemsForState(state, kind).map((item) => item.id));
}

// The old texts open with a fixed frame; the screens show them without it. Display only: the stored text stays.
const FUTURE_FRAME = {
  pt: /^\s*imagine\s+uma\s+possibilidade\s+do\s+seu\s+futuro\s*[:.,;—–-]?\s*/i,
  en: /^\s*imagine\s+one\s+possibility\s+in\s+your\s+future\s*[:.,;—–-]?\s*/i,
};

function stripFutureFrame(story, lang) {
  const text = typeof story === 'string' ? story.trim() : '';
  const rest = text.replace(FUTURE_FRAME[lang === 'en' ? 'en' : 'pt'], '');
  return rest === text ? text : rest.charAt(0).toLocaleUpperCase() + rest.slice(1);
}

// The one-time upgrade swaps only the words: key, category and visualBrief stay the current ones, so the ids, the
// paid images (keyed on the brief) and her edits keep pointing at the same items.
function mergeUpgradedSuite(current, upgraded) {
  const base = sourceObject(current);
  const next = sourceObject(upgraded);
  const freshFor = (items, category) =>
    sourceObject((Array.isArray(items) ? items : []).find((item) => item && item.category === category));
  return {
    ...base,
    ...(next.contentFormat === 2 ? { version: 'celeste-journey-suite-v2', contentFormat: 2 } : {}),
    visions: (base.visions || []).map((item) => {
      const fresh = freshFor(next.visions, item.category);
      return fresh.story ? { ...item, title: fresh.title || item.title, story: fresh.story } : item;
    }),
    affirmations: (base.affirmations || []).map((item) => {
      const fresh = freshFor(next.affirmations, item.category);
      return fresh.text ? { ...item, text: fresh.text } : item;
    }),
  };
}

// A paid (remote) suite written before format 2, in the app language, not yet asked today.
function suiteUpgradeRequest(state, today) {
  const anchor = anchorManifestationForState(state);
  const lang = state && state.lang === 'en' ? 'en' : 'pt';
  const suites = sourceObject(anchor && anchor.journeySuiteByLang);
  const suite = sourceObject(suites[lang]);
  if (!anchor || suite.source !== 'remote' || suite.contentFormat === 2 || suites.suiteUpgradeTriedOn === today) {
    return null;
  }
  const briefs = (items, kind) =>
    (Array.isArray(items) ? items : []).map((item) => ({ category: item.category, kind, visualBrief: item.visualBrief }));
  return {
    manifestationId: anchor.id,
    lang,
    desire: anchor.title,
    category: anchor.category || 'Wealth',
    preserveVisualBriefs: [...briefs(suite.visions, 'vision'), ...briefs(suite.affirmations, 'affirmation')],
  };
}

function updateSuites(state, manifestationId, change) {
  if (!state || !Array.isArray(state.manifestations)) return state;
  return {
    ...state,
    manifestations: state.manifestations.map((item) =>
      item && item.id === manifestationId
        ? { ...item, journeySuiteByLang: change(sourceObject(item.journeySuiteByLang)) }
        : item
    ),
  };
}

// Any paid suite request (the first remote suite or the one-time format-2 upgrade) records its day BEFORE it is sent.
// `update(change)` applies change(state) to the latest state and may return the save as a promise: false = not on
// disk, and nothing is sent (a closed app must not repeat a paid request the same day). -> whether it was recorded.
async function markSuiteTried(update, manifestationId, today) {
  const saved = await update((current) =>
    updateSuites(current, manifestationId, (suites) => ({ ...suites, suiteUpgradeTriedOn: today }))
  );
  return saved !== false;
}

// The first paid suite (the anchor still has the local one): at most one request a day too, so a server that keeps
// failing is asked once a day instead of at every opening. `generate()` asks the server. -> its answer, or null.
// `paused()` (optional): automatic texts paused after a verification refusal -> nothing is sent AND the day is not
// spent, so the request still happens once the pause ends that same day.
async function requestFirstSuiteOnce({ state, today, update, generate, paused }) {
  const anchor = anchorManifestationForState(state);
  if (!anchor || sourceObject(anchor.journeySuiteByLang).suiteUpgradeTriedOn === today) return null;
  if (paused && (await paused())) return null;
  if (!(await markSuiteTried(update, anchor.id, today))) return null;
  return generate();
}

// One request, then nothing more that day: the day is saved BEFORE the request, so a failure, a closed app or five
// openings wait for another day. Only a format-2 answer is merged (a provider without it answers v1: kept as is).
// `update(change)` as in markSuiteTried; `generate(request)` asks the server.
async function upgradeSuiteOnce({ state, today, update, generate, paused }) {
  const request = suiteUpgradeRequest(state, today);
  if (!request) return false;
  if (paused && (await paused())) return false;
  if (!(await markSuiteTried(update, request.manifestationId, today))) return false;
  const remote = await generate(request);
  const upgraded = remote && remote.journeySuite;
  if (!upgraded || upgraded.contentFormat !== 2) return false;
  update((current) => updateSuites(current, request.manifestationId, (suites) => {
    const suite = sourceObject(suites[request.lang]);
    return suite.source === 'remote' && suite.contentFormat !== 2
      ? { ...suites, [request.lang]: mergeUpgradedSuite(suite, upgraded) }
      : suites;
  }));
  return true;
}

module.exports = {
  JOURNEY_CATEGORIES,
  JOURNEY_SUITE_VERSION,
  anchorManifestationForState,
  buildPersonalJourneySuites,
  journeyVisualStatusKey,
  markSuiteTried,
  mergeUpgradedSuite,
  normalizePersonalJourneySuite,
  personalJourneyItemsForState,
  personalVisionOptionsForState,
  requestFirstSuiteOnce,
  stripFutureFrame,
  suiteUpgradeRequest,
  upgradeSuiteOnce,
  validPersonalJourneyIds,
};
