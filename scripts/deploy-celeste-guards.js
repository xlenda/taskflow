const fs = require('fs');
const path = require('path');

const LOCAL_PUBLIC_KEY_ALIASES = Object.freeze([
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
]);

const PRODUCTION_BACKEND_ALIASES = Object.freeze({
  url: Object.freeze([
    'CELESTE_SUPABASE_URL',
    'SUPABASE_URL',
    'EXPO_PUBLIC_SUPABASE_URL',
  ]),
  publicKey: Object.freeze([
    'CELESTE_SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY',
    'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  ]),
  secretKey: Object.freeze([
    'CELESTE_SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_SECRET_KEY',
  ]),
});
const PRODUCTION_TEXT_REQUIRED = Object.freeze([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_PAID_DATA_TERMS_ACCEPTED',
  'ANTHROPIC_TEXT_MODEL',
  'ANTHROPIC_TEXT_EFFORT',
  'CELESTE_TEXT_PRIMARY',
]);
const PRODUCTION_SECURITY_REQUIRED = Object.freeze([
  'CELESTE_ACTOR_HASH_SECRET',
]);
const GENERATION_QUOTA_SCHEMA_VERSION = 10;
const AI_REPORT_GATEWAY_SCHEMA_VERSION = 2;
const AI_REPORT_GATEWAY_EXPANSION_SCHEMA_VERSION = 1;
const AI_REPORT_RETENTION_DAYS = 180;
// 1 anchor + 6 primary visions + 6 secondary visions + 6 affirmations.
const JOURNEY_VISUAL_COUNT = 19;
const JOURNEY_VISION_AUDIO_UNITS = 6 * 32;
const JOURNEY_AFFIRMATION_AUDIO_UNITS = 6 * 16;
const COMPLETE_JOURNEY_AUDIO_UNITS =
  JOURNEY_VISION_AUDIO_UNITS + JOURNEY_AFFIRMATION_AUDIO_UNITS;
const OPERATION_QUOTA_REQUIREMENTS = Object.freeze({
  scene: Object.freeze({
    userDailyUnits: 12,
    actorDailyUnits: 12,
    allowedUnits: Object.freeze([4, 12]),
  }),
  visual: Object.freeze({
    userDailyUnits: JOURNEY_VISUAL_COUNT * 8,
    actorDailyUnits: JOURNEY_VISUAL_COUNT * 8,
    allowedUnits: Object.freeze([8]),
  }),
  audio: Object.freeze({
    userDailyUnits: COMPLETE_JOURNEY_AUDIO_UNITS,
    actorDailyUnits: COMPLETE_JOURNEY_AUDIO_UNITS,
    allowedUnits: Object.freeze([1, 4, 8, 12, 16, 20]),
  }),
  dream: Object.freeze({
    userDailyUnits: 3,
    actorDailyUnits: 3,
    allowedUnits: Object.freeze([3]),
  }),
  translation: Object.freeze({
    userDailyUnits: 3,
    actorDailyUnits: 3,
    allowedUnits: Object.freeze([3]),
  }),
});
const COMPLETE_JOURNEY_DAILY_UNITS =
  OPERATION_QUOTA_REQUIREMENTS.scene.userDailyUnits +
  OPERATION_QUOTA_REQUIREMENTS.visual.userDailyUnits +
  OPERATION_QUOTA_REQUIREMENTS.audio.userDailyUnits;
// Migration 015 (App Attest of the iPhone) as one read-only boolean, checked by
// the web deploy before publishing and by apply-supabase-migrations-from-vercel.ps1
// after applying it: the key table with RLS and the anti-replay window column, no
// anon/authenticated access, and its three RPCs executable by service_role only.
// to_regclass/to_regprocedure turn a missing table or RPC into false, not an error.
const APP_ATTEST_CONTRACT_SQL = [
  'coalesce(',
  "(select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.celeste_app_attest_keys'))",
  "and exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.celeste_app_attest_keys') and a.attname = 'sign_window' and not a.attisdropped)",
  // every table privilege, including the TRUNCATE/REFERENCES/TRIGGER that Supabase default privileges hand out and RLS does not cover
  "and not has_table_privilege('anon', to_regclass('public.celeste_app_attest_keys'), 'select,insert,update,delete,truncate,references,trigger')",
  "and not has_table_privilege('authenticated', to_regclass('public.celeste_app_attest_keys'), 'select,insert,update,delete,truncate,references,trigger')",
  "and has_function_privilege('service_role', to_regprocedure('public.celeste_register_app_attest_key(text,uuid,text,text,text)'), 'execute')",
  "and has_function_privilege('service_role', to_regprocedure('public.celeste_app_attest_key(text,uuid)'), 'execute')",
  "and has_function_privilege('service_role', to_regprocedure('public.celeste_advance_app_attest_counter(text,uuid,bigint)'), 'execute')",
  "and not has_function_privilege('anon', to_regprocedure('public.celeste_register_app_attest_key(text,uuid,text,text,text)'), 'execute')",
  "and not has_function_privilege('anon', to_regprocedure('public.celeste_app_attest_key(text,uuid)'), 'execute')",
  "and not has_function_privilege('anon', to_regprocedure('public.celeste_advance_app_attest_counter(text,uuid,bigint)'), 'execute')",
  "and not has_function_privilege('authenticated', to_regprocedure('public.celeste_register_app_attest_key(text,uuid,text,text,text)'), 'execute')",
  "and not has_function_privilege('authenticated', to_regprocedure('public.celeste_app_attest_key(text,uuid)'), 'execute')",
  "and not has_function_privilege('authenticated', to_regprocedure('public.celeste_advance_app_attest_counter(text,uuid,bigint)'), 'execute')",
  ', false)',
].join(' ');

function requireText(value, name) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new Error(`Variavel obrigatoria ausente: ${name}`);
  return text;
}

function validatePublicKey(value, name) {
  const key = requireText(value, name);
  if (key.length < 20 || key.length > 4096 || /\s/.test(key)) {
    throw new Error(`${name} invalida`);
  }
  if (/^(?:sb_)?secret_/i.test(key) || /service[_-]?role/i.test(key)) {
    throw new Error(`${name} nao pode conter uma chave secreta`);
  }
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload && payload.role && payload.role !== 'anon') {
        throw new Error(`${name} deve ter role anon`);
      }
    } catch (error) {
      if (/role anon/.test(error && error.message)) throw error;
    }
  }
  return key;
}

function anonymousSignupHeaders(publicKey) {
  const key = validatePublicKey(publicKey, 'Supabase public key');
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
  };
  // New opaque publishable keys are not JWTs. Legacy anon JWTs keep the
  // Authorization header for backwards compatibility.
  if (!/^sb_publishable_/i.test(key)) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

const PAYWALL_PREVIEW_VARIABLE = 'EXPO_PUBLIC_CELESTE_PAYWALL_PREVIEW';

// A previa do paywall (planos de mentira, compra que libera sem cobrar) nunca vai ao ar: o deploy para
// se a variavel estiver ligada no ambiente ou em qualquer arquivo .env* da raiz (o Expo le esses arquivos
// no export). So vazio ou "0" passam.
function refusePaywallPreview(env = {}, rootDir) {
  const off = (value) => ['', '0'].includes(String(value == null ? '' : value).trim());
  if (!off(env[PAYWALL_PREVIEW_VARIABLE])) {
    throw new Error(`${PAYWALL_PREVIEW_VARIABLE} esta ligada no ambiente; a previa do paywall nunca e publicada`);
  }
  const line = new RegExp(`^\\s*(?:export\\s+)?${PAYWALL_PREVIEW_VARIABLE}\\s*=(.*)$`);
  for (const name of fs.readdirSync(rootDir)) {
    if (!name.startsWith('.env') || !fs.statSync(path.join(rootDir, name)).isFile()) continue;
    for (const text of fs.readFileSync(path.join(rootDir, name), 'utf8').split(/\r?\n/)) {
      const found = line.exec(text);
      if (found && !off(found[1].replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2'))) {
        throw new Error(`${PAYWALL_PREVIEW_VARIABLE} esta ligada em ${name}; a previa do paywall nunca e publicada`);
      }
    }
  }
  return true;
}

function validateLocalBuildEnvironment(env = {}) {
  const missing = [];
  if (!String(env.EXPO_PUBLIC_SUPABASE_URL || '').trim()) {
    missing.push('EXPO_PUBLIC_SUPABASE_URL');
  }
  const selectedPublicKey = LOCAL_PUBLIC_KEY_ALIASES.find((name) => String(env[name] || '').trim());
  if (!selectedPublicKey) {
    missing.push(LOCAL_PUBLIC_KEY_ALIASES.join(' ou '));
  }
  if (missing.length) {
    throw new Error(`Variaveis publicas do build ausentes: ${missing.join(', ')}`);
  }
  if (String(env.EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY || '').trim()) {
    throw new Error('EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY e proibida no bundle');
  }
  let url;
  try {
    url = new URL(requireText(env.EXPO_PUBLIC_SUPABASE_URL, 'EXPO_PUBLIC_SUPABASE_URL'));
  } catch (_error) {
    throw new Error('EXPO_PUBLIC_SUPABASE_URL invalida');
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('EXPO_PUBLIC_SUPABASE_URL deve usar HTTPS sem credenciais');
  }
  for (const name of LOCAL_PUBLIC_KEY_ALIASES) {
    if (String(env[name] || '').trim()) validatePublicKey(env[name], name);
  }
  return true;
}

function parseJsonObject(output, label) {
  const text = String(output || '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error(`${label} nao retornou JSON`);
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch (_error) {
    throw new Error(`${label} retornou JSON invalido`);
  }
}

function sameIntegerSet(actual, expected) {
  if (!Array.isArray(actual) || actual.some((value) => !Number.isInteger(value))) return false;
  const normalized = [...new Set(actual)].sort((left, right) => left - right);
  return (
    normalized.length === expected.length &&
    normalized.every((value, index) => value === expected[index])
  );
}

function validateOperationQuotaPayload(payload) {
  if (
    !payload ||
    payload.schemaVersion !== GENERATION_QUOTA_SCHEMA_VERSION ||
    payload.reserveSignature !== true ||
    payload.legacyReserveDisabled !== true ||
    payload.operationQuota !== true ||
    payload.operationQuotaVersion !== 1 ||
    payload.weightedGlobalQuota !== true ||
    !Number.isInteger(payload.perUserDailyUnits) ||
    payload.perUserDailyUnits < COMPLETE_JOURNEY_DAILY_UNITS ||
    !Number.isInteger(payload.actorDailyUnits) ||
    payload.actorDailyUnits < COMPLETE_JOURNEY_DAILY_UNITS ||
    !Number.isInteger(payload.globalDailyUnits) ||
    payload.globalDailyUnits < COMPLETE_JOURNEY_DAILY_UNITS ||
    !payload.operationPolicies ||
    typeof payload.operationPolicies !== 'object' ||
    Array.isArray(payload.operationPolicies)
  ) {
    return false;
  }

  return Object.entries(OPERATION_QUOTA_REQUIREMENTS).every(([operation, required]) => {
    const policy = payload.operationPolicies[operation];
    return (
      policy &&
      policy.enabled === true &&
      Number.isInteger(policy.userDailyUnits) &&
      policy.userDailyUnits >= required.userDailyUnits &&
      Number.isInteger(policy.actorDailyUnits) &&
      policy.actorDailyUnits >= required.actorDailyUnits &&
      sameIntegerSet(policy.allowedUnits, required.allowedUnits)
    );
  });
}

function validateProductionEnvironmentOutput(output) {
  const payload = parseJsonObject(output, 'Vercel env ls');
  const envs = Array.isArray(payload.envs) ? payload.envs : [];
  const production = new Map();
  for (const item of envs) {
    if (!item || typeof item.key !== 'string') continue;
    const targets = Array.isArray(item.target) ? item.target : [];
    if (targets.includes('production')) production.set(item.key, item);
  }
  const selected = {};
  const missing = [];
  for (const [kind, aliases] of Object.entries(PRODUCTION_BACKEND_ALIASES)) {
    selected[kind] = aliases.find((name) => production.has(name)) || '';
    if (!selected[kind]) missing.push(aliases.join(' ou '));
  }
  if (missing.length) {
    throw new Error(`Variaveis Supabase do backend ausentes na Vercel: ${missing.join(', ')}`);
  }
  const missingText = PRODUCTION_TEXT_REQUIRED.filter((name) => !production.has(name));
  if (missingText.length) {
    throw new Error(`Variaveis Anthropic do backend ausentes na Vercel: ${missingText.join(', ')}`);
  }
  const missingSecurity = PRODUCTION_SECURITY_REQUIRED.filter((name) => !production.has(name));
  if (missingSecurity.length) {
    throw new Error(`Variaveis de seguranca do backend ausentes na Vercel: ${missingSecurity.join(', ')}`);
  }
  const secret = production.get(selected.secretKey);
  if (secret.type !== 'sensitive') {
    throw new Error(`${selected.secretKey} deve ser Sensitive na Vercel`);
  }
  if (production.get('ANTHROPIC_API_KEY').type !== 'sensitive') {
    throw new Error('ANTHROPIC_API_KEY deve ser Sensitive na Vercel');
  }
  if (production.get('CELESTE_ACTOR_HASH_SECRET').type !== 'sensitive') {
    throw new Error('CELESTE_ACTOR_HASH_SECRET deve ser Sensitive na Vercel');
  }
  return true;
}

async function validateActorQuotaBackend(env = {}, fetchImpl = global.fetch) {
  const urlValue = PRODUCTION_BACKEND_ALIASES.url
    .map((name) => String(env[name] || '').trim())
    .find(Boolean);
  const serviceKey = PRODUCTION_BACKEND_ALIASES.secretKey
    .map((name) => String(env[name] || '').trim())
    .find(Boolean);
  if (!urlValue || !serviceKey) {
    throw new Error(
      'Credenciais locais do backend ausentes para verificar migration 010; deploy bloqueado'
    );
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('Verificacao da migration 010 indisponivel; deploy bloqueado');
  }
  let url;
  try {
    url = new URL(urlValue);
  } catch (_error) {
    throw new Error('URL local do backend invalida para verificar migration 010');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('URL local do backend insegura para verificar migration 010');
  }
  const headers = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (!/^sb_secret_/i.test(serviceKey)) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  let response;
  try {
    response = await fetchImpl(
      `${url.toString().replace(/\/$/, '')}/rest/v1/rpc/celeste_generation_actor_quota_version`,
      { method: 'POST', headers, body: '{}' }
    );
  } catch (_error) {
    throw new Error('Supabase indisponivel ao verificar migration 010; deploy bloqueado');
  }
  if (!response || !response.ok) {
    throw new Error('Migration 010 ausente ou inacessivel no Supabase; deploy bloqueado');
  }
  let payload;
  try {
    payload = await response.json();
  } catch (_error) {
    throw new Error('Migration 010 devolveu contrato invalido; deploy bloqueado');
  }
  if (!validateOperationQuotaPayload(payload)) {
    throw new Error('Migration 010 devolveu contrato de cota invalido; deploy bloqueado');
  }
  return {
    schemaVersion: payload.schemaVersion,
    actorDailyUnits: payload.actorDailyUnits,
    perUserDailyUnits: payload.perUserDailyUnits,
    globalDailyUnits: payload.globalDailyUnits,
    legacyReserveDisabled: true,
    operationQuota: true,
  };
}

function aiReportRolloutMode(env = {}) {
  const configured = String(env.CELESTE_AI_REPORT_ROLLOUT || '').trim().toLowerCase();
  if (!configured || configured === 'final') return 'final';
  if (configured === 'expansion') return 'expansion';
  throw new Error('CELESTE_AI_REPORT_ROLLOUT invalido; deploy bloqueado');
}

function validateAiReportGatewayPayload(payload, rolloutMode = 'final') {
  const commonContract = Boolean(
    payload &&
      payload.serverGateway === true &&
      payload.userQuota === true &&
      payload.actorQuota === true &&
      payload.globalQuota === true &&
      payload.retentionDays === AI_REPORT_RETENTION_DAYS &&
      payload.deleteAll === true
  );
  if (!commonContract) return false;
  const finalContract =
    payload.schemaVersion === AI_REPORT_GATEWAY_SCHEMA_VERSION &&
    payload.legacyClientSubmitDisabled === true;
  if (rolloutMode === 'final') return finalContract;
  if (rolloutMode !== 'expansion') return false;
  const expansionContract =
    payload.schemaVersion === AI_REPORT_GATEWAY_EXPANSION_SCHEMA_VERSION &&
    payload.legacyClientSubmitDisabled === false;
  return finalContract || expansionContract;
}

async function validateAiReportGatewayBackend(env = {}, fetchImpl = global.fetch) {
  const rolloutMode = aiReportRolloutMode(env);
  const urlValue = PRODUCTION_BACKEND_ALIASES.url
    .map((name) => String(env[name] || '').trim())
    .find(Boolean);
  const serviceKey = PRODUCTION_BACKEND_ALIASES.secretKey
    .map((name) => String(env[name] || '').trim())
    .find(Boolean);
  if (!urlValue || !serviceKey) {
    throw new Error(
      'Credenciais locais do backend ausentes para verificar migrations 013/014; deploy bloqueado'
    );
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('Verificacao das migrations 013/014 indisponivel; deploy bloqueado');
  }

  let url;
  try {
    url = new URL(urlValue);
  } catch (_error) {
    throw new Error('URL local do backend invalida para verificar migrations 013/014');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('URL local do backend insegura para verificar migrations 013/014');
  }

  const headers = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (!/^sb_secret_/i.test(serviceKey)) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }

  let response;
  try {
    response = await fetchImpl(
      `${url.toString().replace(/\/$/, '')}/rest/v1/rpc/celeste_ai_content_report_gateway_version`,
      { method: 'POST', headers, body: '{}' }
    );
  } catch (_error) {
    throw new Error('Supabase indisponivel ao verificar migrations 013/014; deploy bloqueado');
  }
  if (!response || !response.ok) {
    throw new Error('Migrations 013/014 ausentes ou inacessiveis no Supabase; deploy bloqueado');
  }

  let payload;
  try {
    payload = await response.json();
  } catch (_error) {
    throw new Error('Migration 014 devolveu contrato invalido; deploy bloqueado');
  }
  if (!validateAiReportGatewayPayload(payload, rolloutMode)) {
    throw new Error('Migration 014 devolveu contrato de gateway invalido; deploy bloqueado');
  }
  return {
    schemaVersion: payload.schemaVersion,
    rolloutMode,
    retentionDays: payload.retentionDays,
    serverGateway: true,
    actorQuota: true,
    globalQuota: true,
    legacyClientSubmitDisabled: true,
    deleteAll: true,
  };
}

function parseDeploymentOutput(output, label = 'Vercel') {
  const payload = parseJsonObject(output, label);
  const rawUrl = typeof payload.url === 'string'
    ? payload.url
    : payload.deployment && typeof payload.deployment.url === 'string'
    ? payload.deployment.url
    : '';
  if (!rawUrl) {
    throw new Error(`${label} nao retornou URL de deployment valida`);
  }
  let url;
  try {
    url = new URL(/^https?:\/\//.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
  } catch (_error) {
    throw new Error(`${label} nao retornou URL de deployment valida`);
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.endsWith('.vercel.app')
  ) {
    throw new Error(`${label} nao retornou URL de deployment segura`);
  }
  return {
    id: typeof payload.id === 'string' ? payload.id : '',
    url: url.origin,
  };
}

function extractAnonymousAccessToken(payload) {
  const token = payload && typeof payload.access_token === 'string'
    ? payload.access_token
    : payload && payload.session && typeof payload.session.access_token === 'string'
    ? payload.session.access_token
    : '';
  if (token.length < 20 || token.length > 4096 || /\s/.test(token)) {
    throw new Error('Supabase nao devolveu uma sessao anonima valida');
  }
  return token;
}

// The live text smoke is ONE /api/gerar-cena call with the 6+6 suite (12 'scene' units): the Anchor Scene, the
// provider and the suite are all checked on that response. 'scene' is capped at 32 units per user and 64 per actor
// per day (migration 010) and gerar-cena commits the units before generating, so a quota refusal proves the spend
// guard, not a broken deploy: skipped with a loud warning, never a rollback. The suite is checked with the server's
// own validator (`validateJourneySuite`), so a valid 200 always passes; anything else throws and rolls back.
// The browser waits longer than api/gerar-cena.js can live (vercel.json maxDuration 460 s), so the answer is always
// the server's. A second call only when the server's validator refused the answer even after its own repair (502);
// a 504 means the server already spent its whole deadline, so a second call would only wait it all again.
const LIVE_SUITE_TIMEOUT_MS = 490_000;
const LIVE_SUITE_ATTEMPTS = 2;

function liveSuiteRetryable(result) {
  return Boolean(result) &&
    result.status === 502 &&
    ['invalid_generation', 'upstream_error'].includes(result.payload && result.payload.error);
}

async function runLiveSuite(post) {
  let result;
  for (let attempt = 0; attempt < LIVE_SUITE_ATTEMPTS; attempt += 1) {
    result = await post();
    if (!liveSuiteRetryable(result)) return result;
  }
  return result;
}

// 08/11: Gemini answered 402 "prepayment credits are depleted" and every Gemini route failed in production. The routes
// now say 503 provider_billing; on the translation, dream and image smokes that is the owner's billing, not a broken
// deploy: skipped with a loud warning (like the daily quota), never a rollback. A generic 503/504 still rolls back.
function liveProviderBilling(result) {
  return Boolean(result) &&
    result.status === 503 &&
    Boolean(result.payload) &&
    result.payload.error === 'provider_billing';
}

function providerBillingWarning(routes) {
  return `\n${'!'.repeat(78)}\nAVISO: smoke de ${routes.join(', ')} PULADO: o Gemini recusou por cobranca (creditos pre-pagos ` +
    'esgotados, 503 provider_billing).\nO deploy NAO foi revertido por isso. Recarregue em https://ai.studio/projects -> ' +
    `Billing e prove depois com: node scripts/deploy-celeste.js --validate-production\n${'!'.repeat(78)}\n`;
}

function validateLiveSceneSuite(result, validateJourneySuite) {
  if (result && result.status === 429 && result.payload && result.payload.error === 'daily_generation_limit_reached') {
    return { skipped: true };
  }
  if (!result || result.status !== 200) {
    throw new Error(`Cena-Ancora + suite 6+6 ao vivo falhou: ${JSON.stringify(result || null).slice(0, 800)}`);
  }
  const payload = result.payload || {};
  const generation = payload.generation || {};
  if (!payload.scene || typeof payload.scene.story !== 'string' || !payload.scene.story.trim() || generation.source !== 'celeste-ai') {
    throw new Error('Celeste AI nao devolveu scene/source=celeste-ai');
  }
  if (generation.provider !== 'anthropic') {
    throw new Error(`Celeste AI nao confirmou Anthropic como provider primario: ${generation.provider || 'ausente'}`);
  }
  if (generation.promptVersion !== 'celeste-journey-suite-v5') {
    throw new Error(`Suite 6+6 ao vivo nao confirmou o prompt esperado: ${generation.promptVersion || 'ausente'}`);
  }
  if (generation.knowledgeVersion !== 'celeste-knowledge-v2') {
    throw new Error('Celeste AI nao confirmou a base esperada');
  }
  try {
    validateJourneySuite(payload.journeySuite, { lang: 'pt' });
  } catch (error) {
    const issue = error && error.evaluation && error.evaluation.issues && error.evaluation.issues[0];
    throw new Error(`Suite 6+6 ao vivo reprovada pelas regras do servidor: ${(issue && issue.code) || (error && (error.code || error.message))}`);
  }
  // the smoke asks like the 1.0.2 app (no suiteFormat): any label but v1 is refused by every 1.0.2 phone, which then
  // asks again at each opening. The long suite (v2) goes only to whoever sends suiteFormat: 2.
  if (payload.journeySuite.version !== 'celeste-journey-suite-v1') {
    throw new Error(`Suite sem suiteFormat nao veio no formato da 1.0.2 (celeste-journey-suite-v1): ${payload.journeySuite.version || 'ausente'}`);
  }
  return { skipped: false, provider: generation.provider, model: generation.model };
}

module.exports = {
  APP_ATTEST_CONTRACT_SQL,
  AI_REPORT_GATEWAY_EXPANSION_SCHEMA_VERSION,
  AI_REPORT_GATEWAY_SCHEMA_VERSION,
  AI_REPORT_RETENTION_DAYS,
  COMPLETE_JOURNEY_DAILY_UNITS,
  GENERATION_QUOTA_SCHEMA_VERSION,
  LIVE_SUITE_ATTEMPTS,
  LIVE_SUITE_TIMEOUT_MS,
  LOCAL_PUBLIC_KEY_ALIASES,
  OPERATION_QUOTA_REQUIREMENTS,
  PRODUCTION_BACKEND_ALIASES,
  PRODUCTION_SECURITY_REQUIRED,
  PRODUCTION_TEXT_REQUIRED,
  anonymousSignupHeaders,
  aiReportRolloutMode,
  extractAnonymousAccessToken,
  liveProviderBilling,
  liveSuiteRetryable,
  parseDeploymentOutput,
  providerBillingWarning,
  runLiveSuite,
  validateAiReportGatewayBackend,
  validateAiReportGatewayPayload,
  refusePaywallPreview,
  validateLocalBuildEnvironment,
  validateActorQuotaBackend,
  validateLiveSceneSuite,
  validateOperationQuotaPayload,
  validateProductionEnvironmentOutput,
};
