const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { transformSync } = require('@babel/core');

const root = path.join(__dirname, '..');
const serviceFile = path.join(root, 'services', 'affirmationAlarm.js');
const appConfigFile = path.join(root, 'app.json');
const moduleRoot = path.join(root, 'modules', 'celeste-affirmation-alarm');
const moduleConfigFile = path.join(moduleRoot, 'expo-module.config.json');
const iosRoot = path.join(moduleRoot, 'ios');
const moduleSwiftFile = path.join(iosRoot, 'CelesteAffirmationAlarmModule.swift');
const coordinatorSwiftFile = path.join(iosRoot, 'AffirmationAlarmCoordinator.swift');
const soundWriterSwiftFile = path.join(iosRoot, 'SpeechSoundWriter.swift');
const neuralWriterSwiftFile = path.join(iosRoot, 'NeuralWavSoundWriter.swift');
const podspecFile = path.join(iosRoot, 'CelesteAffirmationAlarm.podspec');
const androidRoot = path.join(moduleRoot, 'android');
const androidManifestFile = path.join(androidRoot, 'src', 'main', 'AndroidManifest.xml');
const androidModuleFile = path.join(
  androidRoot,
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'celesteaffirmationalarm',
  'CelesteAffirmationAlarmModule.kt'
);
const androidSchedulerFile = path.join(
  androidRoot,
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'celesteaffirmationalarm',
  'AffirmationAlarmScheduler.kt'
);
const androidReceiverFile = path.join(
  androidRoot,
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'celesteaffirmationalarm',
  'AffirmationAlarmReceiver.kt'
);
const androidServiceFile = path.join(
  androidRoot,
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'celesteaffirmationalarm',
  'AffirmationPlaybackService.kt'
);

function makePCM16WavBase64({ sampleRate = 24_000, frameCount = 240 } = {}) {
  const dataBytes = frameCount * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);
  return wav.toString('base64');
}

// platform/nativeModule falsos chegam aos exports prontos (testAffirmationAlarm & cia), não só ao adaptador.
function loadService({ platform = { OS: 'web', Version: undefined }, nativeModule = null } = {}) {
  const source = fs.readFileSync(serviceFile, 'utf8');
  const compiled = transformSync(source, {
    filename: serviceFile,
    presets: ['babel-preset-expo'],
    sourceType: 'module',
  }).code;
  const loaded = new Module(serviceFile, module);
  loaded.filename = serviceFile;
  loaded.paths = Module._nodeModulePaths(path.dirname(serviceFile));
  const originalLoad = Module._load;
  Module._load = (request, parent, isMain) => {
    if (request === 'expo-modules-core') {
      return { requireOptionalNativeModule: () => nativeModule };
    }
    if (request === 'react-native') {
      return { NativeModules: {}, Platform: platform };
    }
    return originalLoad(request, parent, isMain);
  };
  try {
    loaded._compile(compiled, serviceFile);
  } finally {
    Module._load = originalLoad;
  }
  return loaded.exports;
}

async function main() {
  const service = loadService();

  const serializedEvents = [];
  let releaseFirst;
  const firstOperation = new Promise((resolve) => { releaseFirst = resolve; });
  const serialized = service.createSerializedAlarmController({
    getCapability: async () => {
      serializedEvents.push('get');
      return { supported: true };
    },
    schedule: async () => {
      serializedEvents.push('schedule:start');
      await firstOperation;
      serializedEvents.push('schedule:end');
      return { ok: true };
    },
    cancel: async () => {
      serializedEvents.push('cancel');
      return { ok: true };
    },
    test: async () => ({ ok: true }),
  });
  const scheduling = serialized.schedule({});
  const cancelling = serialized.cancel();
  const inspecting = serialized.getCapability();
  await Promise.resolve();
  assert.deepStrictEqual(serializedEvents, ['schedule:start'], 'operacoes nativas iniciaram em paralelo');
  releaseFirst();
  await Promise.all([scheduling, cancelling, inspecting]);
  assert.deepStrictEqual(
    serializedEvents,
    ['schedule:start', 'schedule:end', 'cancel', 'get'],
    'a ultima intencao precisa vencer e a leitura deve observar a fila concluida'
  );

  let absentScheduleCalls = 0;
  const absent = service.createSerializedAlarmController({
    getCapability: async () => ({ supported: true, scheduledAlarmIds: [] }),
    schedule: async () => {
      absentScheduleCalls += 1;
      return { ok: true };
    },
    cancel: async () => ({ ok: true }),
    test: async () => ({ ok: true }),
  });
  const absentReplacement = await absent.replaceScheduled({
    time: '07:00',
    affirmation: 'I wake calmly.',
  });
  assert.strictEqual(absentReplacement.reason, 'alarm_not_scheduled');
  assert.strictEqual(absentScheduleCalls, 0, 'content sync recriou um alarme nativo ausente');

  const web = service.createAffirmationAlarmAdapter({
    platform: { OS: 'web' },
    getNativeModule: () => null,
  });
  const webCapability = await web.getCapability();
  assert.strictEqual(webCapability.supported, false);
  assert.strictEqual(webCapability.reason, 'web_unsupported');
  const webSchedule = await web.schedule({ time: '07:00', affirmation: 'I begin calmly.' });
  assert.deepStrictEqual(
    { ok: webSchedule.ok, scheduled: webSchedule.scheduled, reason: webSchedule.reason },
    { ok: false, scheduled: false, reason: 'web_unsupported' },
    'web must never claim that an alarm was scheduled'
  );
  const webAuthorization = await web.requestAuthorization();
  assert.strictEqual(webAuthorization.ok, false);
  assert.strictEqual(webAuthorization.reason, 'web_unsupported');

  const oldIOS = service.createAffirmationAlarmAdapter({
    platform: { OS: 'ios', Version: '25.4' },
    getNativeModule: () => null,
  });
  assert.strictEqual((await oldIOS.getCapability()).reason, 'ios_version_unsupported');

  const missingBridge = service.createAffirmationAlarmAdapter({
    platform: { OS: 'ios', Version: '26.0' },
    getNativeModule: () => null,
  });
  assert.strictEqual((await missingBridge.getCapability()).status, 'native_module_missing');

  const oldAndroid = service.createAffirmationAlarmAdapter({
    platform: { OS: 'android', Version: 22 },
    getNativeModule: () => null,
  });
  assert.strictEqual((await oldAndroid.getCapability()).reason, 'android_version_unsupported');

  let androidAuthorization = 'not_determined';
  const androidCalls = [];
  const androidNativeModule = {
    async getCapability() {
      return {
        supported: true,
        authorization: androidAuthorization,
        reason:
          androidAuthorization === 'authorized'
            ? null
            : androidAuthorization === 'denied'
              ? 'authorization_denied'
              : 'exact_alarm_permission_required',
        apiVersion: '3',
        scheduledAlarmIds: [],
      };
    },
    async requestAuthorization() {
      androidCalls.push('requestAuthorization');
      androidAuthorization = 'authorized';
      return { authorization: androidAuthorization };
    },
    async schedule(payload) {
      androidCalls.push(['schedule', payload]);
      return { ok: true, alarmId: payload.alarmId, soundSource: 'neural_wav' };
    },
    async cancel(payload) {
      androidCalls.push(['cancel', payload]);
      return { ok: true, alarmId: payload.alarmId };
    },
    async test(payload) {
      androidCalls.push(['test', payload]);
      return { ok: true, alarmId: payload.alarmId, soundSource: 'local_speech' };
    },
  };
  const android = service.createAffirmationAlarmAdapter({
    platform: { OS: 'android', Version: 35 },
    getNativeModule: () => androidNativeModule,
  });
  const androidWaiting = await android.getCapability();
  assert.strictEqual(androidWaiting.status, 'authorization_required');
  assert.strictEqual(androidWaiting.reason, 'exact_alarm_permission_required');
  const androidPermission = await android.requestAuthorization();
  assert.strictEqual(androidPermission.ok, true);
  const androidScheduled = await android.schedule({
    time: '06:20',
    affirmation: 'I wake with my selected voice.',
    audioBase64Wav: makePCM16WavBase64(),
  });
  assert.strictEqual(androidScheduled.ok, true);
  assert.strictEqual(androidScheduled.soundSource, 'neural_wav');
  assert.strictEqual(androidCalls[0], 'requestAuthorization');
  assert.strictEqual((await android.cancel(androidScheduled.alarmId)).ok, true);

  androidAuthorization = 'denied';
  const androidDenied = await android.getCapability();
  assert.strictEqual(androidDenied.authorization, 'denied');
  assert.strictEqual(androidDenied.status, 'authorization_denied');
  assert.strictEqual(androidDenied.canRequestAuthorization, false);
  assert.strictEqual(
    (await android.requestAuthorization()).reason,
    'authorization_denied',
    'a permissao Android bloqueada deve continuar recuperavel pelos Ajustes'
  );

  const calls = [];
  let authorization = 'notDetermined';
  let scheduledAlarmIds = [];
  const nativeModule = {
    async getCapability() {
      return { supported: true, authorization, apiVersion: '2', scheduledAlarmIds };
    },
    async requestAuthorization() {
      calls.push(['requestAuthorization']);
      authorization = 'authorized';
      return { authorization };
    },
    async schedule(payload) {
      calls.push(['schedule', payload]);
      scheduledAlarmIds = [payload.alarmId];
      return {
        ok: true,
        alarmId: payload.alarmId,
        scheduledFor: '2026-08-25T07:00:00-03:00',
        soundFileName: payload.audioBase64Wav
          ? 'celeste-affirmation.wav'
          : 'celeste-affirmation.caf',
        soundSource: payload.audioBase64Wav ? 'neural_wav' : 'local_speech',
      };
    },
    async cancel(payload) {
      calls.push(['cancel', payload]);
      scheduledAlarmIds = scheduledAlarmIds.filter((alarmId) => alarmId !== payload.alarmId);
      return { ok: true, alarmId: payload.alarmId };
    },
    async test(payload) {
      calls.push(['test', payload]);
      return { ok: true, alarmId: payload.alarmId };
    },
  };
  const ios = service.createAffirmationAlarmAdapter({
    platform: { OS: 'ios', Version: 26 },
    getNativeModule: () => nativeModule,
  });

  const waiting = await ios.getCapability();
  assert.strictEqual(waiting.status, 'authorization_required');
  assert.strictEqual(waiting.canRequestAuthorization, true);
  assert.deepStrictEqual(waiting.scheduledAlarmIds, []);
  const iosPermission = await ios.requestAuthorization();
  assert.strictEqual(iosPermission.ok, true);

  const scheduled = await ios.schedule({
    time: '06:30',
    weekdays: [5, 1, 3, 1],
    affirmation: '  I wake with calm and purpose.  ',
    locale: 'en-US',
  });
  assert.strictEqual(scheduled.ok, true);
  assert.strictEqual(scheduled.scheduled, true);
  assert.strictEqual(scheduled.capability.nativeApiVersion, '2');
  assert.deepStrictEqual(calls[1][1].weekdays, [1, 3, 5]);
  assert.strictEqual(calls[1][1].hour, 6);
  assert.strictEqual(calls[1][1].affirmation, 'I wake with calm and purpose.');
  assert.strictEqual(calls[1][1].stopLabel, 'Stop', 'English alarm button must be localized');
  assert.strictEqual(calls[1][1].audioBase64Wav, undefined, 'fallback local deve omitir o WAV');
  assert.strictEqual(scheduled.soundSource, 'local_speech');

  const invalid = await ios.schedule({ time: '25:10', affirmation: 'A valid phrase.' });
  assert.strictEqual(invalid.reason, 'invalid_time');
  assert.strictEqual(calls.filter(([name]) => name === 'schedule').length, 1);

  for (const audioBase64Wav of [
    '',
    'data:audio/wav;base64,UklGRg==',
    Buffer.from('not a wave').toString('base64'),
    'UklGRg===',
  ]) {
    const rejectedAudio = await ios.schedule({
      time: '06:31',
      affirmation: 'A valid phrase.',
      audioBase64Wav,
    });
    assert.strictEqual(rejectedAudio.reason, 'invalid_audio_base64_wav');
  }
  assert.strictEqual(
    calls.filter(([name]) => name === 'schedule').length,
    1,
    'WAV neural invalido nunca deve atravessar a ponte nativa'
  );

  const oversizedAudio = await ios.schedule({
    time: '06:32',
    affirmation: 'A valid phrase.',
    audioBase64Wav: 'A'.repeat(service.AFFIRMATION_ALARM_MAX_WAV_BASE64_CHARS + 4),
  });
  // Decisão C: voz grande demais para o som do sistema não derruba o alarme nem atravessa a ponte:
  // agenda com a fala do aparelho.
  assert.deepStrictEqual(
    { ok: oversizedAudio.ok, soundSource: oversizedAudio.soundSource },
    { ok: true, soundSource: 'local_speech' },
    'WAV grande demais precisa cair para a fala do aparelho'
  );
  assert.ok(
    !('audioBase64Wav' in calls.filter(([name]) => name === 'schedule').at(-1)[1]),
    'WAV grande demais nunca deve atravessar a ponte nativa'
  );

  const neuralWav = makePCM16WavBase64();
  const neuralScheduled = await ios.schedule({
    time: '06:35',
    weekdays: [7, 1, 7],
    affirmation: 'I wake with my chosen voice.',
    audioBase64Wav: neuralWav,
  });
  assert.strictEqual(neuralScheduled.ok, true);
  assert.strictEqual(neuralScheduled.soundSource, 'neural_wav');
  assert.match(neuralScheduled.soundFileName, /\.wav$/);
  const neuralPayload = calls.filter(([name]) => name === 'schedule').at(-1)[1];
  assert.strictEqual(neuralPayload.audioBase64Wav, neuralWav);
  assert.deepStrictEqual(neuralPayload.weekdays, [1, 7]);

  let legacyScheduleCalls = 0;
  const legacyNativeModule = {
    ...nativeModule,
    async getCapability() {
      return { supported: true, authorization: 'authorized', apiVersion: '1' };
    },
    async schedule() {
      legacyScheduleCalls += 1;
      return { ok: true };
    },
  };
  const legacyIOS = service.createAffirmationAlarmAdapter({
    platform: { OS: 'ios', Version: 26 },
    getNativeModule: () => legacyNativeModule,
  });
  const unsupportedNeural = await legacyIOS.schedule({
    time: '06:40',
    affirmation: 'I wake with my chosen voice.',
    audioBase64Wav: neuralWav,
  });
  assert.strictEqual(unsupportedNeural.reason, 'neural_audio_unsupported');
  assert.strictEqual(legacyScheduleCalls, 0, 'bridge v1 nao pode degradar para fala local');

  const cancelled = await ios.cancel(scheduled.alarmId);
  assert.deepStrictEqual(
    { ok: cancelled.ok, cancelled: cancelled.cancelled },
    { ok: true, cancelled: true }
  );

  const tested = await ios.test({ affirmation: 'I am awake.', delaySeconds: 30 });
  assert.strictEqual(tested.ok, true);
  assert.strictEqual(tested.test, true);

  // Despertador 1.0.3: modo pela versão do aparelho (iOS 26+ alarme; iOS < 26 e Android lembrete; site nada).
  for (const [platform, mode] of [
    [{ OS: 'ios', Version: '18.5' }, 'reminder'],
    [{ OS: 'ios', Version: '25.9' }, 'reminder'],
    [{ OS: 'ios', Version: undefined }, 'reminder'],
    [{ OS: 'ios', Version: '26.0' }, 'alarm'],
    [{ OS: 'ios', Version: 26 }, 'alarm'],
    [{ OS: 'ios', Version: '27.1' }, 'alarm'],
    [{ OS: 'android', Version: 35 }, 'reminder'],
    [{ OS: 'web' }, 'none'],
  ]) {
    assert.strictEqual(
      service.wakeModeForPlatform(platform),
      mode,
      `${platform.OS} ${platform.Version}: modo do despertador errado (iPhone abaixo do 26 fica sem nada)`
    );
  }

  // "Testar despertador": o export pronto chama o `test` nativo para tocar em 10 s com o som preparado.
  const deviceCalls = [];
  const deviceNative = {
    async getCapability() {
      return { supported: true, authorization: 'authorized', apiVersion: '2', scheduledAlarmIds: [] };
    },
    async requestAuthorization() {
      return { authorization: 'authorized' };
    },
    async schedule(payload) {
      deviceCalls.push(['schedule', payload]);
      return {
        ok: true,
        alarmId: payload.alarmId,
        soundSource: payload.audioBase64Wav ? 'neural_wav' : 'local_speech',
      };
    },
    async cancel(payload) {
      return { ok: true, alarmId: payload.alarmId };
    },
    async test(payload) {
      deviceCalls.push(['test', payload]);
      return {
        ok: true,
        alarmId: payload.alarmId,
        soundSource: payload.audioBase64Wav ? 'neural_wav' : 'local_speech',
      };
    },
  };
  const onDevice = loadService({ platform: { OS: 'ios', Version: '26.0' }, nativeModule: deviceNative });
  assert.strictEqual(typeof onDevice.testAffirmationAlarm, 'function', 'testAffirmationAlarm não é exportado');
  assert.strictEqual((await onDevice.getAffirmationAlarmCapability()).canTest, true, 'canTest com o nativo pronto');
  const rang = await onDevice.testAffirmationAlarm({
    affirmation: 'Eu acordo com calma.',
    locale: 'pt-BR',
    audioBase64Wav: neuralWav,
  });
  assert.deepStrictEqual(
    { ok: rang.ok, test: rang.test, soundSource: rang.soundSource },
    { ok: true, test: true, soundSource: 'neural_wav' }
  );
  const testPayload = deviceCalls.find(([name]) => name === 'test')[1];
  assert.strictEqual(testPayload.delaySeconds, 10, 'o teste precisa tocar em 10 s');
  assert.strictEqual(testPayload.affirmation, 'Eu acordo com calma.');
  assert.strictEqual(testPayload.locale, 'pt-BR');
  assert.strictEqual(testPayload.audioBase64Wav, neuralWav, 'o teste toca o mesmo som que o alarme vai usar');

  // Nativo sem `test` (build antigo) não passa por completo: canTest falso e o motivo dito.
  const { test: _noTest, ...withoutTest } = deviceNative;
  const incompleteCapability = await service
    .createAffirmationAlarmAdapter({ platform: { OS: 'ios', Version: '26.0' }, getNativeModule: () => withoutTest })
    .getCapability();
  assert.deepStrictEqual(
    {
      status: incompleteCapability.status,
      missingMethods: incompleteCapability.missingMethods,
      canTest: incompleteCapability.canTest,
    },
    { status: 'native_module_incomplete', missingMethods: ['test'], canTest: false },
    '`test` precisa estar entre os métodos nativos obrigatórios'
  );

  // Voz na nuvem falhou (sem consentimento, sem rede, cota): agenda com a fala do aparelho em vez de desistir.
  for (const failingVoice of [
    async () => {
      throw new Error('quota');
    },
    async () => null,
    async () => '',
  ]) {
    assert.strictEqual(await service.alarmVoiceOrDeviceSpeech(failingVoice), undefined);
  }
  assert.strictEqual(await service.alarmVoiceOrDeviceSpeech(async () => neuralWav), neuralWav);
  const spokenWav = await onDevice.alarmVoiceOrDeviceSpeech(async () => {
    throw new Error('offline');
  });
  const spoken = await onDevice.scheduleAffirmationAlarm({
    time: '06:45',
    affirmation: 'Eu acordo com calma.',
    locale: 'pt-BR',
    audioBase64Wav: spokenWav,
  });
  const spokenPayload = deviceCalls.filter(([name]) => name === 'schedule').at(-1)[1];
  assert.strictEqual(spoken.ok, true, 'voz falhando precisa agendar mesmo assim');
  assert.ok(!('audioBase64Wav' in spokenPayload), 'sem voz da nuvem o WAV não atravessa a ponte');
  assert.strictEqual(spoken.soundSource, 'local_speech', 'o resultado guarda a fala do aparelho');

  // Decisão C: voz lenta passa dos 29 s que o som do sistema aceita (`affirmation_audio_too_long`) →
  // UMA segunda tentativa com a fala do aparelho, no adaptador (vale para a tela, o teste e a sincronia).
  const slowCalls = [];
  const slowNative = (speechAlsoTooLong, reason = 'affirmation_audio_too_long') => {
    const ring = (name) => async (payload) => {
      slowCalls.push([name, payload]);
      return payload.audioBase64Wav || speechAlsoTooLong
        ? { ok: false, alarmId: payload.alarmId, reason }
        : { ok: true, alarmId: payload.alarmId, soundSource: 'local_speech' };
    };
    return {
      ...deviceNative,
      async getCapability() {
        return {
          supported: true,
          authorization: 'authorized',
          apiVersion: '2',
          scheduledAlarmIds: [service.DEFAULT_AFFIRMATION_ALARM_ID],
        };
      },
      schedule: ring('schedule'),
      test: ring('test'),
    };
  };
  const slowInput = { time: '06:50', affirmation: 'Eu acordo com calma.', locale: 'pt-BR', audioBase64Wav: neuralWav };
  const slowVoice = loadService({ platform: { OS: 'ios', Version: '26.0' }, nativeModule: slowNative(false) });
  for (const [name, run] of [
    ['schedule', () => slowVoice.scheduleAffirmationAlarm(slowInput)],
    ['schedule', () => slowVoice.replaceScheduledAffirmationAlarm(slowInput)],
    ['test', () => slowVoice.testAffirmationAlarm(slowInput)],
  ]) {
    slowCalls.length = 0;
    const result = await run();
    assert.deepStrictEqual(
      { ok: result.ok, soundSource: result.soundSource },
      { ok: true, soundSource: 'local_speech' },
      `${name}: voz longa demais precisa agendar com a fala do aparelho em vez de falhar`
    );
    assert.deepStrictEqual(
      slowCalls.map(([called, payload]) => [called, 'audioBase64Wav' in payload]),
      [[name, true], [name, false]],
      `${name}: uma tentativa com a voz da Celeste e uma, só uma, com a fala do aparelho`
    );
    const { audioBase64Wav: _slowWav, ...firstWithoutWav } = slowCalls[0][1];
    assert.deepStrictEqual(slowCalls[1][1], firstWithoutWav, `${name}: a segunda tentativa muda só o som`);
  }
  // A fala do aparelho também longa demais: falha com o motivo real, sem laço.
  slowCalls.length = 0;
  const stillSlow = await loadService({
    platform: { OS: 'ios', Version: '26.0' },
    nativeModule: slowNative(true),
  }).scheduleAffirmationAlarm(slowInput);
  assert.deepStrictEqual([stillSlow.ok, stillSlow.reason], [false, 'affirmation_audio_too_long']);
  assert.strictEqual(slowCalls.length, 2, 'a queda para a fala do aparelho acontece uma vez só');
  // CX14: o WAV que o nativo recusa na checagem PCM (iOS e Android) também cai, uma vez, para a fala do aparelho.
  for (const reason of ['invalid_neural_wav', 'neural_wav_too_large']) {
    slowCalls.length = 0;
    const refusedWav = await loadService({
      platform: { OS: 'ios', Version: '26.0' },
      nativeModule: slowNative(false, reason),
    }).scheduleAffirmationAlarm(slowInput);
    assert.deepStrictEqual(
      { ok: refusedWav.ok, soundSource: refusedWav.soundSource },
      { ok: true, soundSource: 'local_speech' },
      `${reason}: o WAV recusado pelo nativo precisa agendar com a fala do aparelho`
    );
    assert.deepStrictEqual(
      slowCalls.map(([called, payload]) => [called, 'audioBase64Wav' in payload]),
      [['schedule', true], ['schedule', false]],
      `${reason}: uma tentativa com o WAV e uma, só uma, sem ele`
    );
  }
  // Outro motivo não ganha segunda tentativa.
  slowCalls.length = 0;
  const brokenWav = await loadService({
    platform: { OS: 'ios', Version: '26.0' },
    nativeModule: slowNative(false, 'native_operation_failed'),
  }).scheduleAffirmationAlarm(slowInput);
  assert.deepStrictEqual([brokenWav.ok, brokenWav.reason], [false, 'native_operation_failed']);
  assert.strictEqual(slowCalls.length, 1, 'só a voz que não cabe cai para a fala do aparelho');

  // Quem ativa (tela) e quem sincroniza (App) passam pela mesma queda e nunca desistem por falta de voz.
  const appSource = fs.readFileSync(path.join(root, 'App.js'), 'utf8').replace(/\r\n/g, '\n');
  const prepareNeural = appSource.slice(
    appSource.indexOf('async function prepareNeuralAlarm('),
    appSource.indexOf('function alarmSyncSignature(')
  );
  const contentSync = appSource.slice(
    appSource.indexOf('function NativeAlarmContentSync()'),
    appSource.indexOf('\nfunction WakeReminderSync()')
  );
  // Restaurar e trocar: `neuralAudio` só declarado e repassado como WAV. A única guarda sem voz é a do MESMO item
  // com a voz da Celeste já agendada (Tarefa 12: o som antigo fica); item novo sem voz agenda com a fala do aparelho.
  const sameItemGuards = contentSync.match(/!neuralAudio\.audioBase64Wav &&[^)]*\)/g) || [];
  assert.ok(
    prepareNeural.includes('alarmVoiceOrDeviceSpeech(') &&
      !prepareNeural.includes('ok: false') &&
      (contentSync.match(/\bneuralAudio\b/g) || []).length === 5 &&
      sameItemGuards.length === 1 &&
      sameItemGuards[0].includes("savedSoundSource === 'neural_wav'") &&
      sameItemGuards[0].includes('ritual.wakeAffirmationId === desired.id') &&
      sameItemGuards[0].includes('ritual.wakeAffirmationLang === desired.lang') &&
      (contentSync.match(/audioBase64Wav: neuralAudio\.audioBase64Wav/g) || []).length === 2,
    'sincronia do alarme desiste quando a voz da nuvem falha (precisa agendar com a fala do aparelho)'
  );
  // A troca de verdade: o efeito de conteúdo do NativeAlarmContentSync com a voz falhando.
  const syncNative = {
    ...deviceNative,
    async getCapability() {
      return {
        supported: true,
        authorization: 'authorized',
        apiVersion: '2',
        scheduledAlarmIds: [service.DEFAULT_AFFIRMATION_ALARM_ID],
      };
    },
  };
  const syncAlarm = service.createSerializedAlarmController(
    service.createAffirmationAlarmAdapter({ platform: { OS: 'ios', Version: '26.0' }, getNativeModule: () => syncNative })
  );
  const hooks = [];
  const effects = [];
  let hookCursor = 0;
  const fakeReact = {
    useRef(initial) {
      const index = hookCursor++;
      hooks[index] = hooks[index] || { current: initial };
      return hooks[index];
    },
    useState(initial) {
      const index = hookCursor++;
      hooks[index] = hooks[index] || { value: initial };
      return [hooks[index].value, (next) => { hooks[index].value = next; }];
    },
    useEffect(factory) {
      effects.push(factory);
    },
  };
  const syncPatches = [];
  const syncState = {
    narration: { narratorId: 'aurora' },
    desired: { id: 'm1:vision:Peace', text: 'Eu vivo um dia possível de Peace.', lang: 'pt' },
    morningRitual: {
      reminderEnabled: true,
      reminderTime: '07:00',
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      wakeAffirmationId: 'ritual:x',
      wakeAffirmationText: 'Eu recebo a manhã.',
      wakeAffirmationLang: 'pt',
      wakeNarratorId: 'aurora',
      wakeSoundSource: 'neural_wav',
    },
  };
  const NativeAlarmContentSync = new Function(
    'React', 'Platform', 'useApp', 'useNarration', 'alarmContentForState', 'alarmSyncSignature',
    'prepareNeuralAlarm', 'replaceScheduledAffirmationAlarm', 'scheduleAffirmationAlarm',
    'getAffirmationAlarmCapability', 'cancelAffirmationAlarm', 'DEFAULT_AFFIRMATION_ALARM_ID', 'AppState',
    'cancelWakeReminders',
    `${contentSync}\nreturn NativeAlarmContentSync;`
  )(
    fakeReact,
    { OS: 'ios' },
    () => ({ state: syncState, saveMorningRitualPreferences: (patch) => syncPatches.push(patch) }),
    () => ({ preparePersonal: async () => ({ ok: false }) }),
    (state) => state.desired,
    (desired, ritual, narratorId) => JSON.stringify([desired.id, desired.text, desired.lang, ritual.reminderTime, narratorId]),
    async () => ({
      audioBase64Wav: await service.alarmVoiceOrDeviceSpeech(async () => {
        throw new Error('offline');
      }),
    }),
    syncAlarm.replaceScheduled,
    syncAlarm.schedule,
    syncAlarm.getCapability,
    syncAlarm.cancel,
    service.DEFAULT_AFFIRMATION_ALARM_ID,
    { addEventListener: () => ({ remove() {} }) },
    async () => ({ ok: true })
  );
  const schedulesBeforeSync = deviceCalls.filter(([name]) => name === 'schedule').length;
  NativeAlarmContentSync();
  effects[1]();
  for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setImmediate(resolve));
  const syncSchedules = deviceCalls.filter(([name]) => name === 'schedule').slice(schedulesBeforeSync);
  assert.strictEqual(syncSchedules.length, 1, 'sincronia com a voz falhando precisa agendar mesmo assim');
  assert.ok(!('audioBase64Wav' in syncSchedules[0][1]), 'sincronia sem voz agenda sem WAV');
  assert.ok(
    syncPatches.some(
      (patch) =>
        patch.wakeAffirmationId === 'm1:vision:Peace' &&
        patch.wakeSoundSource === 'local_speech' &&
        patch.alarmSyncError === false
    ) && !syncPatches.some((patch) => patch.alarmSyncError === true),
    `sincronia precisa guardar a fala do aparelho em vez de marcar erro (patches: ${JSON.stringify(syncPatches)})`
  );

  // 1.0.3 (Tarefa 12): a atualização única da suíte troca as palavras do MESMO item que o alarme toca. A sincronia
  // prepara o som novo e só então substitui; sem a voz nova da Celeste o som antigo fica (nada de trocar a voz dela
  // pela fala do aparelho). Nunca um cancelAffirmationAlarm, e o alarme continua ligado.
  async function upgradeSync(voiceOk, clearReminders = { ok: true }) {
    const ops = [];
    const native = {
      async getCapability() {
        return {
          supported: true,
          authorization: 'authorized',
          apiVersion: '2',
          scheduledAlarmIds: [service.DEFAULT_AFFIRMATION_ALARM_ID],
        };
      },
      async requestAuthorization() {
        return { authorization: 'authorized' };
      },
      async schedule(payload) {
        ops.push(payload.audioBase64Wav ? 'schedule:wav' : 'schedule:speech');
        return { ok: true, alarmId: payload.alarmId, soundSource: payload.audioBase64Wav ? 'neural_wav' : 'local_speech' };
      },
      async cancel(payload) {
        ops.push('cancel');
        return { ok: true, alarmId: payload.alarmId };
      },
      async test(payload) {
        ops.push('test');
        return { ok: true, alarmId: payload.alarmId, soundSource: 'local_speech' };
      },
    };
    const alarm = service.createSerializedAlarmController(
      service.createAffirmationAlarmAdapter({ platform: { OS: 'ios', Version: '26.0' }, getNativeModule: () => native })
    );
    const upgradeHooks = [];
    const upgradeEffects = [];
    let cursor = 0;
    const react = {
      useRef(initial) {
        const index = cursor++;
        upgradeHooks[index] = upgradeHooks[index] || { current: initial };
        return upgradeHooks[index];
      },
      useState(initial) {
        const index = cursor++;
        upgradeHooks[index] = upgradeHooks[index] || { value: initial };
        return [upgradeHooks[index].value, (next) => { upgradeHooks[index].value = next; }];
      },
      useEffect(factory) {
        upgradeEffects.push(factory);
      },
    };
    const patches = [];
    const upgradedState = {
      narration: { narratorId: 'aurora' },
      desired: {
        id: 'm1:affirmation:Love',
        text: 'Eu reconheço o amor nos gestos pequenos e deixo que cuidem de mim também, no meu ritmo.',
        lang: 'pt',
      },
      morningRitual: {
        reminderEnabled: true,
        reminderTime: '07:00',
        weekdays: [1, 2, 3, 4, 5, 6, 7],
        wakeAffirmationId: 'm1:affirmation:Love',
        wakeAffirmationText: 'Eu acolho o afeto sem abandonar quem eu sou.',
        wakeAffirmationLang: 'pt',
        wakeNarratorId: 'aurora',
        wakeSoundSource: 'neural_wav',
      },
    };
    const Sync = new Function(
      'React', 'Platform', 'useApp', 'useNarration', 'alarmContentForState', 'alarmSyncSignature',
      'prepareNeuralAlarm', 'replaceScheduledAffirmationAlarm', 'scheduleAffirmationAlarm',
      'getAffirmationAlarmCapability', 'cancelAffirmationAlarm', 'DEFAULT_AFFIRMATION_ALARM_ID', 'AppState',
      'cancelWakeReminders',
      `${contentSync}\nreturn NativeAlarmContentSync;`
    )(
      react,
      { OS: 'ios' },
      () => ({ state: upgradedState, saveMorningRitualPreferences: (patch) => patches.push(patch) }),
      () => ({
        preparePersonal: async () => {
          ops.push('prepare');
          return voiceOk ? { ok: true } : { ok: false };
        },
      }),
      (state) => state.desired,
      (desired, ritual, narratorId) => JSON.stringify([desired.id, desired.text, desired.lang, ritual.reminderTime, narratorId]),
      async ({ preparePersonal }) => ({
        audioBase64Wav: await service.alarmVoiceOrDeviceSpeech(async () => {
          const prepared = await preparePersonal({});
          return prepared.ok ? makePCM16WavBase64() : null;
        }),
      }),
      alarm.replaceScheduled,
      alarm.schedule,
      alarm.getCapability,
      alarm.cancel,
      service.DEFAULT_AFFIRMATION_ALARM_ID,
      { addEventListener: () => ({ remove() {} }) },
      async () => {
        ops.push('clear-reminders');
        return clearReminders;
      }
    );
    Sync();
    upgradeEffects.forEach((effect) => effect());
    for (let tick = 0; tick < 20; tick += 1) await new Promise((resolve) => setImmediate(resolve));
    return { ops, patches, desired: upgradedState.desired };
  }
  const upgradedVoice = await upgradeSync(true);
  assert.deepStrictEqual(
    upgradedVoice.ops,
    ['clear-reminders', 'prepare', 'schedule:wav'],
    `atualização com voz: prepara o som novo e só então substitui, sem cancelar (ops: ${upgradedVoice.ops})`
  );
  assert.ok(
    upgradedVoice.patches.some(
      (patch) =>
        patch.wakeAffirmationText === upgradedVoice.desired.text &&
        patch.wakeSoundSource === 'neural_wav' &&
        patch.alarmSyncError === false
    ) && !upgradedVoice.patches.some((patch) => patch.reminderEnabled === false),
    `atualização com voz: guarda a frase nova com a voz dela (patches: ${JSON.stringify(upgradedVoice.patches)})`
  );
  const upgradedNoVoice = await upgradeSync(false);
  assert.deepStrictEqual(
    upgradedNoVoice.ops,
    ['clear-reminders', 'prepare'],
    `atualização com a voz falhando: o som antigo fica, nenhum cancelamento nem troca (ops: ${upgradedNoVoice.ops})`
  );
  // CX11: o som antigo fica, mas a tela precisa saber que a frase nova não entrou ("Salvar de novo").
  assert.ok(
    upgradedNoVoice.patches.some((patch) => patch.alarmSyncError === true),
    `atualização com a voz falhando: o som antigo fica E o erro de sincronia aparece (patches: ${JSON.stringify(upgradedNoVoice.patches)})`
  );
  // CX12: iPhone que passou do iOS < 26 para o 26: os lembretes antigos saem (e isso é confirmado) antes do AlarmKit;
  // se não saem, nada é agendado (os dois tocariam) e o erro de sincronia aparece.
  const remindersLeft = await upgradeSync(true, { ok: false, error: 'cancel_failed' });
  assert.deepStrictEqual(
    remindersLeft.ops,
    ['clear-reminders'],
    `lembretes antigos ainda agendados: o AlarmKit não pode ser agendado junto (ops: ${remindersLeft.ops})`
  );
  assert.ok(
    remindersLeft.patches.some((patch) => patch.alarmSyncError === true) &&
      !remindersLeft.patches.some((patch) => 'wakeSoundSource' in patch),
    `lembretes antigos ainda agendados: erro de sincronia, nada trocado (patches: ${JSON.stringify(remindersLeft.patches)})`
  );
  // sem o módulo de notificações não existe lembrete antigo: o AlarmKit não pode ficar travado por isso
  const noNotifications = await upgradeSync(true, { ok: false, error: 'unsupported' });
  assert.deepStrictEqual(
    noNotifications.ops,
    ['clear-reminders', 'prepare', 'schedule:wav'],
    `sem módulo de notificações: o alarme é agendado (ops: ${noNotifications.ops})`
  );
  assert.ok(
    !upgradedNoVoice.patches.some(
      (patch) => 'wakeAffirmationText' in patch || 'wakeSoundSource' in patch || patch.reminderEnabled === false
    ),
    `atualização com a voz falhando: o alarme guardado é o antigo e segue ligado (patches: ${JSON.stringify(upgradedNoVoice.patches)})`
  );
  const screenSource = fs
    .readFileSync(path.join(root, 'screens', 'AffirmationAlarmScreen.js'), 'utf8')
    .replace(/\r\n/g, '\n');
  // A preparação da voz é uma só (ativar e testar usam a mesma) e sempre passa pela queda.
  const voicePrep = screenSource.slice(
    screenSource.indexOf('const prepareAlarmVoice = useCallback'),
    screenSource.indexOf('const activate = useCallback')
  );
  const activation = screenSource.slice(
    screenSource.indexOf('const activate = useCallback'),
    screenSource.indexOf('const testAlarm = useCallback')
  );
  assert.ok(
    voicePrep.includes('alarmVoiceOrDeviceSpeech(async () => {') &&
      (screenSource.match(/narration\.preparePersonal\(/g) || []).length === 1 &&
      !screenSource.includes('voice_failed') &&
      (activation.match(/\baudioBase64Wav\b/g) || []).length === 2 &&
      activation.includes('const audioBase64Wav = await prepareAlarmVoice();') &&
      activation.indexOf('await prepareAlarmVoice()') < activation.indexOf('await scheduleAffirmationAlarm('),
    'ativar desiste quando a voz da nuvem falha (precisa agendar com a fala do aparelho)'
  );

  const unconfirmedModule = { ...nativeModule, schedule: async () => undefined };
  const unconfirmed = service.createAffirmationAlarmAdapter({
    platform: { OS: 'ios', Version: 26 },
    getNativeModule: () => unconfirmedModule,
  });
  const unconfirmedResult = await unconfirmed.schedule({
    time: '07:00',
    affirmation: 'I begin calmly.',
  });
  assert.strictEqual(unconfirmedResult.ok, false);
  assert.strictEqual(unconfirmedResult.reason, 'native_result_unconfirmed');

  const removedBeforeFailureModule = {
    ...nativeModule,
    async schedule(payload) {
      return {
        ok: false,
        alarmId: payload.alarmId,
        reason: 'alarm_schedule_failed',
        scheduledAlarmIds: [],
      };
    },
  };
  const removedBeforeFailure = service.createAffirmationAlarmAdapter({
    platform: { OS: 'ios', Version: 26 },
    getNativeModule: () => removedBeforeFailureModule,
  });
  const failedReplacement = await removedBeforeFailure.schedule({
    time: '07:15',
    affirmation: 'I begin calmly.',
  });
  assert.strictEqual(failedReplacement.ok, false);
  assert.strictEqual(failedReplacement.reason, 'alarm_schedule_failed');
  assert.deepStrictEqual(
    failedReplacement.scheduledAlarmIds,
    [],
    'a UI precisa receber a verdade quando a troca removeu o alarme anterior'
  );

  const appConfig = JSON.parse(fs.readFileSync(appConfigFile, 'utf8'));
  // Base em ingles no Info.plist; portugues no InfoPlist.strings gerado de locales/pt.json.
  assert.match(
    appConfig.expo.ios.infoPlist.NSAlarmKitUsageDescription,
    /^Celeste uses alarms to wake you with /,
    'AlarmKit requires a non-empty English base usage description'
  );
  assert.strictEqual(appConfig.expo.locales.pt, './locales/pt.json');
  const ptStrings = JSON.parse(fs.readFileSync(path.join(root, 'locales', 'pt.json'), 'utf8'));
  assert.match(
    ptStrings.ios.NSAlarmKitUsageDescription,
    /^A Celeste usa alarmes para acordar você com /,
    'AlarmKit requires a non-empty Portuguese usage description'
  );

  const moduleConfig = JSON.parse(fs.readFileSync(moduleConfigFile, 'utf8'));
  assert.deepStrictEqual(
    moduleConfig.platforms,
    ['apple'],
    'a primeira release Android nao deve autoligar o modulo de despertador'
  );
  assert.deepStrictEqual(moduleConfig.apple.modules, ['CelesteAffirmationAlarmModule']);
  assert.strictEqual(moduleConfig.apple.podspecPath, './ios/CelesteAffirmationAlarm.podspec');
  assert.strictEqual(moduleConfig.android, undefined);

  const moduleSwift = fs.readFileSync(moduleSwiftFile, 'utf8');
  for (const method of ['getCapability', 'requestAuthorization', 'schedule', 'cancel', 'test']) {
    assert.match(moduleSwift, new RegExp(`AsyncFunction\\(\"${method}\"\\)`));
  }
  assert.match(moduleSwift, /#if canImport\(AlarmKit\)/);
  assert.match(moduleSwift, /#available\(iOS 26\.0, \*\)/);
  assert.match(moduleSwift, /@Field var audioBase64Wav: String\?/);
  assert.match(moduleSwift, /"apiVersion": "2"/);

  const coordinatorSwift = fs.readFileSync(coordinatorSwiftFile, 'utf8');
  assert.match(coordinatorSwift, /AlarmManager\.shared/);
  assert.match(coordinatorSwift, /scheduledAlarmIds/);
  assert.match(coordinatorSwift, /Alarm\.Schedule\.relative/);
  assert.match(coordinatorSwift, /\.weekly\(weekdays\)/);
  assert.match(coordinatorSwift, /Alarm\.Schedule\.fixed/);
  assert.match(coordinatorSwift, /try await alarmManager\.schedule/);
  assert.match(coordinatorSwift, /try alarmManager\.cancel/);
  assert.doesNotMatch(coordinatorSwift, /cancelExistingAlarm/);
  assert.match(coordinatorSwift, /private func install\(/);
  assert.match(coordinatorSwift, /systemIdsDefaultsKey/);
  assert.match(coordinatorSwift, /reconcileTrackedAlarms/);
  const installBlock = coordinatorSwift.slice(
    coordinatorSwift.indexOf('private func install('),
    coordinatorSwift.indexOf('private func soundsDirectory()')
  );
  assert.ok(
    installBlock.indexOf('alarmManager.schedule') < installBlock.indexOf('alarmManager.cancel(id: previousId)'),
    'a substituicao precisa confirmar o novo alarme antes de cancelar o anterior'
  );
  assert.match(coordinatorSwift, /result\["scheduledAlarmIds"\]/);
  assert.match(coordinatorSwift, /sound: \.named\(soundFileName\)/);
  assert.match(coordinatorSwift, /let localizedStopLabel = LocalizedStringResource/);
  assert.match(coordinatorSwift, /text: localizedStopLabel/);
  assert.match(coordinatorSwift, /appendingPathComponent\("Sounds"/);
  assert.match(coordinatorSwift, /if let audioBase64Wav/);
  assert.match(coordinatorSwift, /NeuralWavSoundWriter\.write/);
  assert.match(coordinatorSwift, /usesNeuralWav \? "wav" : "caf"/);
  assert.match(coordinatorSwift, /source: "neural_wav"/);
  assert.match(coordinatorSwift, /source: "local_speech"/);
  assert.match(coordinatorSwift, /contentsOfDirectory/);
  assert.match(coordinatorSwift, /isCelesteGeneratedSoundFile/);
  assert.match(coordinatorSwift, /removeTrackedSound\(forSystemId:/);
  assert.match(coordinatorSwift, /"apiVersion": "2"/);
  assert.doesNotMatch(coordinatorSwift, /UNUserNotificationCenter|UNNotificationRequest/);

  const soundWriterSwift = fs.readFileSync(soundWriterSwiftFile, 'utf8');
  assert.match(soundWriterSwift, /AVSpeechSynthesizer\(\)/);
  assert.match(soundWriterSwift, /synthesizer\.write\(utterance\)/);
  assert.match(soundWriterSwift, /maximumDuration: TimeInterval = 29/);
  assert.match(soundWriterSwift, /kAudioFormatLinearPCM/);

  const neuralWriterSwift = fs.readFileSync(neuralWriterSwiftFile, 'utf8');
  assert.match(neuralWriterSwift, /maximumEncodedCharacters = 2_000_000/);
  assert.match(neuralWriterSwift, /maximumDecodedBytes = 1_500_000/);
  assert.match(neuralWriterSwift, /maximumDuration: TimeInterval = 29/);
  assert.match(neuralWriterSwift, /Data\(base64Encoded: base64Wav, options: \[\]\)/);
  assert.match(neuralWriterSwift, /ascii\(data, at: 0\) == "RIFF"/);
  assert.match(neuralWriterSwift, /ascii\(data, at: 8\) == "WAVE"/);
  assert.match(neuralWriterSwift, /audioFormat == 1/);
  assert.match(neuralWriterSwift, /bitsPerSample == 16/);
  assert.match(neuralWriterSwift, /wavData\.write\(to: destinationURL, options: \.atomic\)/);
  assert.match(neuralWriterSwift, /AVAudioFile\(forReading: destinationURL\)/);
  assert.match(neuralWriterSwift, /decodedDuration <= maximumDuration/);

  const podspec = fs.readFileSync(podspecFile, 'utf8');
  assert.match(podspec, /s\.dependency 'ExpoModulesCore'/);
  assert.match(podspec, /:ios => '15\.1'/);

  const serviceSource = fs.readFileSync(serviceFile, 'utf8');
  assert.match(serviceSource, /requireOptionalNativeModule/);
  assert.doesNotMatch(serviceSource, /setTimeout|UNUserNotificationCenter/);

  const androidManifest = fs.readFileSync(androidManifestFile, 'utf8');
  for (const permission of [
    'SCHEDULE_EXACT_ALARM',
    'POST_NOTIFICATIONS',
    'FOREGROUND_SERVICE_MEDIA_PLAYBACK',
    'RECEIVE_BOOT_COMPLETED',
    'WAKE_LOCK',
  ]) {
    assert.match(androidManifest, new RegExp(permission));
  }
  assert.match(androidManifest, /AffirmationAlarmReceiver/);
  assert.match(androidManifest, /AffirmationAlarmRestoreReceiver/);
  assert.match(androidManifest, /AffirmationPlaybackService/);
  assert.doesNotMatch(androidManifest, /<uses-permission[^>]+USE_EXACT_ALARM/);

  const androidModule = fs.readFileSync(androidModuleFile, 'utf8');
  for (const method of ['getCapability', 'requestAuthorization', 'schedule', 'cancel', 'test']) {
    assert.match(androidModule, new RegExp(`AsyncFunction\\("${method}"\\)`));
  }
  assert.match(androidModule, /ACTION_REQUEST_SCHEDULE_EXACT_ALARM/);
  assert.match(androidModule, /POST_NOTIFICATIONS/);
  assert.match(androidModule, /canScheduleExactAlarms/);
  assert.match(androidModule, /PermissionsResponse/);
  assert.match(androidModule, /notificationPermission\.canAskAgain == false/);
  assert.match(androidModule, /notificationNeedsSettings -> "denied"/);
  assert.match(androidModule, /notificationNeedsSettings -> "authorization_denied"/);
  assert.match(androidModule, /"apiVersion" to API_VERSION/);

  const androidScheduler = fs.readFileSync(androidSchedulerFile, 'utf8');
  assert.match(androidScheduler, /setAlarmClock/);
  assert.match(androidScheduler, /filesDir, "affirmation-alarms"/);
  assert.match(androidScheduler, /FileOutputStream\(temporary\)/);
  assert.match(androidScheduler, /temporary\.renameTo\(destination\)/);
  assert.match(androidScheduler, /previous\?\.let/);
  assert.match(androidScheduler, /record\.token/);
  assert.match(androidScheduler, /WavValidator/);
  assert.match(androidScheduler, /MAX_DURATION_SECONDS = 29\.0/);
  assert.doesNotMatch(androidScheduler, /http:|https:|upload/i);

  const androidReceiver = fs.readFileSync(androidReceiverFile, 'utf8');
  assert.match(androidReceiver, /record\.token != token/);
  assert.match(androidReceiver, /startForegroundService/);
  const androidService = fs.readFileSync(androidServiceFile, 'utf8');
  assert.match(androidService, /AudioAttributes\.USAGE_ALARM/);
  assert.match(androidService, /MediaPlayer/);
  assert.match(androidService, /TextToSpeech/);
  assert.match(androidService, /ACTION_STOP/);
  assert.match(androidService, /PowerManager\.PARTIAL_WAKE_LOCK/);
  assert.match(androidService, /MAX_PLAYBACK_MILLIS = 35_000L/);
  assert.match(androidService, /postDelayed\(stopAfterMaximumDuration/);
  assert.doesNotMatch(androidService, /setFullScreenIntent/);

  process.stdout.write('Alarme de afirmacao: contrato JS e scaffolds nativos aprovados\n');
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
