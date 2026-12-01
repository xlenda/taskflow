// Portão da voz e dos textos com IA da Celeste no Android: comportamento com a plataforma 'android' (o Metro escolhe
// `<nome>.android.js` e depois `<nome>.native.js`, como constants/cloudConsent.native.js) e um servidor de mentira.
//  1) bandeiras: a voz e os textos com IA na nuvem existem no site, no Android e no iPhone; o resto da nuvem paga
//     (imagens, sonho, Espelho Vivo) só no site; o aceite dos apps (Android e iPhone) tem a própria versão.
//  2) NarrationContext + generateNarrationAudio de verdade no Android: servidor ok → a voz escolhida toca do WAV
//     gravado no cache pelo expo-audio; recusa (403 native_attestation_required), rede ou teto de gasto → a voz do
//     aparelho lê com aviso honesto no player global; ela termina, pausa, continua e para como a da Celeste. No site e
//     na amostra de narrador nunca existe essa reserva.
//  3) usePersonalNarration no Android: disponível, o aceite fala da voz e dos textos (sem imagem), toca a voz escolhida.
//  4) telas no Android: revelação (escolha da voz, "Ouvir minha cena", denúncia), Perfil (voz e controle de voz e
//     textos), despertar e prática (voz da Celeste com o aceite, denúncia da visão e da afirmação), Home (cena nova pela
//     IA com o aceite) e toda tela que toca voz gerada tem a denúncia de IA.
//  5) AppContext de verdade: com o aceite do Android a Cena-Âncora e a suíte 6+6 são escritas pela IA (token do Google
//     da operação 'scene' amarrado ao corpo) e a cena é traduzida; sem verificação a suíte local continua, sem erro;
//     imagens e Espelho Vivo continuam fora. Quem já tem a jornada volta da atualização com a mesma suíte local
//     (textos e visualBrief); só a manifestação nova recebe os bancos novos.
// Uso (cwd = C:\projetos\TaskFlow): node scripts/verificar-vozes-android.js
const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { transformSync } = require('@babel/core');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
// a plataforma que o app enxerga (Platform.OS) e que o Metro usa para escolher arquivos `<nome>.<plataforma>.js`
const platform = { OS: 'android', select: (choices) => choices[platform.OS] ?? choices.default };

// carrega um módulo do app com Babel trocando dependências por dublês (pelo texto do import); imports relativos que
// não têm dublê também passam pelo Babel, escolhendo `<nome>.<plataforma>.js` e, fora da web, `<nome>.native.js`
// primeiro, como o Metro do Expo faz (no Android e no iPhone, constants/cloudConsent.native.js no lugar de
// constants/cloudConsent.js)
function loadWith(relative, mocks) {
  const cache = new Map();
  const compile = (file) => {
    if (cache.has(file)) return cache.get(file).exports;
    const code = transformSync(fs.readFileSync(file, 'utf8'), {
      filename: file,
      presets: ['babel-preset-expo'],
      sourceType: 'module',
    }).code;
    const loaded = new Module(file, module);
    loaded.filename = file;
    loaded.paths = Module._nodeModulePaths(path.dirname(file));
    cache.set(file, loaded);
    loaded._compile(code, file);
    return loaded.exports;
  };
  const original = Module._load;
  Module._load = (request, parent, isMain) => {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request];
    if (request.startsWith('.') && !/[\\/]node_modules[\\/]/.test(parent.filename)) {
      const target = path.resolve(path.dirname(parent.filename), request);
      const platformFile = [`${target}.${platform.OS}.js`, ...(platform.OS === 'web' ? [] : [`${target}.native.js`])]
        .find((file) => fs.existsSync(file));
      return compile(platformFile || require.resolve(target));
    }
    return original(request, parent, isMain);
  };
  try {
    return compile(path.join(root, relative));
  } finally {
    Module._load = original;
  }
}

// React de mentira: estado, refs, memo e efeitos na ordem do React; só o componente montado roda (os filhos ficam
// como elementos para o teste procurar pelas props)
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
    createContext: () => ({ Provider: 'ContextProvider', Consumer: 'ContextConsumer' }),
    useContext: () => null,
    forwardRef: (render) => render,
    memo: (component) => component,
  };
  React.useLayoutEffect = React.useEffect;
  React.default = React;
  const element = (type, props, key) => ({ type, props: props || {}, key });
  const nodes = (node) =>
    Array.isArray(node)
      ? node.flatMap(nodes)
      : node && typeof node === 'object'
        ? [node, ...nodes(node.props.children)]
        : [];
  const mounted = new Set();
  function mount(Component, props) {
    const instance = { slots: [], cursor: 0, queue: [], dirty: false, props };
    mounted.add(instance);
    const render = () => {
      for (let pass = 0; pass < 40; pass++) {
        instance.dirty = false;
        instance.cursor = 0;
        current = instance;
        try {
          instance.tree = Component(instance.props);
        } finally {
          current = null;
        }
        instance.queue.splice(0).forEach((run) => run());
        if (!instance.dirty) return instance;
      }
      throw new Error('renderização em laço');
    };
    instance.all = (test) => nodes(instance.tree).filter(test);
    instance.where = (test) => nodes(instance.tree).find(test) || null;
    instance.byTestID = (testID) => instance.where((node) => node.props.testID === testID);
    instance.update = (next) => {
      instance.props = { ...instance.props, ...next };
      return render();
    };
    instance.flush = render;
    instance.unmount = () => {
      if (!mounted.delete(instance)) return;
      instance.slots.forEach((hook) => hook && hook.effect && hook.cleanup && hook.cleanup());
    };
    render();
    return instance;
  }
  // uma seção que falhou no meio não deixa efeito vivo (relógio da voz, timers) prendendo o processo
  const unmountAll = () => [...mounted].forEach((instance) => instance.unmount());
  return { React, jsxRuntime: { jsx: element, jsxs: element, Fragment: 'Fragment' }, mount, unmountAll };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function until(check, label, flush) {
  for (let i = 0; i < 300; i++) {
    if (flush) flush();
    if (check()) return;
    await tick();
  }
  throw new Error(`esperando: ${label}`);
}
const esDefault = (value) => ({ __esModule: true, default: value });
const textOf = (node) =>
  !node
    ? ''
    : typeof node === 'string' || typeof node === 'number'
      ? String(node)
      : Array.isArray(node)
        ? node.map(textOf).join('')
        : node.props
          ? textOf(node.props.children)
          : '';
const ptOnly = (entry, vars = {}) =>
  String((entry && entry.pt) || '').replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ''));

// WAV de verdade (RIFF/WAVE, PCM 16 bits, 24 kHz): o que a rota /api/gerar-audio devolve
function waveBytes(samples = 2400) {
  const bytes = Buffer.alloc(44 + samples * 2);
  bytes.write('RIFF', 0, 'ascii');
  bytes.writeUInt32LE(36 + samples * 2, 4);
  bytes.write('WAVE', 8, 'ascii');
  bytes.write('fmt ', 12, 'ascii');
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24000, 24);
  bytes.writeUInt32LE(48000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36, 'ascii');
  bytes.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) bytes.writeInt16LE(Math.round(Math.sin(i / 7) * 900), 44 + i * 2);
  return new Uint8Array(bytes);
}

function response(status, { body, json, contentType } = {}) {
  const bytes = body || Buffer.from(JSON.stringify(json || {}));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) =>
        name.toLowerCase() === 'content-type'
          ? contentType || (body ? 'audio/wav' : 'application/json')
          : name.toLowerCase() === 'content-length'
            ? String(bytes.length)
            : null,
    },
    text: async () => Buffer.from(bytes).toString('utf8'),
    json: async () => JSON.parse(Buffer.from(bytes).toString('utf8')),
    arrayBuffer: async () => Uint8Array.from(bytes).buffer,
  };
}

const narratorsMock = {
  DEFAULT_NARRATOR_ID: 'aurora',
  NARRATORS: [{ id: 'aurora' }, { id: 'rio' }],
  isNarratorId: (id) => ['aurora', 'rio', 'atlas', 'serena', 'luma', 'nilo'].includes(id),
  narratorText: (value) => (value && value.pt) || '',
  narratorPreviewUrl: (id, lang) => `preview-${id}-${lang}`,
};

async function main() {
  const app = fakeReact();
  const base = { react: app.React, 'react/jsx-runtime': app.jsxRuntime };
  // o aceite do site (v2) e o dos apps (voz + textos com IA, o mesmo no Android e no iPhone): cada um guarda e envia
  // a sua versão
  const { CLOUD_CONSENT_VERSION: WEB_CONSENT_VERSION } = require('../constants/cloudConsent');
  const { CLOUD_CONSENT_VERSION } = require('../constants/cloudConsent.native.js');
  let reportSurfaces = 0;
  // cada seção roda mesmo se outra falhar: o relatório mostra tudo o que quebrou
  const failures = [];
  const section = async (name, run) => {
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${error && error.message ? error.message.split('\n')[0] : error}`);
      console.error(`✗ ${name}\n${error && error.stack ? error.stack : error}`);
    } finally {
      app.unmountAll();
      platform.OS = 'android';
    }
  };

  // ---------------------------------------------------------------------------------------------------------------
  // 1) bandeiras
  const flagsFor = (OS) => {
    platform.OS = OS;
    const { RELEASE_FEATURES } = loadWith('constants/releaseFeatures.js', { ...base, 'react-native': { Platform: platform } });
    return RELEASE_FEATURES;
  };
  const androidFlags = flagsFor('android');
  const webFlags = flagsFor('web');
  const iosFlags = flagsFor('ios');
  platform.OS = 'android';
  await section('1) bandeiras', () => {
    // o aceite que o Android pedia antes só falava da voz: com os textos com IA ele tem versão própria (quem aceitou
    // só a voz aceita de novo), e o site segue na v2 (ninguém no site precisa aceitar de novo)
    assert.strictEqual(WEB_CONSENT_VERSION, 'celeste-cloud-processors-v2', 'site: o aceite continua o mesmo');
    if (androidFlags.cloudText || androidFlags.paidCloudProcessing) {
      assert.notStrictEqual(
        CLOUD_CONSENT_VERSION,
        WEB_CONSENT_VERSION,
        'Android com textos na nuvem: o aceite do Android precisa da própria versão (o antigo só falava da voz)'
      );
    }
    // o aceite atual do Android fala de voz e textos, não de imagens: ligar imagens lá exige subir a versão de novo
    if (androidFlags.paidCloudProcessing) {
      assert.notStrictEqual(
        CLOUD_CONSENT_VERSION,
        'celeste-cloud-android-voice-texts-v1',
        'Android com imagens: suba a versão do aceite do Android (o atual só fala de voz e textos)'
      );
    }
    assert.strictEqual(androidFlags.cloudNarration, true, 'Android: a voz da Celeste na nuvem existe');
    assert.strictEqual(androidFlags.cloudText, true, 'Android: a cena e as visões/afirmações escritas pela IA existem');
    assert.strictEqual(androidFlags.paidCloudProcessing, false, 'Android: imagens e o resto da nuvem paga seguem fora');
    assert.strictEqual(webFlags.cloudNarration, true, 'site: a voz da Celeste continua');
    assert.strictEqual(webFlags.cloudText, true, 'site: os textos com IA continuam');
    assert.strictEqual(webFlags.paidCloudProcessing, true, 'site: o resto da nuvem continua');
    // iPhone (19/11): a mesma voz e os mesmos textos do Android, verificados pelo App Attest no servidor
    assert.strictEqual(iosFlags.cloudNarration, true, 'iPhone: a voz da Celeste na nuvem existe');
    assert.strictEqual(iosFlags.cloudText, true, 'iPhone: a cena e as visões/afirmações escritas pela IA existem');
    assert.strictEqual(iosFlags.paidCloudProcessing, false, 'iPhone: imagens e o resto da nuvem paga seguem fora');
  });

  // ---------------------------------------------------------------------------------------------------------------
  // 2) NarrationContext + generateNarrationAudio de verdade
  await section('2) voz da Celeste e voz do aparelho', async () => {
    const disk = new Map(); // uri → bytes gravados no cache do aparelho
    class DeviceFile {
      constructor(dir, name) {
        this.uri = name === undefined ? String(dir) : `file:///${dir}/${name}`;
      }
      create() {}
      write(bytes) {
        disk.set(this.uri, Uint8Array.from(bytes));
      }
      get exists() {
        return disk.has(this.uri);
      }
      delete() {
        disk.delete(this.uri);
      }
      async bytes() {
        if (!disk.has(this.uri)) throw new Error('arquivo ausente');
        return disk.get(this.uri);
      }
    }
    const player = {
      calls: [],
      replace(source) {
        this.calls.push(['replace', source]);
      },
      play() {
        this.calls.push(['play']);
      },
      pause() {
        this.calls.push(['pause']);
      },
      setPlaybackRate(rate) {
        this.calls.push(['rate', rate]);
      },
      seekTo: async () => {},
    };
    const playerStatus = { playing: false, didJustFinish: false, playbackState: 'idle', currentTime: 0, duration: 0 };
    const speeches = [];
    const speechStops = [];
    const speechMock = {
      speak: (text, options) => speeches.push({ text, options }),
      stop: () => {
        speechStops.push(speeches.length);
        return Promise.resolve();
      },
    };
    const requests = [];
    const headerCalls = [];
    let attestation = 'issued';
    let server = async () => response(200, { body: waveBytes() });
    global.fetch = async (url, init) => {
      requests.push({ url, init, body: JSON.parse(init.body) });
      return server(url, init);
    };
    const narrationMocks = {
      ...base,
      '../constants/sessionAudio': { sessionClipModule: () => null },
      // the session's music bed (MP3 requires) and its volume: not exercised here
      '../constants/sessionMusic': { SESSION_TRACKS: {}, SESSION_TRACK_SECONDS: 540 },
      '../utils/sessionTimeline': { BED_VOLUME: 0.28 },
      'react-native': { Platform: platform },
      'expo-file-system': { File: DeviceFile, Paths: { cache: 'cache' } },
      'expo-audio': {
        setAudioModeAsync: async () => {},
        useAudioPlayer: () => player,
        useAudioPlayerStatus: () => playerStatus,
      },
      'expo-speech': speechMock,
      'expo-asset': {
        Asset: {
          fromModule: (id) => ({
            downloadAsync: async () => {
              if (String(id).includes('broken')) throw new Error('sem amostra');
              disk.set(`file:///bundle/${id}.wav`, waveBytes(120));
              return { localUri: `file:///bundle/${id}.wav`, uri: `file:///bundle/${id}.wav` };
            },
          }),
        },
      },
      // services/celesteApiSession (Task V2): no Android o token do Google é amarrado ao corpo exato do pedido; sem token
      // ele recusa antes de qualquer envio
      './celesteApiSession': {
        celestePaidApiHeaders: async (options) => {
          headerCalls.push(options);
          if (attestation === 'refused') {
            throw Object.assign(new Error('native_attestation_required'), { code: 'native_attestation_required' });
          }
          return { Authorization: 'Bearer sessao', 'X-Celeste-Client': 'android', 'X-Celeste-Integrity': 'token' };
        },
        // a recusa do servidor volta para a sessão (só o iPhone esquece algo ali: a chave do App Attest)
        celestePaidApiRefused: async () => {},
      },
      '../constants/narrators': { ...narratorsMock, narratorPreviewUrl: (id, lang) => (id === 'luma' ? 'broken' : `preview-${id}-${lang}`) },
      './narrationAudioStorage': {
        acquireNarrationAudio: async () => null,
        clearNarrationAudioStorage: async () => true,
        createNarrationAudioCacheKey: ({ text, narratorId, lang }) => `k:${narratorId}:${lang}:${text}`,
        NARRATION_AUDIO_MAX_IDLE_MS: 1e12,
        narrationAudioStorageEpoch: () => 0,
        narrationAudioStorageToken: async () => '0',
        saveNarrationAudio: async () => true,
      },
    };
    const { NarrationProvider } = loadWith('context/NarrationContext.js', narrationMocks);
    const voiceApp = app.mount(NarrationProvider, { children: null });
    const voice = () => voiceApp.where((node) => node.type === 'ContextProvider').props.value;
    const flushVoice = () => voiceApp.flush();
    const personal = (text, playbackId, narratorId = 'rio') =>
      voice().playPersonal({
        text,
        narratorId,
        lang: 'pt',
        cloudConsent: true,
        cloudConsentVersion: CLOUD_CONSENT_VERSION,
        adultConfirmed: true,
        playbackId,
      });

    // o player global, com o estado da narração de verdade
    const { default: PlaybackControls } = loadWith('components/NarrationPlaybackControls.js', {
      ...base,
      'react-native': {
        ActivityIndicator: 'ActivityIndicator',
        Pressable: 'Pressable',
        StyleSheet: { create: (styles) => styles },
        Text: 'Text',
        View: 'View',
        Platform: platform,
      },
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
      '../context/AppContext': { useApp: () => ({ state: { lang: 'pt' } }) },
      '../context/NarrationContext': { NARRATION_PLAYBACK_RATES: [0.75, 1, 1.25, 1.5], useNarration: () => voice() },
      '../ui/theme': { useTheme: () => new Proxy({}, { get: () => '#123456' }) },
    });
    const playerBar = () => app.mount(PlaybackControls, {});
    const deviceNotice = 'A voz escolhida não está disponível agora. Quem lê é a voz do aparelho.';

    // a) servidor ok: a voz escolhida toca do arquivo gravado no cache, pelo expo-audio (o mesmo caminho das amostras)
    const okText = 'Eu acordo com calma e escolho o próximo passo possível.';
    const okResult = await personal(okText, 'reveal:m1');
    flushVoice();
    assert.strictEqual(okResult.ok, true, 'servidor ok: a narração começa');
    assert.strictEqual(requests.length, 1, 'um pedido à rota da voz');
    assert.ok(String(requests[0].url).endsWith('/api/gerar-audio'), 'a rota da voz da Celeste');
    assert.deepStrictEqual(
      {
        mode: requests[0].body.mode,
        narratorId: requests[0].body.narratorId,
        text: requests[0].body.text,
        cloudConsent: requests[0].body.cloudConsent,
      },
      { mode: 'personal', narratorId: 'rio', text: okText, cloudConsent: true },
      'o pedido leva o texto e a voz que ela escolheu'
    );
    assert.strictEqual(headerCalls.length, 1, 'um pedido de cabeçalhos (sessão + verificação do Google)');
    assert.strictEqual(headerCalls[0].operation, 'audio', 'a verificação é pedida para a voz');
    assert.strictEqual(
      headerCalls[0].body,
      requests[0].init.body,
      'o token do Google é amarrado exatamente ao corpo que vai na rede'
    );
    const replaced = player.calls.find(([name, source]) => name === 'replace' && source);
    assert.ok(replaced && /^file:\/\/\/cache\/celeste-narration-.*\.wav$/.test(replaced[1].uri), 'o WAV vira arquivo no cache');
    assert.deepStrictEqual(Array.from(disk.get(replaced[1].uri)), Array.from(waveBytes()), 'o arquivo é o WAV da resposta');
    assert.ok(player.calls.some(([name]) => name === 'play'), 'o expo-audio toca o arquivo');
    assert.strictEqual(speeches.length, 0, 'com a voz da Celeste a voz do aparelho fica calada');
    assert.strictEqual(voice().voice, 'cloud', 'o contexto diz que é a voz da Celeste');
    playerStatus.playing = true;
    playerStatus.playbackState = 'playing';
    flushVoice();
    assert.strictEqual(voice().phase, 'playing');
    const cloudBar = playerBar();
    assert.ok(!cloudBar.byTestID('narration-device-voice-notice'), 'voz da Celeste: nenhum aviso de voz do aparelho');
    assert.ok(cloudBar.byTestID('narration-speed-1'), 'voz da Celeste: as velocidades ficam');
    voice().stop();
    playerStatus.playing = false;
    playerStatus.playbackState = 'idle';
    flushVoice();

    // b) recusa do servidor (sem verificação do Google), app sem token, rede fora, teto de gasto: a voz do aparelho lê,
    //    com aviso
    const refusals = [
      ['403 native_attestation_required', async () => response(403, { json: { error: 'native_attestation_required' } })],
      ['app sem o token do Google', async () => {
        throw new Error('o pedido não pode sair sem o token');
      }, 'refused'],
      ['rede fora', async () => {
        throw new TypeError('Network request failed');
      }],
      ['teto diário de gasto', async () => response(429, { json: { error: 'daily_generation_limit_reached' } })],
      ['guarda de gasto fora', async () => response(503, { json: { error: 'spend_guard_unavailable' } })],
    ];
    for (const [label, refusal, integrity = 'issued'] of refusals) {
      server = refusal;
      attestation = integrity;
      const text = `Eu respiro fundo (${label}) e sigo em paz.`;
      const before = speeches.length;
      const requestsBefore = requests.length;
      const pending = personal(text, `wake:${label}`);
      await until(() => speeches.length === before + 1, `${label}: a voz do aparelho começa`);
      const speech = speeches[before];
      assert.strictEqual(speech.text, text, `${label}: a voz do aparelho lê o mesmo texto`);
      assert.strictEqual(speech.options.language, 'pt-BR', `${label}: no idioma do texto`);
      speech.options.onStart();
      const result = await pending;
      flushVoice();
      assert.deepStrictEqual(
        { ok: result.ok, voice: result.voice },
        { ok: true, voice: 'device' },
        `${label}: o toque não fica sem voz`
      );
      assert.strictEqual(voice().voice, 'device', `${label}: o contexto diz que é a voz do aparelho`);
      if (integrity === 'refused') {
        assert.strictEqual(requests.length, requestsBefore, `${label}: sem o token do Google nada sai do aparelho`);
        assert.strictEqual(voice().error, null);
      }
      assert.strictEqual(voice().activePlaybackId, `wake:${label}`, `${label}: a mesma narração segue dona do play`);
      assert.strictEqual(voice().phase, 'playing', `${label}: tocando`);
      const bar = playerBar();
      assert.strictEqual(textOf(bar.byTestID('narration-device-voice-notice')), deviceNotice, `${label}: o player avisa`);
      assert.ok(!bar.byTestID('narration-speed-1'), `${label}: sem velocidades que a voz do aparelho não segue`);
      // termina como a da Celeste: o fim chega pelo lastCompletedPlaybackId (as telas marcam a prática por ele)
      speech.options.onDone();
      flushVoice();
      assert.strictEqual(voice().lastCompletedPlaybackId, `wake:${label}`, `${label}: o fim conta`);
      assert.strictEqual(voice().phase, 'idle');
      assert.strictEqual(voice().voice, null, `${label}: acabou, nenhuma voz`);
    }

    // o app sem o token do Google recusa com o mesmo código do servidor (e não um "áudio indisponível" genérico)
    const service = loadWith('services/generateNarrationAudio.js', narrationMocks);
    attestation = 'refused';
    await assert.rejects(
      service.requestNarrationAudio({
        mode: 'personal',
        narratorId: 'rio',
        lang: 'pt',
        text: 'Recusa do aparelho sem token.',
        cloudConsent: true,
        cloudConsentVersion: CLOUD_CONSENT_VERSION,
        adultConfirmed: true,
      }),
      (error) => error.code === 'native_attestation_required' && error.status === 403,
      'sem o token do Google: native_attestation_required (403)'
    );
    attestation = 'issued';

    // c) pausar e continuar a voz do aparelho (o Android não pausa a fala: para e retoma da última palavra dita)
    server = async () => response(403, { json: { error: 'native_attestation_required' } });
    const pauseText = 'Primeira frase calma. Segunda frase com coragem.';
    let before = speeches.length;
    let pending = personal(pauseText, 'vision:pausa');
    await until(() => speeches.length === before + 1, 'voz do aparelho para pausar');
    speeches[before].options.onStart();
    await pending;
    speeches[before].options.onBoundary({ charIndex: 22, charLength: 7 }); // "Segunda"
    flushVoice();
    assert.ok(voice().progress > 0.5 && voice().progress < 0.7, `a legenda segue a palavra dita (${voice().progress})`);
    const stopsBeforePause = speechStops.length;
    assert.strictEqual(voice().pause(), true, 'pausar a voz do aparelho funciona');
    flushVoice();
    assert.strictEqual(speechStops.length, stopsBeforePause + 1, 'pausar cala a voz do aparelho');
    assert.strictEqual(voice().phase, 'paused');
    assert.strictEqual(voice().activePlaybackId, 'vision:pausa', 'pausada, continua dona do play');
    before = speeches.length;
    assert.strictEqual(await voice().resume(), true, 'continuar funciona');
    assert.strictEqual(speeches.length, before + 1, 'continuar volta a falar');
    assert.strictEqual(speeches[before].text, 'Segunda frase com coragem.', 'continua da última palavra dita');
    speeches[before].options.onStart();
    flushVoice();
    assert.strictEqual(voice().phase, 'playing');
    const stopsBeforeStop = speechStops.length;
    voice().stop();
    flushVoice();
    assert.strictEqual(speechStops.length, stopsBeforeStop + 1, 'parar cala a voz do aparelho');
    assert.deepStrictEqual([voice().phase, voice().activePlaybackId, voice().voice], ['idle', null, null], 'parou de vez');

    // c2) motor que não avisa palavras (comum no Android): a legenda anda pelo relógio, no ritmo da voz do aparelho
    const realSetInterval = global.setInterval;
    const realClearInterval = global.clearInterval;
    const realNow = Date.now;
    const timers = [];
    let clock = 1_000_000;
    global.setInterval = (fn, ms) => timers.push({ fn, ms, live: true });
    global.clearInterval = (id) => {
      if (timers[id - 1]) timers[id - 1].live = false;
    };
    Date.now = () => clock;
    try {
      const clockText = 'Uma frase longa o bastante para a legenda andar pelo relógio da voz do aparelho.';
      before = speeches.length;
      pending = personal(clockText, 'daily-ritual:relogio');
      await until(() => speeches.length === before + 1, 'voz do aparelho sem avisos de palavra');
      speeches[before].options.onStart();
      await pending;
      flushVoice();
      clock += 2000;
      timers.filter((timer) => timer.live).forEach((timer) => timer.fn());
      flushVoice();
      const byClock = (2 * 14 * speeches[before].options.rate) / clockText.length;
      assert.ok(
        Math.abs(voice().progress - byClock) < 1e-9,
        `sem aviso de palavra: 14 letras/s no ritmo da voz (${voice().progress} ≠ ${byClock})`
      );
      voice().stop();
      flushVoice();
      assert.ok(timers.every((timer) => !timer.live), 'parou: o relógio da voz do aparelho para junto');
    } finally {
      global.setInterval = realSetInterval;
      global.clearInterval = realClearInterval;
      Date.now = realNow;
    }

    // c3) texto longo (dois trechos) recusado desde o começo: a voz do aparelho lê os dois e o fim conta
    const deviceFirst = 'Eu respiro devagar e escolho a calma de hoje. '.repeat(17).trim();
    const deviceSecond = 'E guardo um detalhe bonito para amanhã.';
    before = speeches.length;
    pending = personal(`${deviceFirst} ${deviceSecond}`, 'vision:longa');
    await until(() => speeches.length === before + 1, 'voz do aparelho no 1º trecho');
    assert.strictEqual(speeches[before].text, deviceFirst, 'o 1º trecho primeiro');
    speeches[before].options.onStart();
    assert.strictEqual((await pending).voice, 'device');
    speeches[before].options.onDone();
    flushVoice();
    assert.strictEqual(speeches.length, before + 2, 'o fim do 1º trecho começa o 2º');
    assert.strictEqual(speeches[before + 1].text, deviceSecond);
    assert.strictEqual(voice().lastCompletedPlaybackId, null, 'no meio, a narração ainda não terminou');
    speeches[before + 1].options.onStart();
    speeches[before + 1].options.onDone();
    flushVoice();
    assert.strictEqual(voice().lastCompletedPlaybackId, 'vision:longa', 'o fim do último trecho conta');

    // d) a voz do aparelho também falhou: o resultado diz (a tela mostra o aviso de ler o texto de sempre)
    before = speeches.length;
    pending = personal('Eu escolho a leveza hoje.', 'affirmations:a1');
    await until(() => speeches.length === before + 1, 'voz do aparelho que vai falhar');
    speeches[before].options.onError(new Error('sem voz no aparelho'));
    const failed = await pending;
    flushVoice();
    assert.strictEqual(failed.ok, false, 'nenhuma voz tocou: o resultado não finge');
    assert.strictEqual(voice().phase, 'error');

    // d2) motor de voz do aparelho que nunca diz que começou (nem que falhou): passado o prazo, a narração acaba em
    //     device_voice_failed (a tela mostra o aviso de ler o texto) em vez de ficar "carregando" para sempre
    const realSetTimeout = global.setTimeout;
    const realClearTimeout = global.clearTimeout;
    const timeouts = new Map();
    let timeoutIds = 0;
    global.setTimeout = (fn, ms) => {
      timeoutIds += 1;
      timeouts.set(timeoutIds, { fn, ms });
      return timeoutIds;
    };
    global.clearTimeout = (id) => timeouts.delete(id);
    try {
      before = speeches.length;
      const stopsBeforeMute = speechStops.length;
      pending = personal('O motor de voz nunca começa a ler esta frase.', 'vision:motor-mudo');
      await until(() => speeches.length === before + 1, 'voz do aparelho pedida a um motor mudo');
      flushVoice();
      assert.strictEqual(voice().phase, 'loading', 'esperando o motor começar');
      const startDeadlines = [...timeouts.values()].filter((timer) => timer.ms === 8000);
      assert.strictEqual(startDeadlines.length, 1, 'a voz do aparelho tem 8 s para começar');
      startDeadlines[0].fn();
      const mute = await pending;
      flushVoice();
      assert.deepStrictEqual([mute.ok, mute.error], [false, 'device_voice_failed'], 'o toque não fica preso em "carregando"');
      assert.deepStrictEqual([voice().phase, voice().error], ['error', 'device_voice_failed']);
      assert.strictEqual(speechStops.length, stopsBeforeMute + 1, 'o motor mudo é mandado parar');
      speeches[before].options.onStart(); // um início atrasado não ressuscita a narração
      flushVoice();
      assert.strictEqual(voice().phase, 'error', 'início atrasado depois do prazo não toca');
    } finally {
      global.setTimeout = realSetTimeout;
      global.clearTimeout = realClearTimeout;
    }

    // e) a voz da Celeste quebrou no meio (2º trecho recusado): a do aparelho lê o resto
    server = async () => response(200, { body: waveBytes() });
    // mais de 800 letras: dois trechos (o servidor gera até 800 por pedido)
    const firstChunk = 'Eu caminho devagar pela praia ao amanhecer. '.repeat(18).trim();
    const secondChunk = 'No fim do dia eu agradeço o que mudou em mim.';
    const longText = `${firstChunk} ${secondChunk}`;
    let served = 0;
    server = async () => {
      served += 1;
      return served === 1 ? response(200, { body: waveBytes() }) : response(403, { json: { error: 'native_attestation_required' } });
    };
    before = speeches.length;
    const longResult = await personal(longText, 'manifestation:m1');
    flushVoice();
    assert.strictEqual(longResult.voice, 'cloud', 'o 1º trecho toca com a voz da Celeste');
    playerStatus.playing = true;
    playerStatus.playbackState = 'playing';
    flushVoice();
    playerStatus.playing = false;
    playerStatus.didJustFinish = true;
    playerStatus.playbackState = 'ended';
    flushVoice();
    await until(() => speeches.length === before + 1, 'a voz do aparelho assume o 2º trecho', flushVoice);
    assert.strictEqual(speeches[before].text, secondChunk, 'a voz do aparelho lê só o que faltava');
    playerStatus.didJustFinish = false;
    playerStatus.playbackState = 'idle';
    speeches[before].options.onStart();
    flushVoice();
    assert.strictEqual(voice().voice, 'device');
    speeches[before].options.onDone();
    flushVoice();
    assert.strictEqual(voice().lastCompletedPlaybackId, 'manifestation:m1', 'a história inteira conta como ouvida');

    // f) amostra de narrador que falha nunca vira voz do aparelho (a amostra é a voz da Celeste ou nada)
    before = speeches.length;
    const preview = await voice().playPreview('luma', 'pt', 'narrator-preview:luma:pt');
    flushVoice();
    assert.strictEqual(preview.ok, false, 'amostra quebrada: o erro de sempre');
    assert.strictEqual(speeches.length, before, 'amostra nunca cai na voz do aparelho');

    // g) no site a reserva não existe: a falha continua sendo o aviso honesto de ler o texto
    platform.OS = 'web';
    server = async () => response(503, { json: { error: 'spend_guard_unavailable' } });
    before = speeches.length;
    const web = await personal('Texto do site que não vira voz do aparelho.', 'reveal:web');
    flushVoice();
    assert.strictEqual(web.ok, false, 'site: a falha aparece');
    assert.strictEqual(speeches.length, before, 'site: nenhuma voz do aparelho');
    assert.strictEqual(voice().voice, null);
    platform.OS = 'android';
    voiceApp.unmount();
  });

  // ---------------------------------------------------------------------------------------------------------------
  // 3) usePersonalNarration + aceite no Android
  const confirmations = [];
  const savedProfiles = [];
  let answer = true;
  const voiceRequests = [];
  let voiceResult = null; // what the narration answers next (null: the Celeste voice plays)
  const narrationDouble = {
    phase: 'idle',
    activePlaybackId: null,
    prime() {},
    stop() {},
    playPersonal: async (request) => {
      voiceRequests.push(request);
      return voiceResult || { ok: true, playbackId: request.playbackId, voice: 'cloud' };
    },
  };
  const appState = {
    lang: 'pt',
    narration: { narratorId: 'rio' },
    profile: { name: 'Ana', age: '25-34' },
    manifestations: [],
  };
  const hookMocks = (flags) => ({
    ...base,
    'react-native': { Platform: platform },
    '../context/AppContext': { useApp: () => ({ state: appState, saveProfile: (patch) => savedProfiles.push(patch) }) },
    '../context/NarrationContext': { useNarration: () => narrationDouble },
    '../constants/narrators': narratorsMock,
    '../constants/releaseFeatures': { RELEASE_FEATURES: flags },
    '../services/generatePersonalizedScene': { redactThirdPartyNames: (text) => text, thirdPartyNames: () => [] },
    '../screens/onboarding/flow': { isUnder18Age: (age) => age === 'under18' },
    './confirm': {
      confirmAsync: async (request) => {
        confirmations.push(request);
        return answer;
      },
    },
  });
  // OS: a plataforma em que o módulo é montado (o Metro escolhe o aceite do Android só no Android)
  const hookFor = (flags, OS = 'android') => {
    platform.OS = OS;
    const { usePersonalNarration } = loadWith('utils/usePersonalNarration.js', hookMocks(flags));
    let hook = null;
    app.mount(() => {
      hook = usePersonalNarration();
      return null;
    }, {});
    return hook;
  };
  await section('3) narração pessoal e aceite', async () => {
    const androidVoice = hookFor(androidFlags);
    assert.strictEqual(androidVoice.personalNarrationAvailable, true, 'Android: a narração pessoal existe');
    const heard = await androidVoice.playPersonal({ text: 'Minha cena de hoje.', lang: 'pt', playbackId: 'reveal:m9' });
    assert.strictEqual(heard.ok, true, 'Android: ouvir funciona depois do aceite');
    assert.strictEqual(confirmations.length, 1, 'o aceite é pedido uma vez, no toque');
    const consentMessage = confirmations[0].message;
    assert.match(consentMessage, /ElevenLabs/, 'o aceite nomeia quem cria a voz');
    assert.match(consentMessage, /Cena-Âncora, suas visões e afirmações/, 'o aceite diz que a IA escreve os textos');
    assert.match(consentMessage, /Anthropic[\s\S]*OpenAI[\s\S]*Google Gemini/, 'o aceite nomeia quem escreve e traduz os textos');
    assert.match(consentMessage, /Nenhuma imagem é criada no app/, 'Android: o aceite diz que não há imagens');
    assert.match(
      consentMessage,
      /nomes cadastrados de filhos e de pessoas importantes ficam neste aparelho; evite nomes e dados confidenciais nos textos livres/,
      'Android: o aceite avisa, como o do site, que os nomes ficam no aparelho e para evitar nomes nos textos livres'
    );
    assert.match(consentMessage, /18 anos ou mais/, 'o aceite confirma 18+');
    assert.doesNotMatch(consentMessage, /imagens pessoais|sonhos/i, 'Android: o aceite não fala de imagens nem sonhos');
    assert.match(confirmations[0].title, /voz e os textos/, 'Android: o título fala da voz e dos textos');
    assert.ok(savedProfiles.length === 1 && savedProfiles[0].cloudNarrationConsent === true, 'o aceite fica guardado');
    assert.strictEqual(savedProfiles[0].cloudConsentVersion, CLOUD_CONSENT_VERSION, 'Android: guarda a versão do Android');
    assert.strictEqual(voiceRequests[0].narratorId, 'rio', 'toca a voz que ela escolheu');
    assert.strictEqual(voiceRequests[0].cloudConsentVersion, CLOUD_CONSENT_VERSION);
    // no site o aceite continua o mesmo (voz e imagens), com a versão do site
    confirmations.length = 0;
    savedProfiles.length = 0;
    await hookFor(webFlags, 'web').playPersonal({ text: 'Cena do site.', lang: 'pt', playbackId: 'reveal:w1' });
    assert.match(confirmations[0].message, /Google Gemini para criar imagens/, 'site: o aceite continua falando das imagens');
    assert.strictEqual(savedProfiles[0].cloudConsentVersion, WEB_CONSENT_VERSION, 'site: guarda a versão do site');
    // iPhone: o mesmo aceite dos apps (voz e textos, sem imagens), guardado com a versão dos apps
    confirmations.length = 0;
    savedProfiles.length = 0;
    voiceRequests.length = 0;
    const iosVoice = hookFor(iosFlags, 'ios');
    assert.strictEqual(iosVoice.personalNarrationAvailable, true, 'iPhone: a narração pessoal existe');
    const iosResult = await iosVoice.playPersonal({ text: 'Minha cena no iPhone.', lang: 'pt', playbackId: 'reveal:i1' });
    assert.strictEqual(iosResult.ok, true, 'iPhone: ouvir funciona depois do aceite');
    assert.strictEqual(confirmations.length, 1, 'iPhone: o aceite é pedido uma vez, no toque');
    assert.match(confirmations[0].title, /voz e os textos/, 'iPhone: o título fala da voz e dos textos');
    assert.match(confirmations[0].message, /ElevenLabs[\s\S]*Nenhuma imagem é criada no app/, 'iPhone: o mesmo texto do Android');
    assert.doesNotMatch(confirmations[0].message, /Android|Google Play/, 'o aceite dos apps não fala de uma loja só');
    assert.strictEqual(savedProfiles[0].cloudConsentVersion, CLOUD_CONSENT_VERSION, 'iPhone: guarda a versão dos apps');
    assert.strictEqual(voiceRequests[0].cloudConsentVersion, CLOUD_CONSENT_VERSION, 'iPhone: envia a versão dos apps');
  });

  // ---------------------------------------------------------------------------------------------------------------
  // 4) telas no Android
  const story = 'Eu acordo perto do mar. O café passa sem pressa e eu escolho a calma.';
  // o aceite dado no Android (voz + textos) e o do site (v2): no Android a v2 é o aceite antigo, só da voz
  const consentedProfile = {
    age: '25-34',
    cloudConsentVersion: CLOUD_CONSENT_VERSION,
    cloudPersonalization: true,
    cloudAdultConfirmed: true,
    cloudNarrationConsent: true,
    cloudDreamConsent: true,
  };
  const webConsentedProfile = { ...consentedProfile, cloudConsentVersion: WEB_CONSENT_VERSION };
  await section('4) telas', async () => {
    const RN = {
      View: 'View',
      Text: 'Text',
      TextInput: 'TextInput',
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      Switch: 'Switch',
      ActivityIndicator: 'ActivityIndicator',
      KeyboardAvoidingView: 'KeyboardAvoidingView',
      Linking: { openURL: async () => {} },
      StyleSheet: { create: (styles) => styles, hairlineWidth: 1 },
      Platform: platform,
      AppState: { addEventListener: () => ({ remove() {} }) },
      AccessibilityInfo: { isReduceMotionEnabled: () => Promise.resolve(false) },
      useWindowDimensions: () => ({ width: 400, height: 800 }),
      Animated: {
        Value: class {
          setValue() {}
          interpolate() {
            return 0;
          }
        },
        View: 'AnimatedView',
        spring: () => ({ start() {} }),
        timing: () => ({ start() {} }),
      },
    };
    const theme = new Proxy({ dark: false, spacing: {} }, { get: (target, key) => (key in target ? target[key] : '#123456') });
    const screenBase = {
      ...base,
      'react-native': RN,
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      'expo-haptics': {
        impactAsync: () => Promise.resolve(),
        notificationAsync: () => Promise.resolve(),
        selectionAsync: () => Promise.resolve(),
        ImpactFeedbackStyle: {},
        NotificationFeedbackType: {},
      },
      'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ bottom: 0 }) },
    };
    // o hook de verdade (bandeiras do Android) por cima de uma narração dublê: a tela mostra o que o Android oferece
    const realHook = (prefix) => ({
      [`${prefix}utils/usePersonalNarration`]: loadWith('utils/usePersonalNarration.js', {
        ...hookMocks(androidFlags),
        './useCloudMediaConsent': {
          useCloudMediaConsent: () => ({ ensureCloudMediaConsent: async () => ({ ok: true, profile: appState.profile }) }),
        },
      }),
    });

    // 4a) revelação: escolher a voz, "Ouvir minha cena" com a voz escolhida, denúncia de IA da cena
    const revealState = {
      ...appState,
      manifestations: [
        {
          id: 'm1',
          title: 'Viver perto do mar',
          story,
          affirmation: 'Eu escolho a paz.',
          anchorIdentity: 'Uma pessoa calma',
          anchorStep: 'Caminhar 5 minutos',
          anchorOpenedAt: '2026-10-01T10:00:00.000Z',
          category: 'Peace',
          lang: 'pt',
          visual: null,
          generation: { source: 'remote', model: 'm', promptVersion: 'v' },
          personalizedWith: [],
        },
      ],
    };
    voiceRequests.length = 0;
    const { default: RevealScreen } = loadWith('screens/onboarding/RevealScreen.js', {
      ...screenBase,
      ...realHook('../../'),
      './onboardingUI': { OnbScreen: 'OnbScreen', ContinueButton: 'ContinueButton', serifStyle: () => ({}) },
      '../../constants/brand': { ONB: new Proxy({}, { get: () => '#123456' }), SERIF: 'serif' },
      '../../utils/useT': { useT: () => ({ t: ptOnly, lang: 'pt' }) },
      '../../context/AppContext': {
        useApp: () => ({
          state: revealState,
          personalVisualStatus: {},
          ensurePersonalVisual: async () => ({ ok: false }),
          setNarrator() {},
          updateManifestation() {},
          markStoreReviewRequested() {},
        }),
      },
      '../../utils/useCloudMediaConsent': { useCloudMediaConsent: () => ({ withCloudMediaConsent: async () => ({}) }) },
      '../../components/CelestialTrace': esDefault('CelestialTrace'),
      '../../components/cenaViva/CenaViva': esDefault('CenaViva'),
      '../../components/cenaViva/imageSource': { imageUriForCenaViva: async () => 'scene.jpg' },
      '../../components/NarratorSelector': esDefault('NarratorSelector'),
      '../../components/AiContentReportAction': esDefault('AiContentReportAction'),
      '../../components/ShareSheet': { useShareSheet: () => ({ isOpen: false, sheet: null, open() {} }) },
      '../../constants/narrators': narratorsMock,
      '../../utils/storeReview': { maybeRequestStoreReview: async () => {} },
      '../../utils/readyScene': { pickReadyScene: () => ({ id: 'beach-Peace' }) },
      '../../utils/usePersonalVisual': { usePersonalVisual: () => null },
    });
    const reveal = app.mount(RevealScreen, { navigation: { replace() {}, reset() {} }, route: { params: { id: 'm1' } } });
    await until(() => reveal.where((node) => node.type === 'CenaViva'), 'cena da revelação', () => reveal.flush());
    assert.ok(reveal.where((node) => node.type === 'NarratorSelector'), 'Android: a revelação oferece a escolha da voz');
    const listen = reveal.where((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Ouvir minha cena');
    assert.ok(listen, 'Android: "Ouvir minha cena" aparece');
    const revealReport = reveal.where((node) => node.type === 'AiContentReportAction');
    assert.ok(revealReport, 'a revelação tem a denúncia de conteúdo de IA');
    assert.deepStrictEqual(
      {
        contentType: revealReport.props.contentType,
        contentRef: revealReport.props.contentRef,
        content: revealReport.props.content,
        lang: revealReport.props.lang,
      },
      { contentType: 'scene', contentRef: 'manifestation:m1:pt', content: story, lang: 'pt' },
      'a denúncia leva a história gerada que a voz conta'
    );
    await listen.props.onPress();
    assert.strictEqual(voiceRequests.length, 1, 'o toque pede a voz');
    assert.deepStrictEqual(
      [voiceRequests[0].narratorId, voiceRequests[0].playbackId],
      ['rio', 'reveal:m1'],
      'a cena toca na voz escolhida'
    );
    reveal.unmount();

    // 4b) Perfil no Android: a escolha da voz e um controle só da voz (o aceite dela não é apagado)
    const profileSaves = [];
    const consentAsks = [];
    let profileState = { lang: 'pt', name: 'Ana', mood: 'blossom', narration: { narratorId: 'rio' }, profile: consentedProfile };
    const profileMocks = (flags) => ({
      ...screenBase,
      '../context/AppContext': {
        useApp: () => ({
          state: profileState,
          loading: false,
          setName() {},
          setLang() {},
          setMood() {},
          setNarrator() {},
          saveProfile: (patch) => profileSaves.push(patch),
        }),
      },
      '../ui/theme': { useTheme: () => theme, useSetTheme: () => () => {} },
      '../utils/useT': { useT: () => ({ t: ptOnly, lang: 'pt' }) },
      '../utils/colors': { accentAt: () => '#123456', alpha: () => '#123456' },
      '../utils/confirm': { confirmAsync: async () => false },
      '../utils/useCloudMediaConsent': {
        useCloudMediaConsent: () => ({
          ensureCloudMediaConsent: async () => {
            consentAsks.push(true);
            return { ok: true };
          },
        }),
      },
      '../constants/brand': { APP_NAME: 'Celeste', APP_URL: 'https://celeste.example' },
      '../constants/releaseFeatures': { RELEASE_FEATURES: flags },
      '../constants/legal': { LEGAL_UPDATED: { pt: '', en: '' }, PRIVACY_SECTIONS: [], SUPPORT_EMAIL: 'a@b.c', TERMS_SECTIONS: [] },
      '../services/aiContentReports': { deleteAllAiContentReports: async () => ({ ok: true }) },
      '../components/NarratorSelector': esDefault('NarratorSelector'),
      './onboarding/flow': { isUnder18Age: (age) => age === 'under18' },
    });
    const { default: AndroidProfile } = loadWith('screens/ProfileScreen.js', profileMocks(androidFlags));
    const profile = app.mount(AndroidProfile, { navigation: { addListener: () => () => {}, canGoBack: () => true } });
    assert.ok(profile.where((node) => node.type === 'NarratorSelector'), 'Android: o Perfil oferece a escolha da voz');
    const cloudSwitch = profile.byTestID('profile-gemini-switch');
    assert.ok(cloudSwitch, 'Android: o Perfil tem o controle da voz e dos textos na nuvem (para desligar o que ela aceitou)');
    const switchCopy = `${cloudSwitch.props.accessibilityLabel} ${cloudSwitch.props.accessibilityHint}`;
    assert.match(switchCopy, /Voz e textos da Celeste na nuvem/, 'o controle diz que cobre a voz e os textos');
    assert.match(switchCopy, /ElevenLabs/, 'o controle diz quem cria a voz');
    assert.match(switchCopy, /Anthropic[\s\S]*Google Gemini/, 'o controle diz quem escreve os textos');
    assert.match(switchCopy, /Nenhuma imagem é criada no app/, 'Android: o controle diz que não há imagens');
    assert.doesNotMatch(switchCopy, /sonhos|cria imagens/i, 'Android: o controle não fala de imagens nem sonhos');
    assert.strictEqual(cloudSwitch.props.accessibilityState.checked, true, 'o aceite dado aparece ligado');
    assert.ok(
      !profileSaves.some((patch) => patch.cloudNarrationConsent === false),
      'Android: abrir o Perfil não apaga o aceite de voz e textos'
    );
    profileState = { ...profileState, profile: { age: '25-34' } };
    profile.update({});
    assert.match(
      profile.byTestID('profile-gemini-switch').props.accessibilityHint,
      /os que a IA já escreveu continuam com você/,
      'desligada: os textos que a IA já escreveu continuam com ela'
    );
    await profile.byTestID('profile-gemini-switch').props.onPress();
    assert.strictEqual(consentAsks.length, 1, 'ligar no Android pede o mesmo aceite (voz e textos) do "Ouvir"');
    profile.unmount();
    // o aceite antigo do Android (v2, só da voz) não cobre os textos: sai, e ela aceita de novo
    profileState = { ...profileState, profile: webConsentedProfile };
    profileSaves.length = 0;
    const oldConsentProfile = app.mount(AndroidProfile, { navigation: { addListener: () => () => {}, canGoBack: () => true } });
    assert.ok(
      profileSaves.some((patch) => patch.cloudNarrationConsent === false && patch.cloudPersonalization === false),
      'Android: o aceite antigo (só da voz) sai e o novo é pedido'
    );
    oldConsentProfile.unmount();
    // iPhone: o mesmo Perfil do Android (escolha da voz e controle de voz e textos); um aceite com a versão do site
    // não cobre o aceite dos apps: sai, e ela aceita de novo
    profileState = { ...profileState, profile: webConsentedProfile };
    profileSaves.length = 0;
    platform.OS = 'ios';
    const { default: IosProfile } = loadWith('screens/ProfileScreen.js', profileMocks(iosFlags));
    const iosProfile = app.mount(IosProfile, { navigation: { addListener: () => () => {}, canGoBack: () => true } });
    assert.ok(iosProfile.where((node) => node.type === 'NarratorSelector'), 'iPhone: o Perfil oferece a escolha da voz');
    const iosSwitch = iosProfile.byTestID('profile-gemini-switch');
    assert.ok(iosSwitch, 'iPhone: o Perfil tem o controle da voz e dos textos na nuvem');
    assert.match(iosSwitch.props.accessibilityLabel, /Voz e textos da Celeste na nuvem/, 'iPhone: o controle cobre a voz e os textos');
    assert.ok(profileSaves.some((patch) => patch.cloudNarrationConsent === false), 'iPhone: aceite com a versão do site sai');
    iosProfile.unmount();
    platform.OS = 'android';

    // 4c) despertar no Android: com o aceite, a voz da Celeste; a denúncia de IA do item que toca
    const wakeItem = {
      kind: 'anchor',
      id: 'anchor:m1',
      title: 'Cena-Âncora',
      text: story,
      lang: 'pt',
      category: 'Peace',
      visualKey: null,
      manifestationId: 'm1',
    };
    voiceRequests.length = 0;
    let wakeProfile = consentedProfile;
    let wakeItems = [wakeItem];
    const wakeSpeeches = [];
    const { default: WakeSequenceScreen } = loadWith('screens/WakeSequenceScreen.js', {
      ...screenBase,
      ...realHook('../'),
      'expo-speech': { speak: (text) => wakeSpeeches.push(text), stop: () => Promise.resolve() },
      'expo-keep-awake': { activateKeepAwakeAsync: () => Promise.resolve(), deactivateKeepAwake() {} },
      '@react-navigation/native': {
        useIsFocused: () => true,
        useNavigation: () => ({ canGoBack: () => true, goBack() {}, navigate() {} }),
      },
      '../components/CelestialTrace': esDefault('CelestialTrace'),
      '../components/PrimaryButton': esDefault('PrimaryButton'),
      '../components/NarratedScene': esDefault('NarratedScene'),
      '../components/AiContentReportAction': esDefault('AiContentReportAction'),
      '../components/cenaViva/imageSource': { imageUriForCenaViva: async () => 'scene.jpg' },
      '../constants/brand': { SERIF: 'serif' },
      // the track of the daily session (an MP3 require): only the tap on "7-minute session" at the end reads it
      '../constants/sessionMusic': { sessionTrackFor: () => 'aurora' },
      '../context/AppContext': { useApp: () => ({ state: { ...appState, profile: wakeProfile } }) },
      '../ui/theme': { useTheme: () => theme },
      '../utils/colors': { accentAt: () => '#123456', alpha: () => '#123456' },
      '../utils/readyScene': { pickReadyScene: () => ({ id: 'beach-Peace' }) },
      '../utils/useCloudMediaConsent': { hasUnifiedCloudMediaConsent: (profileValue) => profileValue?.cloudNarrationConsent === true },
      '../utils/usePersonalVisual': { usePersonalVisual: () => null },
      '../utils/useT': { useT: () => ({ t: ptOnly, lang: 'pt' }) },
      '../utils/wakeSequence': { wakeSequenceItemsForState: () => wakeItems },
    });
    const startWake = () => {
      const screen = app.mount(WakeSequenceScreen, {});
      const trace = screen.where((node) => node.type === 'CelestialTrace');
      trace.props.onFinalStar();
      trace.props.onComplete();
      screen.flush();
      return screen;
    };
    const wake = startWake();
    await until(() => voiceRequests.length === 1, 'Android com o aceite: o despertar usa a voz da Celeste', () => wake.flush());
    const wakeReport = wake.where((node) => node.type === 'AiContentReportAction');
    assert.ok(wakeReport, 'o despertar tem a denúncia de conteúdo de IA');
    assert.deepStrictEqual(
      [wakeReport.props.contentType, wakeReport.props.content, wakeReport.props.contentRef],
      ['scene', story, 'manifestation:m1:pt'],
      'a denúncia leva o que a voz está dizendo'
    );
    assert.ok(!wake.byTestID('wake-device-voice-notice'), 'voz da Celeste tocando: sem aviso de voz do aparelho');
    wake.unmount();

    // com o aceite, a voz da Celeste não tocou (aqui: a sessão de áudio falhou) e a voz do aparelho lê: a tela diz,
    // nunca uma troca calada da voz que ela escolheu (regra do portão de privacidade da voz)
    const deviceVoiceNotice = 'A voz escolhida não está disponível agora. Quem lê é a voz do aparelho.';
    voiceResult = { ok: false, error: 'audio_session_unavailable' };
    wakeSpeeches.length = 0;
    const secondWakeItem = { kind: 'affirmation', id: 'a2', title: 'Afirmação', text: 'Eu escolho a calma.', lang: 'pt' };
    wakeItems = [wakeItem, secondWakeItem];
    const swappedWake = startWake();
    await until(() => wakeSpeeches.includes(story), 'despertar: a voz do aparelho assume', () => swappedWake.flush());
    assert.strictEqual(
      textOf(swappedWake.byTestID('wake-device-voice-notice')),
      deviceVoiceNotice,
      'despertar: a troca para a voz do aparelho é dita na tela'
    );
    // depois da quebra os próximos itens seguem na voz do aparelho: o aviso continua
    swappedWake.byTestID('wake-next').props.onPress();
    swappedWake.flush();
    assert.ok(wakeSpeeches.includes(secondWakeItem.text), 'despertar: o próximo item segue na voz do aparelho');
    assert.ok(swappedWake.byTestID('wake-device-voice-notice'), 'despertar: o próximo item na voz do aparelho mantém o aviso');
    swappedWake.unmount();
    voiceResult = null;
    wakeItems = [wakeItem];
    // sem o aceite o despertar sempre leu com a voz do aparelho: não houve troca, então não há aviso
    wakeProfile = { age: '25-34' };
    wakeSpeeches.length = 0;
    const localWake = startWake();
    await until(() => wakeSpeeches.includes(story), 'despertar sem aceite: voz do aparelho', () => localWake.flush());
    assert.ok(!localWake.byTestID('wake-device-voice-notice'), 'despertar sem aceite: nada foi trocado, sem aviso');
    localWake.unmount();

    // 4f) prática do Plano Celeste: igual ao despertar
    const visionStory = 'Eu caminho pela praia ao amanhecer e respiro devagar.';
    const practiceAffirmations = [{ id: 'aff-1', text: 'Eu escolho a calma.', lang: 'pt' }];
    const practiceVisions = [{ id: 'vision-1', title: 'Praia', story: visionStory, lang: 'pt', category: 'Peace' }];
    const practicePlanValue = {
      slots: [{ id: 'slot-1', enabled: true, affirmationId: 'aff-1', visionId: 'vision-1' }],
      receipts: [],
    };
    let practiceProfile = consentedProfile;
    const practiceSpeeches = [];
    let practiceSpeech = null; // the options of the last device-voice reading (onDone ends it)
    const { default: PracticeRitualScreen } = loadWith('screens/PracticeRitualScreen.js', {
      ...screenBase,
      ...realHook('../'),
      'expo-speech': {
        speak: (text, options) => {
          practiceSpeech = options;
          practiceSpeeches.push(text);
        },
        stop: () => Promise.resolve(),
        maxSpeechInputLength: 4000,
      },
      '@react-navigation/native': {
        useIsFocused: () => true,
        useNavigation: () => ({ canGoBack: () => true, goBack() {}, navigate() {}, replace() {} }),
        useRoute: () => ({ params: { slotId: 'slot-1' } }),
      },
      '../ui/kit': { Button: 'Button', Card: 'Card', EmptyState: 'EmptyState', Header: 'Header', Screen: 'Screen' },
      '../ui/theme': { useTheme: () => theme },
      '../context/AppContext': {
        useApp: () => ({ state: { ...appState, profile: practiceProfile }, completePracticePlanSlot: () => true }),
      },
      '../constants/releaseFeatures': { RELEASE_FEATURES: androidFlags },
      '../components/AiContentReportAction': esDefault('AiContentReportAction'),
      '../components/GradientCover': esDefault('GradientCover'),
      '../components/ShareSheet': { useShareSheet: () => ({ isOpen: false, sheet: null, open() {} }) },
      '../utils/useT': { useT: () => ({ t: ptOnly, lang: 'pt' }) },
      '../utils/date': { todayISO: () => '2026-10-21' },
      '../utils/personalAffirmations': { personalAffirmationsForState: () => practiceAffirmations },
      '../utils/personalJourney': { personalVisionOptionsForState: () => practiceVisions },
      '../utils/useCloudMediaConsent': { hasUnifiedCloudMediaConsent: (profileValue) => profileValue?.cloudNarrationConsent === true },
      '../utils/practicePlan': { normalizePracticePlan: () => practicePlanValue, practiceContentFingerprint: () => 'fp-1' },
      '../utils/speechMatch': { evaluateSpeechMatch: () => ({ score: 0 }) },
      '../services/practiceSpeech': {
        cancel: async () => {},
        getCapability: async () => ({}),
        recognize: async () => ({}),
        requestPermission: async () => ({}),
      },
      '../services/practicePlanReminders': { snoozePracticePlanReminder: async () => ({ ok: true }) },
    });
    const listenToVision = async () => {
      const screen = app.mount(PracticeRitualScreen, {});
      await screen.byTestID('practice-play-full-vision').props.onPress();
      screen.flush();
      return screen;
    };
    voiceRequests.length = 0;
    const cloudPractice = await listenToVision();
    assert.strictEqual(voiceRequests.length, 1, 'prática com o aceite: pede a voz da Celeste');
    assert.deepStrictEqual(practiceSpeeches, [], 'prática: com a voz da Celeste a do aparelho fica calada');
    assert.ok(!cloudPractice.byTestID('practice-device-voice-notice'), 'prática com a voz da Celeste: sem aviso');
    // a narração quebra no meio: a voz do aparelho lê a visão, com o aviso
    narrationDouble.error = 'device_voice_failed';
    await until(() => practiceSpeeches.includes(visionStory), 'prática: quebra no meio', () => cloudPractice.flush());
    assert.ok(cloudPractice.byTestID('practice-device-voice-notice'), 'prática: a troca no meio da narração é dita na tela');
    delete narrationDouble.error;
    cloudPractice.unmount();
    // a voz da Celeste ficou pronta mas não começou sozinha (navegador sem o toque): a do aparelho lê, com o aviso
    practiceSpeeches.length = 0;
    voiceResult = { ok: true, ready: true, voice: 'cloud' };
    const readyPractice = await listenToVision();
    assert.deepStrictEqual(practiceSpeeches, [visionStory], 'prática: voz pronta sem início, a do aparelho lê');
    assert.ok(readyPractice.byTestID('practice-device-voice-notice'), 'prática: essa troca também é dita na tela');
    readyPractice.unmount();
    practiceSpeeches.length = 0;
    voiceResult = { ok: false, error: 'audio_session_unavailable' };
    const swappedPractice = await listenToVision();
    assert.deepStrictEqual(practiceSpeeches, [visionStory], 'prática: a voz do aparelho lê a visão');
    assert.strictEqual(
      textOf(swappedPractice.byTestID('practice-device-voice-notice')),
      deviceVoiceNotice,
      'prática: a troca para a voz do aparelho é dita na tela'
    );
    practiceSpeech.onDone();
    swappedPractice.flush();
    assert.ok(!swappedPractice.byTestID('practice-device-voice-notice'), 'prática: a voz do aparelho terminou, o aviso sai');
    swappedPractice.unmount();
    voiceResult = null;
    practiceProfile = { age: '25-34' };
    practiceSpeeches.length = 0;
    const localPractice = await listenToVision();
    assert.deepStrictEqual(practiceSpeeches, [visionStory], 'prática sem aceite: voz do aparelho');
    assert.ok(!localPractice.byTestID('practice-device-voice-notice'), 'prática sem aceite: nada foi trocado, sem aviso');
    localPractice.unmount();

    // a prática mostra a visão E a afirmação geradas: cada uma tem a própria denúncia de IA (a frase que ela mesma
    // escreveu não é conteúdo de IA, então não tem)
    const reportsOn = (screen) =>
      screen
        .all((node) => node.type === 'AiContentReportAction')
        .map((node) => ({
          contentType: node.props.contentType,
          contentRef: node.props.contentRef,
          content: node.props.content,
        }));
    practiceAffirmations[0] = { ...practiceAffirmations[0], source: 'manifestation' };
    const generatedPractice = app.mount(PracticeRitualScreen, {});
    assert.deepStrictEqual(
      reportsOn(generatedPractice),
      [
        { contentType: 'vision', contentRef: 'vision:vision-1:pt', content: visionStory },
        { contentType: 'affirmation', contentRef: 'affirmation:aff-1:pt', content: 'Eu escolho a calma.' },
      ],
      'prática: a visão e a afirmação geradas podem ser denunciadas ali mesmo'
    );
    generatedPractice.unmount();
    practiceAffirmations[0] = { ...practiceAffirmations[0], source: 'custom' };
    const ownPhrasePractice = app.mount(PracticeRitualScreen, {});
    assert.deepStrictEqual(
      reportsOn(ownPhrasePractice).map((report) => report.contentType),
      ['vision'],
      'prática: a frase que ela escreveu não vira denúncia de IA'
    );
    ownPhrasePractice.unmount();
    practiceAffirmations[0] = { ...practiceAffirmations[0], source: 'manifestation' };

    // 4e) criar uma manifestação no Android: com o aceite (voz e textos) a cena é escrita pela IA como no site; sem
    //     decisão, a Home pede o aceite do Android na mesma hora que o site pede o dele, e a resposta fica guardada
    //     (recusou: a cena nasce no aparelho e a pergunta não volta); no iPhone, sem nuvem nenhuma, o que sobrou sai
    async function createManifestationOn(flags, OS, homeProfile, answer = true) {
      const saves = [];
      const created = [];
      const prompts = [];
      platform.OS = OS;
      const { default: HomeScreen } = loadWith('screens/HomeScreen.js', {
        ...screenBase,
        'react-native': { ...RN, TouchableOpacity: 'TouchableOpacity', Keyboard: { dismiss() {} } },
        '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => null } },
        '@react-navigation/native': { useIsFocused: () => true, useNavigation: () => ({ navigate() {} }) },
        '../ui/kit': { Screen: 'Screen', Header: 'Header', Card: 'Card', EmptyState: 'EmptyState', Button: 'Button' },
        '../ui/theme': { useTheme: () => theme },
        '../context/AppContext': {
          useApp: () => ({
            state: { lang: 'pt', name: 'Ana', manifestations: [], profile: homeProfile, morningRitual: {}, practicePlan: {} },
            loading: false,
            derived: { streak: 0 },
            addManifestation: async (data) => {
              created.push(data);
              return null;
            },
            togglePractice() {},
            saveProfile: (patch) => saves.push(patch),
          }),
        },
        '../constants/content': { CATEGORIES: [], categoryMeta: () => ({ accent: 0, icon: 'leaf' }) },
        // the session card (music and voice unlocked in its tap): no card here, no manifestations
        '../constants/sessionMusic': { sessionTrackFor: () => 'aurora' },
        '../context/NarrationContext': { useNarration: () => ({}) },
        '../constants/brand': { APP_NAME: 'Celeste' },
        '../constants/releaseFeatures': { RELEASE_FEATURES: flags },
        // A Home só pergunta o modo do despertar para o rótulo do cartão ("Despertador ativo" x "Lembrete").
        '../services/affirmationAlarm': { wakeModeForPlatform: (device) => (device.OS === 'android' ? 'reminder' : 'alarm') },
        '../constants/i18n': { txt: (value) => (value && value.pt) || value, tr: (value) => value.pt, detectLang: () => 'pt' },
        '../utils/colors': { accentAt: () => '#123456', alpha: () => '#123456' },
        '../utils/date': { todayISO: () => '2026-10-21' },
        '../utils/confirm': {
          confirmAsync: async (request) => {
            prompts.push(request);
            return answer;
          },
        },
        '../utils/useT': { useT: () => ({ t: ptOnly, lang: 'pt' }) },
        './onboarding/flow': { isUnder18Age: () => false },
        '../utils/dailyRitual': { selectDailyRitual: () => null },
        '../utils/practicePlan': { currentPracticeSlot: () => null, practiceSlotsInDayOrder: () => [] },
        '../utils/wakeSequence': { wakeSequenceItemsForState: () => [] },
        '../components/GradientCover': esDefault('GradientCover'),
        '../components/CelesteMascot': esDefault('CelesteMascot'),
        '../components/ManifestCard': esDefault('ManifestCard'),
        '../components/SectionHeading': esDefault('SectionHeading'),
      });
      const home = app.mount(HomeScreen, {});
      const field = () => home.where((node) => node.type === 'TextInput' && node.props.onSubmitEditing);
      field().props.onChangeText('Viver perto do mar');
      home.flush();
      await field().props.onSubmitEditing();
      home.unmount();
      platform.OS = 'android';
      return { saves, created, prompts };
    }
    const androidHome = await createManifestationOn(androidFlags, 'android', consentedProfile);
    assert.strictEqual(androidHome.created.length, 1, 'a manifestação é criada');
    assert.deepStrictEqual(
      [
        androidHome.created[0].profile.cloudPersonalization,
        androidHome.created[0].profile.cloudAdultConfirmed,
        androidHome.created[0].profile.cloudConsentVersion,
      ],
      [true, true, CLOUD_CONSENT_VERSION],
      'Android com o aceite: a cena nova é escrita pela IA, como no site'
    );
    assert.deepStrictEqual(androidHome.prompts, [], 'Android com o aceite: nada é perguntado de novo');
    assert.ok(
      !androidHome.saves.some((patch) => patch.cloudNarrationConsent === false),
      'Android: criar uma manifestação não apaga o aceite'
    );
    const androidAsked = await createManifestationOn(androidFlags, 'android', { age: '25-34' });
    assert.strictEqual(androidAsked.prompts.length, 1, 'Android sem decisão: a Home pede o aceite ao criar o desejo, como o site');
    assert.match(androidAsked.prompts[0].title, /voz e os textos/, 'Android: a Home pede o aceite do Android (voz e textos)');
    assert.match(androidAsked.prompts[0].message, /Nenhuma imagem é criada no app/, 'Android: o pedido da Home não fala de imagens');
    assert.deepStrictEqual(
      [androidAsked.created[0].profile.cloudPersonalization, androidAsked.created[0].profile.cloudConsentVersion],
      [true, CLOUD_CONSENT_VERSION],
      'Android: aceitou na Home, a cena nova é escrita pela IA com o aceite do Android'
    );
    const androidDeclined = await createManifestationOn(androidFlags, 'android', { age: '25-34' }, false);
    assert.strictEqual(androidDeclined.created[0].profile.cloudPersonalization, false, 'Android: recusou, a cena nasce no aparelho');
    assert.ok(
      androidDeclined.saves.some(
        (patch) => patch.cloudConsentVersion === CLOUD_CONSENT_VERSION && patch.cloudPersonalization === false
      ),
      'Android: a recusa fica guardada'
    );
    const androidDecided = await createManifestationOn(androidFlags, 'android', {
      age: '25-34',
      cloudConsentVersion: CLOUD_CONSENT_VERSION,
      cloudPersonalization: false,
    });
    assert.deepStrictEqual(androidDecided.prompts, [], 'Android com a recusa guardada: a Home não pergunta de novo');
    assert.strictEqual(androidDecided.created[0].profile.cloudPersonalization, false, 'Android com a recusa: a cena nasce no aparelho');
    // iPhone: com o aceite da versão do site, a Home pede o aceite dos apps (voz e textos) e, aceito, a IA escreve a cena
    const iosHome = await createManifestationOn(iosFlags, 'ios', webConsentedProfile);
    assert.strictEqual(iosHome.prompts.length, 1, 'iPhone: a Home pede o aceite dos apps ao criar o desejo');
    assert.match(iosHome.prompts[0].title, /voz e os textos/, 'iPhone: o pedido da Home fala da voz e dos textos');
    assert.match(iosHome.prompts[0].message, /Nenhuma imagem é criada no app/, 'iPhone: o pedido da Home não fala de imagens');
    assert.deepStrictEqual(
      [iosHome.created[0].profile.cloudPersonalization, iosHome.created[0].profile.cloudConsentVersion],
      [true, CLOUD_CONSENT_VERSION],
      'iPhone: aceitou na Home, a cena nova é escrita pela IA com o aceite dos apps'
    );
    const iosDeclined = await createManifestationOn(iosFlags, 'ios', { age: '25-34' }, false);
    assert.strictEqual(iosDeclined.created[0].profile.cloudPersonalization, false, 'iPhone: recusou, a cena nasce no aparelho');

    // 4f) a denúncia não leva os nomes guardados (como a narração): a prévia e o envio saem sem os nomes dos filhos e
    //     das pessoas importantes, mesmo num texto montado no aparelho ou editado por ela
    const sentReports = [];
    const { default: ReportAction } = loadWith('components/AiContentReportAction.js', {
      ...screenBase,
      '../ui/theme': { useTheme: () => theme },
      '../context/AppContext': {
        useApp: () => ({ state: { profile: { kids: [{ name: 'Lia', age: '6' }], people: [{ name: 'Bia', relation: 'irmã' }] } } }),
      },
      '../utils/colors': { alpha: () => '#123456' },
      '../services/aiContentReports': {
        normalizeAiReportEvidenceText: (text) => String(text || ''),
        submitAiContentReport: async (payload) => sentReports.push(payload),
      },
    });
    const reportAction = app.mount(ReportAction, {
      contentType: 'vision',
      contentRef: 'vision:m1:vision:Love:pt',
      content: 'Lia corre na areia enquanto Bia ri, e você respira devagar.',
      lang: 'pt',
    });
    reportAction.byTestID('ai-report-open-vision').props.onPress();
    reportAction.flush();
    const reportPreview = reportAction.all((node) => node.type === 'Text').map(textOf).join(' ');
    assert.match(reportPreview, /uma pessoa próxima corre na areia enquanto uma pessoa próxima ri/, 'a prévia mostra o texto sem os nomes');
    assert.doesNotMatch(reportPreview, /\b(Lia|Bia)\b/, 'a prévia não mostra os nomes guardados');
    reportAction.byTestID('ai-report-reason-other').props.onPress();
    reportAction.flush();
    await reportAction.byTestID('ai-report-submit').props.onPress();
    assert.strictEqual(sentReports.length, 1, 'a denúncia é enviada');
    assert.doesNotMatch(sentReports[0].content, /\b(Lia|Bia)\b/, 'o texto enviado não leva os nomes guardados');
    assert.match(sentReports[0].content, /uma pessoa próxima corre na areia/, 'o texto enviado é o mesmo da prévia');
    reportAction.unmount();

    // 4d) toda tela que toca a voz gerada (playPersonal) oferece a denúncia de IA, com um tipo aceito pelo servidor
    const allowedTypes = new Set(['scene', 'dream', 'vision', 'affirmation']);
    const screenFiles = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const relative = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(relative);
        else if (entry.name.endsWith('.js')) screenFiles.push(relative);
      }
    };
    walk('screens');
    const narrationSurfaces = screenFiles.filter((file) => /\bplayPersonal\s*\(/.test(read(file)));
    reportSurfaces = narrationSurfaces.length;
    for (const required of [
      'screens/AffirmationsScreen.js',
      'screens/DailyRitualScreen.js',
      'screens/ManifestationScreen.js',
      'screens/MorningRitualScreen.js',
      'screens/PracticeRitualScreen.js',
      'screens/VisionPlayerScreen.js',
      'screens/VisionsScreen.js',
      'screens/WakeSequenceScreen.js',
      'screens/onboarding/RevealScreen.js',
    ]) {
      assert.ok(narrationSurfaces.includes(required), `tela com voz não encontrada: ${required}`);
    }
    for (const file of narrationSurfaces) {
      const source = read(file);
      assert.match(source, /import AiContentReportAction from '(?:\.\.\/)+components\/AiContentReportAction'/, `${file}: importa a denúncia`);
      const uses = [...source.matchAll(/<AiContentReportAction\b[\s\S]*?\/>/g)].map((match) => match[0]);
      assert.ok(uses.length > 0, `${file}: a voz gerada toca aqui e falta a denúncia de IA`);
      for (const use of uses) {
        const expression = (/contentType=(\{[^}]*\}|"[^"]*")/.exec(use) || [])[1] || '';
        const types = [...expression.matchAll(/["']([a-z-]+)["']/g)].map((match) => match[1]);
        assert.ok(types.some((type) => allowedTypes.has(type)), `${file}: contentType aceito pelo servidor`);
      }
    }
    // A sessão diária: os textos do dia podem ser da IA ou do próprio aparelho (sem consentimento, ou com o servidor
    // fora). A denúncia aparece quando o texto que tocou foi escrito pela IA, e só então (texto do aparelho não é
    // conteúdo de IA). O comportamento é provado montando a tela em scripts/verificar-sessao-diaria.js.
    const sessionScreen = read('screens/SessionScreen.js');
    const reportAt = sessionScreen.indexOf('<AiContentReportAction');
    assert.match(sessionScreen, /const heard = [^;]*\.source === 'ai'[^;]*;/, 'sessão diária: a denúncia depende de o texto ser da IA');
    assert.match(sessionScreen.slice(Math.max(0, reportAt - 80), reportAt), /\{written \? \(\s*$/, 'sessão diária: a denúncia aparece com o texto da IA que tocou');
  });

  // ---------------------------------------------------------------------------------------------------------------
  // 5) AppContext de verdade: no Android, com o aceite (voz e textos), a Cena-Âncora e as visões/afirmações são escritas
  //    pela IA e a cena é traduzida quando ela troca o idioma; imagens e Espelho Vivo continuam fora. Sem a verificação
  //    do Google (ou com a recusa do servidor), a suíte local 6+6 continua, sem erro na cara dela.
  await section('5) textos com IA no Android, imagens fora', async () => {
    const { createPersonalContentSuite } = require('../utils/personalContentSuite');
    const crypto = require('crypto');
    const anchorTitle = 'Viver perto do mar';
    const storedAnchor = {
      id: 'm1',
      title: anchorTitle,
      story,
      affirmation: 'Eu escolho a paz.',
      category: 'Peace',
      lang: 'pt',
      origin: 'onboarding-anchor',
      createdAt: '2026-10-01',
      // one practice day: a new memory the Living Mirror could evolve from (where it exists)
      sessions: ['2026-10-01'],
      evidence: [],
      goalDays: 21,
      generation: { source: 'local', promptVersion: 'local-interpreted-v2' },
    };
    const serviceMocks = (flags, extra = {}) => ({
      ...base,
      'react-native': { Platform: platform, AppState: { addEventListener: () => ({ remove() {} }) } },
      '../constants/narrators': narratorsMock,
      './narrators': narratorsMock,
      '../constants/releaseFeatures': { RELEASE_FEATURES: flags },
      '../services/personalVisualStorage': {
        acquirePersonalVisual: async () => null,
        clearPersonalVisuals: async () => {},
        createPersonalVisualCacheKey: () => 'k',
        deletePersonalVisual: async () => {},
        isPersonalVisualCacheKey: () => false,
        savePersonalVisual: async () => {},
      },
      '../services/communityStories': {
        beginCommunityDataReset: async () => {},
        cancelCommunityDataReset: async () => {},
        exportLocalCommunityStoriesForBackup: async () => [],
        finishCommunityDataReset: async () => {},
        restoreLocalCommunityStoriesFromBackup: async () => {},
        validateLocalCommunityStoriesBackup: () => true,
      },
      '../services/dailyRitualReminder': {
        cancelDailyRitualReminder: async () => {},
        cancelOrphanedDailyRitualReminders: async () => {},
      },
      '../services/practicePlanReminders': { cancelPracticePlanReminders: async () => ({ ok: true }) },
      '../services/affirmationAlarm': {
        cancelAffirmationAlarm: async () => ({ ok: true }),
        getAffirmationAlarmCapability: async () => null,
      },
      ...extra,
    });
    const settle = async (provider) => {
      for (let i = 0; i < 12; i++) {
        await tick();
        provider.flush();
      }
    };
    // monta o AppProvider de verdade com o estado guardado; devolve o contexto e quem foi chamado
    // `storage` (optional): the same AsyncStorage across launches; the saved state is written only when it is empty
    async function mountApp({ flags, OS = 'android', profile, extra, anchor = storedAnchor, storage = new Map() }) {
      platform.OS = OS;
      const stored = { lang: 'pt', onboarded: true, anchorSceneId: 'm1', profile: { name: 'Ana', ...profile }, manifestations: [anchor] };
      if (!storage.has('@stella_state_v2')) storage.set('@stella_state_v2', JSON.stringify(stored));
      const asyncStorage = {
        getItem: async (key) => (storage.has(key) ? storage.get(key) : null),
        setItem: async (key, value) => storage.set(key, value),
        removeItem: async (key) => storage.delete(key),
        multiRemove: async (keys) => keys.forEach((key) => storage.delete(key)),
      };
      const { AppProvider } = loadWith('context/AppContext.js', {
        ...serviceMocks(flags, extra),
        '@react-native-async-storage/async-storage': { __esModule: true, default: asyncStorage },
      });
      const provider = app.mount(AppProvider, { children: null });
      const context = () => provider.where((node) => node.type === 'ContextProvider').props.value;
      await until(() => context().state, 'estado carregado', () => provider.flush());
      await settle(provider);
      return { provider, context };
    }

    // 5a) quem é chamado: com o aceite do Android, cena + suíte, a cena de uma manifestação nova e a tradução ao trocar
    //     o idioma; imagem nunca
    async function cloudCallsFor(flags, OS, profile, anchor) {
      const calls = { scene: 0, suite: 0, newScene: 0, visual: 0, translate: 0 };
      const never = () => new Promise(() => {});
      const { provider, context } = await mountApp({
        flags,
        OS,
        profile,
        anchor,
        extra: {
          '../services/generatePersonalizedScene': {
            generatePersonalizedScene: (request) => {
              calls.scene += 1;
              if (request.includeJourneySuite === true) calls.suite += 1;
              if (request.desire === 'Uma rotina criativa') calls.newScene += 1;
              return never();
            },
          },
          '../services/generatePersonalizedVisual': {
            generatePersonalizedVisual: () => {
              calls.visual += 1;
              return never();
            },
          },
          '../services/translateManifestationScene': {
            translateManifestationScene: () => {
              calls.translate += 1;
              return never();
            },
          },
        },
      });
      void context().ensurePersonalVisual('m1', { force: true });
      await settle(provider);
      const visualStatus = context().personalVisualStatus.m1 || null;
      // uma manifestação nova (Home): a cena dela também é escrita pela IA onde os textos com IA existem
      await context().addManifestation({ title: 'Uma rotina criativa', category: 'Career', lang: 'pt' });
      await settle(provider);
      // o Espelho Vivo (um capítulo novo da cena) só existe onde a nuvem paga existe: no site ele começa a gerar
      const mirror = await Promise.race([
        context().evolveManifestation('m1'),
        new Promise((resolve) => setTimeout(() => resolve('started'), 50)),
      ]);
      // trocar o idioma traduz a cena na nuvem onde os textos com IA existem (a tradução começa 350 ms depois)
      context().setLang('en');
      provider.flush();
      await new Promise((resolve) => setTimeout(resolve, 500));
      provider.flush();
      provider.unmount();
      platform.OS = 'android';
      return { calls, visualStatus, mirror };
    }
    const androidCloud = await cloudCallsFor(androidFlags, 'android', consentedProfile);
    assert.deepStrictEqual(
      {
        scene: androidCloud.calls.scene,
        suite: androidCloud.calls.suite,
        newScene: androidCloud.calls.newScene,
        visual: androidCloud.calls.visual,
      },
      { scene: 2, suite: 1, newScene: 1, visual: 0 },
      'Android com o aceite: a Cena-Âncora com a suíte 6+6 uma vez e a cena nova pela IA; imagem nunca'
    );
    assert.ok(androidCloud.calls.translate > 0, 'Android com o aceite: trocar o idioma traduz a cena escrita pela IA');
    assert.strictEqual(androidCloud.visualStatus, null, 'Android: nada de "Ativar minha imagem" para o que o app não faz');
    assert.deepStrictEqual(
      androidCloud.mirror,
      { ok: false, error: 'cloud_consent_required' },
      'Android: o Espelho Vivo continua fora (o aceite de voz e textos não o abre)'
    );
    // a Âncora já escrita pela IA com a suíte ainda local (por exemplo, o aceite veio depois): a suíte 6+6 é pedida
    const remoteSceneAnchor = { ...storedAnchor, generation: { source: 'celeste-ai', promptVersion: 'celeste-scene-v7' } };
    const suiteOnly = await cloudCallsFor(androidFlags, 'android', consentedProfile, remoteSceneAnchor);
    assert.strictEqual(suiteOnly.calls.suite, 1, 'Android com o aceite: a suíte 6+6 da Âncora é escrita pela IA');
    const oldConsent = await cloudCallsFor(androidFlags, 'android', webConsentedProfile);
    assert.deepStrictEqual(
      oldConsent.calls,
      { scene: 0, suite: 0, newScene: 0, visual: 0, translate: 0 },
      'Android com o aceite antigo (só da voz): nenhum texto vai para a nuvem até ela aceitar de novo'
    );
    const webCloud = await cloudCallsFor(webFlags, 'web', webConsentedProfile);
    assert.ok(
      webCloud.calls.scene > 0 && webCloud.calls.newScene === 1 && webCloud.calls.visual > 0 && webCloud.calls.translate > 0,
      `site com o aceite: cena, imagem e tradução em nuvem seguem (${JSON.stringify(webCloud.calls)})`
    );
    assert.strictEqual(webCloud.mirror, 'started', 'site: o Espelho Vivo segue gerando o capítulo novo');

    // 5b) o caminho inteiro no Android: AppContext → generatePersonalizedScene → celesteApiSession (sessão, token do
    //     Google amarrado à operação 'scene' e ao corpo) → servidor; a resposta vira a cena e a suíte da Âncora
    const remoteStory = 'Imagine a maré baixando devagar enquanto você escolhe, sem pressa, o próximo gesto possível.';
    // a suite da v2 congelada tem o formato 1 do servidor (com a moldura): faz as vezes da resposta da IA
    const localSuite = require('../utils/personalContentSuiteV2').createPersonalContentSuite({ desire: anchorTitle, profile: { name: 'Ana' }, lang: 'pt' });
    const remoteSuite = {
      ...localSuite,
      visions: localSuite.visions.map((item) => ({ ...item, title: `IA: ${item.title}` })),
      affirmations: localSuite.affirmations.map((item) => ({ ...item, text: `${item.text} Escrito para mim.` })),
    };
    const sha256Hex = (value) => crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
    // `act` (optional): what she does herself after the launch (a new desire, a language switch); `OS: 'ios'`: the same
    // launch on the iPhone (there `projectNumber` only says the device check is available: App Attest)
    async function androidTextsWith({ projectNumber, server, storage, anchor: launchAnchor, act, OS = 'android' }) {
      const requests = [];
      const tokens = [];
      const supabase = { calls: 0 };
      // o Play Integrity do aparelho: configurado só com o número do projeto; o token sai para a operação pedida
      const appIntegrity = {
        appIntegrityConfigured: () => platform.OS === OS && Boolean(projectNumber),
        integrityHash: sha256Hex,
        integrityHeaderFor: async (input) => {
          tokens.push(input);
          return { 'X-Celeste-Integrity': 'device-integrity-token' };
        },
      };
      const apiSession = loadWith('services/celesteApiSession.js', {
        'react-native': { Platform: platform },
        './appIntegrity': appIntegrity,
        './celesteSupabase': {
          getCelesteSupabaseClient: () => ({
            auth: {
              getSession: async () => {
                supabase.calls += 1;
                return { data: { session: { access_token: 'sessao-anonima' } }, error: null };
              },
            },
          }),
        },
      });
      // generatePersonalizedScene pede a sessão paga só na hora (require dentro da função): a mesma do app
      const sessionPath = require.resolve('../services/celesteApiSession');
      const cachedSession = new Module(sessionPath, module);
      cachedSession.filename = sessionPath;
      cachedSession.loaded = true;
      cachedSession.exports = apiSession;
      require.cache[sessionPath] = cachedSession;
      const previousFetch = global.fetch;
      global.fetch = async (url, init = {}) => {
        requests.push({ url: String(url), headers: init.headers || {}, body: init.body });
        return server(String(url), init);
      };
      try {
        const { provider, context } = await mountApp({
          flags: OS === 'ios' ? iosFlags : androidFlags,
          OS,
          profile: consentedProfile,
          storage,
          anchor: launchAnchor,
          extra: {
            './celesteApiSession': apiSession,
            '../services/generatePersonalizedVisual': { generatePersonalizedVisual: () => new Promise(() => {}) },
          },
        });
        await settle(provider);
        if (act) {
          await act(context, provider);
          await settle(provider);
        }
        const anchor = context().state.manifestations.find((item) => item.id === 'm1');
        const result = {
          anchor,
          requests,
          tokens,
          supabaseCalls: supabase.calls,
          visualStatus: context().personalVisualStatus,
          storageError: context().storageError,
        };
        provider.unmount();
        return result;
      } finally {
        global.fetch = previousFetch;
        delete require.cache[sessionPath];
      }
    }
    const remoteResponse = () =>
      response(200, {
        json: {
          scene: {
            intention: 'Viver perto do mar com presença.',
            affirmation: 'Eu escolho a calma perto do mar.',
            story: remoteStory,
            anchorIdentity: 'Eu pratico a calma.',
            anchorStep: 'Caminhar cinco minutos olhando o horizonte.',
          },
          journeySuite: remoteSuite,
          generation: { source: 'celeste-ai', provider: 'anthropic', model: 'claude', promptVersion: 'celeste-journey-suite-v1', knowledgeCardIds: ['woop-mental-contrasting'] },
        },
      });
    const verified = await androidTextsWith({ projectNumber: '123456789012', server: async () => remoteResponse() });
    const sceneRequests = verified.requests.filter((request) => request.url.endsWith('/api/gerar-cena'));
    assert.strictEqual(sceneRequests.length, 1, 'Android verificado: um pedido de cena + suíte');
    assert.strictEqual(sceneRequests[0].headers['X-Celeste-Client'], 'android');
    assert.strictEqual(sceneRequests[0].headers['X-Celeste-Integrity'], 'device-integrity-token', 'o pedido leva o token do Google');
    const sentScene = JSON.parse(sceneRequests[0].body);
    assert.deepStrictEqual(
      [sentScene.includeJourneySuite, sentScene.cloudConsentVersion],
      [true, CLOUD_CONSENT_VERSION],
      'a Âncora pede a suíte 6+6 com o aceite do Android'
    );
    assert.deepStrictEqual(
      verified.tokens.map((input) => [input.operation, input.bodyHash]),
      [['scene', sha256Hex(sceneRequests[0].body)]],
      'um token do Google, para a operação cena e exatamente o corpo enviado'
    );
    assert.strictEqual(verified.anchor.story, remoteStory, 'a Cena-Âncora passa a ser a escrita pela IA');
    assert.strictEqual(verified.anchor.journeySuiteByLang.pt.source, 'remote', 'a suíte passa a ser a escrita pela IA');
    assert.deepStrictEqual(
      verified.anchor.journeySuiteByLang.pt.visions.map((item) => item.title),
      remoteSuite.visions.map((item) => item.title),
      'as seis visões da IA chegam à tela'
    );
    assert.deepStrictEqual(
      verified.anchor.journeySuiteByLang.pt.affirmations.map((item) => item.text),
      remoteSuite.affirmations.map((item) => item.text),
      'as seis afirmações da IA chegam à tela'
    );

    // sem o número do projeto (sem Play Integrity): nada sai do aparelho e a suíte local continua, sem erro
    const unverified = await androidTextsWith({ projectNumber: '', server: async () => remoteResponse() });
    assert.deepStrictEqual(unverified.requests, [], 'Android sem verificação: nenhum texto sai do aparelho');
    assert.strictEqual(unverified.supabaseCalls, 0, 'Android sem verificação: nem a sessão é criada');
    // recusa do servidor (Play Integrity reprovada): um pedido, a recusa, e a suíte local continua
    const refused = await androidTextsWith({
      projectNumber: '123456789012',
      server: async () => response(403, { json: { error: 'native_attestation_required' } }),
    });
    assert.strictEqual(refused.requests.length, 1, 'recusa do servidor: um pedido, sem novas tentativas');
    for (const [label, outcome] of [['sem verificação', unverified], ['recusa do servidor', refused]]) {
      const suite = outcome.anchor.journeySuiteByLang.pt;
      assert.strictEqual(suite.source, 'local', `${label}: a suíte local continua`);
      assert.deepStrictEqual(
        [suite.visions.length, suite.affirmations.length],
        [6, 6],
        `${label}: as seis visões e seis afirmações locais continuam`
      );
      assert.strictEqual(outcome.anchor.story, story, `${label}: a Cena-Âncora local continua`);
      assert.deepStrictEqual(outcome.visualStatus, {}, `${label}: nenhum erro na tela`);
      assert.strictEqual(outcome.storageError, false, `${label}: nenhum erro na tela`);
    }

    // 5b2) depois de uma recusa da verificação (403 native_attestation_required), o aparelho espera um dia antes de
    //      pedir sozinho de novo: um celular que não passa na verificação não gasta uma conferência do Google a cada
    //      abertura do app. Uma geração reprovada (502 invalid_generation: não é a verificação), outra recusa 403 ou
    //      outra falha (500, rede) não pausa nada (final round, 21/10)
    const PAUSE_KEY = '@celeste_automatic_texts_paused_until_v1';
    const remoteOk = async () => remoteResponse();
    const launches = new Map();
    const first = await androidTextsWith({
      projectNumber: '123456789012',
      server: async () => response(403, { json: { error: 'native_attestation_required' } }),
      storage: launches,
    });
    assert.strictEqual(first.requests.length, 1, '403 da verificação: um pedido');
    const pausedUntil = Number(launches.get(PAUSE_KEY));
    assert.ok(
      pausedUntil > Date.now() + 23 * 3600e3 && pausedUntil <= Date.now() + 24 * 3600e3,
      `403 da verificação: o aparelho espera um dia (${pausedUntil - Date.now()} ms)`
    );
    const nextLaunch = await androidTextsWith({ projectNumber: '123456789012', server: remoteOk, storage: launches });
    assert.deepStrictEqual(nextLaunch.requests, [], 'na abertura seguinte, dentro do dia, nada é pedido sozinho');
    launches.set(PAUSE_KEY, String(Date.now() - 1));
    // "o dia seguinte" de verdade: além da pausa vencida, o dia da última tentativa da suíte (uma por dia, 1.0.3)
    // fica para trás, como ficaria com o relógio do aparelho virando o dia
    const savedState = JSON.parse(launches.get('@stella_state_v2'));
    for (const item of savedState.manifestations || []) {
      if (item.journeySuiteByLang && item.journeySuiteByLang.suiteUpgradeTriedOn) {
        item.journeySuiteByLang.suiteUpgradeTriedOn = '2000-01-01';
      }
    }
    launches.set('@stella_state_v2', JSON.stringify(savedState));
    const dayAfter = await androidTextsWith({ projectNumber: '123456789012', server: remoteOk, storage: launches });
    assert.strictEqual(dayAfter.requests.length, 1, 'passado o dia, pede de novo');
    assert.strictEqual(dayAfter.anchor.journeySuiteByLang.pt.source, 'remote', 'e a suíte da IA chega');
    for (const [status, error] of [[502, 'invalid_generation'], [403, 'cloud_consent_required']]) {
      const noPause = new Map();
      const refusedOther = await androidTextsWith({
        projectNumber: '123456789012',
        server: async () => response(status, { json: { error } }),
        storage: noPause,
      });
      assert.strictEqual(refusedOther.requests.length, 1, `${status} ${error}: um pedido`);
      assert.strictEqual(noPause.has(PAUSE_KEY), false, `${status} ${error}: não é a verificação, não pausa`);
    }
    // o que ela pede (um desejo novo na Início, a troca de idioma) não espera; quando dá certo, a verificação passou
    // e a pausa acaba: na abertura seguinte os textos voltam a ser pedidos sozinhos
    const translated = {
      scene: {
        title: 'Living by the sea',
        intention: 'Living by the sea with presence.',
        affirmation: 'I choose calm by the sea.',
        story: 'Imagine the tide going out slowly while you choose, unhurried, the next possible gesture.',
        anchorIdentity: 'I practice calm.',
        anchorStep: 'Walk five minutes looking at the horizon.',
        personalizedWith: [],
      },
      generation: { source: 'gemini-translation', model: 'gemini', promptVersion: 'celeste-translation-v1' },
    };
    const manualRequests = [
      ['desejo novo na Início', '/api/gerar-cena', async (context) => {
        await context().addManifestation({ title: 'Uma rotina criativa', category: 'Career', lang: 'pt' });
      }],
      ['troca de idioma', '/api/traduzir-cena', async (context, provider) => {
        context().setLang('en');
        provider.flush();
        // a tradução começa 350 ms depois da troca
        await new Promise((resolve) => setTimeout(resolve, 500));
        provider.flush();
      }],
    ];
    for (const [label, route, act] of manualRequests) {
      const paused = new Map([[PAUSE_KEY, String(Date.now() + 3600e3)]]);
      const manual = await androidTextsWith({
        projectNumber: '123456789012',
        server: async (url) => (url.endsWith('/api/traduzir-cena') ? response(200, { json: translated }) : remoteResponse()),
        storage: paused,
        act,
      });
      assert.deepStrictEqual(
        manual.requests.map((request) => request.url.slice(request.url.indexOf('/api/'))),
        [route],
        `${label}: com a pausa, nada sozinho; o pedido dela sai na hora`
      );
      assert.strictEqual(paused.has(PAUSE_KEY), false, `${label} deu certo: a pausa acaba`);
      const resumed = await androidTextsWith({ projectNumber: '123456789012', server: remoteOk, storage: paused });
      assert.strictEqual(resumed.requests.length, 1, `${label}: na abertura seguinte, os textos voltam a ser pedidos sozinhos`);
    }
    // a Âncora já escrita pela IA com a suíte ainda local: o pedido só da suíte 6+6 também espera o dia
    const suiteLaunches = new Map();
    const suiteRefused = await androidTextsWith({
      projectNumber: '123456789012',
      server: async () => response(403, { json: { error: 'native_attestation_required' } }),
      storage: suiteLaunches,
      anchor: remoteSceneAnchor,
    });
    assert.strictEqual(suiteRefused.requests.length, 1, 'suíte sozinha: um pedido recusado');
    assert.ok(Number(suiteLaunches.get(PAUSE_KEY)) > Date.now(), 'suíte sozinha: a recusa pausa');
    const suiteNext = await androidTextsWith({
      projectNumber: '123456789012',
      server: remoteOk,
      storage: suiteLaunches,
      anchor: remoteSceneAnchor,
    });
    assert.deepStrictEqual(suiteNext.requests, [], 'suíte sozinha: dentro do dia, nada é pedido sozinho');
    const otherFailure = new Map();
    await androidTextsWith({
      projectNumber: '123456789012',
      server: async () => response(500, { json: { error: 'generation_unavailable' } }),
      storage: otherFailure,
    });
    assert.strictEqual(otherFailure.has(PAUSE_KEY), false, 'uma falha que não é da verificação não pausa');

    // 5b3) iPhone (19/11): a mesma pausa de um dia depois da recusa da verificação (App Attest), e o que ela pede
    //      sozinha também a encerra quando dá certo
    const iosLaunches = new Map();
    const iosRefused = await androidTextsWith({
      OS: 'ios',
      projectNumber: '123456789012',
      server: async () => response(403, { json: { error: 'native_attestation_required' } }),
      storage: iosLaunches,
    });
    assert.deepStrictEqual(
      iosRefused.requests.map((request) => request.headers['X-Celeste-Client']),
      ['ios'],
      'iPhone, 403 da verificação: um pedido, do iPhone'
    );
    assert.ok(
      Number(iosLaunches.get(PAUSE_KEY)) > Date.now() + 23 * 3600e3,
      'iPhone: a recusa da verificação pausa os textos automáticos por um dia'
    );
    const iosNext = await androidTextsWith({ OS: 'ios', projectNumber: '123456789012', server: remoteOk, storage: iosLaunches });
    assert.deepStrictEqual(iosNext.requests, [], 'iPhone: dentro do dia, nada é pedido sozinho');
    const [, iosRoute, iosAct] = manualRequests[0];
    const iosManual = await androidTextsWith({
      OS: 'ios',
      projectNumber: '123456789012',
      server: async () => remoteResponse(),
      storage: iosLaunches,
      act: iosAct,
    });
    assert.deepStrictEqual(
      iosManual.requests.map((request) => request.url.slice(request.url.indexOf('/api/'))),
      [iosRoute],
      'iPhone: com a pausa, o desejo novo dela sai na hora'
    );
    assert.strictEqual(iosLaunches.has(PAUSE_KEY), false, 'iPhone: o pedido dela deu certo, a pausa acaba');

    // 5c) quem já tem a jornada não leva susto (fix round 1, 21/10): a suíte local salva pelo app publicado (sem
    //     localVersion) volta da atualização com os mesmos textos e os mesmos visualBrief, que prendem as imagens
    //     pagas da jornada; só a manifestação nova recebe os bancos novos
    const personalJourney = require('../utils/personalJourney');
    const firstLocal = require('../utils/personalContentSuiteV1');
    const keptProfile = { name: 'Ana', work: 'TI', dreamHome: 'Tiny Home', obstacle: 'dinheiro ou recursos', city: 'Recife' };
    const releasedSuites = {
      originLang: 'pt',
      pt: personalJourney.normalizePersonalJourneySuite(
        null,
        firstLocal.createPersonalContentSuite({ desire: anchorTitle, profile: keptProfile, lang: 'pt' })
      ),
      en: personalJourney.normalizePersonalJourneySuite(
        null,
        firstLocal.createPersonalContentSuite({ desire: '', profile: {}, lang: 'en' })
      ),
    };
    const generated = [];
    const kept = await mountApp({
      flags: webFlags,
      OS: 'web',
      profile: keptProfile,
      anchor: { ...storedAnchor, journeySuiteByLang: releasedSuites },
      extra: {
        '../services/generatePersonalizedScene': {
          generatePersonalizedScene: () => generated.push('scene') && new Promise(() => {}),
        },
        '../services/generatePersonalizedVisual': {
          generatePersonalizedVisual: () => generated.push('visual') && new Promise(() => {}),
        },
        '../services/translateManifestationScene': {
          translateManifestationScene: () => generated.push('translation') && new Promise(() => {}),
        },
      },
    });
    const keptAnchor = kept.context().state.manifestations.find((item) => item.id === 'm1');
    assert.deepStrictEqual(
      keptAnchor.journeySuiteByLang,
      { ...releasedSuites, localVersion: 1 },
      'quem já tem a jornada: depois da atualização, os mesmos textos e os mesmos visualBrief (nenhuma imagem refeita)'
    );
    await kept.context().addManifestation({ title: 'Uma rotina criativa', category: 'Career', lang: 'pt' });
    await settle(kept.provider);
    const freshItem = kept.context().state.manifestations.find((item) => item.title === 'Uma rotina criativa');
    assert.strictEqual(freshItem.journeySuiteByLang.localVersion, 3, 'a manifestação nova nasce com os bancos novos (v3)');
    assert.deepStrictEqual(
      freshItem.journeySuiteByLang.pt.visions.map((item) => item.story),
      createPersonalContentSuite({
        desire: 'Uma rotina criativa',
        profile: kept.context().state.profile,
        lang: 'pt',
        category: 'Career',
      }).visions.map((item) => item.story),
      'a manifestação nova usa o gerador atual'
    );
    assert.deepStrictEqual(generated, [], 'sem o aceite, nada foi gerado na nuvem: só os geradores locais');
    kept.provider.unmount();
    platform.OS = 'android';
  });

  if (failures.length) {
    throw new Error(`Vozes da Celeste no Android falharam (${failures.length}):\n  - ${failures.join('\n  - ')}`);
  }
  console.log(
    'Vozes da Celeste no Android OK: voz escolhida pelo arquivo no cache, voz do aparelho com aviso (recusa, rede, teto), ' +
      `escolha de voz, denúncia em ${reportSurfaces} telas com voz, cena e suíte 6+6 escritas pela IA com o aceite ` +
      '(local sem verificação) e imagens fora do Android.'
  );
}

// Uma promessa que nunca se resolve (a voz esperando um início que não vem) esvazia o laço do Node e ele sai com 0:
// aqui isso é falha, nunca aprovação.
let finished = false;
process.on('exit', () => {
  if (finished) return;
  console.error('Vozes da Celeste no Android: o portão não terminou (alguma espera ficou pendurada).');
  process.exitCode = 1;
});
main()
  .catch((error) => {
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  })
  .finally(() => {
    finished = true;
  });
