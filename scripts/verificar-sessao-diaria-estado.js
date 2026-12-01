// Portão do estado da sessão diária no app (correções da revisão da 1.0.3): a sessão ouvida sempre existe para o
// check-in contar (CR4), o que fica guardado é o que ela ouviu (CX5), um pedido por abertura e por volta ao primeiro
// plano (CX7) e a tentativa paga gravada no disco antes do envio (CX8).
const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { transformSync } = require('@babel/core');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');

// Babel nos arquivos do projeto, inclusive nos imports aninhados (utils em ESM).
function load(relative) {
  const originalJs = Module._extensions['.js'];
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
  try {
    return require(path.join(root, relative));
  } finally {
    Module._extensions['.js'] = originalJs;
  }
}

const { answerCheckin, attachNext, createDailySession, markHeard, placeSessionTexts, validDailyTexts } =
  load('utils/dailySession.js');
const { applySessionCheckin } = load('utils/guidedSession.js');
const { MAX_DAILY_SESSION_ATTEMPTS, localSessionTexts, resolveDailySessionTexts } = load('services/generateDailySession.js');
const { CLOUD_CONSENT_VERSION } = load('constants/cloudConsent.js');

const DAY = '2026-12-01';
const CATS = ['Love', 'Wealth', 'Career', 'Health', 'Confidence', 'Peace'];
const state = (extra = {}) => ({
  lang: 'pt',
  anchorSceneId: 'm1',
  onboardingDone: true,
  profile: { name: 'Ana', cloudPersonalization: true, cloudAdultConfirmed: true, cloudConsentVersion: CLOUD_CONSENT_VERSION },
  manifestations: [{
    id: 'm1',
    title: 'Minha casa clara perto do mar',
    category: 'Peace',
    story: 'Eu entro na minha cena com calma e presença. '.repeat(14).trim(),
    affirmation: 'Eu sigo com presença.',
    lang: 'pt',
    goalDays: 21,
    sessions: [],
    evidence: [],
    journeySuiteByLang: {
      pt: { visions: [], affirmations: CATS.map((category) => ({ category, text: 'Eu sigo firme no meu caminho, com calma.' })) },
    },
  }],
  morningRitual: { entries: [] },
  dailySession: null,
  ...extra,
});
const AI = {
  recognition: 'Ontem você disse que descansou, e isso mostra cuidado consigo de verdade. Você separou um tempo só seu e olhou para o que importa. É assim que o seu desejo continua vivo, no seu tempo, sem pressa e sem cobrança alguma.',
  affirmations: [
    'Eu me trato com a paciência que ofereço a quem amo, todos os dias.',
    'Eu reconheço o esforço que ninguém vê e dou a ele o valor que tem.',
    'Eu cuido do que desejo com calma, sem provar nada a ninguém hoje.',
  ],
  closing: 'Você merece cuidar do que deseja com calma. Hoje, um gesto só: diga em voz alta uma coisa que fez bem.',
  lang: 'pt',
  source: 'ai',
  care: false,
  aiAttempts: 1,
};
assert.ok(validDailyTexts(AI), 'fixture: textos da IA dentro dos limites');

// ---------- CR4: ouviu tudo sem sessão guardada -> a sessão 1 nasce no markHeard e o check-in conta ----------
const local = localSessionTexts(state(), 1, DAY);
assert.ok(validDailyTexts(local) && local.source === 'local' && local.aiAttempts === 0, 'textos do aparelho válidos, sem tentativa');
const born = markHeard(null, DAY, 1, local);
assert.ok(born && born.number === 1 && born.heardOn === DAY && born.texts === local, 'sem sessão: a sessão 1 nasce ouvida');
assert.strictEqual(markHeard(null, DAY, 1), null, 'sem textos para nascer: nada inventado');
assert.strictEqual(markHeard(null, DAY, 2, local), null, 'só a sessão 1 nasce no fim de uma sessão');
const answered = applySessionCheckin(state({ dailySession: born }), { day: DAY, text: 'Foi bom ouvir', via: 'text', now: `${DAY}T09:00:00.000Z` });
assert.strictEqual(answered.dailySession.answeredOn, DAY, 'o check-in depois de ouvir sem sessão guardada conta');
assert.deepStrictEqual(answered.manifestations[0].sessions, [DAY], 'e o dia entra uma vez');
const context = read('context/AppContext.js');
const heardStart = context.indexOf('const markSessionHeard = useCallback(');
const heardBlock = context.slice(heardStart, context.indexOf('const setNextSessionTexts', heardStart));
assert.ok(
  /\(day, number, heardTexts\) =>/.test(heardBlock) &&
    /const texts = heardTexts \|\| \(current \? undefined : localSessionTexts\(s, 1, day\)\);/.test(heardBlock) &&
    /markHeard\(current, day, number, texts\)/.test(heardBlock),
  'AppContext: markSessionHeard(day, number, heardTexts) cria a sessão 1 com os textos do aparelho quando falta'
);
// answerSessionCheckin -> { counted }, com a mesma regra que grava
assert.ok(
  /const counted = !!current && applySessionCheckin\(current, input\) !== current;/.test(heardBlock) &&
    /setState\(\(s\) => \(s \? applySessionCheckin\(s, input\) : s\)\);/.test(heardBlock) &&
    /return \{ counted \};/.test(heardBlock),
  'AppContext: answerSessionCheckin devolve { counted } para a tela avisar a recusa'
);
const refused = applySessionCheckin(state({ dailySession: createDailySession(local) }), { day: DAY, text: 'Sem ouvir', via: 'text', now: `${DAY}T09:00:00.000Z` });
assert.strictEqual(refused.dailySession.answeredOn, null, 'sem ter ouvido: recusada (counted false)');

// ---------- CX5: a IA chegou no meio; o que fica é o que ela ouviu ----------
const playing = { ...createDailySession({ ...local, used: ['Eu sigo firme.'] }), texts: { ...AI, used: ['Eu sigo firme.'] } };
const heard = markHeard(playing, DAY, 1, local);
assert.deepStrictEqual(
  [heard.texts.recognition, heard.texts.affirmations, heard.texts.source],
  [local.recognition, local.affirmations, 'local'],
  'o relatório e o histórico dizem o texto que tocou, não o que a IA mandou durante a sessão'
);
assert.deepStrictEqual(heard.texts.used, ['Eu sigo firme.'], 'as afirmações já usadas seguem para a próxima sessão');
assert.strictEqual(placeSessionTexts(heard, 1, AI), heard, 'depois de ouvida, a resposta da IA não troca nada');
assert.strictEqual(markHeard(heard, DAY, 1, AI), heard, 'reouvir não troca os textos');
assert.strictEqual(markHeard(playing, DAY, 2, local), playing, 'outra sessão (virada da meia-noite): nada muda');
// placeSessionTexts: a 1ª que nasce, a atual não ouvida, a seguinte só depois da resposta
assert.strictEqual(placeSessionTexts(null, 1, local).texts, local);
assert.strictEqual(placeSessionTexts(null, 2, local), null);
const answeredDs = answerCheckin(heard, { day: DAY, text: 'Foi bom', via: 'text' }).ds;
assert.deepStrictEqual(placeSessionTexts(answeredDs, 2, AI), attachNext(answeredDs, AI), 'a seguinte entra depois da resposta');

// ---------- CX7: um pedido por abertura E por volta ao primeiro plano; aiAttempts é o teto ----------
const effectStart = context.indexOf('// Quem cuida da sessão:');
const effect = context.slice(effectStart, context.indexOf('const retryLoad', effectStart));
assert.ok(
  /const askedKey = `\$\{generationEpoch\}:\$\{foregroundCount\}:\$\{number\}`;/.test(effect) &&
    /\[dailySession, sessionExists, foregroundCount,/.test(effect),
  'AppContext: a trava do pedido diário é por abertura e por volta ao primeiro plano (falha ou rede caída tenta de novo)'
);

// ---------- CX8: a tentativa vai para o disco ANTES do envio ----------
async function attempts() {
  assert.strictEqual(MAX_DAILY_SESSION_ATTEMPTS, 3);
  const order = [];
  const failing = async () => {
    order.push('request');
    return { ok: false, error: 'daily_api_503' };
  };
  const out = await resolveDailySessionTexts({
    state: state(),
    number: 1,
    previous: local,
    day: DAY,
    request: failing,
    beforeRequest: async (texts) => {
      order.push(`saved:${texts.aiAttempts}`);
      return true;
    },
  });
  assert.deepStrictEqual(order, ['saved:1', 'request'], 'a tentativa é gravada antes do pedido');
  assert.strictEqual(out.texts.aiAttempts, 1);

  // disco recusou: nada é enviado e nada muda
  let sent = 0;
  const notSaved = await resolveDailySessionTexts({
    state: state(),
    number: 1,
    previous: local,
    day: DAY,
    request: async () => {
      sent += 1;
      return { ok: false };
    },
    beforeRequest: async () => false,
  });
  assert.strictEqual(sent, 0, 'sem gravar a tentativa, nenhum pedido pago');
  assert.strictEqual(notSaved.texts, local, 'e os textos ficam como estavam');

  // o app morre depois de cada envio, antes da resposta: só o que foi gravado antes sobrevive -> no máximo 3 pedidos
  let disk = local;
  let paid = 0;
  for (let launch = 0; launch < 8; launch += 1) {
    // not awaited: the app is killed while the request is in flight, so its answer is never stored
    void resolveDailySessionTexts({
      state: state(),
      number: 1,
      previous: disk,
      day: DAY,
      request: () => {
        paid += 1;
        return new Promise(() => {});
      },
      beforeRequest: async (texts) => {
        disk = texts;
        return true;
      },
    });
    for (let tick = 0; tick < 5; tick += 1) await new Promise((resolve) => setImmediate(resolve));
  }
  assert.strictEqual(paid, 3, `app fechado no meio do pedido: no máximo 3 tentativas pagas (foram ${paid})`);
  assert.strictEqual(disk.aiAttempts, 3);
}

const durableStart = context.indexOf('const commitDurably = useCallback(');
const durable = context.slice(durableStart, context.indexOf('const loadStoredState', durableStart));
assert.ok(
  /if \(!next \|\| next === current\) return Promise\.resolve\(false\);/.test(durable) &&
    /writerRef\.current\.enqueue\(JSON\.stringify\(snapshot\)\)/.test(durable) &&
    /return writerRef\.current\.waitFor\(revision, STORAGE_WRITE_TIMEOUT_MS\);/.test(durable) &&
    /pendingResetRevisionRef\.current \|\|\s*pendingImportRevisionRef\.current\s*\) return Promise\.resolve\(false\);/.test(durable),
  'AppContext: commitDurably espera o disco e recusa quando nada mudou ou um reset/importação é dono do armazenamento'
);
assert.ok(
  /beforeRequest: \(charged\) => commitForEpoch\(generationEpoch\)\(\(s\) => withSessionTexts\(s, number, charged\)\),/.test(effect),
  'AppContext: o pedido diário grava a tentativa (commitForEpoch) antes de enviar'
);

// a promise that never settles would end the process with exit 0 and no line: that is a failure, not a pass
let finished = false;
process.on('exit', () => {
  if (!finished) {
    console.error('verificar-sessao-diaria-estado: o portão não chegou ao fim');
    process.exitCode = 1;
  }
});
attempts()
  .then(() => {
    finished = true;
    console.log('Sessão diária no app: sessão ouvida sempre existe, check-in diz se contou, texto ouvido fica, pedido por abertura e tentativa gravada antes do envio — ok');
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
