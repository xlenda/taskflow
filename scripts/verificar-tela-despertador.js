const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { transformSync } = require('@babel/core');

const root = path.join(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function compile(relativePath) {
  const filename = path.join(root, relativePath);
  return transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    presets: ['babel-preset-expo'],
    sourceType: 'module',
  }).code;
}

function loadPureModule(relativePath) {
  const filename = path.join(root, relativePath);
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded._compile(compile(relativePath), filename);
  return loaded.exports;
}

for (const file of [
  'screens/AffirmationAlarmScreen.js',
  'screens/MorningRitualScreen.js',
  'screens/HomeScreen.js',
  'context/AppContext.js',
  'utils/alarmSchedule.js',
  'utils/personalAffirmations.js',
]) {
  compile(file);
}

const schedule = loadPureModule('utils/alarmSchedule.js');
assert.deepStrictEqual(schedule.normalizeAlarmWeekdays([7, 1, 3, 1]), [1, 3, 7]);
assert.strictEqual(schedule.normalizeAlarmWeekdays([]), null);
assert.strictEqual(schedule.normalizeAlarmWeekdays([0, 1]), null);
assert.strictEqual(schedule.normalizeAlarmWeekdays([1, '2']), null);
assert.deepStrictEqual(schedule.alarmWeekdaysOrDefault(undefined), [1, 2, 3, 4, 5, 6, 7]);
assert.deepStrictEqual(schedule.alarmWeekdaysOrDefault([]), [1, 2, 3, 4, 5, 6, 7]);

const {
  alarmAffirmationText,
  alarmContentBelongsToManifestation,
  personalAffirmationsForState,
  personalAlarmContentForState,
  resolvePersonalAlarmContent,
} = loadPureModule('utils/personalAffirmations.js');
const longAlarmText = alarmAffirmationText(`Eu escolho ${'presença e coragem '.repeat(30)}`);
assert.ok(longAlarmText.length > 0 && longAlarmText.length <= 280, 'frase longa do alarme deve ser cortada com segurança');
const affirmations = personalAffirmationsForState({
  manifestations: [
    { id: 'm1', affirmation: '  Eu avanço com calma.  ', lang: 'pt' },
    { id: 'empty', affirmation: ' ' },
  ],
  morningRitual: {
    wakeAffirmationId: 'custom',
    wakeAffirmationText: ' Minha frase pessoal. ',
    wakeAffirmationLang: 'pt',
    entries: [{ id: 'd1', affirmation: 'I trust my next step.', lang: 'en' }],
  },
});
assert.deepStrictEqual(
  affirmations,
  [
    { id: 'manifestation:m1', text: 'Eu avanço com calma.', lang: 'pt', source: 'manifestation' },
    { id: 'ritual:d1', text: 'I trust my next step.', lang: 'en', source: 'dream' },
    { id: 'custom', text: 'Minha frase pessoal.', lang: 'pt', source: 'custom' },
  ],
  'o despertador deve listar apenas conteúdo pessoal válido'
);

const richState = {
  lang: 'pt',
  anchorSceneId: 'm-rich',
  manifestations: [{
    id: 'm-rich',
    title: 'Meu caminho',
    story: 'Eu vejo meu caminho com detalhes, presença e escolhas possíveis.',
    affirmation: 'Eu sigo com presença.',
    lang: 'pt',
    journeySuiteByLang: {
      pt: {
        affirmations: [{ category: 'Peace', text: 'Eu cultivo paz no próximo passo.' }],
        visions: [{ category: 'Peace', title: 'Um dia sereno', story: 'Eu vivo um dia sereno e possível.' }],
      },
    },
  }],
  morningRitual: {
    wakeAffirmationId: 'anchor:m-rich',
    wakeAffirmationText: 'texto antigo',
    wakeAffirmationLang: 'pt',
    entries: [{ id: 'd-rich', affirmation: 'Eu recebo a manhã.', lang: 'pt' }],
  },
};
const alarmContent = personalAlarmContentForState(richState);
assert.ok(alarmContent.some((item) => item.source === 'affirmation'), 'afirmação pessoal ausente');
assert.ok(alarmContent.some((item) => item.source === 'vision'), 'visão pessoal ausente');
assert.ok(alarmContent.some((item) => item.id === 'anchor:m-rich' && item.source === 'anchor'), 'Cena-Âncora ausente');
assert.ok(alarmContent.some((item) => item.id === 'ritual:d-rich' && item.source === 'dream'), 'sonho deixou de ser opção');
assert.ok(alarmContent.some((item) => item.id === 'manifestation:m-rich'), 'ID legado deixou de ser resolvível');
assert.strictEqual(resolvePersonalAlarmContent(richState)?.id, 'anchor:m-rich');
for (const contentId of [
  'manifestation:m-rich',
  'anchor:m-rich',
  'm-rich:affirmation:Peace',
  'm-rich:vision:Peace',
]) {
  assert.strictEqual(
    alarmContentBelongsToManifestation(contentId, 'm-rich'),
    true,
    `${contentId} precisa ser limpo junto com sua manifestação`
  );
}
assert.strictEqual(alarmContentBelongsToManifestation('ritual:d-rich', 'm-rich'), false);

const screen = read('screens/AffirmationAlarmScreen.js').replace(/\r\n/g, '\n');
const activation = screen.slice(screen.indexOf('const activate = useCallback'), screen.indexOf('const deactivate = useCallback'));
const voicePrep = screen.slice(screen.indexOf('const prepareAlarmVoice = useCallback'), screen.indexOf('const activate = useCallback'));
const webSave = screen.slice(screen.indexOf('const saveWebChoice = useCallback'), screen.indexOf('const deactivate = useCallback'));
const cancellation = screen.slice(screen.indexOf('const deactivate = useCallback'), screen.indexOf('const goBack = useCallback'));
const selection = screen.slice(screen.indexOf('const saveSequence = useCallback'), screen.indexOf('const toggleDay = useCallback'));

for (const label of ['Afirmação', 'Visão', 'Cena-Âncora', 'Sonho', 'Sua frase']) {
  assert.ok(screen.includes(label), `seletor do despertador perdeu o rótulo ${label}`);
}

assert.ok(
  screen.includes('wakeSequenceItemsForState(state, lang)') &&
    screen.includes('wakeSequenceOptionsForState(state, lang)') &&
    screen.includes('alarmPhraseForState(state, items)'),
  'sequência, opções e frase do alarme precisam vir dos resolvedores compartilhados'
);
for (const source of ['affirmation', 'vision', 'anchor', 'dream', 'custom']) {
  assert.ok(screen.includes(`source === '${source}'`), `rótulo do conteúdo ${source} ausente`);
}
assert.ok(screen.includes('testID="alarm-time-input"'), 'horário editável ausente');
assert.ok(screen.includes('accessibilityRole="checkbox"'), 'dias devem ser checkboxes acessíveis');
for (let day = 1; day <= 7; day += 1) {
  assert.ok(screen.includes(`value: ${day}`), `dia ISO ${day} ausente`);
}
assert.ok(screen.includes('<FlatList'), 'seletor de afirmações deve continuar virtualizado');
assert.ok(
  activation.includes('await requestAffirmationAlarmAuthorization()'),
  'autorizacao precisa nascer do CTA explicito antes de gerar voz'
);
assert.ok(
  activation.includes('requestAuthorization: false'),
  'agendamento deve reutilizar a permissao ja confirmada'
);
assert.ok(
  activation.indexOf('await scheduleAffirmationAlarm') < activation.indexOf('saveMorningRitualPreferences'),
  'o agendamento nativo precisa ser confirmado antes da persistência'
);
assert.ok(
  activation.includes('if (response.ok === true)') &&
    activation.includes('weekdays,') &&
    activation.includes('wakeAffirmationText: selected.text') &&
    activation.includes('wakeNarratorId: narration.narratorId') &&
    activation.includes('wakeSoundSource: response.soundSource'),
  'sucesso deve persistir exatamente frase, voz, horário e dias confirmados'
);
assert.ok(
  selection.includes('saveMorningRitualPreferences(patch)') && selection.includes('addToWakeSequence('),
  'montar a sequência salva pelo provider, que preserva a frase confirmada de um alarme ativo'
);
assert.ok(
  !selection.includes('scheduleAffirmationAlarm') &&
    !selection.includes('requestAffirmationAlarmAuthorization'),
  'montar a sequência não pode pedir permissão nem mexer no alarme nativo'
);
assert.ok(
  cancellation.indexOf('await cancelAffirmationAlarm') < cancellation.indexOf('reminderEnabled: false'),
  'cancelamento também precisa ser confirmado antes de esconder o alarme'
);
assert.ok(screen.includes('Linking.openSettings()'), 'permissão negada precisa oferecer Ajustes');
assert.ok(
  /\{permissionOff && Platform\.OS !== 'web' \? \(/.test(screen) &&
    !/permissionOff[\s\S]{0,60}Platform\.OS === 'ios'/.test(screen),
  'Abrir Ajustes precisa ficar disponível para permissão negada no Android e no iOS'
);
// Android 13+: notificações desligadas nos Ajustes DEPOIS de concedidas voltam como "pode pedir de novo"
// (status denied + canAskAgain true). Lembrete ligado sem permissão = desligado, nunca "Lembrete ativo".
const permissionOffDecl = (screen.match(/const permissionOff =[\s\S]*?;\r?\n/) || [''])[0];
assert.ok(
  /feedback === 'denied'/.test(permissionOffDecl) &&
    /capability\?\.authorization === 'denied'/.test(permissionOffDecl) &&
    /reminderMode && ritual\.reminderEnabled && capability\?\.supported === true && capability\.canSchedule === false/.test(permissionOffDecl),
  'lembrete ligado sem permissão de notificação precisa contar como desligado'
);
assert.ok(
  /const alarmSettled = ritual\.reminderEnabled && !dirty && !soundUpdate && !permissionOff;/.test(screen),
  'o check verde de "ativo" não pode aparecer com a permissão desligada'
);
assert.ok(/: permissionOff\s*\? t\(reminderMode \? COPY\.reminderDenied : COPY\.denied\)/.test(screen), 'status de notificações desligadas');
assert.ok(screen.includes('O aparelho não confirmou o agendamento. Nada foi salvo'), 'erro honesto ausente');
assert.ok(
  activation.includes("let activationStage = 'permission'") &&
    activation.includes("activationStage = 'schedule'") &&
    activation.includes("activationStage === 'permission' ? 'permission_failed' : 'failed'"),
  'falhas de permissao e de agendamento precisam ter diagnosticos distintos'
);
// Decisão B: a voz da nuvem nunca mais derruba a ativação (cai para a fala do aparelho), então não existe
// estado "voz falhou": o caminho morto saiu e a linha de estado diz em palavras que a voz do aparelho está em uso.
assert.ok(
  !/voice_failed|voiceFailed|activationStage = 'voice'/.test(screen),
  'o caminho morto de "voz falhou" precisa sair da tela'
);
assert.ok(
  screen.includes("feedback === 'permission_failed'") &&
    screen.includes('Não foi possível verificar a permissão do aparelho.'),
  'falha ao consultar permissao precisa de mensagem propria'
);
assert.ok(
  voicePrep.includes('alarmVoiceOrDeviceSpeech(') &&
    voicePrep.includes('narration.preparePersonal') &&
    voicePrep.includes('wavBytesToBase64(prepared.bytes)') &&
    activation.includes('const audioBase64Wav = await prepareAlarmVoice();') &&
    activation.includes('audioBase64Wav,'),
  'o alarme real precisa receber a mesma voz neural escolhida na prévia'
);
assert.ok(
  activation.indexOf('await prepareAlarmVoice()') < activation.indexOf('await scheduleAffirmationAlarm'),
  'a voz neural precisa estar pronta antes de tocar no agendamento nativo'
);
assert.ok(
  activation.indexOf('await requestAffirmationAlarmAuthorization()') <
    activation.indexOf('await prepareAlarmVoice()'),
  'permissao negada nao pode consumir uma geracao de voz paga'
);
assert.ok(!/elevenlabs|voiceIdentifier|EXPO_PUBLIC_ELEVEN/i.test(screen), 'despertador não pode expor segredo de voz');

assert.ok(
  activation.indexOf('await confirmAsync') < activation.indexOf('await prepareAlarmVoice()'),
  'ativacao nativa deve pedir confirmacao antes de gerar audio ou solicitar permissao'
);
assert.ok(
  screen.includes("AppState.addEventListener('change'") &&
    screen.includes("nextState === 'active'") &&
    screen.includes('refreshCapability()'),
  'voltar dos ajustes precisa atualizar a permissao do aparelho'
);
assert.ok(
  webSave.includes('saveMorningRitualPreferences') &&
    webSave.includes('wakeAffirmationText: selected.text') &&
    webSave.includes("setFeedback('saved_draft')"),
  'o site deve salvar e confirmar o rascunho do despertador'
);
assert.ok(
  !webSave.includes('reminderEnabled: true') && !webSave.includes('scheduleAffirmationAlarm'),
  'salvar no site nao pode fingir que um alarme nativo foi ativado'
);
assert.ok(
  screen.includes("Platform.OS === 'web' ? saveWebChoice : reminderMode ? activateReminder : activate") &&
    screen.includes('Salvar minha escolha'),
  'o CTA web precisa confirmar a escolha em vez de parecer inerte'
);

// ---------------------------------------------------------------------------------------------------------
// Tarefa 16 — a tela escolhe o modo pelo aparelho, testa o despertador e diz o estado em palavras.
// As regras são funções puras exportadas pela própria tela; aqui elas rodam de verdade (tudo o que a tela
// importa vira um dublê inerte) com capacidades vindas do adaptador real.
// ---------------------------------------------------------------------------------------------------------
function loadWithMocks(relativePath, mockFor) {
  const filename = path.join(root, relativePath);
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const code = compile(relativePath);
  const originalLoad = Module._load;
  Module._load = (request, parent, isMain) => {
    if (request.startsWith('@babel/runtime')) return originalLoad(request, parent, isMain);
    return mockFor(request, () => originalLoad(request, parent, isMain));
  };
  try {
    loaded._compile(code, filename);
  } finally {
    Module._load = originalLoad;
  }
  return loaded.exports;
}
const inert = new Proxy(function inertDouble() {}, {
  get: (_target, key) => (key === '__esModule' ? true : typeof key === 'symbol' ? undefined : inert),
  apply: () => inert,
  construct: () => inert,
});
const rules = loadWithMocks('screens/AffirmationAlarmScreen.js', () => inert);
const alarmService = loadWithMocks('services/affirmationAlarm.js', (request, real) =>
  request === 'expo-modules-core'
    ? { requireOptionalNativeModule: () => null }
    : request === 'react-native'
    ? { NativeModules: {}, Platform: { OS: 'web' } }
    : real()
);
const fakeNative = (authorization) => ({
  getCapability: async () => ({ supported: true, authorization, apiVersion: '2', scheduledAlarmIds: [] }),
  requestAuthorization: async () => ({ authorization }),
  schedule: async () => ({ ok: true }),
  cancel: async () => ({ ok: true }),
  test: async () => ({ ok: true }),
});
const capabilityOf = (platform, nativeModule) =>
  alarmService.createAffirmationAlarmAdapter({ platform, getNativeModule: () => nativeModule }).getCapability();
const isCopy = (copy) =>
  !!copy && typeof copy.pt === 'string' && typeof copy.en === 'string' && copy.pt.length >= 6 && copy.en.length >= 5;
const saysAlarm = (copy) => /alarm/i.test(`${copy.pt} ${copy.en}`); // pega "alarme" e "alarm"

async function verifyWakeRules() {
  // (A) O modo vem do aparelho, dentro da tela; nenhuma tela nem o provider usa mais a bandeira do módulo.
  const component = screen.slice(screen.indexOf('export default function AffirmationAlarmScreen'));
  assert.ok(
    component.includes('const wakeMode = wakeModeForPlatform(Platform);') &&
      component.includes("const reminderMode = wakeMode === 'reminder';") &&
      !/^const reminderMode\b/m.test(screen),
    'reminderMode precisa vir de wakeModeForPlatform, dentro da tela (iPhone abaixo do iOS 26 = lembrete)'
  );
  for (const file of [
    'screens/AffirmationAlarmScreen.js',
    'screens/HomeScreen.js',
    'screens/MorningRitualScreen.js',
    'context/AppContext.js',
  ]) {
    assert.ok(
      !read(file).includes('RELEASE_FEATURES.affirmationAlarm'),
      `${file} ainda decide pelo módulo do alarme em vez do modo do aparelho (wakeModeForPlatform)`
    );
  }
  assert.ok(
    read('screens/HomeScreen.js').includes(
      "t(wakeModeForPlatform(Platform) === 'alarm' ? S.morningActive : S.wakeReminderActive"
    ),
    'a Home só diz "Despertador ativo" onde existe alarme de verdade'
  );

  // Capacidades reais, uma por motivo.
  const { test: _noTest, ...nativeWithoutTest } = fakeNative('authorized');
  const ready = await capabilityOf({ OS: 'ios', Version: '26.0' }, fakeNative('authorized'));
  const denied = await capabilityOf({ OS: 'ios', Version: '26.0' }, fakeNative('denied'));
  const byReason = {
    ios_version_unsupported: await capabilityOf({ OS: 'ios', Version: '18.5' }, fakeNative('authorized')),
    native_module_missing: await capabilityOf({ OS: 'ios', Version: '26.0' }, null),
    native_module_incomplete: await capabilityOf({ OS: 'ios', Version: '26.0' }, nativeWithoutTest),
    // O módulo montado com SDK anterior ao iOS 26 responde isto (CelesteAffirmationAlarmModule.swift).
    alarmkit_sdk_unavailable: await capabilityOf(
      { OS: 'ios', Version: '26.0' },
      {
        ...fakeNative('authorized'),
        getCapability: async () => ({ supported: false, reason: 'alarmkit_sdk_unavailable' }),
      }
    ),
  };
  assert.strictEqual(ready.canTest, true);
  assert.strictEqual(denied.authorization, 'denied');

  // Passo 1: cada motivo tem texto em pt e en e nenhum cai no genérico; o código técnico fica só atrás do ⓘ.
  const generic = rules.deviceStatus('alarm', { supported: false, reason: 'motivo_que_ninguem_previu' });
  assert.ok(isCopy(generic.copy), 'motivo desconhecido ainda precisa de uma frase');
  assert.strictEqual(rules.deviceStatus('alarm', ready), null, 'aparelho pronto não tem motivo a dizer');
  assert.strictEqual(rules.deviceStatus('alarm', null), null);
  const spoken = new Map();
  for (const [reason, capability] of Object.entries(byReason)) {
    assert.strictEqual(capability.reason, reason, `o adaptador deixou de devolver ${reason}`);
    const status = rules.deviceStatus('alarm', capability);
    assert.ok(status && isCopy(status.copy), `motivo ${reason} sem texto em pt e en`);
    assert.notStrictEqual(status.copy, generic.copy, `motivo ${reason} cai na frase genérica`);
    assert.notStrictEqual(status.copy.pt, status.copy.en, `motivo ${reason} com o mesmo texto nos dois idiomas`);
    assert.ok(
      !/[a-z]+_[a-z_]+/.test(`${status.copy.pt} ${status.copy.en}`),
      `motivo ${reason}: o código técnico não pode aparecer na frase`
    );
    assert.strictEqual(status.code, reason, `motivo ${reason}: o código precisa seguir para o ⓘ`);
    spoken.set(reason, status.copy);
  }
  assert.strictEqual(
    new Set(
      ['ios_version_unsupported', 'native_module_missing', 'native_module_incomplete'].map((reason) => spoken.get(reason))
    ).size,
    3,
    'versão do iOS, módulo ausente e módulo incompleto precisam de frases diferentes'
  );
  const deniedStatus = rules.deviceStatus('alarm', denied);
  assert.ok(
    deniedStatus &&
      isCopy(deniedStatus.copy) &&
      deniedStatus.copy !== generic.copy &&
      /Alarmes/.test(deniedStatus.copy.pt) &&
      /Alarm/.test(deniedStatus.copy.en),
    'permissão negada precisa de frase própria'
  );
  // Voz do aparelho em uso: dita em palavras na linha de estado (decisão B).
  const withPhoneVoice = rules.activeStatus('alarm', 'local_speech');
  assert.ok(
    isCopy(withPhoneVoice) &&
      withPhoneVoice !== rules.activeStatus('alarm', 'neural_wav') &&
      /voz do aparelho/.test(withPhoneVoice.pt) &&
      /phone[’']s voice/.test(withPhoneVoice.en) &&
      withPhoneVoice.pt.includes('{time}') &&
      withPhoneVoice.en.includes('{time}') &&
      !/local_speech/.test(`${withPhoneVoice.pt} ${withPhoneVoice.en}`),
    'voz do aparelho em uso precisa ser dita em palavras, em pt e en'
  );
  assert.strictEqual(rules.activeStatus('alarm', null), rules.activeStatus('alarm', 'neural_wav'));
  assert.ok(
    screen.includes('t(activeStatus(wakeMode, ritual.wakeSoundSource), {') &&
      screen.includes('const device = deviceStatus(wakeMode, capability);') &&
      /: device\n\s+\? t\(device\.copy\)/.test(screen),
    'a linha de estado precisa usar as regras testadas aqui'
  );
  // O código técnico só existe dentro da folha do ⓘ.
  const sheetAt = screen.indexOf('testID="wake-info-sheet"');
  assert.ok(sheetAt > 0 && screen.includes('testID="wake-info"'), 'botão ⓘ e a folha dele ausentes');
  assert.ok(
    !/\.code\b/.test(screen.slice(screen.indexOf('const status = busy'), screen.indexOf('const sourceLabel ='))),
    'a linha de estado não pode mostrar o código técnico'
  );

  // Passo 1 + decisão E: "Testar despertador" só no modo alarme e só com canTest.
  assert.strictEqual(rules.showsAlarmTest('alarm', ready), true);
  for (const [mode, capability, why] of [
    ['alarm', denied, 'permissão negada (canTest falso)'],
    ['alarm', byReason.native_module_incomplete, 'nativo sem `test`'],
    ['alarm', { supported: true }, 'capacidade sem canTest'],
    ['alarm', null, 'capacidade ainda não lida'],
    ['reminder', ready, 'modo lembrete'],
    ['none', ready, 'site'],
  ]) {
    assert.strictEqual(rules.showsAlarmTest(mode, capability), false, `botão de teste aparecendo com ${why}`);
  }
  assert.strictEqual((screen.match(/testID="test-affirmation-alarm"/g) || []).length, 1);
  assert.ok(
    /\{showsAlarmTest\(wakeMode, capability\) \? \(\s*<PrimaryButton\s+testID="test-affirmation-alarm"/.test(screen),
    'o botão de teste precisa nascer de showsAlarmTest (modo alarme + canTest)'
  );
  const testing = screen.slice(
    screen.indexOf('const testAlarm = useCallback'),
    screen.indexOf('const activateReminder = useCallback')
  );
  assert.ok(
    testing.includes('await testAffirmationAlarm({') &&
      testing.includes('affirmation: selected.text') &&
      testing.includes('audioBase64Wav,') &&
      // O som exato: a fala do aparelho quando é ela que está agendada; senão a mesma preparação do ativar.
      testing.includes("ritual.wakeSoundSource === 'local_speech'") &&
      testing.includes(': await prepareAlarmVoice()') &&
      testing.indexOf("setFeedback('test_waiting')") > testing.indexOf('await testAffirmationAlarm({') &&
      /setTimeout\([\s\S]*'test_asked'[\s\S]*, 10000\)/.test(testing) &&
      !/scheduleAffirmationAlarm|saveMorningRitualPreferences/.test(testing),
    'o teste toca em 10 s com o som que será usado, sem mexer no alarme salvo'
  );
  assert.ok(
    /feedback === 'test_waiting'\s+\? t\(COPY\.testWaiting\)/.test(screen) &&
      /feedback === 'test_asked'\s+\? t\(COPY\.testAsked\)/.test(screen) &&
      screen.includes("testWaiting: { pt: 'Toca em 10 s', en: 'Rings in 10 s' }") &&
      screen.includes("testAsked: { pt: 'Tocou?', en: 'Did it ring?' }") &&
      screen.includes("test: { pt: 'Testar despertador', en: 'Test alarm' }"),
    'o teste fala em uma linha: "Toca em 10 s" e depois "Tocou?"'
  );

  // Passo 1 + decisão F: no modo lembrete o rótulo principal é "Lembrete com som" e nada fala em alarme.
  assert.deepStrictEqual(rules.modeLabel('reminder'), { pt: 'Lembrete com som', en: 'Reminder with sound' });
  assert.ok(isCopy(rules.modeLabel('alarm')) && rules.modeLabel('alarm') !== rules.modeLabel('reminder'));
  const reminderSpoken = [
    rules.modeLabel('reminder'),
    rules.activeStatus('reminder', null),
    rules.activeStatus('reminder', 'local_speech'),
    rules.deviceStatus('reminder', { supported: true, authorization: 'denied', canSchedule: false }).copy,
    rules.deviceStatus('reminder', { supported: false, reason: 'unsupported' }).copy,
    ...[
      { enabled: false, dirty: false },
      { enabled: true, dirty: true },
      { enabled: true, dirty: false, needsResave: true },
    ].map((state) => rules.saveAction({ web: false, mode: 'reminder', ...state }).label),
  ];
  for (const copy of reminderSpoken) {
    assert.ok(isCopy(copy), 'texto do modo lembrete sem pt/en');
    assert.ok(!saysAlarm(copy), `modo lembrete não pode falar em alarme: ${JSON.stringify(copy)}`);
  }
  assert.ok(
    /testID="wake-mode-label"[^>]*>\s*\{t\(modeLabel\(wakeMode\)\)\}/.test(screen),
    'o rótulo do modo precisa aparecer na tela'
  );
  // No ⓘ: não toca no modo silencioso nem em Foco (iPhone); no Android, nem em Não Perturbe.
  const linesText = (lines, lang) => lines.map((line) => line.copy[lang]).join(' | ');
  const iosReminder = rules.infoLines({ mode: 'reminder', os: 'ios' });
  assert.ok(iosReminder.every((line) => isCopy(line.copy) && typeof line.icon === 'string'));
  assert.ok(
    /modo silencioso nem em Foco/.test(linesText(iosReminder, 'pt')) &&
      /silent mode or Focus/.test(linesText(iosReminder, 'en')),
    'ⓘ do lembrete no iPhone precisa dizer que não toca no modo silencioso nem em Foco'
  );
  assert.ok(/iOS 26/.test(linesText(iosReminder, 'pt')), 'ⓘ do lembrete no iPhone diz o que falta para o alarme');
  const androidReminder = rules.infoLines({ mode: 'reminder', os: 'android' });
  assert.ok(
    /Não Perturbe/.test(linesText(androidReminder, 'pt')) &&
      !/Foco|iOS/.test(linesText(androidReminder, 'pt')) &&
      /atrasar alguns minutos/.test(linesText(androidReminder, 'pt')) &&
      /a few minutes late/.test(linesText(androidReminder, 'en')),
    'ⓘ do lembrete no Android: Não Perturbe e o atraso possível, sem falar do iPhone'
  );
  const alarmInfo = rules.infoLines({ mode: 'alarm', os: 'ios' });
  assert.ok(
    alarmInfo.length > 0 &&
      !alarmInfo.some((line) => line.params) &&
      !/aparelho lê/.test(linesText(alarmInfo, 'pt')),
    'sem código e sem voz do aparelho, o ⓘ não inventa essas linhas'
  );
  const alarmInfoFull = rules.infoLines({
    mode: 'alarm',
    os: 'ios',
    soundSource: 'local_speech',
    code: 'native_module_missing',
  });
  assert.ok(/aparelho lê/.test(linesText(alarmInfoFull, 'pt')) && /phone reads/.test(linesText(alarmInfoFull, 'en')));
  assert.deepStrictEqual(alarmInfoFull.at(-1).params, { code: 'native_module_missing' }, 'o código técnico vai para o ⓘ');
  assert.ok(alarmInfoFull.at(-1).copy.pt.includes('{code}') && alarmInfoFull.at(-1).copy.en.includes('{code}'));
  assert.ok(
    screen.includes('infoLines({') && screen.indexOf('t(line.copy, line.params)') > sheetAt,
    'a folha do ⓘ precisa mostrar as linhas testadas aqui'
  );
  assert.ok(!screen.includes('testID="wake-reminder-note"'), 'a explicação do lembrete mora no ⓘ, não solta na tela');

  // Decisão F: trocar hora ou dias com ele ligado mostra "Salvar alterações" em destaque.
  for (const mode of ['alarm', 'reminder']) {
    assert.deepStrictEqual(
      rules.saveAction({ web: false, mode, enabled: true, dirty: true, needsResave: false }),
      { label: { pt: 'Salvar alterações', en: 'Save changes' }, variant: 'solid' },
      `${mode}: alteração não salva precisa do botão em destaque`
    );
    assert.strictEqual(
      rules.saveAction({ web: false, mode, enabled: true, dirty: false, needsResave: false }),
      null,
      `${mode}: sem nada a salvar, o botão não concorre com o resto`
    );
    assert.strictEqual(rules.saveAction({ web: false, mode, enabled: false, dirty: false }).variant, 'solid');
  }
  // Decisão D: a voz da Celeste só é tentada de novo quando ela salva de novo (botão discreto, sem gatilho automático).
  assert.deepStrictEqual(
    rules.saveAction({ web: false, mode: 'alarm', enabled: true, dirty: false, needsResave: true }),
    { label: { pt: 'Salvar de novo', en: 'Save again' }, variant: 'soft' }
  );
  assert.strictEqual(
    rules.saveAction({ web: true, mode: 'none', enabled: false, dirty: false }).label.pt,
    'Salvar minha escolha'
  );
  assert.ok(
    screen.includes('const save = saveAction({') &&
      /\{save \? \(\s*<PrimaryButton\s+testID="activate-affirmation-alarm"/.test(screen),
    'o botão principal precisa nascer de saveAction'
  );
}

const morning = read('screens/MorningRitualScreen.js');
assert.ok(morning.includes("mode = 'dreams'"), 'ritual deve abrir em modo somente sonhos');
assert.ok(morning.includes("const alarmVisible = mode === 'combined'"), 'modo legado precisa ficar explicitamente isolado');
assert.ok(morning.includes('{alarmVisible ? ('), 'configuração antiga do alarme não foi escondida');
assert.ok(
  morning.includes("addToWakeSequence({ kind: 'affirmation', id: `ritual:${entryId}` })") &&
    morning.includes("navigation.navigate('AffirmationAlarm')"),
  'frase do sonho deve entrar no despertar e abri-lo sem agendar silenciosamente'
);
assert.ok(
  morning.includes('hasCurrentAdultCloudConsent(state.profile)') &&
    morning.includes('cloudDreamConsent === true') &&
    morning.includes('transformDreamWithKnowledge'),
  'sonho só pode ir ao Gemini com consentimentos explícitos e confirmação adulta'
);
assert.ok(!morning.includes('console.log('), 'conteúdo do sonho não pode ir para logs');

const home = read('screens/HomeScreen.js');
assert.ok(home.includes('testID="open-dream-journal"'), 'atalho de sonhos ausente da Home');
assert.ok(home.includes('testID="open-affirmation-alarm"'), 'atalho separado do despertador ausente da Home');
assert.ok(home.includes("navigation.navigate('AffirmationAlarm')"), 'Home não abre a nova tela');
assert.ok(
  home.includes("alarmTitle: { en: 'My wake-up', pt: 'Meu despertar' }") &&
    home.includes("morningPrepared: { en: 'Content selected for {time}', pt: 'Conteúdo escolhido para {time}' }"),
  'Home não pode reduzir o conteúdo escolhido do despertador a uma afirmação'
);

assert.ok(
  morning.includes('usar o conteúdo escolhido como despertador real') &&
    morning.includes('The alarm content could not be confirmed'),
  'mensagens legadas do despertador ainda tratam todo conteúdo como afirmação'
);

const appConfig = JSON.parse(read('app.json'));
// Janela do iPhone no idioma do celular: base em inglês, português em locales/pt.json.
const alarmUsage = appConfig.expo?.ios?.infoPlist?.NSAlarmKitUsageDescription || '';
for (const label of ['affirmation', 'vision', 'Anchor Scene', 'dream phrase', 'own phrase']) {
  assert.ok(alarmUsage.includes(label), `NSAlarmKitUsageDescription (en) omite ${label}`);
}
const alarmUsagePt = JSON.parse(read('locales/pt.json')).ios?.NSAlarmKitUsageDescription || '';
for (const label of ['afirmação', 'visão', 'Cena-Âncora', 'frase de sonho', 'frase própria']) {
  assert.ok(alarmUsagePt.includes(label), `NSAlarmKitUsageDescription (pt) omite ${label}`);
}

assert.ok(home.includes('testID="open-community-home"'), 'comunidade continua escondida fora da Home');

const content = read('constants/content.js');
const context = read('context/AppContext.js');
const app = read('App.js');
assert.ok(content.includes('weekdays: [1, 2, 3, 4, 5, 6, 7]'), 'estado inicial deve repetir todos os dias');
assert.ok(context.includes('weekdays: alarmWeekdaysOrDefault(savedRitual.weekdays)'), 'estado legado não migra os dias');
assert.ok(context.includes('normalizeAlarmWeekdays(patch.weekdays)'), 'patch de dias não é validado');
assert.ok(content.includes('wakeNarratorId: null'), 'estado inicial não acompanha a voz do despertador');
assert.ok(context.includes('isNarratorId(savedRitual.wakeNarratorId)'), 'voz salva do alarme não é validada');
assert.ok(
  app.includes("import { resolvePersonalAlarmContent } from './utils/personalAffirmations'") &&
    app.includes('return resolvePersonalAlarmContent(state)'),
  'sincronização nativa deve usar o mesmo resolvedor validado mostrado na tela'
);

verifyWakeRules().then(
  () => process.stdout.write('Tela de despertador separada, transacional e recorrente aprovada\n'),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
