const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { transformSync } = require('@babel/core');

const root = path.join(__dirname, '..');
const SDK = 'react-native-purchases';

// Babel nos arquivos do projeto. `stubs` troca um módulo pelo dublê (o SDK nativo não carrega no Node) e
// `fresh` devolve uma instância nova, para cada cenário começar sem estado.
function load(relative, { stubs = {}, fresh = false } = {}) {
  const originalJs = Module._extensions['.js'];
  const originalLoad = Module._load;
  Module._extensions['.js'] = (loaded, filename) => {
    if (!filename.startsWith(root) || filename.includes(`${path.sep}node_modules${path.sep}`)) {
      originalJs(loaded, filename);
      return;
    }
    const code = transformSync(fs.readFileSync(filename, 'utf8'), {
      filename,
      presets: ['babel-preset-expo'],
      sourceType: 'module',
    }).code;
    loaded._compile(code, filename);
  };
  Module._load = function patched(request, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return originalLoad.call(this, request, ...rest);
  };
  const file = path.join(root, relative);
  if (fresh) delete require.cache[file];
  try {
    return require(file);
  } finally {
    Module._extensions['.js'] = originalJs;
    Module._load = originalLoad;
  }
}

// fim de linha do checkout (core.autocrlf=true grava CRLF no Windows)
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
const exists = (relative) => fs.existsSync(path.join(root, relative));

// Promessa que nunca responde esvazia a fila e o Node sairia com 0, calado: sem o "ok" o portão cai.
let finished = false;
process.on('exit', () => {
  if (finished || process.exitCode) return;
  console.error('assinatura: o portão parou antes do fim (alguma espera nunca respondeu)');
  process.exitCode = 1;
});

async function main() {
  const {
    ENTITLEMENT_ID,
    ENTITLEMENT_TIMEOUT_MS,
    accessFor,
    entitlementFromCustomerInfo,
    isRevenueCatIosKey,
    paywallDisclosure,
    planFromPackage,
    storeOutcome,
  } = load('utils/entitlement.js');

  assert.strictEqual(ENTITLEMENT_ID, 'premium');
  assert.strictEqual(ENTITLEMENT_TIMEOUT_MS, 8000);

  // ── accessFor: tabela D.2 do desenho ────────────────────────────────────────────────────────────
  const access = (subscription, onboarded, status) => accessFor({ subscription, onboarded, status });
  assert.strictEqual(access(false, false, undefined), 'onboarding', 'sem assinatura, sem entrada');
  assert.strictEqual(access(false, true, undefined), 'app', 'sem assinatura, entrada concluída');
  for (const status of ['checking', 'active', 'inactive', 'unavailable', undefined, 'qualquer']) {
    assert.strictEqual(access(true, false, status), 'onboarding', `com assinatura, sem entrada (${status})`);
  }
  assert.strictEqual(access(true, true, 'checking'), 'checking');
  assert.strictEqual(access(true, true, 'active'), 'app');
  assert.strictEqual(access(true, true, 'inactive'), 'paywall');
  assert.strictEqual(access(true, true, 'unavailable'), 'paywall', 'RevenueCat fora do ar nunca libera o app');
  assert.strictEqual(access(true, true, undefined), 'paywall', 'status ausente fecha');
  assert.strictEqual(access(true, true, 'qualquer'), 'paywall', 'status desconhecido fecha');
  assert.strictEqual(access(true, true, null), 'paywall');

  // ── entitlementFromCustomerInfo ─────────────────────────────────────────────────────────────────
  const entitlement = (id, extra = {}) => ({
    identifier: id,
    isActive: true,
    willRenew: true,
    expirationDate: '2026-12-01T10:00:00Z',
    ...extra,
  });
  const infoWith = (...items) => ({
    entitlements: { active: Object.fromEntries(items.map((item) => [item.identifier, item])) },
  });
  const INACTIVE = { active: false, expiresAt: null, willRenew: false };
  assert.deepStrictEqual(entitlementFromCustomerInfo(infoWith(entitlement('premium'))), {
    active: true,
    expiresAt: '2026-12-01T10:00:00Z',
    willRenew: true,
  });
  assert.deepStrictEqual(
    entitlementFromCustomerInfo(infoWith(entitlement('premium', { willRenew: false, expirationDate: null }))),
    { active: true, expiresAt: null, willRenew: false }
  );
  assert.deepStrictEqual(entitlementFromCustomerInfo(infoWith(entitlement('outra'))), INACTIVE);
  assert.deepStrictEqual(entitlementFromCustomerInfo(infoWith(entitlement('outra')), 'outra').active, true);
  assert.deepStrictEqual(entitlementFromCustomerInfo(infoWith(entitlement('premium', { isActive: false }))), INACTIVE);
  for (const torto of [null, undefined, {}, 'premium', 7, { entitlements: null }, { entitlements: { active: null } },
    { entitlements: { active: { premium: true } } }, { entitlements: { all: { premium: entitlement('premium') } } }]) {
    assert.deepStrictEqual(entitlementFromCustomerInfo(torto), INACTIVE, `info torto: ${JSON.stringify(torto)}`);
  }
  // nome de propriedade herdada não vira permissão
  assert.deepStrictEqual(entitlementFromCustomerInfo(infoWith(), 'constructor'), INACTIVE);

  // ── planFromPackage ─────────────────────────────────────────────────────────────────────────────
  const pkgOf = ({ type = 'ANNUAL', identifier = '$rc_annual', priceString = 'US$ 49.99', introPrice = null, ...rest }) => ({
    identifier,
    packageType: type,
    product: { identifier: 'celeste_premium_annual', priceString, introPrice, ...rest },
  });
  const freeIntro = (periodUnit, periodNumberOfUnits) => ({ price: 0, priceString: 'R$ 0,00', cycles: 1, periodUnit, periodNumberOfUnits });

  const annualDays = pkgOf({ introPrice: freeIntro('DAY', 7) });
  const annualPlan = planFromPackage(annualDays, true);
  assert.deepStrictEqual(annualPlan, { id: '$rc_annual', period: 'year', priceString: 'US$ 49.99', trialDays: 7, pkg: annualDays });
  assert.strictEqual(annualPlan.pkg, annualDays, 'o pacote original segue junto para a compra');
  assert.strictEqual(planFromPackage(pkgOf({ introPrice: freeIntro('WEEK', 1) }), true).trialDays, 7);
  assert.strictEqual(planFromPackage(pkgOf({ introPrice: freeIntro('MONTH', 1) }), true).trialDays, 30);
  assert.strictEqual(planFromPackage(pkgOf({ introPrice: freeIntro('YEAR', 1) }), true).trialDays, 365);
  assert.strictEqual(planFromPackage(pkgOf({ introPrice: freeIntro('DAY', 3) }), true).trialDays, 3);
  // sem direito confirmado não há teste na tela
  for (const eligible of [false, undefined, null, 'true', 1, 2]) {
    assert.strictEqual(planFromPackage(annualDays, eligible).trialDays, 0, `eligible ${String(eligible)}`);
  }
  // oferta introdutória paga não é teste grátis
  assert.strictEqual(planFromPackage(pkgOf({ introPrice: { ...freeIntro('DAY', 7), price: 0.99 } }), true).trialDays, 0);
  assert.strictEqual(planFromPackage(pkgOf({ introPrice: null }), true).trialDays, 0);
  assert.strictEqual(planFromPackage(pkgOf({ introPrice: freeIntro('UNKNOWN', 7) }), true).trialDays, 0);
  assert.strictEqual(planFromPackage(pkgOf({ introPrice: freeIntro('DAY', 0) }), true).trialDays, 0);
  assert.strictEqual(planFromPackage(pkgOf({ introPrice: freeIntro('DAY', '7') }), true).trialDays, 0);
  // sem preço da loja não há plano
  const semPreco = pkgOf({ introPrice: freeIntro('DAY', 7) });
  delete semPreco.product.priceString;
  assert.strictEqual(planFromPackage(semPreco, true), null);
  assert.strictEqual(planFromPackage(pkgOf({ priceString: null }), true), null);
  assert.strictEqual(planFromPackage(pkgOf({ priceString: '' }), true), null);
  assert.strictEqual(planFromPackage(pkgOf({ priceString: 99.9 }), true), null);
  for (const torto of [null, undefined, {}, { identifier: 'x' }, 'pacote']) {
    assert.strictEqual(planFromPackage(torto, true), null);
  }
  assert.strictEqual(planFromPackage(pkgOf({ type: 'MONTHLY', identifier: '$rc_monthly' }), false).period, 'month');
  assert.strictEqual(planFromPackage(pkgOf({ type: 'WEEKLY' }), false).period, 'week');
  assert.strictEqual(planFromPackage(pkgOf({ type: 'CUSTOM', subscriptionPeriod: 'P1Y' }), false).period, 'year');
  assert.strictEqual(planFromPackage(pkgOf({ type: 'CUSTOM', subscriptionPeriod: 'P1M' }), false).period, 'month');
  assert.strictEqual(planFromPackage(pkgOf({ type: 'CUSTOM', subscriptionPeriod: 'P1W' }), false).period, 'week');
  // pacote que a linha legal não sabe descrever (vitalício não renova; trimestral não é "por mês") não vira plano
  for (const type of ['LIFETIME', 'THREE_MONTH', 'SIX_MONTH', 'TWO_MONTH', 'UNKNOWN', 'CUSTOM', null]) {
    assert.strictEqual(planFromPackage(pkgOf({ type, introPrice: freeIntro('DAY', 7) }), true), null, `pacote ${type} não é oferecido`);
  }
  for (const subscriptionPeriod of ['P3M', 'P6M', 'P2M', '', null]) {
    assert.strictEqual(planFromPackage(pkgOf({ type: 'CUSTOM', subscriptionPeriod }), true), null, `período ${subscriptionPeriod}`);
  }

  // ── paywallDisclosure ───────────────────────────────────────────────────────────────────────────
  const WORDS = {
    pt: { year: 'por ano', month: 'por mês', week: 'por semana', days: '7 dias grátis', renew: 'Renova automaticamente',
      cancel: 'Ajustes > seu nome > Assinaturas', free: /gr[aá]tis/i },
    en: { year: 'per year', month: 'per month', week: 'per week', days: '7 days free', renew: 'Renews automatically',
      cancel: 'Settings > your name > Subscriptions', free: /free/i },
  };
  const semDigitosAlheios = (text, plan) => {
    let rest = text.split(plan.priceString).join('');
    if (plan.trialDays > 0) rest = rest.replace(new RegExp(`\\b${plan.trialDays}\\b`), '');
    rest = rest.replace(/\b24\b/, '');
    assert.ok(!/\d/.test(rest), `dígito que não veio do plano: ${text}`);
  };
  for (const lang of ['pt', 'en']) {
    const words = WORDS[lang];
    for (const [priceString, period] of [['US$ 49.99', 'year'], ['US$ 9.99', 'month'], ['R$ 1,23', 'week']]) {
      const withTrial = { id: 'x', period, priceString, trialDays: 7, pkg: {} };
      const text = paywallDisclosure(withTrial, lang);
      assert.ok(text.includes(words.days), `${lang}: dias do teste — ${text}`);
      assert.ok(text.includes(priceString), `${lang}: preço da loja — ${text}`);
      assert.ok(text.includes(words[period]), `${lang}: período — ${text}`);
      assert.ok(text.includes(words.renew), `${lang}: renovação automática — ${text}`);
      assert.ok(text.includes(words.cancel), `${lang}: caminho de cancelamento — ${text}`);
      assert.ok(text.includes('24'), `${lang}: prazo de 24 h — ${text}`);
      assert.ok(text.indexOf(words.days) < text.indexOf(priceString), `${lang}: o teste vem antes do preço`);
      semDigitosAlheios(text, withTrial);

      const noTrial = { ...withTrial, trialDays: 0 };
      const plain = paywallDisclosure(noTrial, lang);
      assert.ok(!words.free.test(plain), `${lang}: sem teste não fala em grátis — ${plain}`);
      assert.ok(plain.startsWith(priceString), `${lang}: sem teste a linha começa no preço — ${plain}`);
      for (const key of [period, 'renew', 'cancel']) assert.ok(plain.includes(words[key]), `${lang}: ${key} — ${plain}`);
      assert.ok(plain.includes('24'));
      semDigitosAlheios(plain, noTrial);
    }
    // outro número de dias vem do plano, não do texto
    const three = paywallDisclosure({ id: 'x', period: 'year', priceString: 'US$ 49.99', trialDays: 3, pkg: {} }, lang);
    assert.ok(/\b3\b/.test(three) && !/\b7\b/.test(three), `${lang}: dias vêm do plano — ${three}`);
  }
  assert.strictEqual(
    paywallDisclosure({ period: 'year', priceString: 'R$ 1,23', trialDays: 7 }, 'pt'),
    '7 dias grátis, depois R$ 1,23 por ano. Renova automaticamente até você cancelar. ' +
      'Cancele quando quiser em Ajustes > seu nome > Assinaturas, até 24 h antes da renovação.'
  );
  // idioma desconhecido cai no inglês, como o resto do app
  assert.strictEqual(
    paywallDisclosure({ period: 'month', priceString: 'US$ 9.99', trialDays: 0 }, 'fr'),
    paywallDisclosure({ period: 'month', priceString: 'US$ 9.99', trialDays: 0 }, 'en')
  );
  assert.strictEqual(paywallDisclosure(null, 'pt'), '', 'sem plano não há linha (e nenhum preço inventado)');
  for (const period of ['other', undefined, 'lifetime', 'constructor']) {
    for (const lang of ['pt', 'en']) {
      assert.strictEqual(paywallDisclosure({ period, priceString: 'US$ 49.99', trialDays: 7 }, lang), '', `período ${period}: sem linha vaga`);
    }
  }

  // ── isRevenueCatIosKey ──────────────────────────────────────────────────────────────────────────
  const TWENTY = 'AbCdEfGhIjKlMnOpQrSt';
  assert.strictEqual(isRevenueCatIosKey(`appl_${TWENTY}`), true);
  for (const bad of [`test_${TWENTY}`, `goog_${TWENTY}`, '', undefined, null, 'appl_', 'appl_curta', ` appl_${TWENTY}`,
    `appl_${TWENTY}\n`, `appl_${TWENTY}!`, [`appl_${TWENTY}`]]) {
    assert.strictEqual(isRevenueCatIosKey(bad), false, `chave recusada: ${JSON.stringify(bad)}`);
  }

  // ── Fronteira ───────────────────────────────────────────────────────────────────────────────────
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.dependencies[SDK], '10.16.0', 'versão exata do SDK, sem ^ nem ~');
  assert.ok(!(pkg.devDependencies || {})[SDK]);
  const installed = JSON.parse(read(`node_modules/${SDK}/package.json`)).version;
  assert.strictEqual(installed, '10.16.0', 'node_modules tem a mesma versão que o package.json');
  assert.strictEqual(JSON.parse(read('package-lock.json')).packages[`node_modules/${SDK}`].version, '10.16.0');

  // só um arquivo do projeto fala com o SDK
  const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'dist-trigger-check', '.expo', '.vercel', 'docs',
    '.superpowers', '.playwright-cli']);
  const ALLOWED = new Set(['services/purchases.ios.js', 'react-native.config.js', 'scripts/verificar-assinatura.js']);
  const mentions = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const relative = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(relative);
      } else if (/\.(js|jsx|ts|tsx|mjs|cjs)$/.test(entry.name) && !ALLOWED.has(relative) && read(relative).includes(SDK)) {
        mentions.push(relative);
      }
    }
  })('');
  assert.deepStrictEqual(mentions, [], `só services/purchases.ios.js pode citar ${SDK}`);
  assert.ok(read('services/purchases.ios.js').includes(`from '${SDK}'`));
  assert.ok(!read('services/purchases.js').includes(SDK), 'site e Android não importam o SDK');
  assert.ok(!/\b(import|require)\b/.test(read('services/purchases.js').replace("import { Platform } from 'react-native';\n", '')),
    'services/purchases.js só importa a plataforma (a prévia vale só no site)');

  // o módulo nativo fica fora do Android
  delete require.cache[path.join(root, 'react-native.config.js')];
  const rnConfig = require(path.join(root, 'react-native.config.js'));
  assert.deepStrictEqual(rnConfig.dependencies[SDK], { platforms: { android: null } }, 'Android não liga o módulo nativo');

  // cada nome do SDK usado existe nos .d.ts instalados
  const iosSource = read('services/purchases.ios.js');
  const sdkTypes = read(`node_modules/${SDK}/dist/purchases.d.ts`);
  const internalDir = path.join(root, 'node_modules/@revenuecat/purchases-typescript-internal/dist');
  const internalTypes = ['offerings.d.ts', 'customerInfo.d.ts', 'errors.d.ts', 'generated/error-codes.d.ts']
    .map((file) => fs.readFileSync(path.join(internalDir, file), 'utf8'))
    .join('\n');
  const methods = [...new Set([...iosSource.matchAll(/\bPurchases\.([A-Za-z_]\w*)\(/g)].map((match) => match[1]))];
  assert.ok(methods.length >= 8, `métodos do SDK encontrados: ${methods.join(', ')}`);
  for (const name of methods) {
    assert.ok(new RegExp(`^\\s*static ${name}\\(`, 'm').test(sdkTypes), `Purchases.${name}( não existe no .d.ts instalado`);
  }
  const enums = [...iosSource.matchAll(/\bPurchases\.([A-Z][A-Z_]+)\.([A-Z][A-Z_]+)\b/g)];
  assert.ok(enums.length >= 3);
  for (const [, group, member] of enums) {
    assert.ok(new RegExp(`^\\s*static ${group}: typeof ${group};`, 'm').test(sdkTypes), `Purchases.${group} não existe no .d.ts`);
    const body = internalTypes.match(new RegExp(`export declare enum ${group} \\{[\\s\\S]*?\\n\\}`));
    assert.ok(body && new RegExp(`^\\s*${member} = `, 'm').test(body[0]), `${group}.${member} não existe no .d.ts`);
  }
  // campos lidos do pacote, do produto e da permissão existem nos tipos
  for (const field of ['priceString', 'introPrice', 'periodUnit', 'periodNumberOfUnits', 'packageType', 'subscriptionPeriod',
    'availablePackages', 'current', 'isActive', 'willRenew', 'expirationDate', 'entitlements', 'active', 'userCancelled']) {
    assert.ok(new RegExp(`^\\s*(readonly )?${field}\\??:`, 'm').test(internalTypes), `campo ${field} não existe nos .d.ts`);
  }

  assert.ok(!/\bthrow\b/.test(iosSource), 'services/purchases.ios.js nunca lança');
  assert.ok(!/\bthrow\b/.test(read('services/purchases.js')), 'services/purchases.js nunca lança');
  assert.ok(!/\b(import|require)\b/.test(read('utils/entitlement.js')), 'utils/entitlement.js é puro: não importa nada');
  assert.ok(iosSource.includes('process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY'));
  assert.ok(!/appl_[A-Za-z0-9]{16,}/.test(iosSource), 'nenhuma chave escrita no código');

  // ── Estado: a permissão não entra no estado salvo ───────────────────────────────────────────────
  assert.ok(!/entitlement|premium/i.test(read('context/AppContext.js')), 'AppContext não guarda a permissão');

  // ── services/purchases.js (site e Android): mesmas exportações, nada acontece ───────────────────
  const EXPORTS = ['buyPlan', 'configurePurchases', 'loadPlans', 'onEntitlementChange', 'purchasesSupported',
    'readEntitlement', 'restorePurchases'];
  const webService = (preview, os = 'web') => {
    if (preview === undefined) delete process.env.EXPO_PUBLIC_CELESTE_PAYWALL_PREVIEW;
    else process.env.EXPO_PUBLIC_CELESTE_PAYWALL_PREVIEW = preview;
    try {
      return load('services/purchases.js', {
        stubs: { 'expo/virtual/env': { env: process.env }, 'react-native': { Platform: { OS: os } } },
        fresh: true,
      });
    } finally {
      delete process.env.EXPO_PUBLIC_CELESTE_PAYWALL_PREVIEW;
    }
  };
  const closed = webService();
  assert.deepStrictEqual(Object.keys(closed).sort(), EXPORTS);
  assert.strictEqual(closed.purchasesSupported, false);
  assert.deepStrictEqual(await closed.configurePurchases(), { ok: false, reason: 'unsupported' });
  assert.deepStrictEqual(await closed.readEntitlement(), { ok: false, reason: 'unsupported' });
  assert.deepStrictEqual(await closed.loadPlans(), { ok: false, reason: 'unavailable' });
  assert.deepStrictEqual(await closed.buyPlan(annualPlan), { ok: false, reason: 'failed' });
  assert.deepStrictEqual(await closed.restorePurchases(), { ok: false, reason: 'failed' });
  assert.strictEqual(typeof closed.onEntitlementChange(() => {}), 'function');
  assert.doesNotThrow(() => closed.onEntitlementChange(() => {})());
  // qualquer valor que não seja exatamente '1' deixa tudo fechado
  for (const value of ['0', '', 'true', '11', ' 1']) assert.strictEqual(webService(value).purchasesSupported, false, `prévia "${value}"`);
  // este arquivo também serve o Android: lá a prévia nunca liga, nem com a variável no build
  {
    const android = webService('1', 'android');
    assert.strictEqual(android.purchasesSupported, false, 'a prévia só existe no site');
    assert.deepStrictEqual(await android.loadPlans(), { ok: false, reason: 'unavailable' });
    assert.deepStrictEqual(await android.buyPlan(annualPlan), { ok: false, reason: 'failed' });
    assert.deepStrictEqual(await android.readEntitlement(), { ok: false, reason: 'unsupported' });
  }

  // ── Prévia do paywall (D.7): planos de mentira, compra e restauração só na memória ──────────────
  {
    const preview = webService('1');
    assert.deepStrictEqual(Object.keys(preview).sort(), EXPORTS);
    assert.strictEqual(preview.purchasesSupported, true);
    assert.deepStrictEqual(await preview.configurePurchases(), { ok: true });
    assert.deepStrictEqual(await preview.readEntitlement(), { ok: true, ...INACTIVE });
    const loaded = await preview.loadPlans();
    assert.strictEqual(loaded.ok, true);
    assert.deepStrictEqual(loaded.plans.map((plan) => [plan.id, plan.period, plan.priceString, plan.preview]),
      [['$rc_annual', 'year', '0,00', true], ['$rc_monthly', 'month', '0,00', true]]);
    for (const plan of loaded.plans) assert.ok(paywallDisclosure(plan, 'pt').includes('0,00'), 'a linha legal aceita o plano de mentira');
    assert.deepStrictEqual(await preview.buyPlan(loaded.plans[0]), { ok: true, active: true });
    assert.strictEqual((await preview.readEntitlement()).active, true, 'a compra de mentira ativa em memória');
    const restored = webService('1');
    assert.strictEqual((await restored.readEntitlement()).active, false, 'nada fica guardado entre aberturas');
    assert.deepStrictEqual(await restored.restorePurchases(), { ok: true, active: true });
    assert.strictEqual((await restored.readEntitlement()).active, true);
    assert.doesNotThrow(() => restored.onEntitlementChange(() => {})());
  }

  // ── services/purchases.ios.js com dublê do SDK ──────────────────────────────────────────────────
  const real = require('@revenuecat/purchases-typescript-internal');
  const KEY = `appl_${TWENTY}`;
  const ELIGIBLE = { status: real.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE };
  const monthly = pkgOf({ type: 'MONTHLY', identifier: '$rc_monthly', priceString: 'US$ 9.99', introPrice: freeIntro('DAY', 7) });
  monthly.product.identifier = 'celeste_premium_monthly';
  const activeInfo = infoWith(entitlement('premium'));

  function ios(overrides = {}, key = KEY) {
    const calls = [];
    const listeners = [];
    const sdk = {
      INTRO_ELIGIBILITY_STATUS: real.INTRO_ELIGIBILITY_STATUS,
      PURCHASES_ERROR_CODE: real.PURCHASES_ERROR_CODE,
      configure: (config) => { calls.push(['configure', config]); },
      invalidateCustomerInfoCache: async () => { calls.push(['invalidate']); },
      getCustomerInfo: async () => { calls.push(['info']); return activeInfo; },
      getOfferings: async () => ({ current: { availablePackages: [annualDays, monthly] } }),
      checkTrialOrIntroductoryPriceEligibility: async (ids) => {
        calls.push(['eligibility', ids]);
        return { celeste_premium_annual: ELIGIBLE, celeste_premium_monthly: { status: real.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_INELIGIBLE } };
      },
      purchasePackage: async (bought) => { calls.push(['purchase', bought]); return { customerInfo: activeInfo }; },
      restorePurchases: async () => activeInfo,
      addCustomerInfoUpdateListener: (listener) => { listeners.push(listener); },
      removeCustomerInfoUpdateListener: (listener) => listeners.splice(listeners.indexOf(listener), 1).length > 0,
      ...overrides,
    };
    if (key === null) delete process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY;
    else process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY = key;
    const service = load('services/purchases.ios.js', {
      // o Babel do Expo troca process.env.EXPO_PUBLIC_* por este módulo virtual
      stubs: { [SDK]: { __esModule: true, default: sdk }, 'expo/virtual/env': { env: process.env } },
      fresh: true,
    });
    return { service, calls, listeners };
  }
  const boom = () => { throw new Error('nativo indisponível'); };
  const rejects = async () => { throw new Error('sem rede'); };

  {
    const { service, calls } = ios();
    assert.deepStrictEqual(Object.keys(service).sort(), EXPORTS, 'as duas fronteiras exportam o mesmo');
    assert.strictEqual(service.purchasesSupported, true);
    assert.deepStrictEqual(await service.configurePurchases(), { ok: true });
    assert.deepStrictEqual(await service.configurePurchases(), { ok: true });
    assert.deepStrictEqual(calls, [['configure', { apiKey: KEY }]], 'configura uma vez só, com a chave do ambiente');
    assert.deepStrictEqual(await service.readEntitlement(), { ok: true, active: true, expiresAt: '2026-12-01T10:00:00Z', willRenew: true });
    assert.deepStrictEqual(calls.splice(1), [['info']], 'a consulta comum usa a cópia guardada pelo SDK');
    // depois de uma compra: a cópia guardada é descartada antes de perguntar de novo
    assert.deepStrictEqual(await service.readEntitlement({ fresh: true }), { ok: true, active: true, expiresAt: '2026-12-01T10:00:00Z', willRenew: true });
    assert.deepStrictEqual(calls.splice(1), [['invalidate'], ['info']], 'fresh descarta a cópia e só depois consulta');

    const loaded = await service.loadPlans();
    assert.strictEqual(loaded.ok, true);
    assert.deepStrictEqual(loaded.plans.map(({ id, period, priceString, trialDays }) => ({ id, period, priceString, trialDays })), [
      { id: '$rc_annual', period: 'year', priceString: 'US$ 49.99', trialDays: 7 },
      // a loja diz que há teste, mas ela já usou: sem selo
      { id: '$rc_monthly', period: 'month', priceString: 'US$ 9.99', trialDays: 0 },
    ]);
    assert.deepStrictEqual(calls[1], ['eligibility', ['celeste_premium_annual', 'celeste_premium_monthly']]);
    assert.deepStrictEqual(await service.buyPlan(loaded.plans[0]), { ok: true, active: true });
    assert.strictEqual(calls[2][1], annualDays, 'compra o pacote original da loja');
    assert.deepStrictEqual(await service.restorePurchases(), { ok: true, active: true });
  }
  // chave ausente, de teste ou do Google: o SDK nem é chamado
  for (const key of [null, '', `test_${TWENTY}`, `goog_${TWENTY}`]) {
    const { service, calls } = ios({}, key);
    assert.deepStrictEqual(await service.configurePurchases(), { ok: false, reason: 'missing_key' }, `chave ${key}`);
    assert.deepStrictEqual(await service.readEntitlement(), { ok: false, reason: 'missing_key' });
    assert.deepStrictEqual(await service.loadPlans(), { ok: false, reason: 'unavailable' });
    assert.deepStrictEqual(await service.buyPlan(annualPlan), { ok: false, reason: 'failed' });
    assert.deepStrictEqual(await service.restorePurchases(), { ok: false, reason: 'failed' });
    assert.deepStrictEqual(calls, [], 'sem chave válida nada chega ao SDK');
  }
  {
    const { service } = ios({ configure: boom });
    assert.deepStrictEqual(await service.configurePurchases(), { ok: false, reason: 'configure_failed' });
    assert.deepStrictEqual(await service.readEntitlement(), { ok: false, reason: 'configure_failed' });
  }
  // nenhuma função lança, com o SDK inteiro quebrado (síncrono e assíncrono)
  for (const broken of [boom, rejects]) {
    const { service } = ios({
      getCustomerInfo: broken, invalidateCustomerInfoCache: broken, getOfferings: broken, checkTrialOrIntroductoryPriceEligibility: broken,
      purchasePackage: broken, restorePurchases: broken, addCustomerInfoUpdateListener: boom, removeCustomerInfoUpdateListener: boom,
    });
    assert.deepStrictEqual(await service.readEntitlement(), { ok: false, reason: 'unavailable' });
    assert.deepStrictEqual(await service.readEntitlement({ fresh: true }), { ok: false, reason: 'unavailable' });
    assert.deepStrictEqual(await service.loadPlans(), { ok: false, reason: 'unavailable' });
    assert.deepStrictEqual(await service.buyPlan(annualPlan), { ok: false, reason: 'failed' });
    assert.deepStrictEqual(await service.buyPlan(null), { ok: false, reason: 'failed' });
    assert.deepStrictEqual(await service.restorePurchases(), { ok: false, reason: 'failed' });
    let stop;
    assert.doesNotThrow(() => { stop = service.onEntitlementChange(() => {}); });
    assert.doesNotThrow(() => stop());
  }
  {
    // sem resposta sobre o direito ao teste: os planos aparecem, sem prometer teste
    const { service } = ios({ checkTrialOrIntroductoryPriceEligibility: rejects });
    const loaded = await service.loadPlans();
    assert.deepStrictEqual(loaded.plans.map((plan) => plan.trialDays), [0, 0]);
  }
  for (const offerings of [{ current: null }, { current: { availablePackages: [] } }, null,
    { current: { availablePackages: [pkgOf({ priceString: '' })] } },
    { current: { availablePackages: [pkgOf({ type: 'LIFETIME' }), pkgOf({ type: 'THREE_MONTH' })] } }]) {
    const { service } = ios({ getOfferings: async () => offerings });
    assert.deepStrictEqual(await service.loadPlans(), { ok: false, reason: 'no_products' });
  }
  {
    const cancelled = Object.assign(new Error('x'), { code: real.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR });
    const legacyCancelled = Object.assign(new Error('x'), { userCancelled: true });
    const pending = Object.assign(new Error('x'), { code: real.PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR });
    const cases = [[cancelled, 'cancelled'], [legacyCancelled, 'cancelled'], [pending, 'pending'], [new Error('x'), 'failed'], [null, 'failed']];
    for (const [error, reason] of cases) {
      const { service } = ios({ purchasePackage: async () => { throw error; } });
      assert.deepStrictEqual(await service.buyPlan(annualPlan), { ok: false, reason });
    }
    // comprou mas a permissão não veio ativa: não libera
    const { service } = ios({ purchasePackage: async () => ({ customerInfo: infoWith(entitlement('outra')) }), restorePurchases: async () => ({}) });
    assert.deepStrictEqual(await service.buyPlan(annualPlan), { ok: true, active: false });
    assert.deepStrictEqual(await service.restorePurchases(), { ok: true, active: false });
  }
  {
    const { service, listeners } = ios();
    const seen = [];
    const stop = service.onEntitlementChange((value) => seen.push(value));
    assert.strictEqual(listeners.length, 1);
    listeners[0](activeInfo);
    listeners[0]({});
    assert.deepStrictEqual(seen, [{ active: true, expiresAt: '2026-12-01T10:00:00Z', willRenew: true }, INACTIVE]);
    stop();
    assert.strictEqual(listeners.length, 0, 'cancelar remove o mesmo ouvinte');
    // ouvinte que estoura não derruba o SDK
    service.onEntitlementChange(boom);
    assert.doesNotThrow(() => listeners[0](activeInfo));
  }

  // ── Limite de tempo: loja que nunca responde não deixa o paywall parado ─────────────────────────
  const never = () => new Promise(() => {});
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const realSetTimeout = global.setTimeout;
  const realClearTimeout = global.clearTimeout;
  const clock = { timers: [], cleared: [] };
  global.setTimeout = (fn, ms) => { const timer = { fn, ms }; clock.timers.push(timer); return timer; };
  global.clearTimeout = (timer) => { clock.cleared.push(timer); };
  const expire = async (index, label, ms = ENTITLEMENT_TIMEOUT_MS) => {
    await tick();
    assert.strictEqual(clock.timers.length, index + 1, `${label}: a espera tem limite de tempo`);
    assert.strictEqual(clock.timers[index].ms, ms, `${label}: limite de ${ms} ms`);
    clock.timers[index].fn();
  };
  const reset = () => { clock.timers.length = 0; clock.cleared.length = 0; };
  try {
    {
      const { service } = ios({ getOfferings: never });
      const pending = service.loadPlans();
      await expire(0, 'getOfferings');
      assert.deepStrictEqual(await pending, { ok: false, reason: 'unavailable' });
      assert.deepStrictEqual(clock.cleared, clock.timers, 'relógio desligado depois do estouro');
    }
    reset();
    {
      // só o direito ao teste não respondeu: os planos aparecem, sem teste
      const { service } = ios({ checkTrialOrIntroductoryPriceEligibility: never });
      const pending = service.loadPlans();
      await expire(1, 'direito ao teste');
      const loaded = await pending;
      assert.strictEqual(loaded.ok, true);
      assert.deepStrictEqual(loaded.plans.map((plan) => [plan.id, plan.trialDays]), [['$rc_annual', 0], ['$rc_monthly', 0]]);
      assert.deepStrictEqual(clock.cleared, clock.timers);
    }
    reset();
    {
      // restaurar pode abrir a folha de senha da Apple: limite longo (60 s), nunca os 8 s das consultas
      const { service } = ios({ restorePurchases: never });
      const pending = service.restorePurchases();
      await expire(0, 'restorePurchases', 60000);
      assert.deepStrictEqual(await pending, { ok: false, reason: 'failed' });
    }
    reset();
    {
      // restauração que responde aos 30 s (senha da Apple) vale: o limite longo é desligado, sem falso erro
      let answer;
      const { service } = ios({ restorePurchases: () => new Promise((resolve) => { answer = resolve; }) });
      const pending = service.restorePurchases();
      await tick();
      assert.ok(clock.timers[0].ms > 30000, 'restaurar espera mais que 30 s');
      answer(activeInfo);
      assert.deepStrictEqual(await pending, { ok: true, active: true });
      assert.deepStrictEqual(clock.cleared, clock.timers);
    }
    reset();
    for (const [stuckCall, fresh] of [['getCustomerInfo', false], ['getCustomerInfo', true], ['invalidateCustomerInfoCache', true]]) {
      // a confirmação depois da compra não pode pendurar a tela: ler a permissão também tem limite
      const { service } = ios({ [stuckCall]: never });
      const pending = service.readEntitlement({ fresh });
      await tick();
      await expire(stuckCall === 'getCustomerInfo' && fresh ? 1 : 0, `${stuckCall} (fresh ${fresh})`);
      assert.deepStrictEqual(await pending, { ok: false, reason: 'unavailable' });
      reset();
    }
    {
      // resposta normal: cada relógio armado é desligado, nenhum fica pendurado
      const { service } = ios();
      assert.strictEqual((await service.loadPlans()).ok, true);
      assert.deepStrictEqual(await service.restorePurchases(), { ok: true, active: true });
      assert.strictEqual(clock.timers.length, 3);
      assert.deepStrictEqual(clock.cleared, clock.timers);
    }
    reset();
    {
      // a compra não tem limite: a folha da Apple fica aberta o tempo que ela precisar
      const { service } = ios({ purchasePackage: never });
      let settled = false;
      service.buyPlan(annualPlan).then(() => { settled = true; });
      await tick();
      assert.strictEqual(clock.timers.length, 0, 'buyPlan não arma relógio');
      assert.strictEqual(settled, false);
    }
  } finally {
    global.setTimeout = realSetTimeout;
    global.clearTimeout = realClearTimeout;
  }

  assert.ok(exists('react-native.config.js'));

  // ── Tarefa 9: a assinatura só existe no iPhone (e na prévia do site) ────────────────────────────
  {
    const { releaseFeaturesForPlatform } = load('constants/releaseFeatures.js', {
      stubs: { 'react-native': { Platform: { OS: 'web' } }, 'expo/virtual/env': { env: process.env } },
      fresh: true,
    });
    assert.strictEqual(releaseFeaturesForPlatform('ios').subscription, true);
    assert.strictEqual(releaseFeaturesForPlatform('android').subscription, false);
    assert.strictEqual(releaseFeaturesForPlatform('web').subscription, false);
    assert.strictEqual(releaseFeaturesForPlatform('web', undefined, '1').subscription, true);
    assert.strictEqual(releaseFeaturesForPlatform('android', undefined, '1').subscription, false, 'a prévia nunca liga o Android');
    assert.strictEqual(releaseFeaturesForPlatform('android', '0', '1').subscription, false);
    assert.strictEqual(releaseFeaturesForPlatform('ios', undefined, '0').subscription, true);
    for (const value of ['0', '', 'true', 1, true]) {
      assert.strictEqual(releaseFeaturesForPlatform('web', undefined, value).subscription, false, `prévia ${JSON.stringify(value)}`);
    }
  }

  // ── Tarefa 9: portão único na raiz (App.js) ─────────────────────────────────────────────────────
  {
    const app = read('App.js');
    const start = app.indexOf('function RootNav()');
    const rootNav = app.slice(start, app.indexOf('const linking = {'));
    assert.ok(start > 0 && rootNav.length > 0, 'RootNav encontrado');
    assert.ok(rootNav.includes('const { status } = useEntitlement();'), 'RootNav lê a permissão do provedor');
    assert.ok(rootNav.includes('accessFor({ subscription: RELEASE_FEATURES.subscription, onboarded, status })'),
      'a tela raiz sai de accessFor');
    assert.ok(/if \(access === 'checking'\) return <AppBootState \/>;/.test(rootNav), 'consultando: tela de abertura, nunca tela branca');
    const screensOf = (source) => [...source.matchAll(/<Root\.Screen\s+name="([^"]+)"/g)].map((match) => match[1]);
    const branches = rootNav.match(/\{access === 'paywall' \? \(([\s\S]*?)\n {6}\) : access === 'app' \? \(([\s\S]*?)\n {6}\) : \(([\s\S]*?)\n {6}\)\}/);
    assert.ok(branches, 'RootNav tem os três ramos: paywall, app e entrada');
    assert.deepStrictEqual(screensOf(branches[1]), ['Paywall'], 'sem permissão, o navegador só tem o paywall');
    assert.ok(/<Root\.Screen\s+name="Paywall"\s+component=\{PaywallScreen\}\s+initialParams=\{\{ locked: true \}\}\s*\/>/.test(branches[1]),
      'o paywall de quem volta abre trancado');
    assert.ok(screensOf(branches[2]).includes('Main') && !screensOf(branches[2]).includes('Paywall'));
    assert.deepStrictEqual(screensOf(branches[3]), ['Welcome', 'Notifications', 'ChatOnboarding', 'Reveal', 'Paywall'],
      'a entrada continua como era');
    assert.strictEqual(screensOf(rootNav).filter((name) => name === 'Main').length, 1, 'Main só existe no ramo do app');
    assert.ok(/<EntitlementProvider>\s*<NavigationContainer linking=\{linking\}>\s*<RootNav \/>\s*<\/NavigationContainer>\s*<\/EntitlementProvider>/.test(app),
      'o provedor da permissão envolve a navegação');
  }

  // ── Tarefa 9: provedor da permissão, com React, relógio e serviço de mentira ────────────────────
  const fakeReact = () => {
    const slots = [];
    let cursor = 0;
    let dirty = false;
    let pending = [];
    const slot = (make) => { if (!slots[cursor]) slots[cursor] = make(); return slots[cursor++]; };
    const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
    const React = {
      Fragment: Symbol('Fragment'),
      useState(initial) {
        const state = slot(() => ({ value: initial }));
        state.set = state.set || ((next) => {
          const value = typeof next === 'function' ? next(state.value) : next;
          if (!Object.is(value, state.value)) { state.value = value; dirty = true; }
        });
        return [state.value, state.set];
      },
      useRef: (initial) => slot(() => ({ current: initial })),
      useMemo(make, deps) {
        const memo = slot(() => ({}));
        if (!same(memo.deps, deps)) Object.assign(memo, { value: make(), deps });
        return memo.value;
      },
      useCallback: (fn, deps) => React.useMemo(() => fn, deps),
      useEffect(effect, deps) {
        const hook = slot(() => ({}));
        if (same(hook.deps, deps)) return;
        hook.deps = deps;
        pending.push(() => { if (hook.cleanup) hook.cleanup(); hook.cleanup = effect(); });
      },
      createContext: (value) => ({ Provider: Symbol('Provider'), value }),
      useContext: (context) => context.value,
      createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    };
    React.default = React;
    const mount = (Component) => {
      let tree;
      const render = () => {
        do {
          dirty = false;
          cursor = 0;
          tree = Component({ children: 'filho' });
          const run = pending;
          pending = [];
          run.forEach((effect) => effect());
        } while (dirty);
      };
      render();
      const fresh = () => { if (dirty) render(); return tree.props.value; };
      return {
        value: fresh,
        status: () => fresh().status,
        unmount: () => slots.forEach((hook) => { if (hook && typeof hook.cleanup === 'function') hook.cleanup(); }),
      };
    };
    return { React, mount };
  };
  const entitlementContext = ({ subscription, service = {} }) => {
    const calls = [];
    const listeners = [];
    const appState = [];
    const purchases = {
      configurePurchases: async () => ({ ok: true }),
      readEntitlement: async () => ({ ok: true, active: true, expiresAt: null, willRenew: true }),
      onEntitlementChange: (listener) => {
        listeners.push(listener);
        return () => listeners.splice(listeners.indexOf(listener), 1);
      },
      ...service,
    };
    const logged = Object.fromEntries(Object.entries(purchases).map(([name, fn]) => [name, (...args) => { calls.push(name); return fn(...args); }]));
    const { React, mount } = fakeReact();
    const context = load('context/EntitlementContext.js', {
      stubs: {
        react: React,
        'react-native': {
          AppState: {
            currentState: 'active',
            addEventListener: (type, handler) => {
              assert.strictEqual(type, 'change');
              appState.push(handler);
              return { remove: () => appState.splice(appState.indexOf(handler), 1) };
            },
          },
        },
        '../constants/releaseFeatures': { RELEASE_FEATURES: { subscription } },
        '../services/purchases': logged,
      },
      fresh: true,
    });
    return { React, mount, context, calls, listeners, appState };
  };
  const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
  const comeBack = (appState) => { appState[0]('background'); appState[0]('active'); };
  const reads = (calls) => calls.filter((call) => call === 'readEntitlement').length;

  {
    // site e Android: `active` fixo, nenhum componente, nenhum efeito, nenhuma chamada
    const { React, context, calls, appState } = entitlementContext({ subscription: false });
    assert.strictEqual(context.EntitlementProvider, React.Fragment, 'sem assinatura o provedor não é um componente');
    const open = context.useEntitlement();
    assert.strictEqual(open.status, 'active');
    await open.refresh();
    open.setActive();
    await settle();
    assert.strictEqual(context.useEntitlement().status, 'active');
    assert.deepStrictEqual(calls, [], 'sem assinatura, nenhuma chamada ao serviço de compras');
    assert.deepStrictEqual(appState, [], 'sem assinatura, ninguém escuta o primeiro plano');
  }
  {
    // com assinatura, quem ler a permissão fora do provedor fica fechado (nunca "active" de graça)
    const { context, calls } = entitlementContext({ subscription: true });
    const outside = context.useEntitlement();
    assert.strictEqual(outside.status, 'checking', 'com assinatura o padrão do contexto não abre o app');
    await outside.refresh();
    outside.setActive();
    assert.strictEqual(context.useEntitlement().status, 'checking');
    assert.deepStrictEqual(calls, []);
  }

  global.setTimeout = (fn, ms) => { const timer = { fn, ms }; clock.timers.push(timer); return timer; };
  global.clearTimeout = (timer) => { clock.cleared.push(timer); };
  reset();
  try {
    {
      // iPhone com `premium` ativo: consulta, depois app
      const { mount, context, calls, listeners, appState } = entitlementContext({ subscription: true });
      const view = mount(context.EntitlementProvider);
      assert.strictEqual(view.status(), 'checking', 'começa consultando: nunca abre o app antes da resposta');
      assert.strictEqual(listeners.length, 1);
      assert.strictEqual(appState.length, 1);
      await settle();
      assert.strictEqual(view.status(), 'active');
      assert.deepStrictEqual(calls.filter((call) => call !== 'onEntitlementChange'), ['configurePurchases', 'readEntitlement'],
        'configura, depois lê a permissão');
      assert.strictEqual(clock.timers.length, 1);
      assert.strictEqual(clock.timers[0].ms, ENTITLEMENT_TIMEOUT_MS);
      assert.deepStrictEqual(clock.cleared, clock.timers, 'relógio desligado quando a resposta chega');
      assert.deepStrictEqual(Object.keys(view.value()).sort(), ['refresh', 'setActive', 'status']);
      view.unmount();
      assert.strictEqual(listeners.length + appState.length, 0, 'ao sair, os ouvintes são removidos');
    }
    reset();
    {
      // RevenueCat nunca responde: 8 s e vira `unavailable` (paywall com Tentar de novo), nunca preso em `checking`
      let answer = never;
      const { mount, context } = entitlementContext({ subscription: true, service: { readEntitlement: () => answer() } });
      const view = mount(context.EntitlementProvider);
      await settle();
      assert.strictEqual(view.status(), 'checking');
      await expire(0, 'permissão');
      await settle();
      assert.strictEqual(view.status(), 'unavailable');
      assert.strictEqual(accessFor({ subscription: true, onboarded: true, status: view.status() }), 'paywall');
      // "Tentar de novo": refaz tudo e mostra a consulta
      answer = async () => ({ ok: true, active: true });
      const again = view.value().refresh();
      assert.strictEqual(view.status(), 'checking');
      await again;
      assert.strictEqual(view.status(), 'active');
    }
    reset();
    {
      // configurar também tem limite
      const { mount, context, calls } = entitlementContext({ subscription: true, service: { configurePurchases: never } });
      const view = mount(context.EntitlementProvider);
      await expire(0, 'configuração');
      await settle();
      assert.strictEqual(view.status(), 'unavailable');
      assert.strictEqual(reads(calls), 0);
    }
    reset();
    for (const [label, service, expected, read] of [
      ['chave ausente', { configurePurchases: async () => ({ ok: false, reason: 'missing_key' }) }, 'unavailable', 0],
      ['sem resposta útil', { readEntitlement: async () => ({ ok: false, reason: 'unavailable' }) }, 'unavailable', 1],
      ['sem premium', { readEntitlement: async () => ({ ok: true, active: false }) }, 'inactive', 1],
      ['resposta torta', { readEntitlement: async () => ({ ok: true, active: 'sim' }) }, 'inactive', 1],
      ['resposta vazia', { readEntitlement: async () => undefined }, 'unavailable', 1],
      ['serviço estoura', { readEntitlement: async () => { throw new Error('x'); } }, 'unavailable', 1],
      ['configurar estoura', { configurePurchases: () => { throw new Error('x'); } }, 'unavailable', 0],
    ]) {
      const { mount, context, calls } = entitlementContext({ subscription: true, service });
      const view = mount(context.EntitlementProvider);
      await settle();
      assert.strictEqual(view.status(), expected, label);
      assert.strictEqual(reads(calls), read, `${label}: leitura`);
      assert.notStrictEqual(accessFor({ subscription: true, onboarded: true, status: view.status() }), 'app', label);
    }
    reset();
    {
      // compra concluída libera na hora; permissão vencida com o app aberto fecha na hora
      const { mount, context, listeners } = entitlementContext({
        subscription: true, service: { readEntitlement: async () => ({ ok: true, active: false }) },
      });
      const view = mount(context.EntitlementProvider);
      await settle();
      assert.strictEqual(view.status(), 'inactive');
      view.value().setActive();
      assert.strictEqual(view.status(), 'active');
      listeners[0]({ active: false, expiresAt: null, willRenew: false });
      assert.strictEqual(view.status(), 'inactive');
      listeners[0]({ active: true, expiresAt: null, willRenew: true });
      assert.strictEqual(view.status(), 'active');
    }
    reset();
    {
      // consulta antiga que chega depois da compra não derruba quem acabou de assinar
      let release;
      const { mount, context } = entitlementContext({
        subscription: true, service: { readEntitlement: () => new Promise((resolve) => { release = resolve; }) },
      });
      const view = mount(context.EntitlementProvider);
      await settle();
      view.value().setActive();
      release({ ok: true, active: false });
      await settle();
      assert.strictEqual(view.status(), 'active');
    }
    reset();
    {
      // voltar ao primeiro plano consulta de novo, sem trocar a tela pela de abertura
      let answer = async () => ({ ok: true, active: true });
      const { mount, context, calls, appState } = entitlementContext({ subscription: true, service: { readEntitlement: () => answer() } });
      const view = mount(context.EntitlementProvider);
      await settle();
      const before = reads(calls);
      appState[0]('inactive');
      appState[0]('background');
      assert.strictEqual(reads(calls), before, 'sair do app não consulta');
      answer = async () => ({ ok: true, active: false });
      appState[0]('active');
      assert.strictEqual(view.status(), 'active', 'a consulta ao voltar não mostra a tela de abertura');
      await settle();
      assert.strictEqual(reads(calls), before + 1);
      assert.strictEqual(view.status(), 'inactive', 'venceu enquanto estava fora: paywall');
      appState[0]('active');
      await settle();
      assert.strictEqual(reads(calls), before + 1, 'active repetido não consulta');
    }
    reset();
    {
      // voltou sem internet: quem estava com a permissão confirmada continua; quem estava no paywall continua nele
      for (const [first, kept] of [[true, 'active'], [false, 'inactive']]) {
        let answer = async () => ({ ok: true, active: first });
        const { mount, context, appState } = entitlementContext({ subscription: true, service: { readEntitlement: () => answer() } });
        const view = mount(context.EntitlementProvider);
        await settle();
        answer = async () => ({ ok: false, reason: 'unavailable' });
        comeBack(appState);
        await settle();
        assert.strictEqual(view.status(), kept);
      }
    }
    reset();
    {
      // voltar ao primeiro plano no meio da primeira consulta não deixa ninguém preso em `checking`
      const { mount, context, appState } = entitlementContext({ subscription: true, service: { readEntitlement: never } });
      const view = mount(context.EntitlementProvider);
      await settle();
      comeBack(appState);
      await settle();
      assert.strictEqual(view.status(), 'checking');
      assert.strictEqual(clock.timers.length, 2, 'cada consulta tem o próprio limite');
      for (const timer of clock.timers) timer.fn();
      await settle();
      assert.strictEqual(view.status(), 'unavailable');
    }
  } finally {
    global.setTimeout = realSetTimeout;
    global.clearTimeout = realClearTimeout;
  }

  // ── Tarefa 9: o deploy do site recusa a prévia do paywall ───────────────────────────────────────
  {
    const os = require('os');
    const { refusePaywallPreview } = require('./deploy-celeste-guards');
    const VAR = 'EXPO_PUBLIC_CELESTE_PAYWALL_PREVIEW';
    assert.strictEqual(typeof refusePaywallPreview, 'function', 'deploy-celeste-guards exporta refusePaywallPreview');
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'celeste-previa-'));
    try {
      assert.strictEqual(refusePaywallPreview({}, folder), true);
      assert.strictEqual(refusePaywallPreview({ [VAR]: '0' }, folder), true);
      assert.strictEqual(refusePaywallPreview({ [VAR]: '' }, folder), true);
      for (const value of ['1', ' 1 ', 'true', 'sim']) {
        assert.throws(() => refusePaywallPreview({ [VAR]: value }, folder), /PAYWALL_PREVIEW/, `ambiente "${value}"`);
      }
      const cases = [
        ['.env', `${VAR}=1`, true], ['.env.local', `OUTRA=2\r\n${VAR}=1\r\n`, true], ['.env.production', `export ${VAR} = "1"`, true],
        ['.env.development.local', `  ${VAR}='1' # ligar`, true], ['.env.qualquer', `${VAR}=true`, true],
        ['.env', `${VAR}=0`, false], ['.env', `${VAR}=`, false], ['.env', `# ${VAR}=1`, false], ['.env', `OUTRA_${VAR}=1`, false],
        ['env.txt', `${VAR}=1`, false],
      ];
      for (const [name, content, refused] of cases) {
        const file = path.join(folder, name);
        fs.writeFileSync(file, content);
        if (refused) assert.throws(() => refusePaywallPreview({}, folder), (error) => error.message.includes(name), `${name}: ${content}`);
        else assert.strictEqual(refusePaywallPreview({}, folder), true, `${name}: ${content}`);
        fs.rmSync(file);
      }
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
    assert.strictEqual(refusePaywallPreview({}, root), true, 'nenhum .env* do projeto liga a prévia');
    const deploy = read('scripts/deploy-celeste.js');
    const mainAt = deploy.indexOf('async function main() {');
    const guardAt = deploy.indexOf('refusePaywallPreview(process.env, ROOT);', mainAt);
    const exportAt = deploy.indexOf("'export', '--platform', 'web'", mainAt);
    const firstReturnAt = deploy.indexOf("process.argv.includes('--validate-configuration')", mainAt);
    assert.ok(mainAt > 0 && exportAt > mainAt && firstReturnAt > mainAt, 'deploy-celeste.js: main e export encontrados');
    assert.ok(guardAt > mainAt && guardAt < exportAt, 'o deploy recusa a prévia antes do export');
    assert.ok(guardAt < firstReturnAt, 'a recusa da prévia vale para todos os modos do deploy');
  }

  // ── Tarefa 10: o que a tela faz com a resposta da loja ──────────────────────────────────────────
  assert.strictEqual(storeOutcome({ ok: true, active: true }), 'unlock');
  // a Apple cobrou e a permissão ainda não está ativa: não libera e não é "falha"
  for (const paid of [{ ok: true, active: false }, { ok: true }, { ok: true, active: 'true' }, { ok: true, active: 1 }]) {
    assert.strictEqual(storeOutcome(paid), 'inactive', JSON.stringify(paid));
  }
  assert.strictEqual(storeOutcome({ ok: false, reason: 'cancelled' }), 'cancelled');
  assert.strictEqual(storeOutcome({ ok: false, reason: 'pending' }), 'pending');
  for (const failed of [{ ok: false, reason: 'failed' }, { ok: false, reason: 'unlock' }, { ok: false }, { active: true },
    { ok: 'true', active: true }, { ok: false, active: true }, null, undefined, 'unlock']) {
    assert.strictEqual(storeOutcome(failed), 'failed', JSON.stringify(failed));
  }

  // ── Tarefa 10: paywall honesto do iPhone (Diretriz 3.1.2), lido na fonte da tela ────────────────
  {
    const { parseSync, traverse } = require('@babel/core');
    const SCREEN = 'screens/onboarding/SubscriptionPaywall.js';
    assert.ok(exists(SCREEN), SCREEN + ' existe');
    const source = read(SCREEN);
    const ast = parseSync(source, { filename: path.join(root, SCREEN), presets: ['babel-preset-expo'], sourceType: 'module' });
    const text = (node) => source.slice(node.start, node.end);

    // cada testID da tela ("paywall-plan-" + id do plano vira "paywall-plan-*")
    const ids = new Map();
    traverse(ast, {
      JSXAttribute(found) {
        if (found.node.name.name !== 'testID') return;
        const value = found.node.value.type === 'JSXExpressionContainer' ? found.node.value.expression : found.node.value;
        const id = value.type === 'StringLiteral' ? value.value
          : value.type === 'TemplateLiteral' ? value.quasis.map((quasi) => quasi.value.cooked).join('*') : text(value);
        assert.ok(!ids.has(id), 'testID repetido na tela: ' + id);
        ids.set(id, found);
      },
    });
    for (const id of ['paywall-plan-*', 'paywall-cta', 'paywall-disclosure', 'paywall-restore', 'paywall-terms', 'paywall-privacy',
      'paywall-retry', 'paywall-info', 'paywall-manage', 'paywall-support']) {
      assert.ok(ids.has(id), 'a tela tem o testID ' + id);
    }

    // preço só da loja; nada de pressa, procura inventada ou promessa
    assert.ok(!/(R\$|US\$|€|£|\$)\s?\d/.test(source), 'nenhum preço escrito na tela');
    assert.ok(!/só hoje|últimas|restam|vagas|countdown|timer|garant|guarantee|only today|spots left/i.test(source),
      'sem cronômetro, sem "só hoje", sem contagem de vagas, sem promessa');
    assert.ok(source.includes('plan.priceString'), 'o preço do cartão é plan.priceString');
    assert.ok(/testID="paywall-disclosure"[^>]*>\s*\{paywallDisclosure\(selected, lang\)\}/.test(source),
      'a linha legal é paywallDisclosure do plano selecionado');
    for (const piece of ['APP_URL', '/termos', '/terms', '/privacidade', '/privacy']) assert.ok(source.includes(piece), 'links legais: ' + piece);

    // linha legal, Restaurar, Termos e Privacidade em todos os estados: direto no retorno único da tela,
    // fora de qualquer condição
    for (const id of ['paywall-disclosure', 'paywall-restore', 'paywall-terms', 'paywall-privacy']) {
      const element = ids.get(id);
      const owner = element.getFunctionParent();
      assert.strictEqual(owner.node.id && owner.node.id.name, 'SubscriptionPaywall', id + ' fica no retorno da tela');
      const branch = element.findParent((parent) => parent === owner || parent.isConditionalExpression() ||
        parent.isLogicalExpression() || parent.isIfStatement() || parent.isSwitchStatement());
      // assert.ok de propósito: strictEqual entre dois caminhos do Babel estoura a memória ao montar a diferença
      assert.ok(branch === owner, id + ' aparece em todos os estados (achei dentro de: ' + text(branch.node).slice(0, 60) + ')');
      let returns = 0;
      owner.traverse({ ReturnStatement(found) { if (found.getFunctionParent() === owner) returns += 1; } });
      assert.strictEqual(returns, 1, 'a tela tem um retorno só');
    }

    // selo de teste só com a resposta da loja
    const badge = ids.get('paywall-trial-*');
    assert.ok(badge, 'o selo do teste tem testID paywall-trial-<id>');
    const badgeGate = badge.findParent((parent) => parent.isConditionalExpression() || parent.isLogicalExpression());
    assert.ok(badgeGate && text(badgeGate.node.test || badgeGate.node.left) === 'plan.trialDays > 0', 'o selo só aparece com plan.trialDays > 0');
    assert.ok(source.includes('selected.trialDays > 0'), 'botão e folha de informação olham o teste do plano selecionado');
    assert.ok(!/\b7\s*(dias|days|-day)/i.test(source), 'a duração do teste vem do plano, não do código');

    // só "unlock" libera, e a permissão entra antes de concluir a entrada
    const calls = (name) => source.split(name + '(').length - 1;
    assert.strictEqual(calls('setActive'), 1, 'setActive é chamado num lugar só');
    assert.strictEqual(calls('completeOnboarding'), 1);
    let unlockTest = null;
    traverse(ast, {
      CallExpression(found) {
        if (found.node.callee.name !== 'setActive') return;
        const guard = found.findParent((parent) => parent.isIfStatement() || parent.isConditionalExpression() || parent.isLogicalExpression());
        unlockTest = guard && guard.isIfStatement() ? text(guard.node.test) : 'fora de um if';
      },
    });
    assert.strictEqual(unlockTest, "outcome === 'unlock'", 'setActive só com compra ou restauração ativa');
    assert.ok(source.indexOf('setActive();') < source.indexOf('completeOnboarding()'), 'a permissão entra antes de concluir a entrada');
    assert.ok(source.includes('storeOutcome(') && !/\.active\b/.test(source), 'a tela decide pelo storeOutcome');
    for (const line of ['Compra recebida. Toque em Restaurar compras para liberar.', 'Purchase received. Tap Restore purchases to unlock.',
      'Compra aguardando aprovação.', 'Purchase awaiting approval.', 'Nenhuma assinatura ativa nesta conta da Apple.',
      'No active subscription on this Apple account.', 'Não foi possível carregar os planos.', 'Plans could not be loaded.',
      'Seu conteúdo continua guardado neste iPhone.', 'Your content stays saved on this iPhone.']) {
      assert.ok(source.includes(line), 'texto da tela: ' + line);
    }
    // a narração global fica fora do portão: o paywall cala o que estiver tocando
    assert.ok(/const \{ stop \} = useNarration\(\);/.test(source) && /React\.useEffect\(\(\) => \{\n\s*stop\(\);\n\s*\}, \[stop\]\);/.test(source),
      'o paywall para a narração que estiver tocando');
    // tentar de novo consulta a permissão e os planos
    assert.ok(/refresh\(\);\n\s*load\(\);/.test(source), 'Tentar de novo chama refresh() e loadPlans()');

    // a tela não tem "voltar": loja, permissão e gravação da entrada ficam dentro de um try cujo finally
    // solta a trava e o botão, aconteça o que acontecer (até depois da cobrança)
    const guarded = [];
    traverse(ast, {
      CallExpression(found) {
        if (!['call', 'setActive', 'completeOnboarding'].includes(found.node.callee.name)) return;
        const attempt = found.findParent((parent) => parent.isTryStatement());
        const inBlock = attempt && found.findParent((parent) => parent.node === attempt.node.block);
        guarded.push(found.node.callee.name + ':' + (inBlock && attempt.node.finalizer ? text(attempt.node.finalizer).replace(/\s+/g, ' ') : 'fora do try'));
      },
    });
    const RELEASE = '{ busy.current = false; if (alive.current) setBuying(false); }';
    assert.deepStrictEqual(guarded, ['call:' + RELEASE, 'setActive:' + RELEASE, 'completeOnboarding:' + RELEASE],
      'compra e restauração soltam o botão no finally');

    // quem já tem a permissão e só falta entrar: botão "Entrar" em qualquer estado, sem planos e sem linha legal
    assert.ok(source.includes("const selected = entitled ? null : plans.find("), 'com a permissão não há plano selecionado nem linha legal');
    assert.ok(/\{entitled \? null : phase === 'error' \? \(/.test(source), 'com a permissão os cartões de plano saem da tela');
    assert.ok(/\{phase === 'error' && !entitled \? \(\n\s*<Pressable\n\s*testID="paywall-retry"/.test(source), 'com a permissão o botão Entrar aparece mesmo sem planos');
    assert.ok(/const cta = entitled\n\s*\? t\(S\.enter, \{ app: APP_NAME \}\)/.test(source), 'com a permissão o botão é Entrar, com ou sem planos');
    assert.ok(/entered \? null : 'confirmed'/.test(source), 'permissão ativa e entrada não gravada: aviso de compra confirmada');
    assert.ok(/action === 'restore' && outcome === 'inactive' && received\n\s*\? 'restore_received'/.test(source),
      'restaurar logo depois de compra recebida não diz "nenhuma assinatura"');

    // cobrou e a permissão não veio ativa: a tela confirma sozinha (2 s, 4 s, 8 s) antes de pedir Restaurar
    assert.ok(source.includes('const CONFIRM_WAITS_MS = [2000, 4000, 8000];'), 'esperas da confirmação: 2 s, 4 s e 8 s');
    const confirmAt = source.indexOf("if (action === 'buy' && outcome === 'inactive') {");
    const unlockAt = source.indexOf("if (outcome === 'unlock') {");
    assert.ok(confirmAt > source.indexOf('outcome = storeOutcome(await call());') && confirmAt < unlockAt,
      'a confirmação roda depois da compra e antes de liberar, dentro do mesmo try');
    const confirm = source.slice(confirmAt, unlockAt).replace(/\s+/g, ' ');
    assert.ok(confirm.includes("setNotice('confirming'); for (const ms of CONFIRM_WAITS_MS) { " +
      'await new Promise((resolve) => setTimeout(resolve, ms)); ' +
      "if (storeOutcome(await readEntitlement({ fresh: true })) === 'unlock') { outcome = 'unlock'; break; } } " +
      "if (outcome === 'inactive') setReceived(true); }"),
      'confirmação: avisa, espera e consulta a permissão de novo; só "unlock" libera; sem ela, marca a compra recebida');
    assert.strictEqual(calls('readEntitlement'), 1, 'a permissão só é relida na confirmação da compra');
    assert.strictEqual(calls('setReceived'), 1, 'compra recebida só é marcada na confirmação');
    assert.ok(source.includes('const [received, setReceived] = React.useState(false);'));
    // enquanto confirma, a trava do try (busy + buying) segura botão, planos e Restaurar; depois, o botão
    // principal restaura e nunca abre outra compra
    assert.ok(source.includes('const stuck = received && !entitled;'), 'compra recebida sem permissão: tela travada para compra');
    assert.ok(source.includes('onPress={stuck ? restore : buy}'), 'com a compra recebida o botão principal restaura, não compra');
    assert.ok(/const cta = entitled\n\s*\? t\(S\.enter, \{ app: APP_NAME \}\)\n\s*: stuck\n\s*\? t\(S\.restore\)\n/.test(source),
      'com a compra recebida o botão principal diz Restaurar compras');
    assert.strictEqual(source.split('onPress={buy}').length - 1, 0, 'nenhum botão compra sem olhar a compra recebida');
    // Gerenciar assinatura e suporte aparecem na própria tela, só nesse estado
    for (const id of ['paywall-manage', 'paywall-support']) {
      const gate = ids.get(id).findParent((parent) => parent.isConditionalExpression() || parent.isLogicalExpression());
      assert.ok(gate && text(gate.node.test || gate.node.left) === 'stuck', id + ' só aparece com a compra recebida sem permissão');
    }
    assert.ok(source.includes("const MANAGE_URL = 'https://apps.apple.com/account/subscriptions';") &&
      /testID="paywall-manage" accessibilityRole="link" onPress=\{\(\) => open\(MANAGE_URL\)\}/.test(source),
      'Gerenciar assinatura abre a página de assinaturas da Apple');
    assert.ok(source.includes("import { SUPPORT_EMAIL } from '../../constants/legal';") &&
      source.includes('{t(S.support, { email: SUPPORT_EMAIL })}') && source.includes('open(`mailto:${SUPPORT_EMAIL}`)'),
      'a linha de suporte usa o e-mail de constants/legal.js');
    assert.ok(!/[\w.]@[\w-]+\.[a-z]/i.test(source), 'nenhum e-mail escrito na tela');
    assert.strictEqual(load('constants/legal.js').SUPPORT_EMAIL, 'suporte@celestegroup.biz');
    for (const line of ['Confirmando sua compra…', 'Confirming your purchase…', "pt: 'Gerenciar assinatura', en: 'Manage subscription'",
      "pt: 'Ajuda: {email}', en: 'Help: {email}'"]) {
      assert.ok(source.includes(line), 'texto da tela: ' + line);
    }
    for (const line of ['Compra confirmada. Toque para entrar.', 'Purchase confirmed. Tap to enter.',
      'Compra recebida. Tente de novo em instantes.', 'Purchase received. Try again in a moment.']) {
      assert.ok(source.includes(line), 'texto da tela: ' + line);
    }
    // leitor de tela
    assert.ok(/if \(notice\) AccessibilityInfo\.announceForAccessibility\(tr\(NOTICE\[notice\], lang\)\);/.test(source), 'o aviso é anunciado no iPhone');
    assert.ok(source.includes('accessibilityLabel={cta || t(S.loading)}'), 'o botão nunca fica com rótulo vazio');
    assert.ok(/<Modal [^\n]*\n\s*<View accessibilityViewIsModal /.test(source), 'a folha de informação prende o leitor de tela');

    const screen = read('screens/onboarding/PaywallScreen.js');
    assert.ok(/<SubscriptionPaywall locked=\{route\?\.params\?\.locked === true\} \/>/.test(screen), 'PaywallScreen passa locked');
    assert.ok(/export default RELEASE_FEATURES\.subscription \? \w+ : \w+;/.test(screen), 'PaywallScreen escolhe a variante pela plataforma');

    const profile = read('screens/ProfileScreen.js');
    assert.ok(/\{RELEASE_FEATURES\.subscription \? \(\n\s*<LegalLink\n\s*testID="manage-subscription"/.test(profile),
      'Perfil: "Gerenciar assinatura" só com assinatura');
    assert.ok(profile.includes("'https://apps.apple.com/account/subscriptions'"));
    // o Perfil do iPhone não pode dizer que não há assinatura
    assert.ok(profile.includes('note={t(RELEASE_FEATURES.subscription ? S.localDataHintApple : S.localDataHint)}'),
      'Perfil: com assinatura, a linha "Salvo neste aparelho" não nega a assinatura');
    assert.ok(profile.includes("pt: 'Sem conta: a assinatura é pela sua conta da Apple.'") &&
      profile.includes("en: 'No account: your subscription is through your Apple account.'"), 'Perfil: texto da conta da Apple');
    assert.strictEqual(profile.split('assinatura ativa nesta versão').length - 1, 1, 'o texto antigo só existe na linha do site e do Android');

    assert.strictEqual(require('../package.json').scripts['verify:paywall-preview'], 'node scripts/e2e-paywall-previa.js');
  }

  // ── Tarefa 12: o build do iPhone não sai sem a chave pública do RevenueCat ──────────────────────
  {
    const os = require('os');
    const { spawnSync } = require('child_process');
    const LIB = 'scripts/celeste-release-lib.ps1';
    const PUBLISH = 'scripts/publicar-app-store.ps1';
    const PATTERN = '^appl_[A-Za-z0-9]{16,}$';
    const MESSAGE = 'RevenueCat: falta a chave publica do iOS (EXPO_PUBLIC_REVENUECAT_IOS_API_KEY, formato appl_...) ' +
      'no ambiente production do EAS. O build do iPhone nao sai sem ela.';
    for (const file of [LIB, PUBLISH]) {
      const bytes = fs.readFileSync(path.join(root, file));
      const at = bytes.findIndex((byte) => byte > 0x7f);
      assert.strictEqual(at, -1, `${file} só em ASCII (byte 0x${(bytes[at] || 0).toString(16)} na posição ${at})`);
    }

    const lib = read(LIB);
    const start = lib.indexOf('function Assert-CelesteRevenueCatIosKey {');
    assert.ok(start > 0, 'a lib tem Assert-CelesteRevenueCatIosKey');
    const body = lib.slice(start, lib.indexOf('\n}\n', start));
    // o mesmo formato que o app aceita (isRevenueCatIosKey), sensível a maiúsculas
    assert.ok(body.includes(`-cmatch '${PATTERN}'`), 'a lib exige o formato appl_ com -cmatch');
    assert.ok(read('utils/entitlement.js').includes(`/${PATTERN}/.test(value)`), 'o app e o build aceitam o mesmo formato');
    assert.ok(body.includes(`'${MESSAGE}'`), 'a recusa diz o que falta e onde');
    assert.ok(!/Write-|Out-|echo\b|\$value\s*\|/i.test(body), 'a função nunca imprime o valor');

    // a função de verdade, no PowerShell, com o EAS de mentira
    const TWENTY = 'AbCdEfGhIjKlMnOpQrSt';
    const cases = [
      ['project', `appl_${TWENTY}`, 'PASSOU|EXPO_PUBLIC_REVENUECAT_IOS_API_KEY@project'],
      ['account', `appl_${TWENTY}`, 'PASSOU|EXPO_PUBLIC_REVENUECAT_IOS_API_KEY@account'],
      ...[`test_${TWENTY}`, `goog_${TWENTY}`, `APPL_${TWENTY}`, 'appl_curta', `appl_${TWENTY}!`, `appl_ ${TWENTY}`]
        .map((key) => ['project', key, `${MESSAGE}|EXPO_PUBLIC_REVENUECAT_IOS_API_KEY@project`]),
      // a variável nem existe no EAS: recusa sem consultar
      [null, `appl_${TWENTY}`, `${MESSAGE}|`],
    ];
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'celeste-chave-'));
    try {
      const probe = path.join(folder, 'probe.ps1');
      fs.writeFileSync(probe, [
        'Set-StrictMode -Version Latest',
        "$ErrorActionPreference = 'Stop'",
        `. '${path.join(root, LIB)}'`,
        'function Get-PublicEnvironmentValue { param([string]$Name, [string]$Scope) $global:asked = "$Name@$Scope"; return $global:key }',
        ...cases.map(([scope, key]) => {
          const scopes = scope ? `@{ EXPO_PUBLIC_REVENUECAT_IOS_API_KEY = '${scope}' }` : '@{}';
          return `$global:asked = ''; $global:key = '${key}'; ` +
            `try { Assert-CelesteRevenueCatIosKey -Scopes ${scopes}; $r = 'PASSOU' } catch { $r = $_.Exception.Message }; ` +
            "Write-Output ($r + '|' + $global:asked)";
        }),
      ].join('\r\n'));
      const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', probe],
        { encoding: 'utf8', timeout: 60000 });
      assert.strictEqual(run.status, 0, `PowerShell da chave: ${run.error || run.stderr}`);
      assert.deepStrictEqual(run.stdout.trim().split(/\r?\n/), cases.map((item) => item[2]), 'a função aceita só appl_ e recusa o resto');
      assert.ok(!(run.stdout + run.stderr).includes(TWENTY), 'nenhum valor de chave aparece na saída');
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }

    // o script do iPhone confere a chave e roda este portão antes de qualquer build, envio ou "CHECK ONLY aprovado"
    const publish = read(PUBLISH);
    const envAt = publish.indexOf('$envScopes = Assert-CelesteEasProductionEnv');
    const keyAt = publish.indexOf('Assert-CelesteRevenueCatIosKey -Scopes $envScopes');
    const gateAt = publish.indexOf("Invoke-NpmGate -Npm $npm -Name 'verify:subscription'");
    assert.strictEqual(publish.split('Assert-CelesteRevenueCatIosKey').length - 1, 1, 'o script chama a função uma vez');
    assert.ok(envAt > 0 && keyAt > envAt, 'a chave é conferida logo depois das variáveis do EAS');
    assert.ok(gateAt > envAt, 'o script roda verify:subscription');
    for (const later of ['if ($CheckOnly) {', 'Invoke-EasVisible', "'build', '--platform', 'ios'", "'build:list'", "'submit', '--platform', 'ios'"]) {
      assert.ok(publish.indexOf(later) > Math.max(keyAt, gateAt), `chave e portão vêm antes de ${later}`);
    }
    // a Apple abre os Termos da assinatura na revisão: o envio exige /terms no ar, como a privacidade
    const live = publish.slice(publish.indexOf('function Test-CelesteLegalPagesLive'), publish.indexOf('$root = '));
    assert.ok(/'\/terms'/.test(live), 'o envio confere /terms no ar');
  }

  // ── 1.0.3 (30/11): preço novo sem resto do antigo ───────────────────────────────────────────────
  // O preço vem da loja; nenhum texto, tela, página, ficha ou exemplo deste portão guarda o valor antigo
  // (anual, mensal e os dois em reais). Os novos (US$ 49.99 / US$ 9.99) ficam só como exemplo, aqui.
  {
    const OLD_PRICE = /29[.,]99|6[.,]99|99[.,]90|19[.,]90/;
    const TEXT = /\.(js|jsx|ts|tsx|mjs|cjs|json|html|css|md|txt|csv)$/;
    const swept = [];
    const stale = [];
    const check = (relative) => {
      swept.push(relative);
      const match = OLD_PRICE.exec(read(relative));
      if (match) stale.push(`${relative}: ${match[0]}`);
    };
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const relative = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(relative);
        else if (TEXT.test(entry.name)) check(relative);
      }
    };
    for (const dir of ['screens', 'components', 'constants', 'public', 'store-listing', 'utils', 'services', 'api']) walk(dir);
    check('scripts/verificar-assinatura.js');
    for (const file of ['store-listing/pt-BR/apple/description.txt', 'store-listing/en-US/apple/description.txt',
      'store-listing/PREENCHER-APP-STORE-CONNECT.md', 'public/privacidade/index.html', 'constants/legal.js',
      'screens/onboarding/SubscriptionPaywall.js']) {
      assert.ok(swept.includes(file), `a varredura de preço passa por ${file}`);
    }
    assert.ok(swept.length > 150, `varredura de preço vazia demais (${swept.length} arquivos)`);
    assert.deepStrictEqual(stale, [], 'preço antigo esquecido (o preço vem da loja)');
  }

  finished = true;
  console.log('assinatura (logica, fronteira, portao na raiz, previa, paywall, trava do build e preco antigo): ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
