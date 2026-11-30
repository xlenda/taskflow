// Portão da sessão diária 1.0.3 (spec 4, 5 e 6): regra do dia (utils/dailySession.js), linha do tempo de 7 minutos
// (utils/sessionTimeline.js) e o motor que anda sozinho por eventos de áudio (utils/sessionEngine.js).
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

const {
  DAILY_CHECKINS_KEPT,
  answerCheckin,
  attachNext,
  createDailySession,
  localDailyTexts,
  markHeard,
  nextDayISO,
  normalizeDailySession,
  rollover,
  sessionCardState,
} = load('utils/dailySession.js');
const {
  BED_VOLUME,
  FILLER_THRESHOLD_SECONDS,
  GAP_RANGE_MS,
  MAX_FILLERS,
  REPEAT_RATE,
  SESSION_RANGE_SECONDS,
  SESSION_TARGET_SECONDS,
  buildSessionTimeline,
  libraryPick,
  timelineSeconds,
} = load('utils/sessionTimeline.js');
const { createEngine, sessionEngineStep } = load('utils/sessionEngine.js');
const { applyGuidedSessionDone } = load('utils/guidedSession.js');
const { wakeSequenceOptionsForState } = load('utils/wakeSequence.js');
const { journeyForDay } = load('utils/weeklyJourney.js');
const { SESSION_LIBRARY, libraryClipId } = load('constants/sessionLibrary.js');

// Texto de tamanho exato, espaço simples e sem espaço nas pontas.
const sized = (seed, n) => `${seed.repeat(Math.ceil(n / seed.length) + 1).slice(0, n - 1).trimEnd()}.`.padStart(n, 'E');
const textsOf = (recognition, affirmation, closing, lang = 'pt') => ({
  recognition: sized('Ontem você contou do seu dia com calma. ', recognition),
  affirmations: [0, 1, 2].map((i) => sized(`Eu cuido ${i} do que importa com presença e calma. `, affirmation)),
  closing: sized('Você merece um gesto pequeno hoje. ', closing),
  lang,
  source: 'local',
});
const TEXTS = textsOf(250, 100, 150);

// ---------- Regra do dia ----------
assert.strictEqual(DAILY_CHECKINS_KEPT, 30, 'guarda os 30 check-ins mais recentes');
assert.strictEqual(nextDayISO('2026-11-30'), '2026-12-01', 'dia seguinte');
assert.strictEqual(nextDayISO('2026-12-31'), '2027-01-01', 'dia seguinte na virada do ano');
assert.strictEqual(nextDayISO('2028-02-28'), '2028-02-29', 'dia seguinte no ano bissexto');
assert.strictEqual(nextDayISO('2026-02-30'), null, 'dia que não existe');

const fresh = createDailySession(TEXTS);
assert.deepStrictEqual(
  fresh,
  { number: 1, texts: TEXTS, heardOn: null, answeredOn: null, next: null, checkins: [] },
  'sessão 1 nasce sem ouvir, sem responder, sem próxima'
);
assert.strictEqual(sessionCardState(fresh, '2026-11-30'), 'listen', 'sessão nova: ouvir');

// Responder sem ter ouvido: não conta, não muda nada, não libera sessão nova.
const unheard = answerCheckin(fresh, { day: '2026-11-30', text: 'Foi um dia bom', via: 'text' });
assert.strictEqual(unheard.countedDay, null, 'responder sem ouvir não conta o dia');
assert.strictEqual(unheard.ds.answeredOn, null, 'responder sem ouvir não grava a resposta');
assert.strictEqual(unheard.ds.checkins.length, 0, 'responder sem ouvir não guarda check-in');
assert.strictEqual(attachNext(unheard.ds, TEXTS).next, null, 'sem ouvir não há próxima');

// Ouvir 30/11 e responder 30/11.
const heard = markHeard(fresh, '2026-11-30');
assert.strictEqual(heard.heardOn, '2026-11-30', 'ouvir grava o dia');
assert.strictEqual(markHeard(heard, '2026-12-01').heardOn, '2026-11-30', 'ouvir de novo mantém a primeira data');
assert.strictEqual(markHeard(fresh, 'ontem'), fresh, 'dia inválido não marca');
for (const day of ['2026-11-30', '2026-12-01', '2026-12-09']) {
  assert.strictEqual(sessionCardState(heard, day), 'answer', `ouviu e não respondeu: responder (${day})`);
  assert.strictEqual(attachNext(heard, TEXTS).next, null, `ouviu sem responder: nenhuma sessão nova (${day})`);
  assert.strictEqual(rollover(heard, day), heard, `ouviu sem responder: rollover não troca (${day})`);
}
assert.strictEqual(answerCheckin(heard, { day: '2026-11-30', text: 'a', via: 'text' }).countedDay, null, 'menos de 2 letras não conta');
assert.strictEqual(answerCheckin(heard, { day: '2026-11-30', text: ' 1 2 3 !! ', via: 'text' }).countedDay, null, 'sem letras não conta');
const answered = answerCheckin(heard, { day: '2026-11-30', text: '  Me senti   leve hoje  ', via: 'voice' });
assert.strictEqual(answered.countedDay, '2026-11-30', 'ouvir e responder no mesmo dia conta esse dia');
assert.strictEqual(answered.ds.answeredOn, '2026-11-30', 'grava o dia da resposta');
assert.deepStrictEqual(
  answered.ds.checkins,
  [{ day: '2026-11-30', number: 1, text: 'Me senti leve hoje', via: 'voice' }],
  'check-in guardado limpo, com o número da sessão e o jeito (voz)'
);
const twice = answerCheckin(answered.ds, { day: '2026-11-30', text: 'De novo, outra resposta', via: 'text' });
assert.strictEqual(twice.countedDay, null, 'responder duas vezes: a segunda não conta');
assert.strictEqual(twice.ds.checkins.length, 1, 'responder duas vezes: um check-in só');
assert.strictEqual(sessionCardState(answered.ds, '2026-11-30'), 'tomorrow', 'respondida, sem próxima ainda: volta amanhã');

const withNext = attachNext(answered.ds, TEXTS);
assert.deepStrictEqual(withNext.next, { number: 2, texts: TEXTS, availableOn: '2026-12-01' }, 'próxima fica para o dia seguinte ao ouvir');
assert.strictEqual(sessionCardState(withNext, '2026-11-30'), 'tomorrow', 'feita hoje: volta amanhã');
assert.strictEqual(rollover(withNext, '2026-11-30'), withNext, 'rollover no mesmo dia não troca');
// Reouvir a sessão já respondida não conta de novo nem muda a data.
const replayed = markHeard(withNext, '2026-11-30');
assert.strictEqual(replayed.heardOn, '2026-11-30', 'reouvir mantém o dia');
assert.strictEqual(answerCheckin(replayed, { day: '2026-11-30', text: 'Ouvi de novo', via: 'text' }).countedDay, null, 'reouvir não conta de novo');
const rolled = rollover(withNext, '2026-12-01');
assert.deepStrictEqual(
  rolled,
  { number: 2, texts: TEXTS, heardOn: null, answeredOn: null, next: null, checkins: withNext.checkins },
  'no dia seguinte a próxima vira a atual, zerada, com os check-ins'
);
assert.strictEqual(sessionCardState(withNext, '2026-12-01'), 'listen', 'dia seguinte: ouvir');
assert.strictEqual(sessionCardState(rolled, '2026-12-01'), 'listen', 'sessão 2: ouvir');

// Ouvir 30/11 e responder só 02/12: conta 30/11 e a próxima já está disponível.
const late = answerCheckin(markHeard(fresh, '2026-11-30'), { day: '2026-12-02', text: 'Demorei para responder', via: 'text' });
assert.strictEqual(late.countedDay, '2026-11-30', 'conta o dia em que ouviu, não o da resposta');
const lateNext = attachNext(late.ds, TEXTS);
assert.strictEqual(lateNext.next.availableOn, '2026-12-01', 'próxima: dia seguinte ao ouvir');
assert.strictEqual(sessionCardState(lateNext, '2026-12-02'), 'listen', 'resposta atrasada: a próxima já está disponível');
assert.strictEqual(rollover(lateNext, '2026-12-02').number, 2, 'resposta atrasada: troca na hora');

// Virada da meia-noite: o dia é o congelado ao abrir (23:58 de 30/11), mesmo terminando 00:05 de 01/12.
const opened = { day: '2026-11-30', number: 1 };
const midnight = markHeard(fresh, opened.day, opened.number);
const midnightAnswer = answerCheckin(midnight, { day: '2026-12-01', text: 'Terminei depois da meia-noite', via: 'text' });
assert.strictEqual(midnightAnswer.countedDay, '2026-11-30', 'meia-noite: conta o dia congelado ao abrir');
assert.strictEqual(attachNext(midnightAnswer.ds, TEXTS).next.availableOn, '2026-12-01', 'meia-noite: próxima no dia seguinte ao congelado');
// Reouvindo a sessão 1 já respondida, a virada troca para a 2 no meio: o fim da 1 não marca a 2 como ouvida.
const swapped = rollover(withNext, '2026-12-01');
assert.strictEqual(markHeard(swapped, '2026-11-30', 1), swapped, 'meia-noite: o fim da sessão 1 não marca a sessão 2');
assert.strictEqual(markHeard(swapped, '2026-12-01', 2).heardOn, '2026-12-01', 'a sessão 2 marca com o próprio número');

// Check-ins: no máximo 30, os mais recentes, texto até 600.
let long = createDailySession(TEXTS);
let day = '2026-10-01';
for (let i = 0; i < 40; i += 1) {
  day = nextDayISO(day);
  long = rollover(attachNext(answerCheckin(markHeard(long, day), { day, text: `Resposta número ${i} ${'x'.repeat(700)}`, via: 'text' }).ds, TEXTS), nextDayISO(day));
}
assert.strictEqual(long.number, 41, '40 sessões respondidas: sessão 41');
assert.strictEqual(long.checkins.length, 30, 'checkins nunca passa de 30');
assert.ok(long.checkins[29].text.startsWith('Resposta número 39'), 'ficam os mais recentes');
assert.ok(long.checkins.every((c) => c.text.length <= 600), 'check-in cortado em 600');

// Normalização (o que vem do armazenamento).
assert.deepStrictEqual(normalizeDailySession(JSON.parse(JSON.stringify(withNext))), withNext, 'forma válida volta igual');
for (const junk of [null, undefined, 'x', 7, {}, { number: 0, texts: TEXTS }, { number: 1, texts: {} }, { lastDoneOn: '2026-11-30' }]) {
  assert.strictEqual(normalizeDailySession(junk), null, `forma inválida vira null: ${JSON.stringify(junk)}`);
}
const repaired = normalizeDailySession({
  number: 3,
  texts: TEXTS,
  heardOn: null,
  answeredOn: '2026-11-30',
  next: { number: 4, texts: TEXTS, availableOn: '2026-11-30' },
  checkins: [...Array(35)].map((_, i) => ({ day: '2026-11-01', number: i, text: `ok ${i}`, via: 'voice' })).concat([{ day: 'x' }]),
});
assert.strictEqual(repaired.answeredOn, null, 'resposta sem ter ouvido é descartada');
assert.strictEqual(repaired.next, null, 'próxima sem resposta é descartada');
assert.strictEqual(repaired.checkins.length, 30, 'normalizar corta em 30');
assert.strictEqual(
  normalizeDailySession({ ...withNext, next: { ...withNext.next, availableOn: '2026-11-29' } }).next.availableOn,
  '2026-12-01',
  'próxima sempre no dia seguinte ao ouvir, nunca antes'
);

// Quem vem da 1.0.2: sem dailySession e com guidedSession.lastDoneOn de hoje (fez a sessão antiga hoje).
const CATS = ['Love', 'Wealth', 'Career', 'Health', 'Confidence', 'Peace'];
const stateWith = (storyLength, extra = {}) => ({
  lang: 'pt',
  anchorSceneId: 'm1',
  manifestations: [{
    id: 'm1',
    title: 'Minha casa clara perto do mar',
    category: 'Peace',
    story: sized('Eu entro na minha cena com calma e presença. ', storyLength),
    affirmation: 'Eu sigo com presença.',
    lang: 'pt',
    goalDays: 21,
    sessions: ['2026-11-20'],
    evidence: [],
    anchorStep: 'Arrumar a mesa da varanda.',
    visual: { cacheKey: 'anchor-visual' },
    journeySuiteByLang: {
      pt: {
        visions: [],
        affirmations: CATS.map((category, i) => ({ category, text: sized(`Afirmação ${i}: eu sigo firme no meu caminho. `, 60) })),
      },
    },
  }],
  morningRitual: { entries: [] },
  ...extra,
});
const legacy = stateWith(700, { guidedSession: { lastDoneOn: '2026-11-30' } });
legacy.manifestations[0].sessions = ['2026-11-20', '2026-11-30'];
assert.strictEqual(normalizeDailySession(legacy.dailySession), null, '1.0.2: sem dailySession o app cria a sessão 1');
const migrated = createDailySession(TEXTS);
assert.strictEqual(sessionCardState(migrated, '2026-11-30'), 'listen', '1.0.2: a sessão 1 pode ser ouvida hoje');
const migratedAnswer = answerCheckin(markHeard(migrated, '2026-11-30'), { day: '2026-11-30', text: 'Primeira da versão nova', via: 'text' });
assert.strictEqual(migratedAnswer.countedDay, '2026-11-30', '1.0.2: conta o dia em que ouviu');
const afterMigration = applyGuidedSessionDone(legacy, { day: migratedAnswer.countedDay, now: '2026-11-30T12:00:00.000Z' });
assert.deepStrictEqual(afterMigration.manifestations[0].sessions, ['2026-11-20', '2026-11-30'], '1.0.2: o dia já contado não conta duas vezes');
assert.strictEqual(afterMigration.guidedSession.lastDoneOn, '2026-11-30', '1.0.2: lastDoneOn segue o dia contado');
// A mesma resposta aplicada duas vezes (toque duplo): o dia entra uma vez.
const tapTwice = (state, ds) => {
  const result = answerCheckin(ds, { day: '2026-12-01', text: 'Resposta do dia', via: 'text' });
  return { state: result.countedDay ? applyGuidedSessionDone(state, { day: result.countedDay, now: '2026-12-01T08:00:00.000Z' }) : state, ds: result.ds };
};
const heardDec = markHeard(createDailySession(TEXTS), '2026-12-01');
const first = tapTwice(stateWith(700), heardDec);
const second = tapTwice(first.state, first.ds);
assert.deepStrictEqual(second.state.manifestations[0].sessions, ['2026-11-20', '2026-12-01'], 'toque duplo: o dia entra uma vez');

// ---------- Linha do tempo ----------
assert.strictEqual(SESSION_TARGET_SECONDS, 420, 'alvo 420 s');
assert.deepStrictEqual(SESSION_RANGE_SECONDS, [405, 435], 'aceito 405-435 s');
assert.deepStrictEqual(GAP_RANGE_MS, [3000, 8000], 'música entre itens: 3 a 8 s');
assert.strictEqual(MAX_FILLERS, 3, 'até 3 respiros');
assert.strictEqual(FILLER_THRESHOLD_SECONDS, 21, 'respiro entra faltando 21 s ou mais');
assert.strictEqual(REPEAT_RATE, 0.85, 'repetição a 0,85x');
assert.strictEqual(BED_VOLUME, 0.28, 'volume da trilha');

const trio = (pick) => `${pick.abertura}${pick.viagem}${pick.encerramento}`;
const trios = new Set();
for (let n = 0; n < 27; n += 1) {
  const pick = libraryPick(n);
  trios.add(trio(pick));
  for (const [segment, index] of Object.entries(pick)) {
    assert.ok(Number.isInteger(index) && index >= 0 && index < SESSION_LIBRARY[segment].length, `libraryPick(${n}).${segment} fora da biblioteca`);
  }
}
assert.strictEqual(trios.size, 27, 'libraryPick de 0 a 26: 27 trios diferentes');
assert.strictEqual(trio(libraryPick(27)), trio(libraryPick(0)), 'libraryPick de 27 repete o trio do 0');

const DAY = '2026-11-30';
const journey = journeyForDay(DAY);
assert.ok(journey, `biblioteca real precisa ter jornada em ${DAY}`);
const BASE = [
  'abertura', 'reconhecimento', 'ponte_cena', 'anchor', 'viagem', 'ponte_afirmacoes',
  'affirmation', 'repita', 'affirmation_repeat',
  'affirmation', 'repita', 'affirmation_repeat',
  'affirmation', 'repita', 'affirmation_repeat',
  'journey', 'fechamento', 'encerramento',
];
// Respiros, na ordem em que entram: depois da cena, depois da viagem, antes do fechamento.
const expectedKinds = (fillers) => {
  const kinds = [...BASE];
  if (fillers >= 1) kinds.splice(kinds.indexOf('anchor') + 1, 0, 'respiro');
  if (fillers >= 2) kinds.splice(kinds.indexOf('viagem') + 1, 0, 'respiro');
  if (fillers >= 3) kinds.splice(kinds.indexOf('fechamento'), 0, 'respiro');
  return kinds;
};
// Durações gravadas medidas no lote 1 (menor e maior por segmento, 6 vozes x pt/en).
const recorded = (values) =>
  Object.fromEntries(
    Object.entries(SESSION_LIBRARY).flatMap(([segment, clips]) => clips.map((_, i) => [libraryClipId(segment, i), values[segment]]))
  );
const CLIP_SETS = {
  estimativa: undefined,
  curtos: recorded({ abertura: 36.1, viagem: 49.6, encerramento: 17.2, respiro: 14.6, ponte_cena: 2.1, ponte_afirmacoes: 2.8, repita: 1.1 }),
  longos: recorded({ abertura: 41.6, viagem: 65.7, encerramento: 23.7, respiro: 23.7, ponte_cena: 5.0, ponte_afirmacoes: 5.5, repita: 2.4 }),
};
const manifestPath = path.join(root, 'assets/audio/sessao/manifest.json');
if (fs.existsSync(manifestPath)) {
  for (const [key, entry] of Object.entries(JSON.parse(fs.readFileSync(manifestPath, 'utf8')).entries || {})) {
    const [voice, lang, clipId] = key.split('/');
    if (!clipId.startsWith('b_') || !(entry.seconds > 0)) continue;
    CLIP_SETS[`${voice}/${lang}`] = { ...CLIP_SETS[`${voice}/${lang}`], [clipId]: entry.seconds };
  }
}
const TEXT_SETS = {
  minimos: textsOf(180, 60, 90),
  maximos: textsOf(320, 130, 190),
  locais: localDailyTexts({ desire: 'Minha casa clara perto do mar', lang: 'pt', checkinText: 'Hoje consegui descansar um pouco', journeyAction: 'Arrumar a mesa.', usedAffirmations: [], number: 2 }),
};
const plain = (text) => text.replace(/<break[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
let fillerCounts = new Set();
for (const storyLength of [700, 1100, 1500]) {
  const state = stateWith(storyLength);
  const anchorOption = wakeSequenceOptionsForState(state, 'pt').find((o) => o.kind === 'anchor');
  // o app corta a Cena-Âncora em 1.200 (utils/personalJourney.js): a de 1.500 toca 1.200
  assert.strictEqual(anchorOption.text.length, Math.min(storyLength, 1200), `fixture: história de ${storyLength}`);
  for (const [clipName, clipSeconds] of Object.entries(CLIP_SETS)) {
    for (const [textName, dailyTexts] of Object.entries(TEXT_SETS)) {
      for (const number of [1, 2, 13]) {
        const label = `história ${storyLength}, clipes ${clipName}, textos ${textName}, sessão ${number}`;
        const items = buildSessionTimeline({ state, lang: 'pt', dailyTexts, number, dayISO: DAY, clipSeconds });
        const total = timelineSeconds(items);
        assert.ok(total >= 405 && total <= 435, `${label}: ${total.toFixed(1)} s fora de 405-435`);
        const fillers = items.filter((i) => i.kind === 'respiro').length;
        fillerCounts.add(fillers);
        assert.ok(fillers <= 3, `${label}: ${fillers} respiros`);
        assert.deepStrictEqual(items.map((i) => i.kind), expectedKinds(fillers), `${label}: ordem dos itens`);
        assert.strictEqual(new Set(items.map((i) => i.id)).size, items.length, `${label}: ids únicos`);
        for (const item of items) {
          assert.ok(item.gapMs >= 3000 && item.gapMs <= 8000, `${label}: ${item.id} com ${item.gapMs} ms de música`);
          assert.ok(item.seconds > 0 && typeof item.text === 'string' && item.text && !/<break/.test(item.text), `${label}: ${item.id} sem tempo ou com marcação no texto`);
          assert.ok(['library', 'personal', 'cached', 'journey'].includes(item.source), `${label}: fonte ${item.source}`);
        }
        const pick = libraryPick(number);
        for (const segment of ['abertura', 'viagem', 'encerramento', 'ponte_cena', 'ponte_afirmacoes']) {
          const item = items.find((i) => i.kind === segment);
          assert.strictEqual(item.source, 'library', `${label}: ${segment} é da biblioteca`);
          assert.strictEqual(item.clipId, libraryClipId(segment, pick[segment]), `${label}: clipe de ${segment} pelo número da sessão`);
          assert.strictEqual(item.text, plain(SESSION_LIBRARY[segment][pick[segment]].pt), `${label}: texto de ${segment}`);
          if (clipSeconds && clipSeconds[item.clipId]) assert.strictEqual(item.seconds, clipSeconds[item.clipId], `${label}: tempo real de ${segment}`);
        }
        for (const item of items.filter((i) => i.kind === 'respiro' || i.kind === 'repita')) {
          assert.ok(item.source === 'library' && /^b_(respiro|repita)_\d$/.test(item.clipId), `${label}: ${item.kind} da biblioteca`);
        }
        const anchor = items.find((i) => i.kind === 'anchor');
        assert.ok(anchor.source === 'cached' && anchor.text === anchorOption.text && anchor.lang === anchorOption.lang, `${label}: a Cena-Âncora é a do despertar, em cache`);
        const journeyItem = items.find((i) => i.kind === 'journey');
        assert.ok(journeyItem.source === 'journey' && journeyItem.clipId === journey.clipId && journeyItem.text === journey.day.line.pt, `${label}: jornada do dia`);
        const personal = items.filter((i) => i.source === 'personal');
        assert.deepStrictEqual(
          personal.filter((i) => i.kind !== 'affirmation_repeat').map((i) => i.text),
          [dailyTexts.recognition, ...dailyTexts.affirmations, dailyTexts.closing],
          `${label}: voz pessoal do dia`
        );
        const paid = personal.filter((i) => i.kind !== 'affirmation_repeat').reduce((sum, i) => sum + i.text.length, 0);
        assert.ok(paid <= 900, `${label}: ${paid} caracteres de voz pessoal nova (teto 900)`);
        items.forEach((item, index) => {
          if (item.kind !== 'affirmation') return;
          const [cue, repeat] = [items[index + 1], items[index + 2]];
          assert.strictEqual(cue.kind, 'repita', `${label}: afirmação seguida da deixa`);
          assert.ok(repeat.kind === 'affirmation_repeat' && repeat.text === item.text && repeat.rate === 0.85 && item.rate === 1, `${label}: a mesma afirmação de novo a 0,85x`);
        });
      }
    }
  }
}
assert.ok(fillerCounts.has(1) && fillerCounts.has(3), `a mola põe de 1 a 3 respiros conforme o tamanho (visto: ${[...fillerCounts]})`);
assert.notStrictEqual(
  buildSessionTimeline({ state: stateWith(700), lang: 'pt', dailyTexts: TEXTS, number: 1, dayISO: DAY })[0].clipId,
  buildSessionTimeline({ state: stateWith(700), lang: 'pt', dailyTexts: TEXTS, number: 2, dayISO: DAY })[0].clipId,
  'a abertura gira com o número da sessão'
);
const english = buildSessionTimeline({ state: stateWith(1100), lang: 'en', dailyTexts: { ...TEXTS, lang: 'en' }, number: 1, dayISO: DAY });
assert.ok(english.filter((i) => i.source === 'library' || i.source === 'journey').every((i) => i.lang === 'en'), 'em inglês, biblioteca e jornada em inglês');
assert.strictEqual(english.find((i) => i.kind === 'abertura').text, plain(SESSION_LIBRARY.abertura[1].en), 'texto da biblioteca no idioma');
const noAnchor = { ...stateWith(700), anchorSceneId: null, manifestations: [] };
assert.deepStrictEqual(buildSessionTimeline({ state: noAnchor, lang: 'pt', dailyTexts: TEXTS, number: 1, dayISO: DAY }), [], 'sem Cena-Âncora: []');

// ---------- Motor ----------
const engineSource = read('utils/sessionEngine.js');
for (const banned of ['setTimeout', 'setInterval', 'Date.now', 'new Date', 'performance.now']) {
  assert.ok(!engineSource.includes(banned), `motor puro: sem ${banned}`);
}
const COMMANDS = new Set(['play', 'show_text', 'pause_voice', 'resume_voice', 'fade_out', 'done']);
const items = buildSessionTimeline({ state: stateWith(700), lang: 'pt', dailyTexts: TEXT_SETS.minimos, number: 1, dayISO: DAY, clipSeconds: CLIP_SETS.curtos });
assert.ok(items.filter((i) => i.kind === 'respiro').length === 3, 'fixture do motor: sessão com os 3 respiros');

// Só start, voice_ended a cada play (no fim da voz) e bed_time de 0,25 em 0,25 s, como a trilha manda.
function simulate(list, { failAt = -1 } = {}) {
  let engine = createEngine(list);
  const log = { plays: [], shows: [], done: false, doneAt: null, events: new Set() };
  const queue = [];
  let voiceEndsAt = null;
  let t = 0;
  const send = (event) => {
    log.events.add(event.type);
    const out = sessionEngineStep(engine, event);
    engine = out.engine;
    for (const command of out.commands) {
      assert.ok(COMMANDS.has(command.type), `comando desconhecido: ${command.type}`);
      if (command.type === 'play') {
        log.plays.push(command.index);
        if (command.index === failAt) queue.push({ type: 'voice_failed' });
        else voiceEndsAt = t + list[command.index].seconds;
      } else if (command.type === 'show_text') log.shows.push(command);
      else if (command.type === 'done') Object.assign(log, { done: true, doneAt: t });
    }
  };
  send({ type: 'start' });
  for (let step = 1; step <= 4 * 900 && !log.done; step += 1) {
    while (queue.length) send(queue.shift());
    t = step / 4;
    send({ type: 'bed_time', seconds: t });
    if (voiceEndsAt !== null && t >= voiceEndsAt) {
      voiceEndsAt = null;
      send({ type: 'voice_ended' });
    }
  }
  return log;
}
const happy = simulate(items);
assert.ok(happy.done, `o motor travou no item ${happy.plays[happy.plays.length - 1]} de ${items.length}`);
assert.deepStrictEqual(happy.plays, items.map((_, i) => i), 'um play por item, em ordem, sem pular nem repetir');
assert.deepStrictEqual([...happy.events].sort(), ['bed_time', 'start', 'voice_ended'], 'só start, voice_ended e bed_time');
assert.ok(
  Math.abs(happy.doneAt - timelineSeconds(items)) <= items.length * 0.5,
  `o motor respeita voz e música: terminou em ${happy.doneAt} s, linha do tempo ${timelineSeconds(items).toFixed(1)} s`
);
for (let failAt = 0; failAt < items.length; failAt += 1) {
  const failed = simulate(items, { failAt });
  assert.deepStrictEqual(failed.shows, [{ type: 'show_text', index: failAt, seconds: items[failAt].seconds }], `voz do item ${failAt} falhou: texto na tela pelo tempo estimado`);
  assert.ok(failed.done && failed.plays.length === items.length, `voz do item ${failAt} falhou e a sessão ainda chega ao fim`);
}

const stepper = (list) => {
  let engine = createEngine(list);
  return (event) => {
    const out = sessionEngineStep(engine, event);
    engine = out.engine;
    return out.commands;
  };
};
const send = stepper(items);
assert.deepStrictEqual(send({ type: 'bed_time', seconds: 1 }), [], 'trilha antes do start: nada toca');
assert.deepStrictEqual(send({ type: 'start' }), [{ type: 'play', index: 0 }], 'start toca o primeiro item');
assert.deepStrictEqual(send({ type: 'start' }), [], 'start de novo não toca nada');
assert.deepStrictEqual(send({ type: 'bed_paused' }), [{ type: 'pause_voice' }], 'trilha pausou: a voz pausa junto');
assert.deepStrictEqual(send({ type: 'bed_resumed' }), [{ type: 'resume_voice' }], 'trilha voltou: a voz volta junto');
assert.deepStrictEqual(send({ type: 'voice_ended' }), [], 'fim da voz: começa a música, nada toca na hora');
assert.deepStrictEqual(send({ type: 'bed_paused' }), [], 'pausa na música: não há voz para pausar');
for (let i = 0; i < 400; i += 1) {
  assert.deepStrictEqual(send({ type: 'bed_time', seconds: 1 }), [], 'trilha parada: nenhum play');
}
for (let i = 1; i <= 100; i += 1) {
  assert.deepStrictEqual(send({ type: 'bed_time', seconds: 1 + i }), [], 'pausado: nenhum play');
}
assert.deepStrictEqual(send({ type: 'bed_resumed' }), [], 'retomar na música: sem voz para retomar');
assert.deepStrictEqual(send({ type: 'bed_time', seconds: 102 }), [{ type: 'play', index: 1 }], 'retomou: segue para o item seguinte');
assert.deepStrictEqual(send({ type: 'voice_ended' }), [], 'fim do item 1');
assert.deepStrictEqual(send({ type: 'bed_time', seconds: 132 }), [{ type: 'play', index: 2 }], 'salto de 30 s: anda um item');
assert.deepStrictEqual(send({ type: 'bed_time', seconds: 162 }), [], 'salto de 30 s com a voz tocando: espera a voz');
assert.deepStrictEqual(send({ type: 'voice_ended', index: 1 }), [], 'fim atrasado de um item antigo é ignorado');
assert.deepStrictEqual(send({ type: 'voice_failed' }), [{ type: 'show_text', index: 2, seconds: items[2].seconds }], 'falha: texto na tela');
assert.deepStrictEqual(send({ type: 'bed_time', seconds: 400 }), [{ type: 'play', index: 3 }], 'salto grande depois da falha: um item só');
assert.deepStrictEqual(send({ type: 'bed_time', seconds: 500 }), [], 'e espera a voz dele');
assert.deepStrictEqual(send({ type: 'stop' }), [{ type: 'fade_out' }], 'parar: a música sai suave, sem done');
assert.deepStrictEqual(send({ type: 'voice_ended' }), [], 'depois de parar nada acontece');
assert.deepStrictEqual(send({ type: 'bed_time', seconds: 900 }), [], 'depois de parar nada acontece');
const one = stepper([items[0]]);
one({ type: 'start' });
one({ type: 'voice_ended' });
assert.deepStrictEqual(one({ type: 'bed_time', seconds: 60 }), [{ type: 'done' }], 'último item e a música dele: done');
assert.deepStrictEqual(one({ type: 'bed_time', seconds: 90 }), [], 'done uma vez só');
assert.deepStrictEqual(stepper([])({ type: 'start' }), [{ type: 'done' }], 'sem itens: done na hora');

console.log('sessao diaria: ok (regra do dia, linha do tempo, motor)');
