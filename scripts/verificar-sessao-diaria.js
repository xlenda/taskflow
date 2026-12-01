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
// Um respiro nunca toca duas vezes: são 2 na biblioteca, então no máximo 2; o tempo de um 3º vira música logo antes
// do fechamento (a única música acima de 8 s, só nas sessões mais curtas).
const RESPIROS = Math.min(MAX_FILLERS, SESSION_LIBRARY.respiro.length);
let fillerCounts = new Set();
let stretchSeen = 0;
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
        const clips = items.filter((i) => i.clipId).map((i) => i.clipId);
        assert.strictEqual(new Set(clips).size, clips.length, `${label}: um clipe tocou duas vezes (${clips.join(', ')})`);
        items.forEach((item, at) => {
          const stretch = fillers === RESPIROS && RESPIROS < MAX_FILLERS && items[at + 1]?.kind === 'fechamento' && item.gapMs > 8000;
          if (stretch) stretchSeen += 1;
          assert.ok(item.gapMs >= 3000 && item.gapMs <= (stretch ? 30000 : 8000), `${label}: ${item.id} com ${item.gapMs} ms de música`);
        });
        for (const item of items) {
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
assert.ok(fillerCounts.has(1) && fillerCounts.has(RESPIROS), `a mola põe de 1 a ${RESPIROS} respiros conforme o tamanho (visto: ${[...fillerCounts]})`);
assert.ok(RESPIROS === MAX_FILLERS || stretchSeen > 0, 'a sessão mais curta testa o respiro que faltou virando música');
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
assert.ok(items.filter((i) => i.kind === 'respiro').length === RESPIROS, 'fixture do motor: sessão com todos os respiros');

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

// ---------- Tela da sessão e cartão da Home (Tarefa 7) ----------
const screenSource = read('screens/SessionScreen.js');
// Nada na tela anda por relógio próprio nem pede toque no meio; ela não pausa ao sair do primeiro plano.
for (const banned of ['setTimeout(', 'setInterval(', 'wake-next', 'wake-resume', 'wake-retry-voice', 'AppState.addEventListener', 'useIsFocused']) {
  assert.ok(!screenSource.includes(banned), `tela da sessão: sem ${banned}`);
}
for (const needed of [
  "type: 'voice_ended'",
  "type: 'voice_failed'",
  "type: 'bed_time'",
  "type: 'bed_paused'",
  "type: 'bed_resumed'",
  'ensurePersonalCached(',
  "if (nextTexts.source !== 'ai' && attempts > 0 && attempts < MAX_DAILY_SESSION_ATTEMPTS) return;",
  'stopSessionBed(',
  'markSessionHeard(day, ',
  '<SessionCheckin',
  'answerSessionCheckin(',
  'testID="session-start"',
  'testID={`session-item-${index}`}',
  'dataSet={{ itemIndex: String(index) }}',
  'useState(todayISO)',
]) {
  assert.ok(screenSource.includes(needed), `tela da sessão: falta ${needed}`);
}
assert.ok(!/registerGuidedSession|Registrar meu dia|Mark my day/.test(screenSource), 'o cartão final é só o check-in');

// Toque -> som: o cartão destrava os DOIS tocadores dentro do toque, antes de navegar, sem await antes.
const pressOf = (source, testID, label) => {
  const at = source.indexOf(`testID="${testID}"`);
  assert.ok(at >= 0, `${label}: falta ${testID}`);
  const press = source.slice(at, at + 900);
  const [prime, bed, go] = ['.prime()', '.startSessionBed(', "('Session')"].map((needle) => press.indexOf(needle));
  assert.ok(prime >= 0 && bed > prime && go > bed, `${label}: prime() e startSessionBed() antes de navegar`);
  assert.ok(!/\bawait\b|\.then\(/.test(press.slice(0, go)), `${label}: nenhum await antes do som`);
  // (b) outra narração tocando para antes da trilha
  const stop = press.indexOf('narration.stop()');
  assert.ok(stop >= 0 && stop < bed, `${label}: narration.stop() antes da trilha`);
  // ouviu e não respondeu: abre direto o check-in e nada toca (a trilha não fica em laço sob o check-in)
  const guard = press.search(/sessionCardState\([^;]*\)\s*!==\s*'answer'|\bcard\s*!==\s*'answer'/);
  assert.ok(guard >= 0 && guard < prime, `${label}: prime() e trilha só fora do estado 'answer'`);
};
assert.ok(/sessionCardState\(/.test(read('screens/WakeSequenceScreen.js')), 'fim do despertar: o estado vem de sessionCardState, como no cartão');
const homeSource = read('screens/HomeScreen.js');
pressOf(homeSource, 'open-session', 'cartão da Home');
assert.ok(/sessionCardState\(/.test(homeSource), 'cartão da Home: os três estados vêm de sessionCardState');
const wakeSource = read('screens/WakeSequenceScreen.js');
assert.ok(!wakeSource.includes("mode === 'session'"), 'o despertar não tem mais o modo sessão');
assert.ok(!/sessionItemsForState|registerGuidedSession|session-rest-ring/.test(wakeSource), 'o roteiro antigo saiu do despertar');
pressOf(wakeSource, 'wake-open-session', 'fim do despertar');
const appSource = read('App.js');
assert.ok(/import SessionRun from '\.\/screens\/SessionScreen';/.test(appSource), 'App.js importa a tela nova');
assert.ok(/Session: 'despertar\/ouvir\/session'/.test(appSource), 'o endereço despertar/ouvir/session abre a tela nova');
assert.ok(/WakeSequence: 'despertar\/ouvir'[,\s]/.test(appSource), 'o despertar fica em despertar/ouvir, sem modo');
assert.ok(/<Root\.Screen name="Session" component=\{SessionScreen\}/.test(appSource), 'rota Session registrada');
assert.ok(!fs.existsSync(path.join(root, 'constants/sessionGuide.js')), 'o guia antigo foi apagado');
// (c) a barra global de narração não aparece durante a sessão
assert.ok(/startsWith\('session:'\)/.test(read('components/NarrationPlaybackControls.js')), 'barra global escondida na sessão');
assert.ok(/playbackId: id/.test(screenSource) && /`session:\$\{/.test(screenSource), 'os áudios da sessão levam o prefixo session:');

// answerSessionCheckin no estado de referência: ouviu 30/11, respondeu 02/12 -> entra 30/11, uma vez só.
const { applySessionCheckin } = load('utils/guidedSession.js');
const heardNov = stateWith(700, { dailySession: markHeard(createDailySession(TEXTS), '2026-11-30') });
const answeredDec = applySessionCheckin(heardNov, { day: '2026-12-02', text: 'Respondi dois dias depois', via: 'voice', now: '2026-12-02T09:00:00.000Z' });
assert.deepStrictEqual(answeredDec.manifestations[0].sessions, ['2026-11-20', '2026-11-30'], 'conta o dia em que ouviu, não o dia da resposta');
assert.strictEqual(answeredDec.dailySession.answeredOn, '2026-12-02');
assert.deepStrictEqual(answeredDec.dailySession.checkins, [{ day: '2026-12-02', number: 1, text: 'Respondi dois dias depois', via: 'voice' }]);
const answeredTwice = applySessionCheckin(answeredDec, { day: '2026-12-02', text: 'Respondi de novo', via: 'text', now: '2026-12-02T09:00:01.000Z' });
assert.strictEqual(answeredTwice, answeredDec, 'segunda resposta: nada muda');
const neverHeard = stateWith(700, { dailySession: createDailySession(TEXTS) });
assert.strictEqual(applySessionCheckin(neverHeard, { day: '2026-12-02', text: 'Sem ouvir', via: 'text', now: '2026-12-02T09:00:00.000Z' }), neverHeard, 'sem ouvir: nada muda');
const contextSource = read('context/AppContext.js');
for (const needed of [
  'st.dailySession = normalizeDailySession(st.dailySession)',
  'applySessionCheckin(',
  'rollover(s.dailySession, day)', // markSessionHeard marca a sessão do dia (depois do rollover)
  'markHeard(',
  'resolveDailySessionTexts(',
  'attachNext(',
  'markSessionHeard,',
  'answerSessionCheckin,',
  'setNextSessionTexts,',
]) {
  assert.ok(contextSource.includes(needed), `AppContext: falta ${needed}`);
}
assert.ok(!contextSource.includes('registerGuidedSession'), '"Registrar meu dia" saiu: o dia entra por ouvir + responder');

// (a) Safari do iPhone: a trilha parou sozinha com a voz tocando -> a voz não pausa e o fim dela já chama o item
// seguinte (música vira 0); a trilha voltando, as pausas voltam.
{
  let engine = createEngine(items);
  const send = (event) => {
    const out = sessionEngineStep(engine, event);
    engine = out.engine;
    return out.commands;
  };
  assert.deepStrictEqual(send({ type: 'start' }), [{ type: 'play', index: 0 }]);
  send({ type: 'bed_time', seconds: 1 });
  assert.deepStrictEqual(send({ type: 'bed_lost' }), [], 'trilha perdida: a voz não pausa');
  assert.strictEqual(engine.paused, false, 'trilha perdida não é pausa');
  for (let i = 1; i < items.length; i += 1) {
    assert.deepStrictEqual(send({ type: 'voice_ended', index: i - 1 }), [{ type: 'play', index: i }], `trilha perdida: o fim da voz ${i - 1} toca o item ${i}`);
  }
  assert.deepStrictEqual(send({ type: 'voice_ended' }), [{ type: 'done' }], 'trilha perdida: a sessão chega ao fim só pelos fins de voz');
  engine = createEngine(items);
  send({ type: 'start' });
  send({ type: 'bed_lost' });
  send({ type: 'bed_time', seconds: 2 });
  assert.deepStrictEqual(send({ type: 'voice_ended' }), [], 'a trilha voltou: a música entre os itens volta');
  assert.strictEqual(engine.phase, 'rest');
  // CR3: sem trilha não há relógio. A trilha some na música entre dois itens -> segue na hora; uma voz que falha com a
  // trilha perdida -> segue como um fim de voz. Nunca uma sessão parada esperando um bed_time que não vem.
  assert.deepStrictEqual(send({ type: 'bed_lost' }), [{ type: 'play', index: 1 }], 'trilha perdida na música: o item seguinte toca na hora');
  assert.deepStrictEqual(send({ type: 'voice_failed', index: 1 }), [{ type: 'play', index: 2 }], 'trilha perdida + voz falhou: segue');
  for (let i = 3; i < items.length; i += 1) {
    assert.deepStrictEqual(send({ type: 'voice_failed' }), [{ type: 'play', index: i }], `trilha perdida: a falha da voz ${i - 1} toca o item ${i}`);
  }
  assert.deepStrictEqual(send({ type: 'voice_failed' }), [{ type: 'done' }], 'trilha perdida e todas as vozes falhando: a sessão ainda chega ao fim');
  // pausada por ela, a trilha parada não é perda: nada anda
  engine = createEngine(items);
  send({ type: 'start' });
  send({ type: 'voice_ended' });
  send({ type: 'bed_paused' });
  assert.deepStrictEqual(send({ type: 'bed_lost' }), [], 'pausada: nada anda');
}
assert.ok(/resumeSessionBed\(\)/.test(screenSource) && screenSource.includes("type: 'bed_lost'"), 'tela: tenta retomar a trilha e avisa o motor');

// ---------- A tela da sessão e o cartão do check-in montados de verdade (React mínimo, áudio e voz falsos) ----------
// Um React só com estado, refs, memo e efeitos em ordem; os componentes filhos não são desenhados (o elemento guarda o
// tipo e as props, que o portão lê).
function fakeReact() {
  let current = null;
  const changed = (prev, next) => !prev || !next || prev.length !== next.length || next.some((value, i) => !Object.is(value, prev[i]));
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
      const hook = slot(() => ({}));
      if (hook.ran && deps && !changed(hook.deps, deps)) return;
      Object.assign(hook, { ran: true, deps });
      instance.queue.push(() => {
        if (hook.cleanup) hook.cleanup();
        hook.cleanup = effect();
      });
    },
  };
  React.default = React;
  const element = (type, props) => ({ type, props: props || {} });
  function mount(Component, props = {}) {
    const instance = { slots: [], cursor: 0, queue: [], dirty: false };
    instance.flush = () => {
      for (let pass = 0; pass < 40; pass += 1) {
        instance.dirty = false;
        instance.cursor = 0;
        current = instance;
        try {
          instance.tree = Component(props);
        } finally {
          current = null;
        }
        instance.queue.splice(0).forEach((run) => run());
        if (!instance.dirty) return;
      }
      throw new Error('renderizacao em laco');
    };
    instance.flush();
    return instance;
  }
  return { React, jsxRuntime: { jsx: element, jsxs: element, Fragment: 'Fragment' }, mount };
}
function loadComponent(relative, mocks) {
  const filename = path.join(root, relative);
  const code = transformSync(fs.readFileSync(filename, 'utf8'), { filename, presets: ['babel-preset-expo'], sourceType: 'module' }).code;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalLoad = Module._load;
  Module._load = function mockedLoad(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request];
    if (parent !== loaded || request.startsWith('@babel/runtime/')) return originalLoad.call(this, request, parent, isMain);
    throw new Error(`${relative}: import sem dublê no portão: ${request}`);
  };
  try {
    loaded._compile(code, filename);
  } finally {
    Module._load = originalLoad;
  }
  return loaded.exports.default;
}
const nodesOf = (tree, out = []) => {
  if (Array.isArray(tree)) tree.forEach((child) => nodesOf(child, out));
  else if (tree && typeof tree === 'object' && tree.props) {
    out.push(tree);
    nodesOf(tree.props.children, out);
  }
  return out;
};
const nodeById = (tree, testID) => nodesOf(tree).find((node) => node.props.testID === testID);
const nodeOfType = (tree, type) => nodesOf(tree).find((node) => node.type === type);
const textIn = (node) =>
  nodesOf(node)
    .flatMap((child) => [].concat(child.props.children))
    .filter((child) => typeof child === 'string')
    .join(' ');
const settle = () => new Promise((resolve) => setImmediate(resolve));
const nativeMock = (os) => ({
  Platform: { OS: os },
  ActivityIndicator: 'ActivityIndicator',
  Modal: 'Modal',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
});
const ptT = { lang: 'pt', t: (copy, vars = {}) => String(copy && typeof copy === 'object' ? copy.pt : copy).replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? '') };
const THEME = { bg: '#000', text: '#fff', textMuted: '#999', surface: '#111', border: '#222', accent: '#a0f', accentInk: '#000', danger: '#f00', success: '#0f0', warning: '#ff0', typeFamilies: {} };
const SCREEN_TODAY = '2026-12-01';

// os: 'ios' | 'web'. A trilha (narration.sessionBed) e as vozes são falsas: o portão as move à mão.
function mountSession({ os, items, ds = null }) {
  const react = fakeReact();
  const narration = { sessionBed: { active: true, playing: true, seconds: 0 }, activePlaybackId: null, lastCompletedPlaybackId: null, phase: 'idle', log: [], plays: [] };
  for (const method of ['pause', 'stop', 'prime', 'startSessionBed', 'pauseSessionBed', 'resumeSessionBed', 'stopSessionBed']) {
    narration[method] = (...args) => {
      narration.log.push(method);
      return true;
    };
  }
  narration.resume = () => {
    narration.log.push('resume');
    return Promise.resolve();
  };
  narration.playBundled = narration.playPersonal = (request) => {
    narration.plays.push(request.playbackId);
    return Promise.resolve({ ok: true, playbackId: request.playbackId });
  };
  narration.ensurePersonalCached = async () => [];
  const speech = { said: [], onStop: null };
  const app = {
    state: { dailySession: ds, profile: {} },
    derived: { streak: 1 },
    heard: [],
    answerResult: undefined,
    markSessionHeard: (...args) => app.heard.push(args),
    answerSessionCheckin: () => app.answerResult,
  };
  const { rollover: realRollover, sessionCardState: realCardState } = load('utils/dailySession.js');
  const Screen = loadComponent('screens/SessionScreen.js', {
    react: react.React,
    'react/jsx-runtime': react.jsxRuntime,
    'react-native': nativeMock(os),
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@expo/vector-icons': { Ionicons: 'Ionicons' },
    '@react-navigation/native': { useNavigation: () => ({ canGoBack: () => true, goBack() {}, replace() {} }) },
    'expo-keep-awake': { activateKeepAwakeAsync: async () => {}, deactivateKeepAwake() {} },
    'expo-speech': {
      speak: (text, options) => speech.said.push({ text, options }),
      // o navegador responde ao cancelamento com o fim (Safari, Firefox) ou um erro 'interrupted' (Chrome)
      stop: () => {
        const last = speech.said[speech.said.length - 1];
        if (last && speech.onStop) speech.onStop(last);
        return Promise.resolve();
      },
    },
    '../components/AiContentReportAction': 'AiContentReportAction',
    '../components/GradientCover': 'GradientCover',
    '../components/SessionCheckin': 'SessionCheckin',
    '../constants/brand': { SERIF: 'serif' },
    '../constants/cloudConsent': { CLOUD_CONSENT_VERSION: 'v-test' },
    '../constants/sessionAudio': { SESSION_CLIP_SECONDS: {} },
    '../constants/sessionMusic': { sessionTrackFor: () => 'aurora' },
    '../context/AppContext': { useApp: () => app },
    '../context/NarrationContext': { useNarration: () => narration },
    '../services/generateDailySession': { MAX_DAILY_SESSION_ATTEMPTS: 3 },
    '../ui/theme': { useTheme: () => THEME },
    '../utils/dailySession': { rollover: realRollover, sessionCardState: realCardState },
    '../utils/guidedSession': { hasGuidedSession: () => true },
    '../utils/date': { todayISO: () => SCREEN_TODAY },
    '../utils/personalJourney': { anchorManifestationForState: () => null },
    '../utils/sessionEngine': { createEngine, sessionEngineStep },
    '../utils/sessionTimeline': { buildSessionTimeline: () => items.map((item) => ({ ...item })), timelineSeconds },
    '../utils/useCloudMediaConsent': { hasUnifiedCloudMediaConsent: () => false }, // sem voz na nuvem: o aparelho lê os trechos dela
    '../utils/usePersonalNarration': { usePersonalNarration: () => ({ narratorId: 'aurora', personalNarrationAvailable: false, spokenText: (text) => text }) },
    '../utils/useT': { useT: () => ptT },
    '../utils/weeklyJourney': { journeyForDay: () => null },
  });
  const mounted = react.mount(Screen);
  const flush = () => mounted.flush();
  return {
    narration,
    speech,
    app,
    flush,
    get tree() {
      return mounted.tree;
    },
    bed(patch) {
      narration.sessionBed = { ...narration.sessionBed, ...patch };
      flush();
    },
    end(index) {
      narration.lastCompletedPlaybackId = narration.plays.find((id) => id.endsWith(`:${index}`));
      flush();
    },
    press(testID) {
      nodeById(mounted.tree, testID).props.onPress();
      flush();
    },
    since: (mark) => narration.log.slice(mark),
    played: () => narration.plays.map((id) => Number(id.split(':').pop())),
    label: () => nodeById(mounted.tree, 'session-pause').props.accessibilityLabel,
  };
}

function mountCheckin(props) {
  const react = fakeReact();
  const Card = loadComponent('components/SessionCheckin.js', {
    react: react.React,
    'react/jsx-runtime': react.jsxRuntime,
    'react-native': nativeMock('ios'),
    '@expo/vector-icons': { Ionicons: 'Ionicons' },
    './PrimaryButton': 'PrimaryButton',
    '../ui/theme': { useTheme: () => THEME },
    '../utils/colors': { alpha: (color) => color },
    '../utils/useT': { useT: () => ptT },
    '../utils/dailySession': { DAILY_TEXT_LIMITS: load('utils/dailySession.js').DAILY_TEXT_LIMITS },
    '../services/practiceSpeech': {
      cancel: async () => {},
      getCapability: async () => ({ supported: true, authorization: 'authorized' }),
      recognize: async () => ({ candidates: [''] }),
      requestPermission: async () => ({}),
      stop: async () => {},
    },
  });
  return react.mount(Card, props);
}

async function screenBehavior() {
  const clip = (i, kind) => ({ id: `${kind}:${i}`, kind, source: 'library', clipId: `b_${kind}_1`, text: `Texto ${i}.`, lang: 'pt', rate: 1, seconds: 30, gapMs: 3000 });
  const spokenItem = (i, kind) => ({ id: `${kind}:${i}`, kind, source: 'personal', text: `Frase ${i} para você.`, lang: 'pt', rate: 1, seconds: 30, gapMs: 3000 });
  const three = [clip(0, 'abertura'), clip(1, 'viagem'), clip(2, 'encerramento')];

  // D1 (iPhone): a pausa da tela bloqueada, do fone ou da Central de Controle pausa só a trilha (expo-audio). A tela
  // toma isso como a pausa dela: a voz pausa junto e volta quando a trilha volta; nunca traz a trilha de volta sozinha.
  {
    const s = mountSession({ os: 'ios', items: three });
    await settle();
    s.flush();
    assert.deepStrictEqual(s.played(), [0], 'iPhone: o primeiro item toca com a tela');
    s.bed({ seconds: 1 });
    let mark = s.narration.log.length;
    s.bed({ playing: false, seconds: 1.25 });
    assert.ok(s.since(mark).includes('pause'), 'iPhone: pausa fora da tela -> a voz pausa junto');
    assert.ok(!s.since(mark).includes('resumeSessionBed'), 'iPhone: a tela não traz a trilha de volta (era a pausa dela)');
    assert.strictEqual(s.label(), 'Tocar', 'iPhone: a tela mostra a pausa');
    mark = s.narration.log.length;
    s.bed({ playing: true });
    assert.ok(s.since(mark).includes('resume'), 'iPhone: a trilha voltou pela tela bloqueada -> a voz volta junto');
    assert.strictEqual(s.label(), 'Pausar');
    // uma ligação na música entre dois itens: espera o toque dela (nunca avança em cascata nem marca ouvida)
    s.end(0);
    s.bed({ seconds: 2 });
    s.bed({ playing: false, seconds: 2.25 });
    assert.deepStrictEqual(s.played(), [0], 'iPhone: trilha parada na música -> nada avança sozinho');
    assert.strictEqual(s.label(), 'Tocar');
    mark = s.narration.log.length;
    s.press('session-pause');
    assert.ok(s.since(mark).includes('resumeSessionBed'), 'o toque dela traz a trilha de volta');
    s.bed({ playing: true, seconds: 5 });
    assert.deepStrictEqual(s.played(), [0, 1], 'retomou: o item seguinte toca');
  }

  // Site (Safari do iPhone): a trilha parou sozinha com a voz tocando -> uma tentativa de trazer, a voz segue e o fim
  // dela chama o item seguinte.
  {
    const s = mountSession({ os: 'web', items: three });
    await settle();
    s.flush();
    s.bed({ seconds: 1 });
    const mark = s.narration.log.length;
    s.bed({ playing: false, seconds: 1.25 });
    assert.ok(s.since(mark).includes('resumeSessionBed') && !s.since(mark).includes('pause'), 'site: trilha sumiu -> tenta trazer, a voz segue');
    assert.strictEqual(s.label(), 'Pausar', 'site: trilha perdida não é pausa');
    s.end(0);
    assert.deepStrictEqual(s.played(), [0, 1], 'site: sem trilha, o fim da voz chama o item seguinte');
  }

  // CR3 (site): a trilha some na música entre dois itens -> o item seguinte toca na hora, sem esperar um relógio parado.
  {
    const s = mountSession({ os: 'web', items: three });
    await settle();
    s.flush();
    s.bed({ seconds: 1 });
    s.end(0);
    s.bed({ playing: false, seconds: 1.5 });
    assert.deepStrictEqual(s.played(), [0, 1], 'site: trilha perdida na música -> segue na hora (sessão nunca parada)');
  }

  // CR2 (site, voz do aparelho): pausar chama Speech.stop() e o navegador responde com o fim ou um erro da fala parada.
  // Isso não pode pular o trecho nem mostrá-lo como falho; ao tocar de novo o trecho é dito do começo, com outro id.
  globalThis.SpeechSynthesisUtterance = function SpeechSynthesisUtterance() {}; // o navegador tem voz do aparelho
  globalThis.speechSynthesis = {};
  for (const [browser, answer] of [
    ['Safari', (said) => said.options.onDone()],
    ['Chrome', (said) => said.options.onError(new Error('interrupted'))],
  ]) {
    const s = mountSession({ os: 'web', items: [spokenItem(0, 'reconhecimento'), clip(1, 'viagem')] });
    s.speech.onStop = answer;
    await settle();
    s.flush();
    assert.strictEqual(s.speech.said.length, 1, `${browser}: o aparelho lê o trecho dela`);
    s.bed({ seconds: 1 });
    s.press('session-pause');
    s.press('session-pause');
    assert.strictEqual(s.speech.said.length, 2, `${browser}: pausar não pulou nem marcou falha; o trecho é dito de novo`);
    assert.ok(!nodeById(s.tree, 'session-words'), `${browser}: nenhum texto de falha na tela`);
    s.speech.said[0].options.onDone();
    s.speech.said[0].options.onError(new Error('interrupted'));
    s.bed({ seconds: 10 });
    assert.deepStrictEqual(s.played(), [], `${browser}: o fim atrasado da fala parada não anda a sessão`);
    s.speech.said[1].options.onDone();
    s.bed({ seconds: 13.25 });
    assert.deepStrictEqual(s.played(), [1], `${browser}: o fim do trecho dito de novo anda a sessão`);
  }
  delete globalThis.SpeechSynthesisUtterance;
  delete globalThis.speechSynthesis;

  // CR4: o fim natural marca ouvida com os textos que tocaram; uma resposta não contada volta false ao cartão.
  {
    const s = mountSession({ os: 'ios', items: [clip(0, 'encerramento')], ds: createDailySession(TEXTS) });
    await settle();
    s.flush();
    s.bed({ seconds: 1 });
    s.end(0);
    s.bed({ seconds: 4.5 });
    assert.deepStrictEqual(s.app.heard, [[SCREEN_TODAY, 1, TEXTS]], 'fim natural: markSessionHeard(dia, número, textos ouvidos)');
    const card = nodeOfType(s.tree, 'SessionCheckin');
    assert.ok(card, 'o fim natural abre o check-in');
    for (const [result, accepted] of [[{ counted: false }, false], [{ counted: true }, true], [undefined, true]]) {
      s.app.answerResult = result;
      assert.strictEqual(await card.props.onSubmit({ text: 'Foi um dia bom', via: 'text' }), accepted, `resposta ${JSON.stringify(result)}: o cartão recebe ${accepted}`);
    }
  }

  // D4: a denúncia de IA só quando o texto que tocou foi escrito pela IA.
  for (const [source, shown] of [['local', false], ['ai', true]]) {
    const s = mountSession({ os: 'ios', items: [clip(0, 'encerramento')], ds: markHeard(createDailySession({ ...TEXTS, source }), SCREEN_TODAY) });
    assert.ok(nodeOfType(s.tree, 'SessionCheckin'), `texto ${source}: ouviu e não respondeu -> o check-in`);
    assert.strictEqual(Boolean(nodeOfType(s.tree, 'AiContentReportAction')), shown, `texto ${source}: denúncia de IA ${shown ? 'aparece' : 'some'}`);
  }

  // D3: ouviu ontem à noite e respondeu hoje -> "a próxima já está pronta"; ouviu e respondeu hoje -> "volta amanhã".
  for (const [heardOn, ready] of [['2026-11-30', true], [SCREEN_TODAY, false]]) {
    const heardDs = markHeard(createDailySession(TEXTS), heardOn);
    const s = mountSession({ os: 'ios', items: [clip(0, 'encerramento')], ds: heardDs });
    s.app.state = { ...s.app.state, dailySession: attachNext(answerCheckin(heardDs, { day: SCREEN_TODAY, text: 'Bom dia', via: 'text' }).ds, TEXTS) };
    s.flush();
    const card = nodeOfType(s.tree, 'SessionCheckin');
    assert.deepStrictEqual([card.props.sent, card.props.nextReady], [true, ready], `ouviu ${heardOn}, respondeu ${SCREEN_TODAY}: próxima pronta = ${ready}`);
  }

  // O cartão: recusada -> uma linha curta e Enviar continua; enviada -> "volta amanhã" ou "a próxima já está pronta".
  {
    let tries = 0;
    const card = mountCheckin({ sent: false, onSubmit: () => ((tries += 1), Promise.resolve(false)) });
    await settle();
    card.flush();
    nodeById(card.tree, 'checkin-text').props.onChangeText('Foi um dia bom');
    card.flush();
    nodeById(card.tree, 'checkin-send').props.onPress();
    card.flush();
    await settle();
    card.flush();
    assert.ok(nodeById(card.tree, 'checkin-refused'), 'resposta recusada: uma linha diz o que houve');
    assert.strictEqual(nodeById(card.tree, 'checkin-send').props.disabled, false, 'resposta recusada: Enviar continua');
    nodeById(card.tree, 'checkin-send').props.onPress();
    assert.strictEqual(tries, 2, 'resposta recusada: dá para enviar de novo');
    assert.match(textIn(nodeById(mountCheckin({ sent: true, nextReady: true }).tree, 'checkin-done')), /Sua próxima sessão já está pronta/);
    assert.match(textIn(nodeById(mountCheckin({ sent: true }).tree, 'checkin-done')), /Volta amanhã/);
  }
}
assert.ok(!/Continuar|Continue/.test(screenSource.replace(/\/\/.*$/gm, '')), 'tela: nunca um botão "Continuar"');

// ---------- Geração diária no app (Tarefa 10, spec 7): pedido, queda para o aparelho e no máximo 3 tentativas ----------
const {
  MAX_DAILY_SESSION_ATTEMPTS,
  buildDailySessionRequest,
  mayRequestDailySession,
  requestDailySession,
  resolveDailySessionTexts,
  settleDailySessionTexts,
} = load('services/generateDailySession.js');
const { CLOUD_CONSENT_VERSION } = load('constants/cloudConsent.js');

async function dailyGeneration() {
  assert.strictEqual(MAX_DAILY_SESSION_ATTEMPTS, 3, 'no máximo 3 tentativas por sessão');
  const PROFILE = {
    name: 'Ana',
    aboutYou: 'curiosa e criativa, conversei com Joaquim sobre isso',
    whyMatters: 'ter tempo para quem eu amo',
    kids: [{ name: 'Joaquim' }],
    cloudPersonalization: true,
    cloudAdultConfirmed: true,
    cloudConsentVersion: CLOUD_CONSENT_VERSION,
  };
  const used = [...Array(8)].map((_, i) => `Eu sigo firme no meu caminho, passo ${i}, com calma e presença.`);
  const input = {
    profile: PROFILE,
    lang: 'pt',
    desire: 'Minha casa clara perto do mar',
    sceneTitle: 'Minha casa clara perto do mar',
    journey,
    checkinText: `Hoje falei com Joaquim e consegui descansar ${'um pouco '.repeat(80)}`,
    usedAffirmations: used,
    number: 2,
  };
  const request = buildDailySessionRequest(input);
  assert.deepStrictEqual(
    Object.keys(request).sort(),
    ['adultConfirmed', 'checkin', 'cloudConsent', 'cloudConsentVersion', 'desire', 'journey', 'lang', 'number', 'profile', 'sceneTitle', 'task', 'usedAffirmations'],
    'o pedido leva só o contrato e o consentimento'
  );
  assert.strictEqual(request.task, 'daily_session');
  assert.ok(request.cloudConsent === true && request.adultConfirmed === true && request.cloudConsentVersion === CLOUD_CONSENT_VERSION, 'consentimento atual e maior de idade');
  assert.ok(request.checkin.text.length <= 600 && request.checkin.text.startsWith('Hoje falei com'), 'check-in cortado em 600');
  assert.ok(!JSON.stringify(request).includes('Joaquim'), 'o nome de outra pessoa nunca sai do aparelho');
  assert.deepStrictEqual(Object.keys(request.profile).sort(), ['aboutYou', 'name', 'whyMatters'], 'só as respostas reduzidas do onboarding');
  assert.deepStrictEqual(request.usedAffirmations, used.slice(-6), 'as 6 últimas afirmações');
  assert.deepStrictEqual(request.journey, { theme: journey.theme.title.pt, action: journey.day.action.pt }, 'tema e micro-ação da semana');
  assert.strictEqual(request.number, 2);
  assert.strictEqual(buildDailySessionRequest({ ...input, checkinText: '   ' }).checkin, null, 'sessão 1: sem check-in');
  assert.strictEqual(buildDailySessionRequest({ ...input, profile: { ...PROFILE, cloudPersonalization: false } }), null, 'sem consentimento: nada sai');
  assert.strictEqual(buildDailySessionRequest({ ...input, profile: { ...PROFILE, age: 'under18' } }), null, 'menor de idade: nada sai');

  const sent = [];
  const reply = (status, body) => async (url, options) => {
    sent.push({ url, body: JSON.parse(options.body) });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  const failing = reply(502, { error: 'invalid_generation' });
  const AI = {
    version: 'celeste-daily-session-v1',
    recognition: TEXT_SETS.maximos.recognition,
    affirmations: TEXT_SETS.maximos.affirmations,
    closing: TEXT_SETS.maximos.closing,
    care: false,
  };

  // Provedor falhando: os textos do aparelho na hora e UMA nova tentativa agendada.
  const answeredDs = answerCheckin(markHeard(createDailySession(TEXTS), DAY), { day: DAY, text: input.checkinText, via: 'text' }).ds;
  const firstTry = await requestDailySession(request, { fetchImpl: failing });
  assert.deepStrictEqual(firstTry, { ok: false, error: 'invalid_generation' }, 'falha do servidor volta como erro, sem lançar');
  const settled = settleDailySessionTexts({ consent: true, result: firstTry, previous: null, input });
  assert.strictEqual(settled.retry, true, 'falhou: uma nova tentativa agendada');
  let ds = attachNext(answeredDs, settled.texts);
  assert.strictEqual(ds.next.texts.source, 'local', 'falhou: next.texts.source === local');
  const local = localDailyTexts({ desire: input.desire, lang: 'pt', checkinText: input.checkinText, journeyAction: journey.day.action.pt, usedAffirmations: used.slice(-6), number: 2 });
  for (const key of ['recognition', 'affirmations', 'closing']) assert.deepStrictEqual(ds.next.texts[key], local[key], `falhou: ${key} dos modelos locais`);
  assert.strictEqual(sent[0].url.endsWith('/api/gerar-cena'), true, 'a mesma rota paga da cena');
  assert.deepStrictEqual(sent[0].body, request, 'o corpo é o pedido montado, sem mais nada');

  // Aberturas seguintes (o estado relido do armazenamento): no máximo 3 tentativas, a 4ª nunca acontece.
  for (let opening = 0; opening < 10; opening += 1) {
    const stored = normalizeDailySession(JSON.parse(JSON.stringify(ds)));
    if (!mayRequestDailySession({ consent: true, heard: false, texts: stored.next.texts })) continue;
    const result = await requestDailySession(request, { fetchImpl: failing });
    ds = attachNext(stored, settleDailySessionTexts({ consent: true, result, previous: stored.next.texts, input }).texts);
  }
  assert.strictEqual(sent.length, 3, `3 tentativas por sessão, nunca 4 (foram ${sent.length})`);
  const capped = normalizeDailySession(JSON.parse(JSON.stringify(ds)));
  assert.strictEqual(capped.next.texts.source, 'local', 'depois de 3 falhas fica o texto do aparelho');
  assert.strictEqual(mayRequestDailySession({ consent: true, heard: false, texts: capped.next.texts }), false, 'a 4ª tentativa não acontece');
  assert.strictEqual(settleDailySessionTexts({ consent: true, result: { ok: false, error: 'x' }, previous: capped.next.texts, input }).retry, false, 'na 3ª falha nenhuma outra agendada');

  // A IA responde na 2ª tentativa: troca os textos e para de tentar.
  sent.length = 0;
  const once = settleDailySessionTexts({ consent: true, result: await requestDailySession(request, { fetchImpl: failing }), previous: null, input });
  const ok = await requestDailySession(request, { fetchImpl: reply(200, { dailySession: AI }) });
  assert.deepStrictEqual(ok, {
    ok: true,
    texts: { recognition: AI.recognition, affirmations: AI.affirmations, closing: AI.closing, lang: 'pt', source: 'ai', care: false },
  });
  const second = settleDailySessionTexts({ consent: true, result: ok, previous: once.texts, input });
  assert.strictEqual(second.retry, false, 'IA chegou: nenhuma nova tentativa');
  assert.strictEqual(second.texts.source, 'ai');
  assert.strictEqual(mayRequestDailySession({ consent: true, heard: false, texts: second.texts }), false, 'texto da IA não pede de novo');
  assert.strictEqual(settleDailySessionTexts({ consent: true, result: undefined, previous: second.texts, input }).texts, second.texts, 'sem resposta nova, o texto guardado fica');
  assert.strictEqual(mayRequestDailySession({ consent: true, heard: true, texts: once.texts }), false, 'sessão já ouvida: não tenta mais');
  // Cuidado vindo do servidor: o texto fixo, marcado.
  const careTexts = localDailyTexts({ lang: 'pt', checkinText: 'quero sumir' });
  const care = await requestDailySession(request, { fetchImpl: reply(200, { dailySession: { version: AI.version, recognition: careTexts.recognition, affirmations: careTexts.affirmations, closing: careTexts.closing, care: true } }) });
  assert.strictEqual(care.ok && care.texts.care, true, 'care: true chega ao app');

  // Resposta fora do contrato, rede caída, pedido cancelado: erro, nunca lança.
  for (const [label, fetchImpl, error] of [
    ['versão errada', reply(200, { dailySession: { ...AI, version: 'v0' } }), 'invalid_response'],
    ['reconhecimento de 321', reply(200, { dailySession: { ...AI, recognition: 'a'.repeat(321) } }), 'invalid_response'],
    ['duas afirmações', reply(200, { dailySession: { ...AI, affirmations: AI.affirmations.slice(0, 2) } }), 'invalid_response'],
    ['care ausente', reply(200, { dailySession: { ...AI, care: undefined } }), 'invalid_response'],
    ['sem código', reply(503, null), 'daily_api_503'],
    ['rede', async () => { throw new TypeError('Network request failed'); }, 'network'],
    ['cancelado', async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); }, 'aborted'],
  ]) {
    assert.deepStrictEqual(await requestDailySession(request, { fetchImpl }), { ok: false, error }, label);
  }
  const aborted = new AbortController();
  aborted.abort();
  let seenSignal = null;
  await requestDailySession(request, { signal: aborted.signal, fetchImpl: async (url, options) => { seenSignal = options.signal; throw Object.assign(new Error('aborted'), { name: 'AbortError' }); } });
  assert.strictEqual(seenSignal && seenSignal.aborted, true, 'o signal de quem chama cancela o pedido');

  // Sem consentimento: nenhum pedido, textos do aparelho, nenhuma tentativa agendada.
  sent.length = 0;
  assert.deepStrictEqual(await requestDailySession(null, { fetchImpl: failing }), { ok: false, error: 'cloud_consent_required' });
  assert.strictEqual(sent.length, 0, 'sem consentimento nada sai do aparelho');
  const offline = settleDailySessionTexts({ consent: false, result: undefined, previous: null, input });
  assert.deepStrictEqual([offline.texts.source, offline.retry], ['local', false], 'sem consentimento: local, sem nova tentativa');
  assert.strictEqual(mayRequestDailySession({ consent: false, heard: false, texts: offline.texts }), false);

  // 10b, a ligação do app: uma chamada por abertura; provedor falhando -> texto do aparelho e nova tentativa
  // agendada; a 4ª tentativa não acontece; sem consentimento nada sai.
  const appState = stateWith(700, { profile: PROFILE, onboardingDone: true });
  let calls = 0;
  const down = async (body) => {
    calls += 1;
    assert.strictEqual(body.task, 'daily_session');
    assert.strictEqual(body.checkin.text, 'Hoje consegui descansar');
    return { ok: false, error: 'daily_api_503' };
  };
  const ask = (previous, request, state = appState) =>
    resolveDailySessionTexts({ state, number: 2, previous, checkinText: 'Hoje consegui descansar', usedAffirmations: used, day: DAY, request });
  let stored = null;
  for (let attempt = 1; attempt <= MAX_DAILY_SESSION_ATTEMPTS; attempt += 1) {
    const out = await ask(stored, down);
    assert.deepStrictEqual([out.asked, out.error, out.texts.source, out.texts.aiAttempts], [true, 'daily_api_503', 'local', attempt]);
    assert.strictEqual(out.retry, attempt < MAX_DAILY_SESSION_ATTEMPTS, `tentativa ${attempt}: nova tentativa agendada só abaixo do teto`);
    assert.deepStrictEqual(out.texts.used, used.slice(-6), 'as afirmações já usadas viajam com o texto');
    stored = out.texts;
  }
  const fourth = await ask(stored, down);
  assert.deepStrictEqual([calls, fourth.asked, fourth.texts], [3, false, stored], 'a 4ª tentativa não acontece');
  const up = await ask(null, async () => ok);
  assert.deepStrictEqual([up.asked, up.texts.source, up.texts.aiAttempts, up.retry], [true, 'ai', 1, false]);
  calls = 0;
  const noConsent = await ask(null, down, { ...appState, profile: { ...PROFILE, cloudPersonalization: false } });
  assert.deepStrictEqual([calls, noConsent.asked, noConsent.texts.source, noConsent.retry], [0, false, 'local', false], 'sem consentimento: nenhum pedido');
}

dailyGeneration()
  .then(screenBehavior)
  .then(
  () => console.log('sessao diaria: ok (regra do dia, linha do tempo, motor, tela e cartao montados, geracao diaria no app)'),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
