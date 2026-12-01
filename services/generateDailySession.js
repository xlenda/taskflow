// Sessão diária 1.0.3 (spec 7), lado do app. O servidor escreve os textos pessoais do dia (api/gerar-cena.js,
// task: 'daily_session'); sem consentimento de texto por IA, ou com a IA fora, os modelos locais na hora e nova
// tentativa na abertura seguinte enquanto a sessão não foi ouvida, no máximo 3 por sessão. As decisões são puras:
// o AppContext só as chama. O contador de tentativas viaja em texts.aiAttempts (normalizeDailySession o preserva).
import { CLOUD_CONSENT_VERSION, hasCurrentCloudConsentVersion } from '../constants/cloudConsent';
import { txt } from '../constants/i18n';
import { DAILY_TEXT_LIMITS, localDailyTexts, validDailyTexts } from '../utils/dailySession';
import { anchorManifestationForState } from '../utils/personalJourney';
import { journeyForDay } from '../utils/weeklyJourney';
import {
  API_TIMEOUT_MS,
  minimizeProfile,
  profileConfirmsAdult,
  redactThirdPartyNames,
  thirdPartyNames,
} from './generatePersonalizedScene';

export const DAILY_SESSION_VERSION = 'celeste-daily-session-v1';
export const MAX_DAILY_SESSION_ATTEMPTS = 3;
const USED_AFFIRMATIONS_SENT = 6;
const PROD_API_URL = 'https://celeste-jet-two.vercel.app';

const clean = (value, max) =>
  typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const lastUsed = (list) =>
  (Array.isArray(list) ? list : []).map((text) => clean(text, 300)).filter(Boolean).slice(-USED_AFFIRMATIONS_SENT);
const attemptsOf = (texts) => (texts && Number.isInteger(texts.aiAttempts) ? texts.aiAttempts : 0);

// The scene's address (services/generatePersonalizedScene.js): the same paid route.
function apiEndpoint() {
  const configured = clean(process.env.EXPO_PUBLIC_CELESTE_API_URL, 500).replace(/\/$/, '');
  if (configured) return `${configured}/api/gerar-cena`;
  if (typeof window !== 'undefined' && window.location) return '/api/gerar-cena';
  return `${PROD_API_URL}/api/gerar-cena`;
}

// Unit tests inject fetch directly; the server remains the security boundary.
async function paidApiHeaders(fetchImpl, body) {
  if (fetchImpl) return {};
  const { celestePaidApiHeaders } = require('./celesteApiSession');
  return celestePaidApiHeaders({ operation: 'scene', body });
}

async function paidApiRefused(fetchImpl, headers, status, code) {
  if (!fetchImpl) await require('./celesteApiSession').celestePaidApiRefused(headers, status, code);
}

/**
 * input: { profile, lang, desire, sceneTitle, journey: journeyForDay(day) | null, checkinText, usedAffirmations, number }
 * -> the request body, or null without the AI-text consent (then nothing leaves the device). Only the reduced
 * onboarding answers go; other people's names are taken out of her words before anything is cut.
 */
export function buildDailySessionRequest({ profile, lang, desire, sceneTitle, journey, checkinText, usedAffirmations, number } = {}) {
  const source = profile && typeof profile === 'object' ? profile : {};
  if (!hasCurrentCloudConsentVersion(source) || source.cloudPersonalization !== true || !profileConfirmsAdult(source)) {
    return null;
  }
  const locale = lang === 'en' ? 'en' : 'pt';
  const names = thirdPartyNames(source);
  const hers = (value, max) => clean(redactThirdPartyNames(value, names, locale), max);
  const checkin = hers(checkinText, DAILY_TEXT_LIMITS.checkin);
  return {
    task: 'daily_session',
    lang: locale,
    desire: hers(desire, 240),
    sceneTitle: hers(sceneTitle, 160),
    profile: minimizeProfile(source, null, locale, true),
    journey: {
      theme: clean(journey && journey.theme && journey.theme.title && journey.theme.title[locale], 120),
      action: clean(journey && journey.day && journey.day.action && journey.day.action[locale], 200),
    },
    checkin: checkin ? { text: checkin } : null,
    usedAffirmations: lastUsed(usedAffirmations),
    number,
    cloudConsent: true,
    cloudConsentVersion: CLOUD_CONSENT_VERSION,
    adultConfirmed: true,
  };
}

function dailyTextsFrom(payload, lang) {
  const raw = payload && payload.dailySession;
  if (!raw || raw.version !== DAILY_SESSION_VERSION || typeof raw.care !== 'boolean') return null;
  const texts = {
    recognition: raw.recognition,
    affirmations: Array.isArray(raw.affirmations) ? [...raw.affirmations] : null,
    closing: raw.closing,
  };
  return validDailyTexts(texts) ? { ...texts, lang: lang === 'en' ? 'en' : 'pt', source: 'ai', care: raw.care } : null;
}

/** -> { ok: true, texts: { recognition, affirmations, closing, lang, source: 'ai', care } } | { ok: false, error }. Never throws. */
export async function requestDailySession(input, { signal, fetchImpl } = {}) {
  if (!input) return { ok: false, error: 'cloud_consent_required' };
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal && signal.aborted) abort();
  else if (signal) signal.addEventListener('abort', abort);
  const timer = setTimeout(abort, API_TIMEOUT_MS);
  const body = JSON.stringify(input);
  try {
    const headers = await paidApiHeaders(fetchImpl, body);
    const response = await (fetchImpl || fetch)(apiEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      cache: 'no-store',
      signal: controller.signal,
      body,
    });
    const payload = await Promise.resolve().then(() => response.json()).catch(() => null);
    if (!response.ok) {
      const code = payload && typeof payload.error === 'string' ? payload.error : '';
      await paidApiRefused(fetchImpl, headers, response.status, code);
      return { ok: false, error: code || `daily_api_${response.status}` };
    }
    const texts = dailyTextsFrom(payload, input.lang);
    return texts ? { ok: true, texts } : { ok: false, error: 'invalid_response' };
  } catch (error) {
    if (error && error.name === 'AbortError') return { ok: false, error: 'aborted' };
    return { ok: false, error: (error && typeof error.code === 'string' && error.code) || 'network' };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', abort);
  }
}

/** May the app ask the server (again) for the texts of this session: consent, not heard yet, not AI yet, under 3. */
export function mayRequestDailySession({ consent, heard, texts } = {}) {
  return consent === true && !heard && !(texts && texts.source === 'ai') && attemptsOf(texts) < MAX_DAILY_SESSION_ATTEMPTS;
}

/**
 * What to store for the session after one try (or none): the AI texts, else the local ones right away.
 * previous: the texts stored for this session (null the first time); result: requestDailySession's, undefined when
 * no request was made. -> { texts (with aiAttempts), retry: whether the next opening may ask again }.
 */
export function settleDailySessionTexts({ consent, result, previous, input = {} } = {}) {
  if (!result && previous) return { texts: previous, retry: mayRequestDailySession({ consent, texts: previous }) };
  const aiAttempts = attemptsOf(previous) + (result ? 1 : 0);
  if (result && result.ok) return { texts: { ...result.texts, aiAttempts }, retry: false };
  const local = localDailyTexts({
    desire: input.desire,
    lang: input.lang,
    checkinText: input.checkinText,
    journeyAction: input.journey && input.journey.day ? input.journey.day.action : undefined,
    usedAffirmations: lastUsed(input.usedAffirmations),
    number: input.number,
  });
  const texts = { ...local, aiAttempts };
  return { texts, retry: mayRequestDailySession({ consent, texts }) };
}

// What the request and the device's own texts start from: her anchor's title and the week's journey on `day`.
function dailySessionInput({ state, number, checkinText, usedAffirmations, day }) {
  const lang = state && state.lang === 'en' ? 'en' : 'pt';
  const anchor = anchorManifestationForState(state);
  const title = txt(anchor && anchor.title, lang);
  return {
    profile: state && state.profile,
    lang,
    desire: title,
    sceneTitle: title,
    journey: journeyForDay(day),
    checkinText,
    usedAffirmations,
    number,
  };
}

/** The device's own texts for session `number`, with no request (a session heard before its texts were stored). */
export function localSessionTexts(state, number, day) {
  return settleDailySessionTexts({ input: dailySessionInput({ state, number, day }) }).texts;
}

/**
 * One opening's work for the texts of session `number` (not heard yet): at most one request to the server, else the
 * device's own texts. state: the app state (anchor scene, profile, lang); previous: the texts stored for this
 * session, null the first time; checkinText: her latest answer; usedAffirmations: the ones before this session;
 * day: the day she will hear it (the week's journey). `request` only changes in tests.
 * beforeRequest(texts) -> Promise<boolean>: saves the attempt before anything is sent (texts = what stays if the
 * request fails: the device's texts with aiAttempts + 1); anything but true = not saved, and nothing is sent, so an
 * app closed mid-request never gets a 4th paid attempt.
 * -> { texts, retry, asked, error }: texts === previous when nothing changed; `used` travels with new texts.
 */
export async function resolveDailySessionTexts({
  state,
  number,
  previous = null,
  checkinText,
  usedAffirmations,
  day,
  request = requestDailySession,
  beforeRequest = async () => true,
  signal,
} = {}) {
  const input = dailySessionInput({ state, number, checkinText, usedAffirmations, day });
  const body = buildDailySessionRequest(input);
  const consent = body !== null;
  const withUsed = (texts) => ({ ...texts, used: lastUsed(usedAffirmations) });
  let asked = mayRequestDailySession({ consent, heard: false, texts: previous });
  if (asked) {
    const charged = settleDailySessionTexts({ consent, result: { ok: false, error: 'pending' }, previous, input });
    asked = (await beforeRequest(withUsed(charged.texts))) === true;
  }
  const result = asked ? await request(body, { signal }) : undefined;
  const settled = settleDailySessionTexts({ consent, result, previous, input });
  return {
    texts: settled.texts === previous ? previous : withUsed(settled.texts),
    retry: settled.retry,
    asked,
    error: result && !result.ok ? result.error : null,
  };
}
