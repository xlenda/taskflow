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
        story: clean(raw.story, 1200) || fallback.story,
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
  return {
    version: JOURNEY_SUITE_VERSION,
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
    const generatedStory = kind === 'vision' ? clean(entry.story, 1200) : '';
    return {
      ...entry,
      ...(kind === 'vision' ? { generatedStory } : {}),
      ...(kind === 'vision' && clean(storyEdits[key], 1200)
        ? { story: clean(storyEdits[key], 1200), userEdited: true }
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

module.exports = {
  JOURNEY_CATEGORIES,
  JOURNEY_SUITE_VERSION,
  anchorManifestationForState,
  buildPersonalJourneySuites,
  journeyVisualStatusKey,
  normalizePersonalJourneySuite,
  personalJourneyItemsForState,
  personalVisionOptionsForState,
  validPersonalJourneyIds,
};
