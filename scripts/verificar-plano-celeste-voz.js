const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { transformSync } = require('@babel/core');

const root = path.join(__dirname, '..');
const serviceFile = path.join(root, 'services', 'practiceSpeech.js');
const ritualScreenFile = path.join(root, 'screens', 'PracticeRitualScreen.js');
const appContextFile = path.join(root, 'context', 'AppContext.js');
const practicePlanFile = path.join(root, 'utils', 'practicePlan.js');
const moduleRoot = path.join(root, 'modules', 'celeste-practice-speech');
const moduleConfigFile = path.join(moduleRoot, 'expo-module.config.json');
const manifestFile = path.join(moduleRoot, 'android', 'src', 'main', 'AndroidManifest.xml');
const podspecFile = path.join(moduleRoot, 'ios', 'CelestePracticeSpeech.podspec');
const swiftFile = path.join(moduleRoot, 'ios', 'CelestePracticeSpeechModule.swift');
const kotlinFile = path.join(
  moduleRoot,
  'android',
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'celestepracticespeech',
  'CelestePracticeSpeechModule.kt'
);

function compileService() {
  const source = fs.readFileSync(serviceFile, 'utf8');
  return {
    source,
    compiled: transformSync(source, {
      filename: serviceFile,
      presets: ['babel-preset-expo'],
      sourceType: 'module',
    }).code,
  };
}

function loadService(compiled, { platform, nativeModule = null, webGlobals = {} }) {
  const loaded = new Module(serviceFile, module);
  loaded.filename = serviceFile;
  loaded.paths = Module._nodeModulePaths(path.dirname(serviceFile));
  const originalLoad = Module._load;
  const originalGlobals = new Map();

  Object.entries(webGlobals).forEach(([key, value]) => {
    originalGlobals.set(key, globalThis[key]);
    globalThis[key] = value;
  });

  Module._load = (request, parent, isMain) => {
    if (request === 'react-native') {
      return {
        NativeModules: nativeModule ? { CelestePracticeSpeech: nativeModule } : {},
        Platform: { OS: platform, Version: platform === 'android' ? 35 : undefined },
      };
    }
    if (request === 'expo-modules-core') {
      return { requireOptionalNativeModule: () => nativeModule };
    }
    return originalLoad(request, parent, isMain);
  };

  try {
    loaded._compile(compiled, serviceFile);
    return loaded.exports;
  } finally {
    Module._load = originalLoad;
    originalGlobals.forEach((value, key) => {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    });
  }
}

async function main() {
  const { source: serviceSource, compiled } = compileService();
  const ritualScreen = fs.readFileSync(ritualScreenFile, 'utf8');
  const appContext = fs.readFileSync(appContextFile, 'utf8');
  const practicePlan = fs.readFileSync(practicePlanFile, 'utf8');
  const moduleConfig = JSON.parse(fs.readFileSync(moduleConfigFile, 'utf8'));
  const manifest = fs.readFileSync(manifestFile, 'utf8');
  const kotlin = fs.readFileSync(kotlinFile, 'utf8');
  const podspec = fs.readFileSync(podspecFile, 'utf8');
  const swift = fs.readFileSync(swiftFile, 'utf8');

  assert.deepStrictEqual(moduleConfig.platforms, ['apple', 'android']);
  assert.deepStrictEqual(moduleConfig.apple, {
    modules: ['CelestePracticeSpeechModule'],
    podspecPath: './ios/CelestePracticeSpeech.podspec',
    swiftModuleName: 'CelestePracticeSpeech',
  });
  assert.deepStrictEqual(moduleConfig.android.modules, [
    'expo.modules.celestepracticespeech.CelestePracticeSpeechModule',
  ]);

  assert.match(manifest, /android\.permission\.RECORD_AUDIO/);
  assert.match(manifest, /<queries>[\s\S]*android\.speech\.RecognitionService[\s\S]*<\/queries>/);
  assert.doesNotMatch(
    manifest,
    /WRITE_EXTERNAL_STORAGE|READ_EXTERNAL_STORAGE|READ_MEDIA_AUDIO|MANAGE_EXTERNAL_STORAGE|android\.permission\.INTERNET/
  );

  assert.match(kotlin, /SpeechRecognizer\.createOnDeviceSpeechRecognizer\s*\(/);
  assert.match(kotlin, /SpeechRecognizer\.isOnDeviceRecognitionAvailable\s*\(/);
  assert.match(kotlin, /Build\.VERSION_CODES\.S/);
  assert.match(kotlin, /Handler\(Looper\.getMainLooper\(\)\)/);
  assert.match(kotlin, /FINAL_RESULT_GRACE_MS/);
  assert.match(kotlin, /recognizer\.destroy\(\)/);
  assert.match(kotlin, /RecognizerIntent\.EXTRA_PREFER_OFFLINE/);
  assert.doesNotMatch(kotlin, /SpeechRecognizer\.createSpeechRecognizer\s*\(/);
  assert.doesNotMatch(
    kotlin,
    /FileOutputStream|FileInputStream|MediaRecorder|AudioRecord|SharedPreferences|okhttp|HttpURLConnection|ACTION_WEB_SEARCH/
  );
  assert.match(kotlin, /"candidates" to candidates[\s\S]*"confidence" to confidence/);
  assert.match(
    kotlin,
    /AsyncFunction\("getCapability"\)\s*\{\s*_options:\s*PracticeSpeechOptions,\s*promise:\s*Promise/
  );
  assert.match(
    kotlin,
    /AsyncFunction\("requestPermission"\)\s*\{\s*_options:\s*PracticeSpeechOptions,\s*promise:\s*Promise/
  );
  assert.doesNotMatch(kotlin, /RESULTS_AUDIO|EXTRA_AUDIO_SOURCE|onPartialResults\([^)]*\)\s*\{[^}]+\}/);

  assert.match(podspec, /s\.dependency\s+'ExpoModulesCore'/);
  assert.match(podspec, /s\.frameworks\s*=\s*'AVFoundation',\s*'Speech'/);
  assert.match(podspec, /:ios\s*=>\s*'15\.1'/);
  assert.match(swift, /import AVFoundation/);
  assert.match(swift, /import Speech/);
  assert.match(swift, /Name\("CelestePracticeSpeech"\)/);
  assert.match(swift, /SFSpeechRecognizer\(locale:/);
  assert.match(swift, /recognizer\.supportsOnDeviceRecognition/);
  assert.match(swift, /request\.requiresOnDeviceRecognition\s*=\s*true/);
  assert.match(swift, /SFSpeechAudioBufferRecognitionRequest\(\)/);
  assert.match(swift, /AVAudioEngine\(\)/);
  assert.match(swift, /SFSpeechRecognizer\.requestAuthorization/);
  assert.match(swift, /requestRecordPermission/);
  assert.match(swift, /finalResultGrace/);
  assert.match(swift, /audioEngine\.stop\(\)/);
  assert.match(swift, /removeTap\(onBus:\s*0\)/);
  assert.match(swift, /request\.endAudio\(\)/);
  assert.match(swift, /session\.task\?\.cancel\(\)/);
  assert.match(swift, /previousAudioCategory:\s*audioSession\.category/);
  assert.match(swift, /previousAudioMode:\s*audioSession\.mode/);
  assert.match(swift, /previousAudioOptions:\s*audioSession\.categoryOptions/);
  assert.match(
    swift,
    /audioSession\.setCategory\(\s*session\.previousAudioCategory,[\s\S]*?mode:\s*session\.previousAudioMode,[\s\S]*?options:\s*session\.previousAudioOptions/
  );
  assert.match(swift, /"candidates": normalized\.candidates[\s\S]*"confidence": normalized\.confidence/);
  assert.match(
    swift,
    /AsyncFunction\("getCapability"\)\s*\{\s*\(options:\s*PracticeSpeechOptions\)[\s\S]*?capability\(locale:\s*options\.locale\)/
  );
  assert.match(
    swift,
    /AsyncFunction\("requestPermission"\)\s*\{\s*\(options:\s*PracticeSpeechOptions,\s*promise:\s*Promise\)[\s\S]*?requestPermission\(locale:\s*options\.locale,\s*promise:\s*promise\)/
  );
  assert.doesNotMatch(swift, /requiresOnDeviceRecognition\s*=\s*false/);
  assert.doesNotMatch(
    swift,
    /SFSpeechURLRecognitionRequest|FileManager|Data\(contentsOf:|URLSession|MediaRecorder|print\s*\(|os_log/
  );
  const recognizeSection = swift.slice(swift.indexOf('private func startRecognition'));
  // 1.0.3: the session check-in dictates for up to 60 s. The limit is an option (default: the 20 s of the Celeste
  // Plan), clamped to 5-60 in JS and again in each native module; recognition stays on the device.
  assert.match(swift, /@Field var maxSeconds: Double = 20\b/);
  assert.match(swift, /let maxSeconds = min\(60(?:\.0)?, max\(5(?:\.0)?, options\.maxSeconds\)\)/);
  assert.match(recognizeSection, /deadline: \.now\(\) \+ maxSeconds\b/);
  assert.match(swift, /AsyncFunction\("stop"\)/);
  assert.match(kotlin, /var maxSeconds: Double = 20\.0/);
  assert.match(kotlin, /options\.maxSeconds\.coerceIn\(5\.0, 60\.0\)/);
  assert.match(kotlin, /postDelayed\(session\.timeout, maxMillis\)/);
  assert.match(kotlin, /AsyncFunction\("stop"\)/);
  assert.doesNotMatch(recognizeSection, /SFSpeechRecognizer\.requestAuthorization|requestRecordPermission/);

  assert.match(serviceSource, /require\('expo-modules-core'\)/);
  assert.match(serviceSource, /\['android', 'ios'\]\.includes\(Platform\.OS\)/);
  assert.match(serviceSource, /Platform\.OS === 'web'/);
  assert.doesNotMatch(serviceSource, /ios_unsupported/);
  assert.doesNotMatch(serviceSource, /console\.|MediaRecorder|FileSystem|AsyncStorage|fetch\s*\(/);

  assert.match(ritualScreen, /getCapability\(\{\s*locale\s*\}\)/);
  assert.match(ritualScreen, /requestPermission\(\{\s*locale\s*\}\)/);
  assert.match(ritualScreen, /recognize\(\{\s*locale\s*\}\)/);
  assert.match(ritualScreen, /import\s*\{[\s\S]*?\bAppState\b[\s\S]*?\}\s*from 'react-native';/);
  assert.match(ritualScreen, /AppState\.addEventListener\(\s*['"]change['"]/);
  assert.match(ritualScreen, /useIsFocused\(\)/);
  assert.match(
    ritualScreen,
    /if \(isFocused \|\| !mountedRef\.current\) return;[\s\S]*?cancelPracticeSpeech\(\)\.catch[\s\S]*?stopOwnedCloudNarration\(\)/
  );
  assert.match(ritualScreen, /useApplicationAudioSession:\s*false/);
  assert.match(ritualScreen, /narration\.stop\(attemptPlaybackId\)/);
  assert.match(ritualScreen, /narrationStopRef\.current\?\.\(playbackId\)/);
  assert.match(
    ritualScreen,
    /const visionPlaybackId = `practice-vision:\$\{narrationSessionIdRef\.current\}:\$\{contentFingerprint\}`;/
  );
  assert.match(
    ritualScreen,
    /if \(!narration\.error \|\| !cloudPlaybackStartedRef\.current\) return;[\s\S]*?speakVisionLocally\(narrationEpochRef\.current\)/
  );
  assert.match(ritualScreen, /result\?\.ok && result\.ready[\s\S]*?speakVisionLocally\(epoch\)/);
  assert.match(ritualScreen, /const attemptPlaybackId = `\$\{visionPlaybackId\}:\$\{epoch\}`;/);
  assert.match(
    ritualScreen,
    /if \(!mountedRef\.current \|\| !isFocused \|\| narrationEpochRef\.current !== epoch\) \{[\s\S]*?narration\.stop\(attemptPlaybackId\)/
  );
  assert.match(
    ritualScreen,
    /if \(nextState === 'active' \|\| !mountedRef\.current\) return;[\s\S]*sessionRef\.current \+= 1;[\s\S]*cancelPracticeSpeech\(\)\.catch[\s\S]*setPhase\(\(current\) => current === 'complete' \? current : 'ready'\)/
  );
  assert.match(
    ritualScreen,
    /const match = bestSpeechMatch\(affirmationText,\s*result\?\.candidates,\s*speechLang\);/
  );
  assert.match(
    ritualScreen,
    /completePracticePlanSlot\(\{\s*slotId:\s*slot\.id,\s*method,\s*score\s*\}\)/
  );
  assert.doesNotMatch(
    ritualScreen,
    /\.\s*(?:rawTranscription|transcription)\b|(?:rawTranscription|transcription|candidates|audioUri|audioPath|audioData)\s*:/i
  );
  assert.doesNotMatch(ritualScreen, /AsyncStorage|SecureStore|FileSystem/);

  const completionSection = appContext.slice(
    appContext.indexOf('const completePracticePlanSlot'),
    appContext.indexOf('const saveMorningRitualPreferences')
  );
  assert.ok(completionSection.length > 0, 'completePracticePlanSlot must exist');
  assert.match(
    completionSection,
    /completePracticePlanSlot = useCallback\(\(\{\s*slotId,\s*method = 'speech',\s*score = 0\s*\} = \{\}\)/
  );
  assert.doesNotMatch(
    completionSection,
    /\b(?:candidates?|rawTranscription|transcription|audioUri|audioPath|audioData|audioFile)\b/i
  );

  const receiptSection = practicePlan.slice(
    practicePlan.indexOf('export function sanitizePracticeReceipt'),
    practicePlan.indexOf('export function sanitizePracticeReceipts')
  );
  assert.ok(receiptSection.length > 0, 'sanitizePracticeReceipt must exist');
  assert.doesNotMatch(
    receiptSection,
    /\b(?:candidates?|rawTranscription|transcription|audioUri|audioPath|audioData|audioFile)\b/i
  );

  const nativeCalls = [];
  const nativeModule = {
    getCapability: async (options) => {
      nativeCalls.push(['getCapability', options]);
      return {
        supported: true,
        onDevice: true,
        authorization: 'required',
        canRecognize: false,
        canRequestPermission: true,
        apiVersion: '1',
      };
    },
    requestPermission: async (options) => {
      nativeCalls.push(['requestPermission', options]);
      return {
        supported: true,
        onDevice: true,
        authorization: 'authorized',
        canRecognize: true,
        canRequestPermission: false,
        apiVersion: '1',
      };
    },
    recognize: async (options) => {
      nativeCalls.push(['recognize', options]);
      return {
        candidates: options?.locale === 'en-US'
          ? [' I move forward today. ', 'I move forward today.', 'I act now.']
          : [' Eu consigo hoje. ', 'Eu consigo hoje.', 'Eu consigo agora.'],
        confidence: options?.locale === 'en-US' ? [0.93, 0.82, 0.79] : [0.91, 0.8, -1],
        ignoredRawField: 'must not cross the adapter',
        transcript: 'must not cross the adapter',
        transcription: 'must not cross the adapter',
        rawTranscription: 'must not cross the adapter',
        audioData: 'must not cross the adapter',
      };
    },
    cancel: async () => nativeCalls.push(['cancel']),
  };
  const android = loadService(compiled, { platform: 'android', nativeModule });
  assert.strictEqual(typeof android.getCapability, 'function');
  assert.strictEqual(typeof android.requestPermission, 'function');
  assert.strictEqual(typeof android.recognize, 'function');
  assert.strictEqual(typeof android.cancel, 'function');
  const androidCapability = await android.getCapability();
  assert.strictEqual(androidCapability.supported, true);
  assert.strictEqual(androidCapability.onDevice, true);
  assert.strictEqual(androidCapability.authorization, 'required');
  const androidAuthorized = await android.requestPermission({ locale: 'pt-BR' });
  assert.strictEqual(androidAuthorized.authorization, 'authorized');
  const nativeResult = await android.recognize({ locale: 'pt-BR' });
  assert.deepStrictEqual(Object.keys(nativeResult).sort(), ['candidates', 'confidence']);
  assert.deepStrictEqual(nativeResult, {
    candidates: ['Eu consigo hoje.', 'Eu consigo agora.'],
    confidence: [0.91, null],
  });

  const androidEnglishCapability = await android.getCapability({ locale: 'en-US' });
  assert.strictEqual(androidEnglishCapability.authorization, 'required');
  const androidEnglishAuthorized = await android.requestPermission({ locale: 'en-US' });
  assert.strictEqual(androidEnglishAuthorized.authorization, 'authorized');
  const androidEnglishResult = await android.recognize({ locale: 'en-US' });
  assert.deepStrictEqual(Object.keys(androidEnglishResult).sort(), ['candidates', 'confidence']);
  assert.deepStrictEqual(androidEnglishResult, {
    candidates: ['I move forward today.', 'I act now.'],
    confidence: [0.93, 0.79],
  });
  await android.cancel();
  assert.deepStrictEqual(nativeCalls, [
    ['getCapability', { locale: 'pt-BR' }],
    ['getCapability', { locale: 'pt-BR' }],
    ['requestPermission', { locale: 'pt-BR' }],
    ['recognize', { locale: 'pt-BR', maxSeconds: 20 }],
    ['getCapability', { locale: 'en-US' }],
    ['getCapability', { locale: 'en-US' }],
    ['requestPermission', { locale: 'en-US' }],
    ['recognize', { locale: 'en-US', maxSeconds: 20 }],
    ['cancel'],
  ]);

  const iosCalls = [];
  const iosNativeModule = {
    getCapability: async (options) => {
      iosCalls.push(['getCapability', options]);
      return {
        supported: true,
        onDevice: true,
        authorization: 'required',
        canRecognize: false,
        canRequestPermission: true,
        apiVersion: '1',
      };
    },
    requestPermission: async (options) => {
      iosCalls.push(['requestPermission', options]);
      return {
        supported: true,
        onDevice: true,
        authorization: 'authorized',
        canRecognize: true,
        canRequestPermission: false,
        apiVersion: '1',
      };
    },
    recognize: async (options) => {
      iosCalls.push(['recognize', options]);
      return {
        candidates: options?.locale === 'en-US'
          ? [' My vision moves forward today. ', 'I act now.']
          : [' Minha visao avanca hoje. ', 'Eu ajo agora.'],
        confidence: options?.locale === 'en-US' ? [0.96, 0.84] : [0.94, 0.81],
        transcript: 'must not cross the adapter',
        transcription: 'must not cross the adapter',
        rawTranscription: 'must not cross the adapter',
        audioData: 'must not cross the adapter',
      };
    },
    cancel: async () => iosCalls.push(['cancel']),
  };
  const ios = loadService(compiled, { platform: 'ios', nativeModule: iosNativeModule });
  const iosCapability = await ios.getCapability();
  assert.strictEqual(iosCapability.platform, 'ios');
  assert.strictEqual(iosCapability.supported, true);
  assert.strictEqual(iosCapability.onDevice, true);
  assert.strictEqual(iosCapability.authorization, 'required');
  const iosAuthorized = await ios.requestPermission({ locale: 'pt-BR' });
  assert.strictEqual(iosAuthorized.authorization, 'authorized');
  const iosResult = await ios.recognize({ locale: 'pt-BR' });
  assert.deepStrictEqual(Object.keys(iosResult).sort(), ['candidates', 'confidence']);
  assert.deepStrictEqual(iosResult, {
    candidates: ['Minha visao avanca hoje.', 'Eu ajo agora.'],
    confidence: [0.94, 0.81],
  });

  const iosEnglishCapability = await ios.getCapability({ locale: 'en-US' });
  assert.strictEqual(iosEnglishCapability.authorization, 'required');
  const iosEnglishAuthorized = await ios.requestPermission({ locale: 'en-US' });
  assert.strictEqual(iosEnglishAuthorized.authorization, 'authorized');
  const iosEnglishResult = await ios.recognize({ locale: 'en-US' });
  assert.deepStrictEqual(Object.keys(iosEnglishResult).sort(), ['candidates', 'confidence']);
  assert.deepStrictEqual(iosEnglishResult, {
    candidates: ['My vision moves forward today.', 'I act now.'],
    confidence: [0.96, 0.84],
  });
  await ios.cancel();
  assert.deepStrictEqual(iosCalls, [
    ['getCapability', { locale: 'pt-BR' }],
    ['getCapability', { locale: 'pt-BR' }],
    ['requestPermission', { locale: 'pt-BR' }],
    ['recognize', { locale: 'pt-BR', maxSeconds: 20 }],
    ['getCapability', { locale: 'en-US' }],
    ['getCapability', { locale: 'en-US' }],
    ['requestPermission', { locale: 'en-US' }],
    ['recognize', { locale: 'en-US', maxSeconds: 20 }],
    ['cancel'],
  ]);

  // maxSeconds: default 20, clamped to 5-60, never passed through raw. stop() ends the listening and keeps the text.
  const limitCalls = [];
  const limited = loadService(compiled, {
    platform: 'ios',
    nativeModule: {
      recognize: async (options) => {
        limitCalls.push(options);
        return { candidates: ['ok'], confidence: [1] };
      },
      stop: async () => limitCalls.push('stop'),
    },
  });
  for (const maxSeconds of [60, 999, 1, 0, -3, 'abc', NaN, Infinity, null, undefined, 42.4]) {
    await limited.recognize({ locale: 'pt-BR', maxSeconds });
  }
  assert.deepStrictEqual(
    limitCalls.map((options) => options.maxSeconds),
    [60, 60, 5, 5, 5, 20, 20, 20, 20, 20, 42.4]
  );
  assert.ok(limitCalls.every((options) => Object.keys(options).sort().join() === 'locale,maxSeconds'));
  assert.strictEqual(typeof limited.stop, 'function');
  await limited.stop();
  assert.strictEqual(limitCalls.at(-1), 'stop');

  class FakeSpeechRecognition {
    constructor() {
      this.abort = () => {};
    }

    start() {
      Promise.resolve().then(() => {
        const alternatives = [
          { transcript: ' Minha visão já está em movimento. ', confidence: 0.88 },
          { transcript: 'Eu avanço hoje.', confidence: 0.72 },
        ];
        this.onresult?.({ resultIndex: 0, results: [alternatives] });
      });
    }
  }
  const web = loadService(compiled, {
    platform: 'web',
    webGlobals: {
      SpeechRecognition: FakeSpeechRecognition,
      navigator: { permissions: { query: async () => ({ state: 'granted' }) } },
    },
  });
  globalThis.SpeechRecognition = FakeSpeechRecognition;
  globalThis.navigator = { permissions: { query: async () => ({ state: 'granted' }) } };
  try {
    const webCapabilityResult = await web.getCapability();
    assert.strictEqual(webCapabilityResult.supported, true);
    assert.strictEqual(webCapabilityResult.onDevice, false);
    const delays = [];
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (fn, delay, ...rest) => {
      delays.push(delay);
      return realSetTimeout(fn, delay, ...rest);
    };
    try {
      await web.recognize({ locale: 'pt-BR', maxSeconds: 999 });
    } finally {
      globalThis.setTimeout = realSetTimeout;
    }
    assert.ok(delays.includes(60_000), 'the website must listen for the clamped maxSeconds');
    const webResult = await web.recognize({ locale: 'pt-BR' });
    assert.deepStrictEqual(Object.keys(webResult).sort(), ['candidates', 'confidence']);
    assert.deepStrictEqual(webResult.candidates, [
      'Minha visão já está em movimento.',
      'Eu avanço hoje.',
    ]);

    // At the time limit (60 s in the check-in) the website ends the listening like stop() and keeps what was heard:
    // a short grace (<= 3 s, like the native FINAL_RESULT_GRACE) for onresult, then recognition_timeout.
    class HeardAtLimit {
      constructor() {
        this.abort = () => {};
      }
      start() {}
      stop() {
        Promise.resolve().then(() =>
          this.onresult?.({ resultIndex: 0, results: [[{ transcript: 'Hoje foi um dia leve', confidence: 0.9 }]] })
        );
      }
    }
    class SilentAtLimit {
      constructor() {
        this.abort = () => {};
      }
      start() {}
      stop() {}
    }
    const timers = [];
    const realTimer = globalThis.setTimeout;
    globalThis.setTimeout = (fn, delay, ...rest) => {
      timers.push(delay);
      return realTimer(fn, 0, ...rest); // the limit and the grace arrive at once
    };
    try {
      globalThis.SpeechRecognition = HeardAtLimit;
      const atLimit = await web.recognize({ locale: 'pt-BR', maxSeconds: 60 });
      assert.deepStrictEqual(atLimit.candidates, ['Hoje foi um dia leve'], 'no limite de tempo o site guarda o que ouviu');
      globalThis.SpeechRecognition = SilentAtLimit;
      timers.length = 0;
      await assert.rejects(web.recognize({ locale: 'pt-BR', maxSeconds: 60 }), (error) => error.code === 'recognition_timeout');
      const grace = timers.filter((delay) => delay !== 60_000);
      assert.ok(timers.includes(60_000) && grace.length === 1 && grace[0] > 0 && grace[0] <= 3000, `espera curta pelo texto final (${timers})`);
    } finally {
      globalThis.setTimeout = realTimer;
      globalThis.SpeechRecognition = FakeSpeechRecognition;
    }
  } finally {
    delete globalThis.SpeechRecognition;
    delete globalThis.navigator;
  }

  console.log('Plano Celeste voz: JS compilado; Android/iOS on-device e privacidade verificados.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
