#!/usr/bin/env node

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const {
  AI_REPORT_GATEWAY_EXPANSION_SCHEMA_VERSION,
  AI_REPORT_GATEWAY_SCHEMA_VERSION,
  AI_REPORT_RETENTION_DAYS,
  COMPLETE_JOURNEY_DAILY_UNITS,
  GENERATION_QUOTA_SCHEMA_VERSION,
  LIVE_SUITE_ATTEMPTS,
  LIVE_SUITE_TIMEOUT_MS,
  anonymousSignupHeaders,
  aiReportRolloutMode,
  extractAnonymousAccessToken,
  liveProviderBilling,
  parseDeploymentOutput,
  providerBillingWarning,
  runLiveSuite,
  validateAiReportGatewayBackend,
  validateActorQuotaBackend,
  validateLiveSceneSuite,
  validateLocalBuildEnvironment,
  validateProductionEnvironmentOutput,
} = require('./deploy-celeste-guards');

const root = path.resolve(__dirname, '..');
const deploySource = fs.readFileSync(path.join(__dirname, 'deploy-celeste.js'), 'utf8');
const e2eSource = fs.readFileSync(path.join(__dirname, 'e2e-prod.js'), 'utf8');

function publicEnv(overrides = {}) {
  return {
    EXPO_PUBLIC_SUPABASE_URL: 'https://celeste-test.supabase.co',
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: `sb_publishable_${'a'.repeat(40)}`,
    ...overrides,
  };
}

function productionEnv(overrides = {}) {
  return JSON.stringify({
    envs: [
      {
        key: 'EXPO_PUBLIC_SUPABASE_URL',
        type: 'encrypted',
        target: ['production'],
      },
      {
        key: 'SUPABASE_PUBLISHABLE_KEY',
        type: 'encrypted',
        target: ['production'],
      },
      {
        key: 'SUPABASE_SECRET_KEY',
        type: 'sensitive',
        target: ['production'],
      },
      {
        key: 'CELESTE_ACTOR_HASH_SECRET',
        type: 'sensitive',
        target: ['production'],
      },
      ...[
        'ANTHROPIC_API_KEY',
        'ANTHROPIC_PAID_DATA_TERMS_ACCEPTED',
        'ANTHROPIC_TEXT_MODEL',
        'ANTHROPIC_TEXT_EFFORT',
        'CELESTE_TEXT_PRIMARY',
      ].map((key) => ({ key, type: 'sensitive', target: ['production'] })),
    ],
    ...overrides,
  });
}

function operationQuotaPayload(overrides = {}) {
  return {
    schemaVersion: 10,
    actorDailyUnits: 960,
    perUserDailyUnits: 480,
    globalDailyUnits: 1200,
    reserveSignature: true,
    legacyReserveDisabled: true,
    operationQuota: true,
    operationQuotaVersion: 1,
    weightedGlobalQuota: true,
    operationPolicies: {
      scene: { userDailyUnits: 32, actorDailyUnits: 64, allowedUnits: [4, 12], enabled: true },
      visual: { userDailyUnits: 176, actorDailyUnits: 352, allowedUnits: [8], enabled: true },
      audio: {
        userDailyUnits: 320,
        actorDailyUnits: 640,
        allowedUnits: [1, 4, 8, 12, 16, 20],
        enabled: true,
      },
      dream: { userDailyUnits: 24, actorDailyUnits: 48, allowedUnits: [3], enabled: true },
      translation: { userDailyUnits: 24, actorDailyUnits: 48, allowedUnits: [3], enabled: true },
    },
    ...overrides,
  };
}

function aiReportGatewayPayload(overrides = {}) {
  return {
    schemaVersion: 2,
    serverGateway: true,
    userQuota: true,
    actorQuota: true,
    globalQuota: true,
    retentionDays: 180,
    legacyClientSubmitDisabled: true,
    deleteAll: true,
    ...overrides,
  };
}

test('deploy environment fails closed without exposing values', () => {
  assert.throws(
    () => validateLocalBuildEnvironment({}),
    /EXPO_PUBLIC_SUPABASE_URL.*EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ou EXPO_PUBLIC_SUPABASE_ANON_KEY/
  );
  assert.strictEqual(validateLocalBuildEnvironment(publicEnv()), true);
  assert.strictEqual(validateLocalBuildEnvironment({
    EXPO_PUBLIC_SUPABASE_URL: 'https://celeste-legacy.supabase.co',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: `legacy-anon-${'d'.repeat(40)}`,
  }), true);
  const publishableHeaders = anonymousSignupHeaders(`sb_publishable_${'e'.repeat(40)}`);
  assert.strictEqual(publishableHeaders.apikey, `sb_publishable_${'e'.repeat(40)}`);
  assert.strictEqual(
    publishableHeaders.Authorization,
    undefined,
    'publishable key opaca nao pode ser enviada como Bearer'
  );
  const legacyAnonKey = `eyJ.${'f'.repeat(40)}.${'a'.repeat(24)}`;
  assert.strictEqual(
    anonymousSignupHeaders(legacyAnonKey).Authorization,
    `Bearer ${legacyAnonKey}`,
    'anon JWT legado precisa continuar no Bearer'
  );
  assert.throws(
    () => validateLocalBuildEnvironment(publicEnv({
      EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: 'must-never-enter-the-bundle',
    })),
    /proibida no bundle/
  );
  assert.throws(
    () => validateLocalBuildEnvironment(publicEnv({
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: `sb_secret_${'b'.repeat(40)}`,
    })),
    /chave secreta/
  );

  assert.strictEqual(validateProductionEnvironmentOutput(productionEnv()), true);
  assert.strictEqual(validateProductionEnvironmentOutput(JSON.stringify({
    envs: [
      { key: 'CELESTE_SUPABASE_URL', type: 'encrypted', target: ['production'] },
      { key: 'CELESTE_SUPABASE_ANON_KEY', type: 'encrypted', target: ['production'] },
      { key: 'CELESTE_SUPABASE_SERVICE_ROLE_KEY', type: 'sensitive', target: ['production'] },
      { key: 'CELESTE_ACTOR_HASH_SECRET', type: 'sensitive', target: ['production'] },
      ...[
        'ANTHROPIC_API_KEY',
        'ANTHROPIC_PAID_DATA_TERMS_ACCEPTED',
        'ANTHROPIC_TEXT_MODEL',
        'ANTHROPIC_TEXT_EFFORT',
        'CELESTE_TEXT_PRIMARY',
      ].map((key) => ({ key, type: 'sensitive', target: ['production'] })),
    ],
  })), true);
  assert.throws(
    () => validateProductionEnvironmentOutput(JSON.stringify({ envs: [] })),
    /CELESTE_SUPABASE_URL ou SUPABASE_URL ou EXPO_PUBLIC_SUPABASE_URL/
  );
  assert.throws(
    () => validateProductionEnvironmentOutput(JSON.stringify({
      envs: JSON.parse(productionEnv()).envs.filter((item) => item.key !== 'ANTHROPIC_API_KEY'),
    })),
    /Variaveis Anthropic.*ANTHROPIC_API_KEY/
  );
  assert.throws(
    () => validateProductionEnvironmentOutput(JSON.stringify({
      envs: JSON.parse(productionEnv()).envs.filter((item) => item.key !== 'CELESTE_ACTOR_HASH_SECRET'),
    })),
    /Variaveis de seguranca.*CELESTE_ACTOR_HASH_SECRET/
  );
  assert.throws(
    () => validateProductionEnvironmentOutput(productionEnv({
      envs: JSON.parse(productionEnv()).envs.map((item) => (
        item.key === 'SUPABASE_SECRET_KEY'
          ? { ...item, type: 'encrypted' }
          : item
      )),
    })),
    /deve ser Sensitive/
  );
  assert.throws(
    () => validateProductionEnvironmentOutput(productionEnv({
      envs: JSON.parse(productionEnv()).envs.map((item) => (
        item.key === 'CELESTE_ACTOR_HASH_SECRET'
          ? { ...item, type: 'encrypted' }
          : item
      )),
    })),
    /CELESTE_ACTOR_HASH_SECRET deve ser Sensitive/
  );
});

test('deployment and anonymous session parsers keep credentials out of logs', () => {
  assert.deepStrictEqual(
    parseDeploymentOutput(JSON.stringify({
      id: 'dpl_candidate123',
      url: 'celeste-candidate.vercel.app',
    })),
    {
      id: 'dpl_candidate123',
      url: 'https://celeste-candidate.vercel.app',
    }
  );
  assert.throws(
    () => parseDeploymentOutput(JSON.stringify({ url: 'http://celeste-candidate.vercel.app' })),
    /URL de deployment segura/
  );
  assert.throws(
    () => parseDeploymentOutput(JSON.stringify({ url: 'https://example.com' })),
    /URL de deployment segura/
  );
  const token = `eyJ.${'c'.repeat(80)}.signature`;
  assert.strictEqual(extractAnonymousAccessToken({ access_token: token }), token);
  assert.throws(() => extractAnonymousAccessToken({}), /sessao anonima valida/);
});

test('deploy probes migration 010 and the full 6+6 capacity without spending quota', async () => {
  const env = {
    CELESTE_SUPABASE_URL: 'https://celeste-test.supabase.co',
    CELESTE_SUPABASE_SERVICE_ROLE_KEY: 'server-service-role-key',
  };
  const calls = [];
  const result = await validateActorQuotaBackend(env, async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      json: async () => operationQuotaPayload(),
    };
  });
  assert.deepStrictEqual(result, {
    schemaVersion: 10,
    actorDailyUnits: 960,
    perUserDailyUnits: 480,
    globalDailyUnits: 1200,
    legacyReserveDisabled: true,
    operationQuota: true,
  });
  assert.strictEqual(GENERATION_QUOTA_SCHEMA_VERSION, 10);
  assert.strictEqual(COMPLETE_JOURNEY_DAILY_UNITS, 452);
  assert.strictEqual(calls.length, 1);
  assert.match(calls[0].url, /\/rpc\/celeste_generation_actor_quota_version$/);
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.strictEqual(calls[0].options.body, '{}');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer server-service-role-key');
  assert.ok(!JSON.stringify(calls[0]).includes('p_units'), 'probe nao pode reservar credito');

  await assert.rejects(
    () => validateActorQuotaBackend({}, async () => ({ ok: true })),
    /Credenciais locais.*migration 010.*deploy bloqueado/
  );
  await assert.rejects(
    () => validateActorQuotaBackend(env, async () => ({
      ok: false,
      status: 404,
      json: async () => ({ code: 'PGRST202' }),
    })),
    /Migration 010 ausente.*deploy bloqueado/
  );
  await assert.rejects(
    () => validateActorQuotaBackend(env, async () => ({
      ok: true,
      json: async () => operationQuotaPayload({ schemaVersion: 9 }),
    })),
    /contrato.*invalido.*deploy bloqueado/
  );

  await assert.rejects(
    () => validateActorQuotaBackend(env, async () => ({
      ok: true,
      json: async () => operationQuotaPayload({
        operationPolicies: {
          ...operationQuotaPayload().operationPolicies,
          visual: {
            ...operationQuotaPayload().operationPolicies.visual,
            userDailyUnits: 96,
          },
        },
      }),
    })),
    /Migration 010.*contrato de cota invalido.*deploy bloqueado/
  );

  await assert.rejects(
    () => validateActorQuotaBackend(env, async () => ({
      ok: true,
      json: async () => operationQuotaPayload({
        operationPolicies: {
          ...operationQuotaPayload().operationPolicies,
          visual: {
            ...operationQuotaPayload().operationPolicies.visual,
            allowedUnits: [1, 8],
          },
        },
      }),
    })),
    /Migration 010.*contrato de cota invalido.*deploy bloqueado/
  );

  const opaqueCalls = [];
  await validateActorQuotaBackend(
    {
      SUPABASE_URL: 'https://celeste-marketplace.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_marketplace',
    },
    async (url, options) => {
      opaqueCalls.push({ url, options });
      return {
        ok: true,
        json: async () => ({
          ...operationQuotaPayload(),
        }),
      };
    }
  );
  assert.strictEqual(opaqueCalls[0].options.headers.Authorization, undefined);
});

test('deploy probes the final AI report gateway contract without creating a report', async () => {
  const env = {
    CELESTE_SUPABASE_URL: 'https://celeste-test.supabase.co',
    CELESTE_SUPABASE_SERVICE_ROLE_KEY: 'server-service-role-key',
  };
  const calls = [];
  const result = await validateAiReportGatewayBackend(env, async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => aiReportGatewayPayload() };
  });

  assert.deepStrictEqual(result, {
    schemaVersion: 2,
    rolloutMode: 'final',
    retentionDays: 180,
    serverGateway: true,
    actorQuota: true,
    globalQuota: true,
    legacyClientSubmitDisabled: true,
    deleteAll: true,
  });
  assert.strictEqual(AI_REPORT_GATEWAY_SCHEMA_VERSION, 2);
  assert.strictEqual(AI_REPORT_GATEWAY_EXPANSION_SCHEMA_VERSION, 1);
  assert.strictEqual(AI_REPORT_RETENTION_DAYS, 180);
  assert.strictEqual(calls.length, 1);
  assert.match(calls[0].url, /\/rpc\/celeste_ai_content_report_gateway_version$/);
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.strictEqual(calls[0].options.body, '{}');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer server-service-role-key');
  assert.ok(!JSON.stringify(calls[0]).includes('p_content_text'), 'probe nao pode criar denuncia');

  await assert.rejects(
    () => validateAiReportGatewayBackend({}, async () => ({ ok: true })),
    /Credenciais locais.*migrations 013\/014.*deploy bloqueado/
  );
  await assert.rejects(
    () => validateAiReportGatewayBackend(env, async () => ({ ok: false, status: 404 })),
    /Migrations 013\/014 ausentes.*deploy bloqueado/
  );
  for (const invalid of [
    { schemaVersion: 1 },
    { actorQuota: false },
    { globalQuota: false },
    { userQuota: false },
    { retentionDays: 181 },
    { legacyClientSubmitDisabled: false },
    { deleteAll: false },
  ]) {
    await assert.rejects(
      () => validateAiReportGatewayBackend(env, async () => ({
        ok: true,
        json: async () => aiReportGatewayPayload(invalid),
      })),
      /Migration 014.*contrato de gateway invalido.*deploy bloqueado/
    );
  }

  const expansionResult = await validateAiReportGatewayBackend(
    { ...env, CELESTE_AI_REPORT_ROLLOUT: 'expansion' },
    async () => ({
      ok: true,
      json: async () => aiReportGatewayPayload({
        schemaVersion: 1,
        legacyClientSubmitDisabled: false,
      }),
    })
  );
  assert.strictEqual(expansionResult.schemaVersion, 1);
  assert.strictEqual(expansionResult.rolloutMode, 'expansion');
  assert.strictEqual(aiReportRolloutMode({}), 'final');
  assert.strictEqual(aiReportRolloutMode({ CELESTE_AI_REPORT_ROLLOUT: 'final' }), 'final');
  assert.throws(
    () => aiReportRolloutMode({ CELESTE_AI_REPORT_ROLLOUT: 'permissive' }),
    /CELESTE_AI_REPORT_ROLLOUT invalido.*deploy bloqueado/
  );
  await assert.rejects(
    () => validateAiReportGatewayBackend(env, async () => ({
      ok: true,
      json: async () => aiReportGatewayPayload({
        schemaVersion: 1,
        legacyClientSubmitDisabled: false,
      }),
    })),
    /contrato de gateway invalido.*deploy bloqueado/,
    'o modo padrao nunca pode aceitar a RPC legada habilitada'
  );
});

test('authoritative deploy pipeline gates, authenticates, validates and promotes', () => {
  for (const script of [
    'verificar-controles-reproducao-audio.js',
    'verificar-proveniencia-cronologia.js',
    'verificar-denuncia-ia.js',
    'verificar-deep-links-seguros.js',
    'verificar-esteira-deploy.js',
    'verificar-cenas-prontas.js',
    'verificar-cena-viva.js',
    'verificar-compartilhar.js',
    'verificar-despertar-sequencia.js',
    'verificar-fronteira-api-nativa.js',
    'verificar-vozes-android.js',
    'verificar-conteudo-pessoal-suite.js',
    'verificar-legenda-sincronizada.js',
    'verificar-barra-perola.js',
    'verificar-cobranca-provedor.js',
  ]) {
    assert.ok(deploySource.includes(script), `gate obrigatorio ausente: ${script}`);
  }

  const main = deploySource.slice(deploySource.indexOf('async function main()'));
  assert.ok(
    main.indexOf('await validateDeploymentEnvironment(vercelCli)') <
      main.indexOf('for (const [script, failure] of STATIC_GATES)'),
    'variaveis devem falhar antes dos gates e do export'
  );
  assert.match(deploySource, /await validateActorQuotaBackend\(/);
  assert.match(deploySource, /await validateAiReportGatewayBackend\(/);

  // Resumo pós-promoção (08/11, deploy #5): com o Gemini pulado por cobrança não existe payload
  // validado de tradução/sonho/imagem — o resumo tem que ler os resultados brutos pelo rótulo.
  const summary = deploySource.slice(
    deploySource.indexOf('const sceneSuiteLabel = sceneSuite.skipped'),
    deploySource.indexOf('async function candidateChecks(')
  );
  assert.match(summary, /liveModelLabel\(results\.translation\)/, 'resumo da traducao precisa vir do resultado bruto');
  assert.match(summary, /liveModelLabel\(results\.dream\)/, 'resumo do sonho precisa vir do resultado bruto');
  assert.match(summary, /liveModelLabel\(results\.visual\)/, 'resumo do visual precisa vir do resultado bruto');
  assert.doesNotMatch(
    summary,
    /\$\{(translation|dream|visual)\.generation/,
    'resumo nao pode usar variaveis de bloco dos smokes (quebra quando o Gemini e pulado por cobranca)'
  );
  assert.match(summary, /if \(liveProviderBilling\(result\)\) return 'PULADO \(cobranca\)'/, 'rotulo do smoke pulado por cobranca');

  // Supabase CLI 3 (08/11): consulta num banco hospedado só sem confirmação com --read-only;
  // --db-url some na v4 e @latest muda a chamada sem aviso — versão maior travada.
  const contractQuery = deploySource.slice(
    deploySource.indexOf('async function validateBackendContractsThroughDatabase()'),
    deploySource.indexOf('async function', deploySource.indexOf('async function validateBackendContractsThroughDatabase()') + 10)
  );
  assert.match(contractQuery, /'supabase@3'/, 'CLI do Supabase precisa ter a versao maior travada');
  assert.doesNotMatch(contractQuery, /supabase@latest|'--db-url'/, 'consulta de contratos nao pode depender de @latest nem de --db-url');
  assert.match(contractQuery, /`--remote=\$\{rawDbUrl\}`/, 'consulta de contratos precisa mirar o banco por --remote=<url>');
  assert.match(contractQuery, /'--read-only'/, 'consulta de contratos precisa ser declarada so leitura');
  assert.match(
    deploySource,
    /fs\.existsSync\(path\.join\(apiTarget, 'denunciar-conteudo-ia\.js'\)\)/,
    'gateway de denuncia precisa entrar no pacote da Vercel'
  );
  assert.ok(
    main.indexOf('for (const [script, failure] of STATIC_GATES)') <
      main.indexOf("'export', '--platform', 'web'"),
    'gates devem rodar antes do export'
  );
  assert.match(
    deploySource,
    /scripts\/verificar-provedores-texto\.js/,
    'providers de texto devem bloquear o deploy quando o contrato falhar'
  );
  assert.match(deploySource, /env',\s*'ls',\s*'production',\s*'--format',\s*'json'/);
  assert.match(deploySource, /\/auth\/v1\/signup/);
  assert.match(deploySource, /headers: anonymousSignupHeaders\(publicKey\)/);
  assert.match(
    deploySource,
    /process\.env\.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY \|\|\s*process\.env\.EXPO_PUBLIC_SUPABASE_ANON_KEY/
  );
  assert.match(deploySource, /Authorization:\s*`Bearer \$\{sessionToken\}`/);
  // final round (21/10): the scene, Claude as the main writer and the suite come from ONE text call (12 units), checked
  // by validateLiveSceneSuite (behavior in its own test below) with the server's own suite validator
  assert.match(
    deploySource,
    /const sceneSuite = validateLiveSceneSuite\(results\.suite, validateGeneratedJourneySuite\);/,
    'smoke de producao precisa confirmar Claude, a cena e a suite pela mesma resposta'
  );
  assert.match(
    deploySource,
    /const \{ validateGeneratedJourneySuite \} = require\('\.\.\/api\/gerar-cena'\)\._internals;/,
    'o smoke usa o validador da suite do proprio servidor'
  );
  assert.strictEqual(
    (deploySource.match(/(?:post|fetch)\('\/api\/gerar-cena'/g) || []).length,
    1,
    'uma chamada de texto por deploy: sem a cena avulsa alem da suite'
  );
  assert.doesNotMatch(deploySource, /postGeneration|generationBody/, 'a cena avulsa (mais 4 a 12 unidades) saiu do smoke');
  assert.match(
    deploySource,
    /if \(sceneSuite\.skipped\) \{\s*console\.warn\(/,
    'cota esgotada no smoke: aviso alto, sem rollback'
  );
  const afterSceneSuite = deploySource.slice(
    deploySource.indexOf('const sceneSuite = validateLiveSceneSuite('),
    deploySource.indexOf('assert(results.translation.status === 200')
  );
  assert.ok(afterSceneSuite.length > 0, 'o smoke da cena + suite vem antes da traducao');
  assert.doesNotMatch(afterSceneSuite, /\bassert\(|\bthrow\b/, 'nenhuma recusa depois do aviso de cota: o deploy segue');
  assert.match(deploySource, /post\('\/api\/transformar-sonho', dreamInput\)/);
  assert.match(
    deploySource,
    /dream\.generation\?\.promptVersion === 'celeste-dream-v3'/,
    'smoke de producao precisa confirmar o transformador real de sonhos'
  );
  assert.match(
    deploySource,
    /fetch\('\/api\/gerar-audio'/,
    'smoke de producao precisa exercitar a voz real da ElevenLabs'
  );
  assert.match(deploySource, /results\.audio\.riff === 'RIFF'/);
  assert.match(deploySource, /results\.audio\.wave === 'WAVE'/);
  // a voz real precisa voltar com o tempo das letras: o pedaço logo depois do 'data' é 'ctim'
  assert.match(deploySource, /afterData: ascii\(36, 40\) === 'data' \? ascii\(44 \+ dataSize, 48 \+ dataSize\) : ''/);
  assert.match(
    deploySource,
    /results\.audio\.afterData === 'ctim'/,
    'smoke de producao precisa provar o tempo das letras (ctim) da voz real'
  );
  // fix round 1 (21/10): one live 6+6 suite per deploy through the production text provider, validated as six visions
  // and six affirmations in the six areas, different, with the prompt. 22/10: the call runs on its own (the retry
  // policy is runLiveSuite, tested below) and the page waits LIVE_SUITE_TIMEOUT_MS before giving up.
  const suiteBodySource = deploySource.slice(deploySource.indexOf('const suiteBody = {'), deploySource.indexOf('const translationBody = {'));
  assert.match(suiteBodySource, /includeJourneySuite: true,/, 'smoke de producao precisa pedir a suite 6+6 de verdade');
  assert.match(suiteBodySource, /profile: \{\s*name: '[^']+',\s*city:/, 'a suite ao vivo usa um perfil comum, com respostas');
  assert.match(
    deploySource,
    /const suite = await runLiveSuite\(async \(\) => \{\s*const attempt = await page\.evaluate\(/,
    'a suite ao vivo segue a politica testada'
  );
  const liveSuiteSource = deploySource.slice(
    deploySource.indexOf('const suite = await runLiveSuite('),
    deploySource.indexOf('results = await page.evaluate(')
  );
  assert.match(liveSuiteSource, /fetch\('\/api\/gerar-cena'/);
  assert.match(liveSuiteSource, /setTimeout\(\(\) => controller\.abort\(\), timeoutMs\)/, 'a pagina desiste so depois do prazo');
  assert.match(liveSuiteSource, /signal: controller\.signal/);
  assert.match(liveSuiteSource, /timeoutMs: LIVE_SUITE_TIMEOUT_MS/);
  assert.match(
    liveSuiteSource,
    /console\.log\([\s\S]*attempt\.elapsedMs[\s\S]*parte da cena[\s\S]*return attempt;/,
    'cada tentativa imprime o proprio tempo e diz que provider/modelo sao da parte da cena'
  );
  assert.doesNotMatch(deploySource, /\/api\/gerar-cena', suiteInput/, 'a suite nao volta para o evaluate das outras rotas');
  assert.match(deploySource, /protocolTimeout: LIVE_SUITE_TIMEOUT_MS \+ 120_000/, 'cada evaluate cabe no tempo do protocolo');
  assert.match(e2eSource, /headless: USE_GEMINI \? false : 'new'/);
  assert.match(e2eSource, /const paidUiSmokeAttempts = \[\]/);
  assert.match(e2eSource, /attemptsBeforeCloudConsent\.length/);
  assert.match(e2eSource, /afterClick: \(\) => \{\s*uiSmokeCloudPhase = 'after-consent'/);
  assert.match(e2eSource, /clickTestId\(page, 'retry-dream-cloud'\)/);
  // 09/11: o app descarta a resposta de erro sem ler o corpo e o Chrome nunca termina de carregá-la; o response.json()
  // do Puppeteer esperava para sempre (1h30 parado em produção). O passo lê a resposta pelo espião da página.
  const retryDreamStart = e2eSource.indexOf('async function retryDreamCloud(');
  const retryDreamEnd = e2eSource.indexOf('async function assertDreamCloudPolicy(');
  assert.ok(
    retryDreamStart >= 0 && retryDreamEnd > retryDreamStart,
    'retryDreamCloud existe e vem antes de assertDreamCloudPolicy'
  );
  const retryDreamSource = e2eSource.slice(retryDreamStart, retryDreamEnd);
  assert.match(retryDreamSource, /window\.__celesteDreamResponses\[wanted\]/, 'o passo le a resposta pelo espiao da pagina');
  assert.doesNotMatch(
    retryDreamSource,
    /\.(json|text|buffer)\(\)|request\.response\(\)|waitForRequest\(/,
    'nunca espera o corpo pelo Puppeteer: trava para sempre quando o app nao le o corpo da resposta de erro'
  );
  assert.match(
    e2eSource,
    /function installDreamResponseSpy\(\)[\s\S]*?response\s*\.clone\(\)\s*\.text\(\)/,
    'o espiao le uma COPIA do corpo, sem roubar a resposta do app'
  );
  assert.match(e2eSource, /await page\.evaluateOnNewDocument\(installDreamResponseSpy\);/, 'espiao na pagina principal (producao)');
  assert.match(e2eSource, /await tab\.evaluateOnNewDocument\(installDreamResponseSpy\);/, 'espiao nas abas do transformador de mentira (E2E local)');
  assert.match(e2eSource, /entries\[0\]\?\.generatorVersion === 'celeste-dream-v3'/);
  assert.match(
    e2eSource,
    /\} else \{\s*await assertDreamCloudPolicy\(browser, page\);/,
    'o E2E local prova com o transformador de mentira: 503 provider_billing vira PULADO e outro 503 falha na hora'
  );
  assert.match(
    e2eSource,
    /USE_GEMINI && dreamVersion === 'dream-local-v4' && \(await retryDreamCloud\(page\)\) === 'billing'/,
    'em producao o sonho na nuvem passa pelo mesmo passo que o E2E local prova'
  );
  const blockedUiSmokeRoutes = e2eSource.slice(
    e2eSource.indexOf('const paidPathsBlockedInUiSmoke'),
    e2eSource.indexOf('const paidApiPaths')
  );
  assert.ok(blockedUiSmokeRoutes.includes('/api/gerar-cena'));
  assert.ok(blockedUiSmokeRoutes.includes('/api/gerar-visual'));
  assert.ok(
    !blockedUiSmokeRoutes.includes('/api/transformar-sonho'),
    'smoke da interface precisa liberar somente o transformador de sonhos'
  );
  assert.match(deploySource, /'X-Celeste-Request-Id': requestId\(\)/);
  assert.ok(!/console\.(?:log|error)\([^\n]*accessToken/.test(deploySource));
  assert.match(
    deploySource,
    /SERVER_UTIL_FILES = \['profileSemantics\.js', 'selfDescription\.js', 'dailySession\.js'\]/,
    'utilitarios usados pelas funcoes precisam entrar no pacote da Vercel'
  );
  // every utils/ file an API function requires (and the utils those require) goes into the package
  const serverUtils = JSON.parse(deploySource.match(/SERVER_UTIL_FILES = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  const requiredUtils = new Set();
  const collectUtils = (source, pattern) => {
    for (const [, name] of source.matchAll(pattern)) requiredUtils.add(name.endsWith('.js') ? name : `${name}.js`);
  };
  for (const name of fs.readdirSync(path.join(root, 'api')).filter((file) => file.endsWith('.js'))) {
    collectUtils(fs.readFileSync(path.join(root, 'api', name), 'utf8'), /require\('\.\.\/utils\/([\w.-]+)'\)/g);
  }
  for (const name of serverUtils) {
    collectUtils(fs.readFileSync(path.join(root, 'utils', name), 'utf8'), /require\('\.\/([\w.-]+)'\)/g);
  }
  assert.ok(requiredUtils.has('dailySession.js'), 'a sessao diaria do servidor le utils/dailySession.js');
  assert.deepStrictEqual(
    [...requiredUtils].filter((name) => !serverUtils.includes(name)),
    [],
    'utilitario exigido por uma funcao da API ficou fora do pacote da Vercel'
  );
  assert.match(deploySource, /fs\.copyFileSync\(source, path\.join\(utilsTarget, name\)\)/);
  assert.match(
    deploySource,
    /SERVER_CONSTANT_FILES = \['cloudConsent\.js'\]/,
    'consentimento compartilhado precisa entrar no pacote da Vercel'
  );
  assert.match(deploySource, /fs\.copyFileSync\(source, path\.join\(constantsTarget, name\)\)/);

  const candidateIndex = main.indexOf('const candidate = await createProductionCandidate');
  const candidateCheckIndex = main.indexOf('await candidateChecks(vercelCli, candidate, deployEnv)');
  const promoteIndex = main.indexOf('await promoteDeployment(', candidateCheckIndex);
  const liveCheckIndex = main.indexOf('await productionChecks(PROD)', promoteIndex);
  const localPreflightIndex = main.indexOf('await localPreflight()');
  assert.ok(localPreflightIndex >= 0 && localPreflightIndex < candidateIndex);
  assert.ok(candidateIndex >= 0 && candidateIndex < candidateCheckIndex);
  assert.ok(candidateCheckIndex < promoteIndex && promoteIndex < liveCheckIndex);
  assert.doesNotMatch(
    main,
    /productionChecks\(candidate\.url/,
    'deployment protegido nao pode usar fetch/Puppeteer cru antes da promocao'
  );

  const vercelCurlSource = deploySource.slice(
    deploySource.indexOf('async function vercelCurl('),
    deploySource.indexOf('async function stopChild(')
  );
  assert.match(vercelCurlSource, /'curl'/);
  assert.match(vercelCurlSource, /'--deployment'/);
  assert.match(vercelCurlSource, /runCapture\(NODE, curlArgs/);
  assert.doesNotMatch(vercelCurlSource, /fetch(?:WithTimeout)?\s*\(|puppeteer/);

  const candidateSource = deploySource.slice(
    deploySource.indexOf('async function candidateChecks('),
    deploySource.indexOf('async function productionChecks(')
  );
  assert.match(candidateSource, /await vercelCurl\(/);
  assert.match(candidateSource, /\/rota-interna-f5/);
  assert.match(candidateSource, /\/_expo\/static\/js\/web\//);
  for (const pathname of [
    '/api/gerar-cena',
    '/api/traduzir-cena',
    '/api/transformar-sonho',
    '/api/gerar-audio',
    '/api/gerar-visual',
    '/api/denunciar-conteudo-ia',
  ]) {
    assert.ok(candidateSource.includes(`'${pathname}'`), `API ausente do candidato: ${pathname}`);
  }
  assert.match(candidateSource, /const candidateApiProbes = \{/);
  assert.match(
    candidateSource,
    /for \(const \[pathname, expected\] of Object\.entries\(candidateApiProbes\)\)/
  );
  assert.match(candidateSource, /blocked\.status === expected\.status/);
  assert.match(candidateSource, /automated_request_blocked/);
  assert.doesNotMatch(
    candidateSource,
    /fetch(?:WithTimeout)?\s*\(|puppeteer|productionChecks\s*\(|liveAssetChecks\s*\(|liveGeminiChecks\s*\(/
  );

  // Paginas publicas no candidato e no ar. Os Termos (24/11) sao o link do paywall do iPhone e da ficha da App
  // Store: um /terms que caia na SPA reprova a revisao da Apple.
  const liveAssetSource = deploySource.slice(
    deploySource.indexOf('async function liveAssetChecks('),
    deploySource.indexOf('async function createAnonymousSmokeAccessToken(')
  );
  for (const [pathname, marker] of Object.entries({
    '/privacidade': 'privacy-pt',
    '/privacy': 'privacy-en',
    '/suporte': 'support-pt',
    '/support': 'support-en',
    '/termos': 'terms-pt',
    '/terms': 'terms-en',
  })) {
    for (const [label, source] of [['candidato', candidateSource], ['ao vivo', liveAssetSource]]) {
      assert.ok(source.includes(`'${pathname}': '${marker}'`), `${label}: o deploy nao confere ${pathname}`);
    }
    const page = fs.readFileSync(path.join(root, 'public', pathname.slice(1), 'index.html'), 'utf8');
    assert.ok(page.includes(`data-celeste-public-page="${marker}"`), `public${pathname}/index.html sem a marca ${marker}`);
  }
  assert.match(deploySource, /'--prod',\s*'--skip-domain'/);
  assert.match(deploySource, /Rollback automatico para o deployment anterior falhou/);
});

test('smoke ao vivo da Cena-Ancora + suite 6+6: regras do servidor, cota pulada com aviso, falha real reverte', () => {
  const { validateGeneratedJourneySuite } = require('../api/gerar-cena')._internals;
  // a suite gerada pela v2 congelada ainda tem o formato 1 do servidor (com a moldura): faz as vezes da suite da IA
  const { createPersonalContentSuite } = require('../utils/personalContentSuiteV2');
  const suite = createPersonalContentSuite({
    desire: 'ter uma rotina mais calma e tempo para minha familia',
    profile: { name: 'Clara', city: 'Belo Horizonte', work: 'professora', obstacle: 'tempo ou energia' },
    lang: 'pt',
    category: 'Peace',
  });
  const copy = () => JSON.parse(JSON.stringify(suite));
  const ok = (journeySuite = suite, generation = {}, scene = { story: 'Uma manha calma em Belo Horizonte.' }) => ({
    status: 200,
    payload: {
      scene,
      journeySuite,
      generation: {
        source: 'celeste-ai',
        provider: 'anthropic',
        model: 'claude-teste',
        promptVersion: 'celeste-journey-suite-v5',
        knowledgeVersion: 'celeste-knowledge-v2',
        ...generation,
      },
    },
  });
  const check = (result) => validateLiveSceneSuite(result, validateGeneratedJourneySuite);

  assert.strictEqual(suite.version, 'celeste-journey-suite-v1', 'a suite que o smoke recebe hoje tem o rotulo da 1.0.2');
  assert.deepStrictEqual(check(ok()), { skipped: false, provider: 'anthropic', model: 'claude-teste' });
  // 'scene' tem 32 unidades por pessoa e 64 por ator ao dia: a cota esgotada prova o guarda de gasto, nao um deploy
  // quebrado (o deploy imprime o aviso alto e segue, sem rollback)
  assert.deepStrictEqual(check({ status: 429, payload: { error: 'daily_generation_limit_reached' } }), { skipped: true });

  // nunca mais rigido que o servidor: afirmacao de 25 caracteres (o servidor aceita a partir de 20) e o enquadramento
  // de futuro com outra pontuacao (o servidor compara o texto normalizado) passam
  const looser = copy();
  looser.affirmations[3].text = 'Meu corpo pede calma hoje.';
  looser.visions[0].story = looser.visions[0].story.replace(
    'Imagine uma possibilidade do seu futuro:',
    'Imagine uma possibilidade do seu futuro —'
  );
  assert.notStrictEqual(looser.visions[0].story, suite.visions[0].story);
  validateGeneratedJourneySuite(looser, { lang: 'pt' });
  assert.strictEqual(check(ok(looser)).skipped, false, 'o que o servidor aprova, o smoke aprova');

  const repeated = copy();
  repeated.affirmations[1].text = `${repeated.affirmations[0].text.split(' ').slice(0, 3).join(' ')} o que me faz bem, no meu tempo.`;
  const noFrame = copy();
  noFrame.visions[2].story = noFrame.visions[2].story.replace('Imagine uma possibilidade do seu futuro:', 'Hoje:');
  for (const [label, result, pattern] of [
    ['falha da geracao (502)', { status: 502, payload: { error: 'invalid_generation' } }, /falhou/],
    ['tempo esgotado (504)', { status: 504, payload: { error: 'generation_timeout' } }, /falhou/],
    ['outro 429', { status: 429, payload: { error: 'too_many_requests' } }, /falhou/],
    ['sem resposta', undefined, /falhou/],
    ['sem cena', ok(suite, {}, null), /scene/],
    ['outra fonte', ok(suite, { source: 'local' }), /scene/],
    ['outro provedor', ok(suite, { provider: 'openai' }), /Anthropic/],
    ['outro prompt', ok(suite, { promptVersion: 'celeste-journey-suite-v4' }), /prompt/],
    ['outra base', ok(suite, { knowledgeVersion: 'celeste-knowledge-v1' }), /base/],
    ['sem suite', ok(null), /regras do servidor/],
    ['cinco visoes', ok({ ...suite, visions: suite.visions.slice(0, 5) }), /regras do servidor/],
    ['aberturas repetidas', ok(repeated), /journey_repeated_openings/],
    ['visao sem o enquadramento de futuro', ok(noFrame), /regras do servidor/],
    // 1.0.3: the smoke posts without suiteFormat, like the 1.0.2 app; anything but the v1 label would be refused by
    // every 1.0.2 phone (and asked again at each opening), so it rolls the deploy back
    ['formato 2 sem suiteFormat', ok({ ...suite, version: 'celeste-journey-suite-v2' }), /1\.0\.2/],
    ['sem rotulo', ok({ ...suite, version: undefined }), /1\.0\.2/],
  ]) {
    assert.throws(() => check(result), pattern, label);
  }
});

// 08/11: Gemini without prepaid credit (402) took translation, dream and images down for everyone; the routes say
// 503 provider_billing. On those smokes that is the owner's billing: skipped with a loud warning, never a rollback.
test('smoke ao vivo do Gemini: cobranca (provider_billing) avisa e pula; qualquer outra falha reverte', () => {
  assert.strictEqual(liveProviderBilling({ status: 503, payload: { error: 'provider_billing' } }), true);
  assert.strictEqual(liveProviderBilling({ status: 503, payload: { error: 'provider_billing', stage: 'provider' } }), true, 'formato do visual');
  for (const result of [
    { status: 503, payload: { error: 'translation_unavailable' } },
    { status: 503, payload: { error: 'generation_unavailable' } },
    { status: 503, payload: { error: 'visual_unavailable', stage: 'provider' } },
    { status: 504, payload: { error: 'translation_timeout' } },
    { status: 402, payload: { error: 'provider_billing' } },
    { status: 200, payload: {} },
    { status: 503, payload: null },
    undefined,
  ]) {
    assert.strictEqual(liveProviderBilling(result), false, `nao e cobranca: ${JSON.stringify(result)}`);
  }
  const warning = providerBillingWarning(['traducao', 'imagem']);
  assert.match(warning, /traducao, imagem PULADO/);
  assert.match(warning, /NAO foi revertido/);
  assert.match(warning, /https:\/\/ai\.studio\/projects -> Billing/);
  // each Gemini smoke: billing skips; anything else keeps the full checks (and a failure rolls back)
  for (const [key, label, check] of [
    ['translation', 'traducao', /Traducao\/BotID ao vivo falhou/],
    ['dream', 'sonho', /Sonho\/BotID ao vivo falhou/],
    ['visual', 'imagem', /Visual\/BotID ao vivo falhou/],
  ]) {
    const guard = new RegExp(
      `if \\(liveProviderBilling\\(results\\.${key}\\)\\) billingSkipped\\.push\\('${label}'\\);\\s*else \\{\\s*assert\\(results\\.${key}\\.status === 200`
    );
    assert.match(deploySource, guard, `${key}: cobranca pula, o resto e conferido`);
    assert.match(deploySource, check);
  }
  assert.match(deploySource, /if \(billingSkipped\.length\) console\.warn\(providerBillingWarning\(billingSkipped\)\);/);
});

test('smoke ao vivo da suite: uma chamada; a segunda so depois de um 502 do validador, nunca depois de um 504', async () => {
  const invalid = { status: 502, payload: { error: 'invalid_generation' } };
  for (const [label, answers, calls, status] of [
    ['200 de primeira', [{ status: 200 }], 1, 200],
    ['504: o servidor ja gastou o prazo inteiro (com o conserto dele)', [{ status: 504, payload: { error: 'generation_timeout' } }, { status: 200 }], 1, 504],
    ['429 da cota diaria', [{ status: 429, payload: { error: 'daily_generation_limit_reached' } }, { status: 200 }], 1, 429],
    ['o navegador desistiu', [{ status: 0, payload: { error: 'smoke_timeout' } }, { status: 200 }], 1, 0],
    ['502 do validador e depois 200', [invalid, { status: 200 }], 2, 200],
    ['502 nas duas: para na segunda', [invalid, invalid, { status: 200 }], LIVE_SUITE_ATTEMPTS, 502],
  ]) {
    let posted = 0;
    const result = await runLiveSuite(async () => answers[posted++]);
    assert.strictEqual(posted, calls, `${label}: chamadas`);
    assert.strictEqual(result.status, status, label);
  }
  assert.strictEqual(LIVE_SUITE_ATTEMPTS, 2, 'no maximo 24 unidades das 32 do dia da pessoa anonima');
  // the page waits longer than the function lives, so the smoke always reads the server's own answer
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const maxDurationMs = vercel.functions['api/gerar-cena.js'].maxDuration * 1_000;
  assert.ok(LIVE_SUITE_TIMEOUT_MS > maxDurationMs, 'o navegador espera mais do que a funcao pode viver');
  assert.ok(
    require('../api/gerar-cena')._internals.generationDeadlineMs() < maxDurationMs,
    'o prazo da geracao acaba antes da funcao: o 504 limpo chega ao smoke'
  );
});

test('o E2E de producao bloqueia e anota no navegador as rotas pagas do smoke', () => {
  // importar o E2E nao abre navegador: ele so roda quando chamado direto
  const { paidRequestGuard } = require('./e2e-prod');
  const attempts = [];
  let phase = 'before-consent';
  const guard = paidRequestGuard(attempts, () => phase);
  const send = (method, pathname) => {
    const seen = { responded: null, continued: false };
    guard({
      method: () => method,
      url: () => `https://celeste-jet-two.vercel.app${pathname}`,
      respond: (response) => {
        seen.responded = response;
        return Promise.resolve();
      },
      continue: () => {
        seen.continued = true;
        return Promise.resolve();
      },
    });
    return seen;
  };
  const visual = send('POST', '/api/gerar-visual');
  assert.ok(
    visual.responded && visual.responded.status === 403 && !visual.continued,
    'imagem paga bloqueada no navegador (403), sem sair para a rede'
  );
  assert.strictEqual(JSON.parse(visual.responded.body).error, 'automated_request_blocked');
  assert.deepStrictEqual(
    attempts,
    [{ pathname: '/api/gerar-visual', phase: 'before-consent' }],
    'a tentativa paga fica anotada com a fase do consentimento'
  );
  for (const pathname of ['/api/gerar-cena', '/api/traduzir-cena', '/api/gerar-audio']) {
    assert.strictEqual(send('POST', pathname).responded?.status, 403, `${pathname} bloqueada no navegador`);
  }
  phase = 'after-consent';
  const dream = send('POST', '/api/transformar-sonho');
  assert.ok(dream.continued && !dream.responded, 'o transformador de sonhos segue de verdade');
  assert.deepStrictEqual(
    attempts[attempts.length - 1],
    { pathname: '/api/transformar-sonho', phase: 'after-consent' },
    'o transformador de sonhos tambem fica anotado'
  );
  const read = send('GET', '/api/gerar-visual');
  const other = send('POST', '/api/outra-coisa');
  assert.ok(read.continued && other.continued && attempts.length === 5, 'GET e rotas nao pagas seguem, sem anotacao');
});

// 1.0.3 (Tarefa 18): the daily session ships behind its three gates in both pipelines (web deploy and iPhone
// release), always in full. --sem-biblioteca (672 clips, no library) is for development only.
test('daily session gates run in full in the web deploy and in the iPhone release (1.0.3)', () => {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
  const scripts = JSON.parse(read('package.json')).scripts;
  const sessionGates = {
    'verify:daily-session': 'verificar-sessao-diaria.js',
    'verify:daily-session-state': 'verificar-sessao-diaria-estado.js',
    'verify:session-library': 'verificar-biblioteca-sessao.js',
    'verify:session-audio': 'verificar-audio-sessao.js',
  };
  for (const [name, script] of Object.entries(sessionGates)) {
    assert.strictEqual(scripts[name], `node scripts/${script}`, `package.json: ${name} = node scripts/${script}, sem flag`);
  }
  assert.strictEqual(scripts['verify:session'], undefined, 'verify:session saiu (duplicava verify:daily-session)');

  const gatesStart = deploySource.indexOf('const STATIC_GATES = [');
  const staticGates = deploySource.slice(gatesStart, deploySource.indexOf('\n];', gatesStart));
  for (const script of Object.values(sessionGates)) {
    assert.ok(staticGates.includes(`['scripts/${script}', '`), `deploy web: STATIC_GATES sem ${script}`);
  }

  const publish = read('scripts/publicar-app-store.ps1');
  for (const name of Object.keys(sessionGates)) {
    const gate = `Invoke-NpmGate -Npm $npm -Name '${name}'`;
    const at = publish.indexOf(gate);
    assert.ok(at > 0 && publish.split(gate).length === 2, `publicar-app-store.ps1 precisa rodar ${name} uma vez`);
    for (const later of ['if ($CheckOnly) {', 'Invoke-EasVisible', "'build:list'"]) {
      assert.ok(publish.indexOf(later) > at, `publicar-app-store.ps1: ${name} antes de ${later}`);
    }
  }

  const releaseFiles = [
    'scripts/deploy-celeste.js',
    'scripts/deploy-web-from-vercel.ps1',
    'scripts/publicar-app-store.ps1',
    'scripts/publicar-google-play.ps1',
    'scripts/celeste-release-lib.ps1',
  ];
  const npmGates = new Set();
  for (const file of releaseFiles) {
    const source = read(file);
    assert.ok(!source.includes('--sem-biblioteca'), `${file}: --sem-biblioteca e so para desenvolvimento`);
    assert.ok(!source.includes('verificar-sessao-7min'), `${file}: o portao da sessao antiga saiu`);
    for (const [, name] of source.matchAll(/Invoke-NpmGate -Npm \$npm -Name '([^']+)'/g)) npmGates.add(name);
  }
  for (const name of npmGates) {
    assert.ok(scripts[name], `package.json sem o script ${name} que a release roda`);
    assert.ok(!scripts[name].includes('--sem-biblioteca'), `${name} roda --sem-biblioteca na release`);
    assert.ok(!scripts[name].includes('verificar-sessao-7min'), `${name} roda o portao da sessao antiga`);
  }

  assert.strictEqual(JSON.parse(read('app.json')).expo.version, '1.0.3', 'app.json: versao 1.0.3');
  const eas = JSON.parse(read('eas.json'));
  assert.strictEqual(eas.cli.appVersionSource, 'remote', 'buildNumber/versionCode vem do EAS, nao do app.json');
  assert.strictEqual(eas.build.production.autoIncrement, true, 'o EAS sobe o numero do build sozinho');
});

test.after(() => {
  process.stdout.write(`Esteira Celeste segura: env, sessao anonima, candidato e rollback validados em ${root}.\n`);
});
