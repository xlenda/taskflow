const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STORE = path.join(ROOT, 'store-listing');
const FINAL = path.join(STORE, 'assets', 'final');
const failures = [];
const warnings = [];
const submissionMode = process.argv.includes('--submission');

function fail(message) {
  failures.push(message);
}

function read(relative) {
  const file = path.join(STORE, relative);
  if (!fs.existsSync(file)) {
    fail(`missing file: ${relative}`);
    return '';
  }
  return fs.readFileSync(file, 'utf8').trim();
}

function readRoot(relative) {
  const file = path.join(ROOT, relative);
  if (!fs.existsSync(file)) {
    fail(`missing project evidence: ${relative}`);
    return '';
  }
  return fs.readFileSync(file, 'utf8').trim();
}

function normalizedText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function assertMax(label, value, max) {
  if (!String(value).trim()) fail(`${label}: must not be empty`);
  if (value.length > max) fail(`${label}: ${value.length}/${max} characters`);
}

function assertBytes(label, value, max) {
  const bytes = Buffer.byteLength(value, 'utf8');
  if (bytes > max) fail(`${label}: ${bytes}/${max} bytes`);
}

function normalizedWords(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1);
}

function imageSize(file) {
  const buffer = fs.readFileSync(file);
  if (buffer.length >= 24 && buffer.toString('ascii', 1, 4) === 'PNG') {
    const colorType = buffer[25];
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
      type: 'png',
      hasAlpha: colorType === 4 || colorType === 6,
    };
  }
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xd8 || marker === 0xd9) {
        offset += 2;
        continue;
      }
      const length = buffer.readUInt16BE(offset + 2);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return {
          width: buffer.readUInt16BE(offset + 7),
          height: buffer.readUInt16BE(offset + 5),
          type: 'jpeg',
        };
      }
      if (!Number.isFinite(length) || length < 2) break;
      offset += 2 + length;
    }
  }
  return null;
}

function assertImage(relative, width, height, { maxBytes, alpha } = {}) {
  const file = path.join(FINAL, relative);
  if (!fs.existsSync(file)) {
    fail(`missing asset: ${relative}`);
    return;
  }
  const size = imageSize(file);
  if (!size) {
    fail(`unreadable image: ${relative}`);
    return;
  }
  if (size.width !== width || size.height !== height) {
    fail(`${relative}: ${size.width}x${size.height}, expected ${width}x${height}`);
  }
  const expectedType = path.extname(relative).toLowerCase() === '.jpg' ? 'jpeg' : 'png';
  if (size.type !== expectedType) fail(`${relative}: encoded as ${size.type}, expected ${expectedType}`);
  if (alpha === true && size.hasAlpha !== true) fail(`${relative}: PNG must include an alpha channel`);
  if (alpha === false && size.hasAlpha === true) fail(`${relative}: PNG must not include transparency`);
  if (maxBytes && fs.statSync(file).size > maxBytes) {
    fail(`${relative}: ${fs.statSync(file).size} bytes, max ${maxBytes}`);
  }
}

const forbidden = [
  /(?:^|\s)#1\b/i,
  /\b(best|melhor|top)\b/i,
  /\b(guaranteed results?|resultados? garantidos?|guarantees? manifestation|garante manifesta[cç][aã]o)\b/i,
  /\b(cures?|cura) (anxiety|depression|ansiedade|depress[aã]o)\b/i,
  /\b(stella|thinkup|co-star|nebula)\b/i,
];

for (const locale of ['pt-BR', 'en-US']) {
  const appleBase = `${locale}/apple`;
  const googleBase = `${locale}/google-play`;
  const apple = {
    name: read(`${appleBase}/name.txt`),
    subtitle: read(`${appleBase}/subtitle.txt`),
    keywords: read(`${appleBase}/keywords.txt`),
    promotional: read(`${appleBase}/promotional_text.txt`),
    description: read(`${appleBase}/description.txt`),
  };
  const google = {
    title: read(`${googleBase}/title.txt`),
    short: read(`${googleBase}/short_description.txt`),
    description: read(`${googleBase}/full_description.txt`),
  };
  const release = {
    apple: read(`${appleBase}/whats_new.txt`),
    google: read(`${googleBase}/release_notes.txt`),
  };

  assertMax(`${locale} Apple name`, apple.name, 30);
  assertMax(`${locale} Apple subtitle`, apple.subtitle, 30);
  assertBytes(`${locale} Apple keywords`, apple.keywords, 100);
  assertMax(`${locale} Apple promotional text`, apple.promotional, 170);
  assertMax(`${locale} Apple description`, apple.description, 4000);
  assertMax(`${locale} Google title`, google.title, 30);
  assertMax(`${locale} Google short description`, google.short, 80);
  assertMax(`${locale} Google full description`, google.description, 4000);
  assertMax(`${locale} Apple what's new`, release.apple, 4000);
  assertMax(`${locale} Google release notes`, release.google, 500);

  if (apple.name !== google.title) warnings.push(`${locale}: Apple and Google titles differ intentionally`);
  const occupied = new Set(normalizedWords(`${apple.name} ${apple.subtitle}`));
  const repeated = normalizedWords(apple.keywords).filter((word) => occupied.has(word));
  if (repeated.length) fail(`${locale} Apple keywords repeat name/subtitle: ${[...new Set(repeated)].join(', ')}`);

  const publicCopy = [apple.name, apple.subtitle, apple.promotional, apple.description, google.short, google.description].join('\n');
  for (const pattern of forbidden) {
    if (pattern.test(publicCopy)) fail(`${locale}: forbidden or unsupported claim matched ${pattern}`);
  }

  process.stdout.write(
    `${locale}: title ${apple.name.length}/30, subtitle ${apple.subtitle.length}/30, ` +
      `keywords ${Buffer.byteLength(apple.keywords, 'utf8')}/100 bytes, short ${google.short.length}/80\n`
  );
}

const screenshotFile = path.join(STORE, 'screenshots.json');
let screenshotSpec = null;
try {
  screenshotSpec = JSON.parse(fs.readFileSync(screenshotFile, 'utf8'));
} catch (error) {
  fail(`screenshots.json is invalid: ${error.message}`);
}

function screenshotItemsForPlatform(platform) {
  if (!screenshotSpec || !Array.isArray(screenshotSpec.items)) return [];
  if (platform !== 'google-play') return screenshotSpec.items;
  const overrides = new Map(
    (screenshotSpec.googlePlayV1?.itemOverrides || []).map((item) => [item.order, item])
  );
  return screenshotSpec.items.map((item) => {
    const override = overrides.get(item.order);
    if (!override) return item;
    return {
      ...item,
      ...override,
      'pt-BR': { ...item['pt-BR'], ...override['pt-BR'] },
      'en-US': { ...item['en-US'], ...override['en-US'] },
    };
  });
}

if (screenshotSpec) {
  if (!Array.isArray(screenshotSpec.items) || screenshotSpec.items.length !== 8) {
    fail('screenshots.json must contain exactly 8 primary screenshots');
  } else {
    const ids = new Set();
    screenshotSpec.items.forEach((item, index) => {
      if (item.order !== index + 1) fail(`screenshot order mismatch at ${item.id || index}`);
      if (!item.id || ids.has(item.id)) fail(`duplicate or empty screenshot id: ${item.id}`);
      if (!item.source) fail(`screenshot ${item.order}: source must not be empty`);
      if (!/^#[0-9A-F]{6}$/i.test(item.accent || '')) fail(`screenshot ${item.order}: invalid accent color`);
      ids.add(item.id);
      for (const locale of ['pt-BR', 'en-US']) {
        const localized = item[locale] || {};
        assertMax(`${locale} screenshot ${item.order} headline`, localized.headline || '', 48);
        assertMax(`${locale} screenshot ${item.order} alt`, localized.alt || '', 140);
      }
    });
  }

  if (
    screenshotSpec.googlePlayV1?.status !== 'native_capture_required' ||
    screenshotSpec.googlePlayV1?.artifactStatus !== 'controlled_web_draft_not_for_submission'
  ) {
    fail('Google Play web renders must remain explicitly marked as non-submission drafts');
  }

  const googleBoundaryTerms =
    /(?<![\p{L}\p{N}_])(?:voice|voices|narration|narrator|listen|audio|alarm|voz|vozes|narra[cç][aã]o|narrador|ou[cç]a|ouvir|[aá]udio|alarme|despertador)(?![\p{L}\p{N}_])/iu;
  for (const item of screenshotItemsForPlatform('google-play')) {
    for (const locale of ['pt-BR', 'en-US']) {
      const localized = item[locale] || {};
      assertMax(`${locale} Google screenshot ${item.order} headline`, localized.headline || '', 48);
      assertMax(`${locale} Google screenshot ${item.order} alt`, localized.alt || '', 140);
      if (googleBoundaryTerms.test(`${localized.headline || ''} ${localized.alt || ''}`)) {
        fail(`${locale} Google screenshot ${item.order} advertises a feature outside the Android v1 boundary`);
      }
    }
  }
  for (const locale of ['pt-BR', 'en-US']) {
    const feature = screenshotSpec.googlePlayV1?.featureGraphic?.[locale] || {};
    assertMax(`${locale} Google feature headline`, feature.headline || '', 60);
    assertMax(`${locale} Google feature subline`, feature.subline || '', 120);
    if (googleBoundaryTerms.test(`${feature.headline || ''} ${feature.subline || ''}`)) {
      fail(`${locale} Google feature graphic advertises a feature outside the Android v1 boundary`);
    }
  }
}

if (screenshotSpec && Array.isArray(screenshotSpec.items)) {
  for (const platform of ['apple', 'google-play']) {
    const dimensions = platform === 'apple' ? [1290, 2796] : [1080, 1920];
    const items = screenshotItemsForPlatform(platform);
    for (const locale of ['pt-BR', 'en-US']) {
      const directory = path.join(FINAL, platform, locale);
      const expectedFiles = new Set(
        items.map((item) => `${String(item.order).padStart(2, '0')}-${item.id}.jpg`)
      );
      const actualFiles = fs.existsSync(directory)
        ? fs.readdirSync(directory).filter((file) => /^\d{2}-.*\.jpg$/i.test(file))
        : [];
      for (const extra of actualFiles.filter((file) => !expectedFiles.has(file))) {
        fail(`stale ${platform}/${locale} screenshot outside the current plan: ${extra}`);
      }
      for (const item of items) {
        assertImage(
          path.join(platform, locale, `${String(item.order).padStart(2, '0')}-${item.id}.jpg`),
          dimensions[0],
          dimensions[1]
        );
      }
    }
  }
}

for (const locale of ['pt-BR', 'en-US']) {
  assertImage(path.join('google-play', 'feature-graphic', `${locale}.jpg`), 1024, 500);
}
assertImage(path.join('icons', 'apple-icon-1024.png'), 1024, 1024, { alpha: false });
assertImage(path.join('icons', 'google-play-icon-512.png'), 512, 512, {
  maxBytes: 1024 * 1024,
  alpha: true,
});

try {
  const urls = JSON.parse(fs.readFileSync(path.join(STORE, 'urls.json'), 'utf8'));
  for (const key of ['privacy', 'support']) {
    if (!urls[key]) warnings.push(`${key} URL still needs a public owner-approved page`);
    else if (!/^https:\/\//i.test(urls[key])) fail(`${key} URL must use HTTPS`);
    if (submissionMode && !urls[key]) fail(`${key} URL is required for store submission`);
  }
} catch (error) {
  fail(`urls.json is invalid: ${error.message}`);
}

let consoleFields = null;
try {
  consoleFields = JSON.parse(fs.readFileSync(path.join(STORE, 'console-fields.json'), 'utf8'));
} catch (error) {
  fail(`console-fields.json is invalid: ${error.message}`);
}
// The App Store Connect record (2026-11-11) carries the name Apple accepted; the pt-BR listing name must be that
// exact string so nobody pastes a different title over the record.
if (consoleFields) {
  const ascName = consoleFields.apple?.appStoreConnectName;
  const ptName = read('pt-BR/apple/name.txt');
  if (!ascName) fail('console-fields.json: apple.appStoreConnectName missing');
  else if (ascName !== ptName) fail(`pt-BR Apple name "${ptName}" differs from the App Store Connect record "${ascName}"`);
}

const appConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
if (appConfig.expo.icon !== './assets/icon-celeste-v2.png') {
  fail('app.json is not using icon-celeste-v2.png');
}
if (appConfig.expo.android?.adaptiveIcon?.foregroundImage !== './assets/mascot/celi.png') {
  fail('Android adaptive icon is not using the transparent Celeste mascot foreground');
} else {
  const foreground = path.join(ROOT, appConfig.expo.android.adaptiveIcon.foregroundImage);
  const foregroundSize = fs.existsSync(foreground) ? imageSize(foreground) : null;
  if (!foregroundSize || foregroundSize.type !== 'png' || foregroundSize.hasAlpha !== true) {
    fail('Android adaptive foreground must be a readable PNG with an alpha channel');
  }
}

if (!/^~57\./.test(packageJson.dependencies?.expo || '')) {
  fail('package.json must use the supported Expo SDK 57 release line');
}
if (
  packageJson.dependencies?.react !== '19.2.3' ||
  packageJson.dependencies?.['react-native'] !== '0.86.3'
) {
  fail('React and React Native must match the Expo SDK 57 compatibility matrix');
}
if (!/^\d+(?:\.\d+){0,2}$/.test(appConfig.expo.ios?.buildNumber || '')) {
  fail('iOS buildNumber must use a valid numeric version');
}
if (!Number.isInteger(appConfig.expo.android?.versionCode) || appConfig.expo.android.versionCode < 1) {
  fail('Android versionCode must be a positive integer');
}
if (appConfig.expo.android?.allowBackup !== false) {
  fail('Android backups must be disabled for local private app data');
}
const blockedAndroidPermissions = [
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.USE_EXACT_ALARM',
  'android.permission.WRITE_EXTERNAL_STORAGE',
];
for (const permission of blockedAndroidPermissions) {
  if (!appConfig.expo.android?.blockedPermissions?.includes(permission)) {
    fail(`unused Android permission must be blocked: ${permission}`);
  }
}
// 1.0.3: the daily session keeps playing with the screen locked. expo-audio's media service needs exactly these two;
// they come only from the plugin (the explicit allowlist below stays RECORD_AUDIO alone).
const sessionPlaybackPermissions = [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
];
for (const permission of sessionPlaybackPermissions) {
  if (appConfig.expo.android?.blockedPermissions?.includes(permission)) {
    fail(`${permission} must not be blocked: the daily session's background playback (expo-audio AudioControlsService) needs it`);
  }
}
const allowedAndroidPermissions = appConfig.expo.android?.permissions;
if (
  !Array.isArray(allowedAndroidPermissions) ||
  allowedAndroidPermissions.length !== 1 ||
  allowedAndroidPermissions[0] !== 'android.permission.RECORD_AUDIO'
) {
  fail('Android explicit permission allowlist must contain only RECORD_AUDIO for Plano Celeste');
}
if (appConfig.expo.android?.blockedPermissions?.includes('android.permission.RECORD_AUDIO')) {
  fail('RECORD_AUDIO cannot be both explicitly allowed and blocked');
}
if (appConfig.expo.ios?.config?.usesNonExemptEncryption !== false) {
  fail('iOS export compliance must declare that the app does not use non-exempt encryption');
}
const audioPlugin = appConfig.expo.plugins?.find(
  (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-audio'
);
const microphoneDisclosure = audioPlugin?.[1]?.microphonePermission;
if (
  !audioPlugin ||
  typeof microphoneDisclosure !== 'string' ||
  microphoneDisclosure.length < 80 ||
  microphoneDisclosure.length > 320 ||
  audioPlugin[1]?.recordAudioAndroid !== false ||
  audioPlugin[1]?.enableBackgroundRecording === true ||
  audioPlugin[1]?.enableBackgroundPlayback !== true
) {
  fail('expo-audio must describe the tap-triggered two-repeat practice, never record in the background, and enable background playback (used only by the daily session)');
}
// Background playback is only the session's: the usual narration mode never plays in the background and the one
// mode that does is the session's (switched back to the usual one when the session's music bed is freed).
const narrationContext = readRoot('context/NarrationContext.js');
const narrationMode = /const NARRATION_AUDIO_MODE = Object\.freeze\(\{([\s\S]*?)\}\);/.exec(narrationContext);
if (!narrationMode || !/shouldPlayInBackground:\s*false/.test(narrationMode[1])) {
  fail('the usual narration audio mode (NARRATION_AUDIO_MODE) must not play in the background');
}
if (
  (narrationContext.match(/shouldPlayInBackground:\s*true/g) || []).length !== 1 ||
  !narrationContext.includes(
    'const SESSION_AUDIO_MODE = Object.freeze({ ...NARRATION_AUDIO_MODE, shouldPlayInBackground: true });'
  )
) {
  fail('only the daily session mode (SESSION_AUDIO_MODE) may turn background playback on');
}
if (microphoneDisclosure !== appConfig.expo.ios?.infoPlist?.NSMicrophoneUsageDescription) {
  fail('expo-audio and iOS microphone disclosures must describe the same restricted practice');
}
// As janelas de permissao seguem o idioma do celular (24/11/2026): base do Info.plist em ingles,
// portugues no InfoPlist.strings que a Expo gera de locales/pt.json. Sem o
// CFBundleAllowMixedLocalizations o iPhone em portugues abre o app inteiro em ingles.
if (appConfig.expo.ios?.infoPlist?.CFBundleAllowMixedLocalizations !== true) {
  fail('iOS Info.plist must set CFBundleAllowMixedLocalizations so the app follows the phone language');
}
let ptPermissions = {};
if (appConfig.expo.locales?.pt !== './locales/pt.json') {
  fail('app.json locales.pt must point to ./locales/pt.json (Portuguese iOS permission texts)');
} else {
  try {
    ptPermissions = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'pt.json'), 'utf8')).ios || {};
  } catch (error) {
    fail(`locales/pt.json is invalid: ${error.message}`);
  }
}
const basePermissionKeys = Object.keys(appConfig.expo.ios?.infoPlist || {}).filter((key) =>
  key.endsWith('UsageDescription')
);
for (const key of basePermissionKeys) {
  const pt = ptPermissions[key];
  if (typeof pt !== 'string' || pt.length < 40) fail(`locales/pt.json is missing the Portuguese ${key}`);
  else if (pt === appConfig.expo.ios.infoPlist[key]) fail(`${key} base must be English and differ from locales/pt.json`);
  // A Expo grava `chave = "texto";` sem escapar aspas: uma aspa quebraria o InfoPlist.strings.
  else if (/["\\\n]/.test(pt)) fail(`locales/pt.json ${key} cannot contain quotes, backslashes or line breaks`);
}
for (const key of Object.keys(ptPermissions)) {
  if (!basePermissionKeys.includes(key)) fail(`locales/pt.json ${key} has no English base in app.json`);
}
const permissionText = {
  en: (key) => normalizedText(appConfig.expo.ios?.infoPlist?.[key]),
  pt: (key) => normalizedText(ptPermissions[key]),
};
const requiredPermissionIdeas = {
  en: {
    NSMicrophoneUsageDescription: [
      'celeste',
      'microphone',
      'only when you tap',
      'two repetitions',
      'affirmation shown',
      'audio is not stored',
    ],
    NSSpeechRecognitionUsageDescription: [
      'on-device speech recognition',
      'two repetitions',
      'transcription is not stored',
    ],
    // Apple ITMS-90683 (build 3, 12/11/2026): expo-image, expo-file-system e expo-video citam a API
    // de Fotos, entao o Info.plist precisa das frases mesmo sem a Celeste pedir acesso. A de salvar
    // tambem evita o crash do "Salvar imagem/video" na folha de compartilhar.
    NSPhotoLibraryUsageDescription: ['celeste', 'does not read or send photos', 'photo library', 'sharing'],
    NSPhotoLibraryAddUsageDescription: ['celeste', 'only saves', 'photo library', 'sharing'],
  },
  pt: {
    NSMicrophoneUsageDescription: [
      'celeste',
      'microfone',
      'somente',
      'toca',
      'duas repeticoes',
      'afirmacao exibida',
      'audio nao e armazenado',
    ],
    NSSpeechRecognitionUsageDescription: [
      'reconhecimento de fala no aparelho',
      'duas repeticoes',
      'transcricao nao e armazenada',
    ],
    NSPhotoLibraryUsageDescription: ['celeste', 'nao le nem envia fotos', 'galeria', 'compartilhar'],
    NSPhotoLibraryAddUsageDescription: ['celeste', 'so salva', 'galeria', 'compartilhar'],
  },
};
const broadMicrophoneUses = {
  en: [
    'always on',
    'in the background',
    'record your conversations',
    'record audio for future use',
    'use the microphone at any time',
  ],
  pt: [
    'sempre ativo',
    'em segundo plano',
    'gravar suas conversas',
    'gravar audio para uso futuro',
    'usar o microfone a qualquer momento',
  ],
};
for (const lang of ['en', 'pt']) {
  for (const [key, ideas] of Object.entries(requiredPermissionIdeas[lang])) {
    const disclosure = permissionText[lang](key);
    for (const idea of ideas) {
      if (!disclosure.includes(idea)) fail(`iOS ${key} (${lang}) is incomplete: ${idea}`);
    }
  }
  for (const key of ['NSMicrophoneUsageDescription', 'NSSpeechRecognitionUsageDescription']) {
    for (const broadUse of broadMicrophoneUses[lang]) {
      if (permissionText[lang](key).includes(broadUse)) {
        fail(`iOS ${key} (${lang}) permits overly broad use: ${broadUse}`);
      }
    }
  }
}
if (!appConfig.expo.plugins?.includes('expo-notifications')) {
  fail('expo-notifications config plugin is required for daily reminders');
}
try {
  const alarmModule = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, 'modules', 'celeste-affirmation-alarm', 'expo-module.config.json'),
      'utf8'
    )
  );
  if (
    !Array.isArray(alarmModule.platforms) ||
    alarmModule.platforms.length !== 1 ||
    alarmModule.platforms[0] !== 'apple' ||
    alarmModule.android !== undefined
  ) {
    fail('Android store v1 must not autolink the affirmation alarm module');
  }
} catch (error) {
  fail(`affirmation alarm module config is invalid: ${error.message}`);
}

try {
  const speechModule = JSON.parse(
    readRoot('modules/celeste-practice-speech/expo-module.config.json')
  );
  const speechManifest = readRoot(
    'modules/celeste-practice-speech/android/src/main/AndroidManifest.xml'
  );
  const speechKotlin = readRoot(
    'modules/celeste-practice-speech/android/src/main/java/expo/modules/celestepracticespeech/CelestePracticeSpeechModule.kt'
  );
  const declaredPermissions = [...speechManifest.matchAll(/<uses-permission\s+android:name="([^"]+)"/g)]
    .map((match) => match[1]);
  if (
    !Array.isArray(speechModule.platforms) ||
    !speechModule.platforms.includes('android') ||
    !Array.isArray(speechModule.android?.modules) ||
    speechModule.android.modules.length !== 1
  ) {
    fail('CelestePracticeSpeech must be the explicit Android module that justifies RECORD_AUDIO');
  }
  if (
    declaredPermissions.length !== 1 ||
    declaredPermissions[0] !== 'android.permission.RECORD_AUDIO'
  ) {
    fail('CelestePracticeSpeech Android manifest must request only RECORD_AUDIO');
  }
  if (
    !speechKotlin.includes('SpeechRecognizer.createOnDeviceSpeechRecognizer(') ||
    !speechKotlin.includes('SpeechRecognizer.isOnDeviceRecognitionAvailable(') ||
    !speechKotlin.includes('Manifest.permission.RECORD_AUDIO') ||
    /SpeechRecognizer\.createSpeechRecognizer\s*\(|FileOutputStream|FileInputStream|MediaRecorder|AudioRecord|SharedPreferences|HttpURLConnection|okhttp/i.test(speechKotlin)
  ) {
    fail('CelestePracticeSpeech must use on-device recognition without recording, storage or network clients');
  }
} catch (error) {
  fail(`practice speech module evidence is invalid: ${error.message}`);
}

const practiceSpeechSource = readRoot('services/practiceSpeech.js');
const practiceRitualSource = readRoot('screens/PracticeRitualScreen.js');
const practiceUtilsSource = readRoot('utils/practicePlan.js');
const appContextSource = readRoot('context/AppContext.js');
const releaseFeatureSource = readRoot('constants/releaseFeatures.js');
const listeningBlock = practiceRitualSource.slice(
  practiceRitualSource.indexOf('const startListening'),
  practiceRitualSource.indexOf('const confirmAccessibleReading')
);
const completionBlock = appContextSource.slice(
  appContextSource.indexOf('const completePracticePlanSlot'),
  appContextSource.indexOf('const saveMorningRitualPreferences')
);
const receiptBlock = practiceUtilsSource.slice(
  practiceUtilsSource.indexOf('export function sanitizePracticeReceipt'),
  practiceUtilsSource.indexOf('export function sanitizePracticeReceipts')
);
if (
  !releaseFeatureSource.includes("onDevicePracticeSpeech: platformOS === 'android' || platformOS === 'ios'") ||
  !listeningBlock.includes('capability?.onDevice !== true') ||
  !listeningBlock.includes('getCapability({ locale })') ||
  !listeningBlock.includes('capability = await requestPermission({ locale })') ||
  !listeningBlock.includes('recognize({ locale })') ||
  !practiceRitualSource.includes('onPress={startListening}')
) {
  fail('microphone permission must be requested from a tap and accepted only for on-device practice speech');
}
if (
  /AsyncStorage|FileSystem|MediaRecorder|AudioRecord|fetch\s*\(/.test(practiceSpeechSource) ||
  /transcript|candidate|audio(?:Data|Uri|Path|Base64)?\s*:/i.test(completionBlock) ||
  /source\.(?:transcript|normalizedTranscript|audio|candidates)/.test(receiptBlock) ||
  !completionBlock.includes('contentFingerprint: practiceContentFingerprint({') ||
  !receiptBlock.includes('contentFingerprint,')
) {
  fail('Plano Celeste must not persist or upload microphone audio or recognized transcription');
}
const normalizedRitualSource = normalizedText(practiceRitualSource);
for (const disclosureIdea of [
  'microfone so comeca quando voce tocar',
  'nao salva o audio nem a transcricao',
  'reconhecimento no aparelho',
]) {
  if (!normalizedRitualSource.includes(disclosureIdea)) {
    fail(`practice screen is missing restricted microphone disclosure: ${disclosureIdea}`);
  }
}
const splashPlugin = appConfig.expo.plugins?.find(
  (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen'
);
if (!splashPlugin || splashPlugin[1]?.backgroundColor !== '#E6EFF8') {
  fail('expo-splash-screen must preserve the Celeste launch background');
}

try {
  const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
  if (eas.cli?.appVersionSource !== 'remote') fail('EAS appVersionSource must be remote');
  if (eas.build?.preview?.distribution !== 'internal') {
    fail('EAS preview build must use internal distribution');
  }
  if (eas.build?.preview?.environment !== 'production') {
    fail('EAS preview build must load the same production environment as the store build');
  }
  if (eas.build?.production?.autoIncrement !== true) fail('EAS production build must auto-increment');
  if (eas.build?.production?.distribution !== 'store') {
    fail('EAS production build must use store distribution');
  }
  if (eas.build?.production?.environment !== 'production') {
    fail('EAS production build must load the production environment');
  }
  for (const profile of ['preview', 'production']) {
    if (eas.build?.[profile]?.env?.EXPO_PUBLIC_CELESTE_ANDROID_STORE_RELEASE !== '1') {
      fail(`EAS ${profile} must enable the Android store release boundary`);
    }
  }
  if (!eas.submit?.production || typeof eas.submit.production !== 'object') {
    fail('EAS production submit profile is missing');
  }
  if (eas.submit?.production?.android?.track !== 'internal') {
    fail('The first Android submission must target the internal testing track');
  }
} catch (error) {
  fail(`eas.json is invalid: ${error.message}`);
}

if (consoleFields) {
  if (consoleFields.app?.version !== appConfig.expo.version) {
    fail('console-fields app version differs from app.json');
  }
  if (consoleFields.apple?.bundleId !== appConfig.expo.ios?.bundleIdentifier) {
    fail('console-fields Apple bundle ID differs from app.json');
  }
  if (consoleFields.googlePlay?.packageName !== appConfig.expo.android?.package) {
    fail('console-fields Google package name differs from app.json');
  }

  const dataSafety = consoleFields.googlePlay?.dataSafety;
  const declaredDataTypes = Array.isArray(dataSafety?.dataTypes) ? dataSafety.dataTypes : [];
  if (dataSafety?.collectsRequiredDataTypes !== true || declaredDataTypes.length === 0) {
    fail('Data Safety must not claim that the app collects no data; optional AI reports leave the device');
  }
  if (declaredDataTypes.some((entry) => /audio|voice|microphone/i.test(String(entry?.type || '')))) {
    fail('Plano Celeste local speech must not be declared as collected Audio Data without contrary AAB evidence');
  }

  // 1.0.3: the daily session sends the check-in, the weekly journey and the last six affirmations to Anthropic/OpenAI
  // and, right after the check-in, its personal passages to ElevenLabs; the technical session is pseudonymous.
  const cloudText = consoleFields.googlePlay?.cloudText || {};
  const dailyText = String(cloudText.dailySessionSentData || '');
  const dailyVoice = String(consoleFields.googlePlay?.cloudNarration?.dailySessionSentData || '');
  if (
    !(cloudText.generates || []).some((item) => /^daily_session/.test(item)) ||
    !['check_in', 'weekly_journey', 'last_six_affirmations', 'pseudonymous_session'].every((idea) => dailyText.includes(idea)) ||
    !/anthropic.*openai/.test(String(cloudText.dailySessionProviders || '')) ||
    !/check_in.*daily_session.*pseudonymous_session/.test(dailyVoice)
  ) {
    fail('console-fields: the daily session (check-in, journey, last six affirmations; passages to ElevenLabs) is not declared');
  }
  if (/anonymous/i.test(JSON.stringify(consoleFields.googlePlay))) {
    fail('console-fields: the technical session is pseudonymous, never anonymous');
  }
}

const googlePlayPrefill = normalizedText(read('google-play-console-prefill.md'));
const privacyReview = normalizedText(read('privacy-review.md'));
const reviewNotes = normalizedText(read('review-notes.md'));
const consoleDeclarations = normalizedText(read('console-declarations.md'));
const publicPrivacyPt = normalizedText(readRoot('public/privacidade/index.html'));
const publicPrivacyEn = normalizedText(readRoot('public/privacy/index.html'));

for (const [label, document] of [
  ['Google Play prefill', googlePlayPrefill],
  ['review notes', reviewNotes],
  ['console declarations', consoleDeclarations],
]) {
  if (
    document.includes('criar no aparelho') ||
    document.includes('choose on-device creation') ||
    document.includes('usar a opcao local')
  ) {
    fail(`${label} still tells the reviewer to choose a cloud-consent option removed from onboarding`);
  }
}

if (
  !googlePlayPrefill.includes('visao ou cena-ancora e afirmacao') &&
  !googlePlayPrefill.includes('vision or anchor scene and an affirmation')
) {
  fail('Google Play review path must cover a vision or Anchor Scene plus the repeated affirmation');
}
if (!reviewNotes.includes('afirmacao, visao, cena-ancora, frase de sonho ou frase propria')) {
  fail('Review notes must describe every personal-content alarm choice');
}
if (
  !privacyReview.includes('visao ou cena-ancora') ||
  !privacyReview.includes('imagem pessoal quando existente') ||
  !privacyReview.includes('afirmacao escolhida') ||
  !privacyReview.includes('narrar a visao completa apos toque')
) {
  fail('Privacy review must describe the Anchor Scene option stored by Celeste Plan');
}

for (const [label, document, requiredIdeas] of [
  ['Google Play prefill', googlePlayPrefill, [
    'record_audio',
    'nao transmite audio ou transcricao para fora do aparelho',
    'reconhecimento local',
    'nao acrescenta `audio files`',
    'aab final',
  ]],
  ['privacy review', privacyReview, [
    'record_audio` nao significa coleta',
    'audio e transcricao permanecem efemeros e locais',
    'nao ha fallback de reconhecimento em rede, log, backup ou sdk',
    'sintetizador do sistema ou navegador',
    'nao presumir que toda voz de sistema funciona offline',
  ]],
  ['review notes', reviewNotes, [
    'microfone comeca somente apos outro toque',
    'reconhecimento no dispositivo',
    'audio e transcricao captados pelo microfone nao sao salvos',
    'narracao e iniciada por toque',
  ]],
  ['public privacy pt-BR', publicPrivacyPt, [
    'microfone so comeca apos outro toque',
    'aceita apenas reconhecimento no dispositivo',
    'nao sao guardados, enviados ao backend, incluidos em backup nem escritos em logs',
    'nao afirma que ela seja sempre processada offline',
  ]],
  ['public privacy en-US', publicPrivacyEn, [
    'microphone starts only after another tap',
    'accepts only on-device recognition',
    'not stored, sent to the backend, included in backups or written to logs',
    'does not claim it is always processed offline',
  ]],
]) {
  for (const idea of requiredIdeas) {
    if (!document.includes(idea)) fail(`${label} is missing restricted microphone evidence: ${idea}`);
  }
}

// Assinatura do iPhone (24/11, Diretriz 3.1.2 da App Store): a descricao diz o que se assina, como renova e
// como cancelar, com os links de Termos de Uso e Privacidade; as novidades avisam quem usava de graca; nenhum
// preco fica escrito (o app mostra o da loja, na moeda da pessoa).
const subscriptionCopy = {
  'en-US': {
    description: ['7-minute session', 'new journey every week', 'celeste premium', '7-day free trial', 'yearly or monthly',
      'price in your currency before you confirm', 'renews automatically', '24 hours', 'settings > your name > subscriptions',
      'terms of use: https://celeste-jet-two.vercel.app/terms', 'privacy policy: https://celeste-jet-two.vercel.app/privacy'],
    whatsNew: ['asks for a subscription', 'stay saved on your iphone'],
  },
  'pt-BR': {
    description: ['sessao de 7 minutos', 'jornada nova toda semana', 'celeste premium', '7 dias gratis', 'anual ou mensal',
      'preco na sua moeda antes de voce confirmar', 'renova automaticamente', '24 horas', 'ajustes > seu nome > assinaturas',
      'termos de uso: https://celeste-jet-two.vercel.app/termos',
      'politica de privacidade: https://celeste-jet-two.vercel.app/privacidade'],
    whatsNew: ['passa a pedir a assinatura', 'continuam guardados no seu iphone'],
  },
};
// O titular cola a ficha a partir do PREENCHER: um bloco antigo la (o roteiro ainda tinha a descricao de 11/11)
// subiria sem os links de Termos e Privacidade que a Apple exige.
const fillGuide = read('PREENCHER-APP-STORE-CONNECT.md').replace(/\r\n/g, '\n');
for (const [locale, ideas] of Object.entries(subscriptionCopy)) {
  const description = normalizedText(read(`${locale}/apple/description.txt`));
  const whatsNew = normalizedText(read(`${locale}/apple/whats_new.txt`));
  for (const idea of ideas.description) {
    if (!description.includes(idea)) fail(`${locale} Apple description is missing the subscription disclosure: ${idea}`);
  }
  for (const idea of ideas.whatsNew) {
    if (!whatsNew.includes(idea)) fail(`${locale} Apple what's new must tell current users about the subscription: ${idea}`);
  }
  for (const file of ['promotional_text', 'whats_new', 'description', 'keywords']) {
    const text = read(`${locale}/apple/${file}.txt`).replace(/\r\n/g, '\n');
    if (/(?:R\$|US\$|€|£|\$)\s?\d/.test(text)) fail(`${locale}/apple/${file}.txt writes a price; the app shows the store price`);
    if (!fillGuide.includes('```\n' + text + '\n```')) {
      fail(`PREENCHER-APP-STORE-CONNECT.md: the block for ${locale}/apple/${file}.txt is missing or outdated`);
    }
  }
}
for (const [label, document, ideas] of [
  ['review notes', reviewNotes, ['keep my anchor scene', 'restore purchases', 'sandbox apple account', 'restaurar compras',
    'site e android seguem gratis']],
  ['privacy review', privacyReview, ['compras → historico de compras**, nao vinculado a identidade',
    'com as finalidades **funcionalidade do app** e **analise**', 'revenuecat']],
  ['PREENCHER', normalizedText(fillGuide), ['compras → **historico de compras**', 'funcionalidade do app **e** analise',
    'restore purchases']],
]) {
  for (const idea of ideas) {
    if (!document.includes(idea)) fail(`${label} is missing iPhone subscription evidence: ${idea}`);
  }
}

try {
  const readiness = JSON.parse(fs.readFileSync(path.join(STORE, 'submission-readiness.json'), 'utf8'));
  const checks = readiness && readiness.checks;
  if (!checks || typeof checks !== 'object' || Array.isArray(checks)) {
    fail('submission-readiness.json must contain a checks object');
  } else {
    for (const [key, check] of Object.entries(checks)) {
      if (!check || typeof check !== 'object' || !String(check.note || '').trim()) {
        fail(`submission readiness check is incomplete: ${key}`);
        continue;
      }
      if (check.ready !== true) {
        warnings.push(`submission evidence pending: ${key}`);
        if (submissionMode) fail(`submission evidence is required: ${key}`);
      } else if (!String(check.evidence || '').trim()) {
        fail(`submission readiness check has no evidence: ${key}`);
      }
    }
  }
} catch (error) {
  fail(`submission-readiness.json is invalid: ${error.message}`);
}

// What the store binaries really get from app.json + the installed config plugins (mods evaluated in memory, nothing
// written): iOS UIBackgroundModes exactly ['audio']; Android keeps the two media-service permissions and declares
// expo-audio's AudioControlsService as a mediaPlayback foreground service, with no background recording.
async function checkNativeBackgroundAudio() {
  const { getPrebuildConfigAsync } = require('@expo/prebuild-config');
  const { compileModsAsync } = require('@expo/config-plugins');
  const evaluated = async (platform) => {
    const { exp } = await getPrebuildConfigAsync(ROOT, { platforms: [platform] });
    return compileModsAsync(exp, { projectRoot: ROOT, introspect: true, platforms: [platform], assertMissingModProviders: false });
  };
  try {
    const ios = await evaluated('ios');
    const backgroundModes = ios._internal?.modResults?.ios?.infoPlist?.UIBackgroundModes;
    if (JSON.stringify(backgroundModes) !== JSON.stringify(['audio'])) {
      fail(`iOS UIBackgroundModes must be exactly ["audio"] (daily session), got ${JSON.stringify(backgroundModes)}`);
    }
    const android = await evaluated('android');
    const manifest = android._internal?.modResults?.android?.manifest?.manifest || {};
    const permissions = new Map(
      (manifest['uses-permission'] || []).map((entry) => [entry.$['android:name'], entry.$['tools:node'] || 'keep'])
    );
    for (const permission of sessionPlaybackPermissions) {
      if (permissions.get(permission) !== 'keep') fail(`Android manifest must keep ${permission} for the daily session`);
    }
    for (const permission of [...blockedAndroidPermissions, 'android.permission.FOREGROUND_SERVICE_MICROPHONE']) {
      if (permissions.has(permission) && permissions.get(permission) !== 'remove') {
        fail(`Android manifest must not grant ${permission}`);
      }
    }
    const services = ((manifest.application || [])[0]?.service || []).map((service) => service.$ || {});
    const playback = services.find((service) => service['android:name'] === 'expo.modules.audio.service.AudioControlsService');
    if (!playback || playback['android:foregroundServiceType'] !== 'mediaPlayback' || playback['android:exported'] !== 'false') {
      fail('Android manifest must declare expo-audio AudioControlsService (mediaPlayback, not exported) for the daily session');
    }
    if (services.some((service) => service['android:name'] === 'expo.modules.audio.service.AudioRecordingService')) {
      fail('Android manifest must not declare background recording (AudioRecordingService)');
    }
  } catch (error) {
    fail(`native background-audio config could not be evaluated: ${error.message}`);
  }
}

checkNativeBackgroundAudio().then(() => {
  warnings.forEach((message) => console.warn(`WARN: ${message}`));
  if (failures.length) {
    console.error(`\nStore listing verification failed (${failures.length}):`);
    failures.forEach((message) => console.error(`- ${message}`));
    process.exit(1);
  }
  console.log(
    submissionMode
      ? '\nStore listing package is ready for submission.'
      : warnings.length
      ? '\nStore listing draft passed; resolve the warnings before submission.'
      : '\nStore listing metadata and assets are valid.'
  );
});
