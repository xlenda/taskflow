const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { transformSync } = require('@babel/core');

const ROOT = path.resolve(__dirname, '..');
const CONTROL_PATH = 'components/NarrationPlaybackControls.js';
const CONTEXT_PATH = 'context/NarrationContext.js';
const APP_PATH = 'App.js';
const REVEAL_PATH = 'screens/onboarding/RevealScreen.js';
const AFFIRMATIONS_PATH = 'screens/AffirmationsScreen.js';
const VISIONS_PATH = 'screens/VisionsScreen.js';
const VISION_PLAYER_PATH = 'screens/VisionPlayerScreen.js';
const PERSONAL_NARRATION_PATH = 'utils/usePersonalNarration.js';

function read(relativePath) {
  const filename = path.join(ROOT, relativePath);
  assert.ok(fs.existsSync(filename), `${relativePath} nao existe`);
  return fs.readFileSync(filename, 'utf8');
}

function compile(relativePath, source) {
  assert.doesNotThrow(
    () =>
      transformSync(source, {
        filename: path.join(ROOT, relativePath),
        presets: ['babel-preset-expo'],
        sourceType: 'module',
      }),
    `${relativePath} precisa compilar com o preset Expo`
  );
}

function occurrences(source, pattern) {
  return (source.match(pattern) || []).length;
}

// the session's music bed (constants/sessionMusic.js requires MP3s; utils/sessionTimeline.js owns BED_VOLUME)
const SESSION_DEPENDENCY_MOCKS = {
  '../constants/sessionMusic': { SESSION_TRACKS: { aurora: 101, mare: 102 }, SESSION_TRACK_SECONDS: 540 },
  '../utils/sessionTimeline': { BED_VOLUME: 0.28 },
  'expo-asset': { Asset: { fromModule: (id) => ({ uri: `/assets/trilha-${id}.mp3` }) } },
};

function loadContextInternals(source) {
  const filename = path.join(ROOT, CONTEXT_PATH);
  const injected = `${source}\nexport const __AUDIO_PLAYBACK_TEST_INTERNALS__ = { supportedPlaybackRate, aggregatePlaybackMetrics, configureNarrationAudioMode, attemptWebPlayback, NARRATION_AUDIO_MODE };`;
  const compiled = transformSync(injected, {
    filename,
    presets: ['babel-preset-expo'],
    sourceType: 'module',
  }).code;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const mocks = {
    'react-native': { Platform: { OS: 'web' } },
    'expo-file-system': { File: class TestFile {}, Paths: { cache: {} } },
    'expo-audio': {
      setAudioModeAsync: async () => {},
      useAudioPlayer: () => ({}),
      useAudioPlayerStatus: () => ({}),
    },
    // the announced device-voice fallback (scripts/verificar-vozes-android.js exercises it)
    'expo-speech': { speak: () => {}, stop: async () => {} },
    '../utils/captionProgress': { CHARS_PER_SECOND: 14 },
    '../services/generateNarrationAudio': {
      clearNarrationAudioMemoryCache: () => {},
      normalizeNarrationText: (value) => String(value || '').trim(),
      requestNarrationAudio: async () => new Uint8Array(),
      splitNarrationText: (value) => [String(value || '')],
    },
    ...SESSION_DEPENDENCY_MOCKS,
  };
  const originalLoad = Module._load;
  Module._load = function mockedLoad(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    loaded._compile(compiled, filename);
  } finally {
    Module._load = originalLoad;
  }
  return loaded.exports.__AUDIO_PLAYBACK_TEST_INTERNALS__;
}

async function assertAggregateMetrics(contextSource) {
  const internals = loadContextInternals(contextSource);
  assert.ok(internals, 'funcoes internas de progresso nao puderam ser carregadas');
  assert.strictEqual(internals.supportedPlaybackRate(0.75), 0.75);
  assert.strictEqual(internals.supportedPlaybackRate(1.5), 1.5);
  assert.strictEqual(internals.supportedPlaybackRate(3), 1, 'velocidade fora da lista deve voltar a 1x');

  const halfwayThroughSecondQuarter = internals.aggregatePlaybackMetrics(
    {
      completedWeight: 25,
      currentWeight: 25,
      totalWeight: 100,
    },
    5,
    10
  );
  assert.deepStrictEqual(halfwayThroughSecondQuarter, {
    progress: 0.375,
    elapsedTime: 15,
    totalDuration: 40,
  });

  const finished = internals.aggregatePlaybackMetrics(
    {
      completedWeight: 75,
      currentWeight: 25,
      totalWeight: 100,
    },
    10,
    10
  );
  assert.deepStrictEqual(finished, {
    progress: 1,
    elapsedTime: 40,
    totalDuration: 40,
  });

  assert.deepStrictEqual(internals.NARRATION_AUDIO_MODE, {
    playsInSilentMode: true,
    allowsRecording: false,
    interruptionMode: 'doNotMix',
    shouldPlayInBackground: false,
    shouldRouteThroughEarpiece: false,
  });

  let configurationCalls = 0;
  const configure = async (mode) => {
    configurationCalls += 1;
    assert.deepStrictEqual(mode, internals.NARRATION_AUDIO_MODE);
  };
  assert.strictEqual(await internals.configureNarrationAudioMode(configure, 'ios'), true);
  assert.strictEqual(await internals.configureNarrationAudioMode(configure, 'ios'), true);
  assert.strictEqual(configurationCalls, 1, 'sessao de audio nativa deve ser configurada uma vez');

  const retryInternals = loadContextInternals(contextSource);
  let retryCalls = 0;
  const failThenSucceed = async () => {
    retryCalls += 1;
    if (retryCalls === 1) throw new Error('native session unavailable');
  };
  assert.strictEqual(
    await retryInternals.configureNarrationAudioMode(failThenSucceed, 'ios'),
    false,
    'falha da sessao deve ser tratada sem rejeicao nao observada'
  );
  assert.strictEqual(await retryInternals.configureNarrationAudioMode(failThenSucceed, 'ios'), true);
  assert.strictEqual(retryCalls, 2, 'falha transitoria deve permitir nova tentativa');

  const allowed = await internals.attemptWebPlayback({
    paused: false,
    play: () => Promise.resolve(),
  });
  assert.deepStrictEqual(allowed, { ok: true, error: null, recoverable: false });

  const deniedError = Object.assign(new Error('gesture required'), { name: 'NotAllowedError' });
  const denied = await internals.attemptWebPlayback({
    paused: true,
    play: () => Promise.reject(deniedError),
  });
  assert.deepStrictEqual(denied, {
    ok: false,
    error: 'audio_autoplay_blocked',
    recoverable: true,
  });

  const stalled = await internals.attemptWebPlayback(
    { paused: true, play: () => new Promise(() => {}) },
    5
  );
  assert.deepStrictEqual(stalled, {
    ok: false,
    error: 'audio_playback_start_timeout',
    recoverable: true,
  });
}

// ---- Session music bed (1.0.3, Tarefa 6): background audio only during the session ----

// Every expo-audio name the bed relies on must exist in the installed package's declarations (never guessed).
const EXPO_AUDIO_NAMES = [
  'createAudioPlayer',
  'keepAudioSessionActive',
  'updateInterval',
  'setActiveForLockScreen',
  'clearLockScreenControls',
  'shouldPlayInBackground',
  'setPlaybackRate',
  'isLiveStream',
  'showSeekForward',
  'showSeekBackward',
  'playbackStatusUpdate',
];

function assertExpoAudioNames(contextSource) {
  const buildDir = path.join(ROOT, 'node_modules', 'expo-audio', 'build');
  const declarations = fs
    .readdirSync(buildDir)
    .filter((name) => name.endsWith('.d.ts'))
    .map((name) => fs.readFileSync(path.join(buildDir, name), 'utf8'))
    .join('\n');
  for (const name of EXPO_AUDIO_NAMES) {
    assert.match(contextSource, new RegExp(`\\b${name}\\b`), `NarrationContext deveria usar ${name}`);
    assert.match(declarations, new RegExp(`\\b${name}\\b`), `${name} nao existe nos .d.ts do expo-audio instalado`);
  }
}

// a function's source, from `const <name> = useCallback` to the next top-level hook of the provider
function hookSource(source, name) {
  const start = source.indexOf(`const ${name} = useCallback`);
  assert.ok(start >= 0, `NarrationContext nao define ${name}`);
  const next = source.slice(start + 1).search(/\n  const \w+ = use(?:Callback|Memo|State|Ref)\b|\n  useEffect\(/);
  return next < 0 ? source.slice(start) : source.slice(start, start + 1 + next);
}

function assertSessionBedSource(source) {
  const startBed = hookSource(source, 'startSessionBed');
  // up to the last play() (site and app branches): no await, no .then, not even an async function
  const play = startBed.lastIndexOf('.play()');
  assert.ok(play >= 0, 'startSessionBed precisa chamar play() da trilha');
  assert.doesNotMatch(
    startBed.slice(0, play),
    /\bawait\b|\.then\s*\(|\basync\b/,
    'startSessionBed: nada assincrono antes do play() da trilha (o Safari descarta o som fora do toque)'
  );
  assert.match(
    hookSource(source, 'releaseSessionBed'),
    /setNativeAudioMode\(NARRATION_AUDIO_MODE\)/,
    'soltar a trilha precisa devolver o modo de audio comum'
  );
  assert.match(hookSource(source, 'stopSessionBed'), /releaseSessionBed\(/, 'stopSessionBed precisa soltar a trilha');
}

function assertBackgroundConfig() {
  const app = JSON.parse(read('app.json'));
  const audioPlugin = (app.expo.plugins || []).find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-audio');
  assert.ok(audioPlugin, 'app.json precisa configurar o plugin expo-audio');
  assert.strictEqual(audioPlugin[1].enableBackgroundPlayback, true, 'a sessao precisa de enableBackgroundPlayback: true');
  const blocked = app.expo.android.blockedPermissions || [];
  for (const permission of ['android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK']) {
    assert.ok(!blocked.includes(permission), `${permission} nao pode ficar em blockedPermissions (servico de midia da sessao)`);
  }
}

// A minimal React (state, refs, memo, effects in order) just to mount the real NarrationProvider.
function fakeReact() {
  let current = null;
  const changed = (prev, next) =>
    !prev || !next || prev.length !== next.length || next.some((value, i) => !Object.is(value, prev[i]));
  const slot = (make) => {
    const i = current.cursor++;
    if (!current.slots[i]) current.slots[i] = make();
    return current.slots[i];
  };
  const React = {
    useState(initial) {
      const instance = current;
      const state = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
      state.set =
        state.set ||
        ((next) => {
          const value = typeof next === 'function' ? next(state.value) : next;
          if (Object.is(value, state.value)) return;
          state.value = value;
          instance.dirty = true;
        });
      return [state.value, state.set];
    },
    useRef: (initial) => slot(() => ({ current: initial })),
    useMemo(make, deps) {
      const memo = slot(() => ({}));
      if (!('value' in memo) || changed(memo.deps, deps)) Object.assign(memo, { value: make(), deps });
      return memo.value;
    },
    useCallback: (fn, deps) => React.useMemo(() => fn, deps),
    useEffect(effect, deps) {
      const instance = current;
      const hook = slot(() => ({ effect: true }));
      if (hook.ran && deps && !changed(hook.deps, deps)) return;
      Object.assign(hook, { ran: true, deps });
      instance.queue.push(() => {
        if (hook.cleanup) hook.cleanup();
        hook.cleanup = effect();
      });
    },
    createContext: () => ({ Provider: 'ContextProvider' }),
    useContext: () => null,
  };
  React.default = React;
  const element = (type, props) => ({ type, props: props || {} });
  function mount(Component) {
    const instance = { slots: [], cursor: 0, queue: [], dirty: false };
    instance.flush = () => {
      for (let pass = 0; pass < 40; pass++) {
        instance.dirty = false;
        instance.cursor = 0;
        current = instance;
        try {
          instance.tree = Component({ children: null });
        } finally {
          current = null;
        }
        instance.queue.splice(0).forEach((run) => run());
        if (!instance.dirty) return;
      }
      throw new Error('renderizacao em laco');
    };
    instance.unmount = () => instance.slots.forEach((hook) => hook && hook.effect && hook.cleanup && hook.cleanup());
    instance.flush();
    return instance;
  }
  return { React, jsxRuntime: { jsx: element, jsxs: element, Fragment: 'Fragment' }, mount };
}

// Mounts the provider on `os` with recording doubles: the voice player (must never play while caching), the bed
// players createAudioPlayer hands out, setAudioModeAsync calls, the network requests and the web <audio> elements.
function mountNarration(contextSource, os) {
  const app = fakeReact();
  const calls = { modes: [], requests: [], voice: [], beds: [], audios: [] };
  const voicePlayer = new Proxy(
    {},
    {
      get: (_target, key) => (typeof key === 'string' ? (...args) => calls.voice.push([key, ...args]) : undefined),
    }
  );
  const createAudioPlayer = (source, options) => {
    const listeners = [];
    const bed = {
      source,
      options,
      volume: 1,
      loop: false,
      log: [],
      emit: (status) => listeners.forEach((listener) => listener(status)),
      addListener(event, listener) {
        bed.log.push(['addListener', event]);
        listeners.push(listener);
        return { remove: () => bed.log.push(['unsubscribe']) };
      },
    };
    for (const method of ['play', 'pause', 'remove', 'setActiveForLockScreen', 'clearLockScreenControls']) {
      bed[method] = (...args) => bed.log.push([method, ...args]);
    }
    calls.beds.push(bed);
    return bed;
  };
  class FakeAudio {
    constructor() {
      this.paused = true;
      this.currentTime = 0;
      this.duration = 540;
      this.playCalls = 0;
      this.playResult = Promise.resolve();
      calls.audios.push(this);
    }
    play() {
      this.playCalls += 1;
      this.paused = false;
      return this.playResult;
    }
    pause() {
      this.paused = true;
    }
    load() {}
    removeAttribute(name) {
      if (name === 'src') this.src = '';
    }
  }
  const previous = { Audio: global.Audio, navigator: global.navigator, MediaMetadata: global.MediaMetadata };
  global.Audio = FakeAudio;
  Object.defineProperty(global, 'navigator', { value: { mediaSession: { metadata: null } }, configurable: true, writable: true });
  global.MediaMetadata = class MediaMetadata {
    constructor(init) {
      Object.assign(this, init);
    }
  };
  const filename = path.join(ROOT, CONTEXT_PATH);
  const compiled = transformSync(contextSource, { filename, presets: ['babel-preset-expo'], sourceType: 'module' }).code;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const mocks = {
    react: app.React,
    'react/jsx-runtime': app.jsxRuntime,
    'react-native': { Platform: { OS: os } },
    'expo-file-system': {
      File: class TestFile {
        constructor(_dir, name) {
          this.uri = `file:///cache/${name}`;
        }
        create() {}
        write() {}
      },
      Paths: { cache: 'cache' },
    },
    'expo-audio': {
      createAudioPlayer,
      setAudioModeAsync: async (mode) => {
        calls.modes.push(mode);
      },
      useAudioPlayer: () => voicePlayer,
      useAudioPlayerStatus: () => ({}),
    },
    'expo-speech': { speak: () => {}, stop: async () => {} },
    '../utils/captionProgress': { CHARS_PER_SECOND: 14, letterTimesFromWav: () => null, lettersSpoken: () => 0 },
    '../services/generateNarrationAudio': {
      audioKindOf: () => 'wav',
      clearNarrationAudioMemoryCache: () => {},
      normalizeNarrationText: (value) => String(value || '').trim(),
      requestNarrationAudio: async (request) => {
        calls.requests.push(request);
        if (/falha/.test(request.text || '')) throw Object.assign(new Error('recusado'), { code: 'audio_unavailable' });
        return new Uint8Array([82, 73, 70, 70]);
      },
      // two chunks per text, so the cache must ask for each one
      splitNarrationText: (value) => {
        const text = String(value || '').trim();
        if (!text) throw Object.assign(new Error('text_invalid'), { code: 'text_invalid' });
        return [`${text} (1)`, `${text} (2)`];
      },
    },
    ...SESSION_DEPENDENCY_MOCKS,
  };
  const originalLoad = Module._load;
  Module._load = function mockedLoad(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    loaded._compile(compiled, filename);
  } finally {
    Module._load = originalLoad;
  }
  const mounted = app.mount(loaded.exports.NarrationProvider);
  const value = () => {
    mounted.flush();
    return mounted.tree.props.value;
  };
  const restore = () => {
    mounted.unmount();
    global.Audio = previous.Audio;
    Object.defineProperty(global, 'navigator', { value: previous.navigator, configurable: true, writable: true });
    global.MediaMetadata = previous.MediaMetadata;
  };
  return { value, calls, flush: mounted.flush, restore };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

async function assertSessionBedBehavior(contextSource) {
  const NARRATION_MODE = loadContextInternals(contextSource).NARRATION_AUDIO_MODE;
  const SESSION_MODE = { ...NARRATION_MODE, shouldPlayInBackground: true };

  // iPhone/Android: its own player, the session audio mode, play inside the call, lock screen without anything personal
  const native = mountNarration(contextSource, 'ios');
  try {
    assert.deepStrictEqual(native.value().sessionBed, { active: false, playing: false, seconds: 0 });
    assert.strictEqual(native.value().startSessionBed({ trackId: 'nenhuma' }), false, 'trilha desconhecida nao toca');
    assert.strictEqual(native.calls.beds.length, 0);

    const started = native.value().startSessionBed({ trackId: 'aurora', title: 'Meu desejo secreto', artworkUri: 'file:///cena.jpg' });
    assert.strictEqual(started, true, 'startSessionBed devolve true na hora (sincrono, dentro do toque)');
    const [bed] = native.calls.beds;
    assert.deepStrictEqual(
      [bed.source, bed.options],
      [101, { keepAudioSessionActive: true, updateInterval: 250 }],
      'a trilha e um createAudioPlayer proprio, com a sessao de audio mantida e status a cada 250 ms'
    );
    assert.ok(bed.log.some(([method]) => method === 'play'), 'play() da trilha precisa acontecer dentro da chamada');
    assert.strictEqual(bed.volume, 0.28, 'trilha no BED_VOLUME');
    assert.strictEqual(bed.loop, true, 'trilha em laco: a sessao nunca para por fim de arquivo');
    assert.deepStrictEqual(native.calls.modes.at(-1), SESSION_MODE, 'na sessao o modo de audio passa a tocar em segundo plano');
    const lock = bed.log.find(([method]) => method === 'setActiveForLockScreen');
    assert.deepStrictEqual(
      lock,
      ['setActiveForLockScreen', true, { title: 'Celeste' }, { showSeekForward: false, showSeekBackward: false, isLiveStream: true }],
      'tela bloqueada: titulo Celeste, nada pessoal (texto ou foto), so tocar/pausar'
    );
    assert.deepStrictEqual(native.value().sessionBed, { active: true, playing: true, seconds: 0 });

    // the bed's clock: every status, and a loop of the file keeps counting forward
    bed.emit({ playing: true, currentTime: 12.5, duration: 540 });
    assert.deepStrictEqual(native.value().sessionBed, { active: true, playing: true, seconds: 12.5 });
    bed.emit({ playing: true, currentTime: 539.75, duration: 540 });
    bed.emit({ playing: true, currentTime: 0.25, duration: 540 });
    assert.strictEqual(native.value().sessionBed.seconds, 540.25, 'a volta do laco nao pode fazer o relogio andar para tras');
    bed.emit({ playing: false, currentTime: 0.5, duration: 540 });
    assert.deepStrictEqual(native.value().sessionBed, { active: true, playing: false, seconds: 540.5 });
    // iPhone: a bed loading or stalled says playing false + isBuffering true. Not a pause (the session screen takes a
    // bed that stops by itself on the phone as her pause from the lock screen)
    bed.emit({ playing: false, isBuffering: true, currentTime: 0.5, duration: 540 });
    assert.strictEqual(native.value().sessionBed.playing, true, 'trilha carregando (isBuffering) conta como tocando');

    native.value().pauseSessionBed();
    native.value().resumeSessionBed();
    assert.deepStrictEqual(
      bed.log.filter(([method]) => method === 'pause' || method === 'play').map(([method]) => method),
      ['play', 'pause', 'play']
    );

    // natural end: a 6 s fade counted on the bed's clock, then free the player and give the usual audio mode back
    bed.emit({ playing: true, currentTime: 10, duration: 540 });
    native.value().stopSessionBed({ fadeMs: 6000 });
    assert.deepStrictEqual(native.value().sessionBed, { active: false, playing: false, seconds: 0 });
    assert.ok(!bed.log.some(([method]) => method === 'remove'), 'a saida suave toca ate o fim antes de soltar');
    bed.emit({ playing: true, currentTime: 13, duration: 540 });
    assert.ok(Math.abs(bed.volume - 0.14) < 1e-9, `na metade da saida o volume e a metade (${bed.volume})`);
    assert.deepStrictEqual(native.value().sessionBed, { active: false, playing: false, seconds: 0 });
    bed.emit({ playing: true, currentTime: 16.25, duration: 540 });
    assert.deepStrictEqual(
      bed.log.slice(-4).map(([method]) => method),
      ['unsubscribe', 'pause', 'clearLockScreenControls', 'remove']
    );
    assert.deepStrictEqual(native.calls.modes.at(-1), NARRATION_MODE, 'fim da sessao: volta o modo comum, sem segundo plano');

    // leaving with the bed paused (no clock to fade on): free at once and the usual mode is back
    native.value().startSessionBed({ trackId: 'mare' });
    const second = native.calls.beds[1];
    assert.deepStrictEqual(native.calls.modes.at(-1), SESSION_MODE);
    second.emit({ playing: false, currentTime: 30, duration: 540 });
    native.value().stopSessionBed({ fadeMs: 6000 });
    assert.ok(second.log.some(([method]) => method === 'remove'), 'trilha pausada sai na hora');
    assert.deepStrictEqual(native.calls.modes.at(-1), NARRATION_MODE, 'saiu da sessao: volta o modo comum');

    // the cache only downloads: one request per chunk, never the voice player
    const voiceBefore = native.calls.voice.length;
    const request = { narratorId: 'aurora', cloudConsent: true, cloudConsentVersion: 'v', adultConfirmed: true };
    const cached = await native.value().ensurePersonalCached([
      { ...request, text: 'Eu recebo', lang: 'pt' },
      { ...request, text: 'falha aqui', lang: 'pt' },
      { ...request, text: 'I receive', lang: 'en' },
    ]);
    assert.deepStrictEqual(cached, [true, false, true], 'ensurePersonalCached diz o que ficou pronto, item a item');
    assert.deepStrictEqual(
      native.calls.requests.map(({ mode, text, lang }) => [mode, text, lang]),
      [
        ['personal', 'Eu recebo (1)', 'pt'],
        ['personal', 'Eu recebo (2)', 'pt'],
        ['personal', 'falha aqui (1)', 'pt'],
        ['personal', 'I receive (1)', 'en'],
        ['personal', 'I receive (2)', 'en'],
      ]
    );
    assert.strictEqual(native.calls.voice.length, voiceBefore, 'ensurePersonalCached nunca toca no tocador da voz');

    // the slow repeat: rate for this playback only; without it the chosen speed
    native.calls.requests.length = 0;
    await native.value().playPersonal({ ...request, text: 'Eu recebo', lang: 'pt', rate: 0.85 });
    await settle();
    assert.ok(
      native.calls.voice.some(([method, rate]) => method === 'setPlaybackRate' && rate === 0.85),
      'playPersonal com rate 0.85 toca a 0,85x'
    );
    native.calls.voice.length = 0;
    await native.value().playBundled({ clipId: 'b_repita_1', narratorId: 'aurora', lang: 'pt' });
    await settle();
    assert.ok(
      native.calls.voice.some(([method, rate]) => method === 'setPlaybackRate' && rate === 1),
      'sem rate a voz segue a velocidade escolhida'
    );
    native.value().stop();

    // CX6: another narration starting while the bed still fades out (background mode on) frees the bed at once and
    // plays in the usual mode, never in the background
    native.value().startSessionBed({ trackId: 'aurora' });
    const fading = native.calls.beds.at(-1);
    fading.emit({ playing: true, currentTime: 20, duration: 540 });
    native.value().stopSessionBed({ fadeMs: 6000 });
    assert.deepStrictEqual(native.calls.modes.at(-1), SESSION_MODE, 'na saida suave sozinha a trilha segue no modo dela ate o fim');
    assert.ok(!fading.log.some(([method]) => method === 'remove'));
    const during = native.value().playBundled({ clipId: 'b_repita_1', narratorId: 'aurora', lang: 'pt' });
    assert.ok(fading.log.some(([method]) => method === 'remove'), 'outra narracao na saida suave solta a trilha na hora');
    assert.deepStrictEqual(native.calls.modes.at(-1), NARRATION_MODE, 'outra narracao na saida suave toca no modo comum, sem segundo plano');
    await during;
    await settle();
    native.value().stop();
  } finally {
    native.restore();
  }

  // website: a second <audio> created and played inside the tap, the voice element unlocked in the same tap
  const web = mountNarration(contextSource, 'web');
  try {
    assert.strictEqual(web.value().startSessionBed({ trackId: 'aurora' }), true);
    const bedAudio = web.calls.audios.find((audio) => /trilha-101/.test(audio.src || ''));
    assert.ok(bedAudio, 'no site a trilha e um <audio> proprio com o arquivo da trilha');
    assert.strictEqual(bedAudio.playCalls, 1, 'play() da trilha dentro do toque');
    assert.ok(bedAudio.loop && bedAudio.volume === 0.28, 'trilha em laco e no BED_VOLUME');
    const voiceAudio = web.calls.audios.find((audio) => audio !== bedAudio);
    assert.ok(voiceAudio && voiceAudio.playCalls === 1, 'o <audio> da voz e destravado no mesmo toque');
    assert.strictEqual(global.navigator.mediaSession.metadata.title, 'Celeste');
    assert.deepStrictEqual(web.calls.modes, [], 'no site nao ha modo de audio nativo');
    bedAudio.currentTime = 42;
    bedAudio.ontimeupdate();
    assert.deepStrictEqual(web.value().sessionBed, { active: true, playing: true, seconds: 42 });
    web.value().stopSessionBed({ fadeMs: 0 });
    assert.ok(bedAudio.paused && !bedAudio.src, 'parar solta a trilha do site');
    assert.strictEqual(global.navigator.mediaSession.metadata, null);

    // the browser refuses the sound (no gesture): the bed reports itself inactive, so the screen offers ▶
    const refused = Object.assign(new Error('gesture'), { name: 'NotAllowedError' });
    const OriginalAudio = global.Audio;
    global.Audio = class RefusedAudio extends OriginalAudio {
      constructor() {
        super();
        this.playResult = Promise.reject(refused);
        this.playResult.catch(() => {});
      }
    };
    web.value().startSessionBed({ trackId: 'mare' });
    global.Audio = OriginalAudio;
    await settle();
    await settle();
    assert.strictEqual(web.value().sessionBed.active, false, 'trilha recusada pelo navegador = sessao sem trilha ativa');
  } finally {
    web.restore();
  }
}

function assertContextContract(source) {
  for (const field of [
    'activePlaybackId',
    'currentTime',
    'duration',
    'elapsedTime',
    'totalDuration',
    'progress',
    'pause',
    'resume',
    'isReady',
    'playbackRate',
    'setPlaybackRate',
    'stop',
  ]) {
    assert.match(source, new RegExp(`\\b${field}\\b`), `NarrationContext nao expoe ${field}`);
  }

  assert.match(
    source,
    /(?:audio|webAudioRef\.current)\.playbackRate\s*=/,
    'velocidade precisa ser aplicada ao elemento Audio da web'
  );
  assert.match(
    source,
    /setAudioModeAsync/,
    'contexto deve configurar a sessao nativa do expo-audio'
  );
  assert.match(
    source,
    /await\s+configureNarrationAudioMode\s*\(/,
    'reproducao deve aguardar a configuracao da sessao nativa'
  );
  assert.match(
    source,
    /(?:player\.playbackRate\s*=|player\.setPlaybackRate\s*\()/,
    'velocidade precisa ser aplicada ao player nativo'
  );
  assert.doesNotMatch(
    source,
    /audio\.muted\s*=\s*true/,
    'unlock do Safari nao pode depender de audio muted'
  );
  assert.match(
    source,
    /webUnlockPromiseRef/,
    'resultado assincrono do unlock web precisa ser acompanhado'
  );
  assert.match(
    source,
    /setPhase\(['"]ready['"]\)/,
    'autoplay bloqueado precisa preservar a fonte em estado pronto'
  );

  const ratesMatch = source.match(
    /export\s+const\s+NARRATION_PLAYBACK_RATES\s*=\s*Object\.freeze\s*\(\s*\[([^\]]+)\]\s*\)/
  );
  assert.ok(ratesMatch, 'contexto precisa exportar uma fonte unica de velocidades');
  const rates = ratesMatch[1]
    .split(',')
    .map((value) => Number(value.trim()))
    .filter(Number.isFinite);
  assert.deepStrictEqual(
    rates,
    [0.75, 1, 1.25, 1.5],
    'velocidades suportadas precisam ser 0.75x, 1x, 1.25x e 1.5x'
  );
}

function assertControlContract(source) {
  assert.match(source, /useNarration\s*\(\s*\)/, 'controle deve consumir o NarrationContext');
  for (const field of [
    'activePlaybackId',
    'elapsedTime',
    'totalDuration',
    'progress',
    'pause',
    'resume',
    'playbackRate',
    'setPlaybackRate',
    'stop',
  ]) {
    assert.match(source, new RegExp(`\\b${field}\\b`), `controle nao usa ${field}`);
  }

  for (const phase of ['loading', 'playing', 'paused', 'ready']) {
    assert.match(
      source,
      new RegExp(`(?:['\"]${phase}['\"]|is${phase[0].toUpperCase()}${phase.slice(1)})`),
      `controle global nao contempla o estado ${phase}`
    );
  }

  assert.match(
    source,
    /NARRATION_PLAYBACK_RATES\.map\s*\(/,
    'seletor precisa renderizar a fonte unica de velocidades do contexto'
  );

  assert.match(
    source,
    /accessibilityRole\s*=\s*(?:\{?['\"]progressbar['\"]\}?)/,
    'barra indicativa precisa usar o papel acessivel progressbar'
  );
  assert.match(
    source,
    /accessibilityValue\s*=/,
    'barra de progresso precisa anunciar minimo, maximo e valor atual'
  );
  assert.match(
    source,
    /\belapsedTime\b[\s\S]{0,800}\btotalDuration\b|\btotalDuration\b[\s\S]{0,800}\belapsedTime\b/,
    'controle precisa renderizar tempo atual e duracao total juntos'
  );
  assert.match(
    source,
    /format\w*(?:Time|Duration|Clock)\s*\(\s*(?:narration\.)?elapsedTime\s*\)/,
    'tempo decorrido precisa ser formatado para leitura'
  );
  assert.match(
    source,
    /format\w*(?:Time|Duration|Clock)\s*\(\s*(?:narration\.)?totalDuration\s*\)/,
    'duracao total precisa ser formatada para leitura'
  );
  assert.match(
    source,
    /(?:Boolean\s*\(\s*(?:narration\.)?activePlaybackId\s*\)|(?:narration\.)?activePlaybackId\s*&&|!(?:narration\.)?activePlaybackId)/,
    'visibilidade do controle precisa depender de um playback ativo'
  );
  assert.match(source, /\bpause\s*\(/, 'controle global precisa pausar o audio ativo');
  assert.match(source, /\bresume\s*\(/, 'controle global precisa retomar o audio pausado');
  assert.match(
    source,
    /\bsetPlaybackRate\s*\(/,
    'seletor de velocidade precisa alterar o playback ativo'
  );
  assert.match(
    source,
    /progress\s*\*\s*100|100\s*\*\s*progress|scaleX\s*:\s*progress/,
    'preenchimento visual da barra precisa acompanhar o progresso'
  );
  assert.match(
    source,
    /accessibilityRole\s*=\s*(?:\{?['\"]radio['\"]\}?|\{?['\"]button['\"]\}?)/,
    'seletor de velocidade precisa expor botoes ou radios acessiveis'
  );
  assert.match(
    source,
    /accessibilityState\s*=|aria-checked\s*=/,
    'velocidade selecionada precisa ser anunciada'
  );
  assert.match(
    source,
    /testID=["']narration-playback-stop["'][\s\S]{0,500}onPress=\{stopPlayback\}/,
    'player precisa oferecer uma acao visivel para parar e fechar'
  );
  assert.match(
    source,
    /accessibilityLabel=\{copy\.stop\}/,
    'acao de fechar precisa ter rotulo acessivel'
  );
  assert.match(
    source,
    /onHoverIn=\{\(\)\s*=>\s*setStopTooltipVisible\(true\)\}/,
    'acao de fechar precisa abrir um tooltip real no hover'
  );
  assert.match(
    source,
    /testID=["']narration-playback-stop-tooltip["'][\s\S]{0,500}\{copy\.stop\}/,
    'tooltip precisa nomear a acao de parar e fechar'
  );
  assert.doesNotMatch(
    source,
    /layer:\s*\{[\s\S]{0,300}position:\s*['"]absolute['"]/,
    'player global nao pode voltar a sobrepor o conteudo por position absolute'
  );
}

function assertRecoverySurfaceLabels(
  reveal,
  affirmations,
  visions,
  visionPlayer,
  personalNarration
) {
  compile(REVEAL_PATH, reveal);
  compile(AFFIRMATIONS_PATH, affirmations);
  compile(VISIONS_PATH, visions);
  compile(VISION_PLAYER_PATH, visionPlayer);
  compile(PERSONAL_NARRATION_PATH, personalNarration);

  assert.match(reveal, /loadingAudio\s*\?\s*t\(S\.preparing\)/);
  assert.match(reveal, /playingAudio\s*\?\s*t\(S\.listening\)/);
  assert.match(reveal, /readyAudio/);
  assert.match(reveal, /await\s+narration\.resume\(\)/);
  assert.match(affirmations, /loadingAudio\s*\?\s*t\(S\.preparingAudio\)/);
  assert.match(affirmations, /readyAudio/);
  assert.match(affirmations, /await\s+resumeNarration\(\)/);

  assert.match(
    visions,
    /narrationPhase\s*===\s*['"]ready['"]/,
    'carrossel de visoes precisa manter o playback pronto associado ao card'
  );
  assert.match(
    visions,
    /narrationPhase\s*===\s*['"]paused['"]\s*\|\|\s*narrationPhase\s*===\s*['"]ready['"][\s\S]{0,180}await\s+resumeNarration\(\)/,
    'segundo toque em audio pronto deve retomar a fonte existente'
  );
  const visionsReadyBranch = visions.indexOf("narrationPhase === 'paused' || narrationPhase === 'ready'");
  const visionsNewRequest = visions.indexOf('const result = await playPersonal', visionsReadyBranch);
  assert.ok(
    visionsReadyBranch >= 0 && visionsNewRequest > visionsReadyBranch,
    'retomada de visao pronta deve acontecer antes de qualquer nova geracao de audio'
  );
  assert.ok(
    occurrences(visions, /stopPropagation\?\.\(\)/g) >= 2,
    'acoes internas do card nao podem abrir o player por propagacao do toque'
  );

  assert.match(
    visionPlayer,
    /isReady\s*:\s*narrationReady/,
    'player de visao precisa consumir o estado pronto do NarrationContext'
  );
  assert.match(
    visionPlayer,
    /if\s*\(ownsPlayback\s*&&\s*narrationReady\)\s*\{[\s\S]{0,100}\bresume\(\)/,
    'player de visao deve retomar audio pronto em vez de reiniciar a narracao'
  );
  const playerReadyBranch = visionPlayer.indexOf('if (ownsPlayback && narrationReady)');
  const playerRestart = visionPlayer.indexOf('startNarration(idx);', playerReadyBranch);
  assert.ok(
    playerReadyBranch >= 0 && playerRestart > playerReadyBranch,
    'retomada do player precisa preceder o fallback que inicia uma nova narracao'
  );
  assert.doesNotMatch(
    visionPlayer,
    /\bprime\s*[,;)]|\bprime\?\.\(|\bprime\(/,
    'VisionPlayer nao pode preparar o Audio duas vezes no mesmo toque'
  );
  assert.strictEqual(
    occurrences(personalNarration, /narration\.prime\(\)/g),
    1,
    'usePersonalNarration deve ser o unico dono do prime da narracao pessoal'
  );
}

function assertGlobalIntegration(appSource) {
  assert.match(
    appSource,
    /import\s+NarrationPlaybackControls\s+from\s+['\"]\.\/components\/NarrationPlaybackControls['\"]/,
    'App precisa importar o controle global de reproducao'
  );
  assert.strictEqual(
    occurrences(appSource, /<NarrationPlaybackControls\b/g),
    1,
    'deve existir exatamente um controle global de reproducao'
  );

  const providerStart = appSource.indexOf('<NarrationProvider>');
  const controls = appSource.indexOf('<NarrationPlaybackControls', providerStart);
  const providerEnd = appSource.indexOf('</NarrationProvider>', providerStart);
  assert.ok(
    providerStart >= 0 && controls > providerStart && providerEnd > controls,
    'controle global precisa estar dentro de NarrationProvider'
  );
  assert.match(
    appSource,
    /<View\s+testID=["']celeste-navigation-frame["']\s+style=\{styles\.navigationFrame\}>[\s\S]*?<NavigationContainer[\s\S]*?<\/NavigationContainer>[\s\S]*?<\/View>[\s\S]*?<NarrationPlaybackControls\s*\/>/,
    'navegacao e player precisam participar do mesmo fluxo de layout global'
  );
}

function auditNarrationSurfaces() {
  const folders = ['components', 'screens'];
  const surfaces = [];
  for (const folder of folders) {
    const absoluteFolder = path.join(ROOT, folder);
    const queue = [absoluteFolder];
    while (queue.length) {
      const current = queue.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const absolute = path.join(current, entry.name);
        if (entry.isDirectory()) {
          queue.push(absolute);
          continue;
        }
        if (!entry.name.endsWith('.js')) continue;
        const source = fs.readFileSync(absolute, 'utf8');
        if (/\b(?:playPersonal|playPreview)\s*\(/.test(source)) {
          surfaces.push(path.relative(ROOT, absolute).replace(/\\/g, '/'));
        }
      }
    }
  }

  // "Meu despertar" monta a sequência; ouvir acontece em "Ouvir agora" (tela WakeSequence).
  const requiredSurfaces = [
    'components/NarratorSelector.js',
    'screens/AffirmationsScreen.js',
    'screens/DailyRitualScreen.js',
    'screens/ManifestationScreen.js',
    'screens/MorningRitualScreen.js',
    'screens/VisionPlayerScreen.js',
    'screens/VisionsScreen.js',
    'screens/WakeSequenceScreen.js',
    'screens/onboarding/RevealScreen.js',
  ];
  for (const required of requiredSurfaces) {
    assert.ok(surfaces.includes(required), `superficie de audio esperada nao encontrada: ${required}`);
  }
  return surfaces.sort();
}

async function main() {
  const control = read(CONTROL_PATH);
  const context = read(CONTEXT_PATH);
  const app = read(APP_PATH);
  const reveal = read(REVEAL_PATH);
  const affirmations = read(AFFIRMATIONS_PATH);
  const visions = read(VISIONS_PATH);
  const visionPlayer = read(VISION_PLAYER_PATH);
  const personalNarration = read(PERSONAL_NARRATION_PATH);

  compile(CONTROL_PATH, control);
  compile(CONTEXT_PATH, context);
  compile(APP_PATH, app);

  assertContextContract(context);
  await assertAggregateMetrics(context);
  assertExpoAudioNames(context);
  assertSessionBedSource(context);
  assertBackgroundConfig();
  await assertSessionBedBehavior(context);
  assertControlContract(control);
  assertRecoverySurfaceLabels(
    reveal,
    affirmations,
    visions,
    visionPlayer,
    personalNarration
  );
  assertGlobalIntegration(app);
  const surfaces = auditNarrationSurfaces();

  process.stdout.write(
    `Controles de audio OK: progresso, tempo, play/pause e 4 velocidades em ${surfaces.length} superficies globais; trilha da sessao no toque, segundo plano so na sessao, pre-carga sem tocar.\n`
  );
}

try {
  main().catch((error) => {
    console.error(error.stack || error);
    process.exitCode = 1;
  });
} catch (error) {
  console.error(error.stack || error);
  process.exitCode = 1;
}
