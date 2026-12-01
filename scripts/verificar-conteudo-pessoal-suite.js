const assert = require('node:assert');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { transformSync } = require('@babel/core');

const {
  JOURNEY_CATEGORIES,
  JOURNEY_SUITE_VERSION,
  createPersonalContentSuite,
} = require('../utils/personalContentSuite');
// The v2 local generator (frozen 30/11) still writes the server's format 1 (future frame, <= 1.200): it stands in
// for a valid AI suite wherever the server and the app validators are exercised below.
const frozenV2 = require('../utils/personalContentSuiteV2');
const endpoint = require('../api/gerar-cena');
const { CLOUD_CONSENT_VERSION } = require('../constants/cloudConsent');

function loadExpoModule(relativePath) {
  const file = path.join(__dirname, '..', relativePath);
  const source = fs.readFileSync(file, 'utf8');
  const compiled = transformSync(source, {
    filename: file,
    presets: ['babel-preset-expo'],
    sourceType: 'module',
  }).code;
  const loaded = new Module(file, module);
  loaded.filename = file;
  loaded.paths = Module._nodeModulePaths(path.dirname(file));
  loaded._compile(compiled, file);
  return loaded.exports;
}

const sceneService = loadExpoModule('services/generatePersonalizedScene.js');
const personalJourney = loadExpoModule('utils/personalJourney.js');

const profile = {
  name: 'Ana',
  aboutYou: 'sou pro ativa, bondosa e persistente',
  whyMatters: 'ter liberdade para cuidar das pessoas importantes',
  obstacle: 'medo de comecar',
  city: 'Sao Paulo',
  dreamLocation: 'perto da praia',
  dreamHome: 'uma casa de fazenda',
  work: 'design de produto',
  workFeeling: 'construindo algo novo',
  relationshipStatus: 'solteira',
  partnerDesire: 'uma parceria leal, companheira e presente',
  pastInfluence: 'uma mudanca importante me ensinou a recomecar',
  cloudPersonalization: true,
  cloudAdultConfirmed: true,
  cloudConsentVersion: CLOUD_CONSENT_VERSION,
};

const local = frozenV2.createPersonalContentSuite({
  desire: 'viver com liberdade e construir uma familia',
  profile,
  lang: 'pt',
});
const localAgain = frozenV2.createPersonalContentSuite({
  desire: 'viver com liberdade e construir uma familia',
  profile: { ...profile },
  lang: 'pt',
});

const journeySuiteByLang = personalJourney.buildPersonalJourneySuites({
  desire: 'viver com liberdade e construir uma familia',
  profile,
  originLang: 'pt',
});
const stateFixture = {
  lang: 'pt',
  anchorSceneId: 'm-anchor',
  manifestations: [{
    id: 'm-anchor',
    origin: 'onboarding-anchor',
    title: 'Minha vida com liberdade',
    journeySuiteByLang,
    journeyVisuals: {
      'vision:Love': { cacheKey: 'visual-anchor-love-123456' },
      'affirmation:Love': { cacheKey: 'visual-anchor-affirmation-love-123456' },
    },
  }],
};
const stateVisions = personalJourney.personalJourneyItemsForState(stateFixture, 'vision', 'pt');
const stateAffirmations = personalJourney.personalJourneyItemsForState(
  stateFixture,
  'affirmation',
  'pt'
);
assert.strictEqual(stateVisions.length, 6, 'estado deve expor exatamente seis visoes da Ancora');
assert.strictEqual(stateAffirmations.length, 6, 'estado deve expor exatamente seis afirmacoes da Ancora');
assert.strictEqual(stateVisions[0].id, 'm-anchor:vision:Love');
assert.strictEqual(stateAffirmations[0].id, 'm-anchor:affirmation:Love');
assert.notStrictEqual(
  stateVisions[0].visualKey,
  stateAffirmations[0].visualKey,
  'Visao e Afirmacao de Amor nao podem reutilizar a mesma imagem'
);

const portugueseOrigin = personalJourney.buildPersonalJourneySuites({
  desire: 'morar numa fazenda com minha familia',
  profile: {
    ...profile,
    partnerDesire: ['leal', 'companheira'],
    dreamHome: 'uma fazenda perto da praia',
  },
  originLang: 'pt',
});
const portugueseLeak = /morar numa fazenda|minha familia|leal|companheira|uma fazenda perto/i;
assert.ok(
  portugueseOrigin.pt.visions.some((item) => /proatividade|bondade|persist[eê]ncia/i.test(item.story)),
  'fallback do idioma de origem deve continuar pessoal'
);
assert.doesNotMatch(
  portugueseOrigin.en.visions.map((item) => `${item.title} ${item.story}`).join(' '),
  portugueseLeak,
  'fallback PT->EN nao pode interpolar respostas em portugues'
);
assert.doesNotMatch(
  portugueseOrigin.en.affirmations.map((item) => item.text).join(' '),
  portugueseLeak,
  'afirmacoes PT->EN nao podem misturar idiomas'
);

const englishOrigin = personalJourney.buildPersonalJourneySuites({
  desire: 'living in a quiet farmhouse with my family',
  profile: {
    aboutYou: 'kind, proactive and persistent',
    partnerDesire: ['loyal', 'supportive'],
    dreamHome: 'a farmhouse near the sea',
    whyMatters: 'giving my children a peaceful life',
  },
  originLang: 'en',
});
const englishLeak = /quiet farmhouse|with my family|loyal|supportive|near the sea|my children/i;
assert.ok(
  englishOrigin.en.visions.some((item) => /kind|proactive|persistent/i.test(item.story)),
  'fallback do idioma de origem EN deve continuar pessoal'
);
assert.doesNotMatch(
  englishOrigin.pt.visions.map((item) => `${item.title} ${item.story}`).join(' '),
  englishLeak,
  'fallback EN->PT nao pode interpolar respostas em ingles'
);
assert.doesNotMatch(
  englishOrigin.pt.affirmations.map((item) => item.text).join(' '),
  englishLeak,
  'afirmacoes EN->PT nao podem misturar idiomas'
);

const remoteSentinel = {
  ...portugueseOrigin.en,
  source: 'remote',
  visions: portugueseOrigin.en.visions.map((item, index) =>
    index === 0 ? { ...item, title: 'REMOTE_SENTINEL' } : item
  ),
};
const repairedSuites = personalJourney.buildPersonalJourneySuites({
  desire: 'morar numa fazenda com minha familia',
  profile,
  originLang: 'pt',
  stored: {
    originLang: 'pt',
    pt: {
      ...portugueseOrigin.pt,
      source: 'local',
      visions: portugueseOrigin.pt.visions.map((item, index) =>
        index === 0 ? { ...item, title: 'STALE_LOCAL_SENTINEL' } : item
      ),
    },
    en: remoteSentinel,
  },
});
assert.strictEqual(
  repairedSuites.en.visions[0].title,
  'REMOTE_SENTINEL',
  'suite remota deve sobreviver ao reparo dos fallbacks locais'
);
assert.notStrictEqual(
  repairedSuites.pt.visions[0].title,
  'STALE_LOCAL_SENTINEL',
  'suite local deve ser reconstruida pelo contrato atual'
);

assert.deepStrictEqual(local, localAgain, 'fallback local precisa ser estavel para os mesmos dados');
assert.strictEqual(local.version, JOURNEY_SUITE_VERSION);
assert.deepStrictEqual(local.visions.map((item) => item.category), JOURNEY_CATEGORIES);
assert.deepStrictEqual(local.affirmations.map((item) => item.category), JOURNEY_CATEGORIES);
assert.strictEqual(new Set(local.visions.map((item) => item.key)).size, 6);
assert.strictEqual(new Set(local.affirmations.map((item) => item.key)).size, 6);
assert.strictEqual(new Set(local.visions.map((item) => item.story)).size, 6);
assert.strictEqual(new Set(local.affirmations.map((item) => item.text)).size, 6);
assert.strictEqual(
  new Set([...local.visions, ...local.affirmations].map((item) => item.visualBrief)).size,
  12,
  'cada unidade de conteudo precisa de uma direcao visual diferente'
);
// (fix round 1: the visions no longer must all name "a direção": that requirement made it a tic in 84% of them; the
// sanity sample below caps how often it appears)
local.visions.forEach((item) => {
  assert.match(item.story, /^Imagine uma possibilidade do seu futuro:/);
});
local.affirmations.forEach((item) => {
  assert.match(item.text, /\b(Eu|meu|minha|meus|minhas)\b/i);
  assert.doesNotMatch(item.text, /\b(eu vou|serei|terei|estarei|conseguirei)\b/i);
});

const english = frozenV2.createPersonalContentSuite({
  desire: 'a calmer and more creative life',
  profile: { ...profile, aboutYou: 'curious, kind and persistent' },
  lang: 'en',
});
english.visions.forEach((item) => assert.match(item.story, /^Imagine one possibility in your future:/));
english.affirmations.forEach((item) => {
  assert.match(item.text, /\b(I|my|mine)\b/i);
  assert.doesNotMatch(item.text, /\b(I will|I'll|I am going to|I'm going to)\b/i);
});

// "O máximo diferente possível, nada robótico" (21/10): the local suite (no consent or no verification: no AI)
// chooses openings, cores, facts and phrasings from per-area banks by her answers. Twenty people with different
// answers rarely share a skeleton (her own words masked out), and one person's six areas never repeat a sentence
// or an opening.
const VARIETY_PEOPLE = [
  ['Love', 'viver com liberdade e construir uma família', { aboutYou: 'sou pro ativa, bondosa e persistente', whyMatters: 'ter liberdade para cuidar das pessoas importantes', obstacle: 'medo ou insegurança', dreamLocation: 'Na praia ou no litoral', dreamHome: 'Farmhouse', work: 'design de produto', partnerDesire: 'uma parceria leal, companheira e presente', people: [{ name: 'Bia' }] }],
  ['Career', 'abrir minha confeitaria', { aboutYou: 'criativa e teimosa', whyMatters: 'provar para mim que consigo', obstacle: 'dinheiro ou recursos', city: 'Recife', work: 'a construção do meu próprio negócio', kids: [{ name: 'Leo' }, { name: 'Davi' }] }],
  ['Wealth', 'quitar as dívidas do cartão', { whyMatters: 'dormir sem ansiedade', obstacle: 'falta de constância', city: 'Belo Horizonte', work: 'um emprego em uma empresa', kids: [{ name: 'Maria' }] }],
  ['Love', 'encontrar um amor de verdade', { aboutYou: 'intensa, carinhosa e um pouco tímida', whyMatters: 'quero dividir a vida com alguém que me escolha também', obstacle: 'medo ou insegurança', partnerDesire: 'alguém gentil que goste de conversar até tarde' }],
  ['Health', 'emagrecer com saúde', { aboutYou: 'disciplinada quando tenho um plano', whyMatters: 'ter energia para brincar com meus filhos', obstacle: 'tempo ou energia', work: 'o cuidado da casa ou da família', kids: [{ name: 'Gabi' }, { name: 'Tom' }] }],
  ['Career', 'ser promovida a gerente', { aboutYou: 'organizada, exigente e leal', whyMatters: 'ser reconhecida pelo que eu já entrego', obstacle: 'opinião dos outros ou falta de apoio', city: 'São Paulo', work: 'gestão de projetos numa empresa de tecnologia' }],
  ['Peace', 'morar em Portugal', { whyMatters: 'dar um futuro mais seguro para minha filha', obstacle: 'circunstâncias externas', dreamLocation: 'Em outro país', dreamHome: 'Modern Loft', work: 'trabalho autônomo ou freelancer', kids: [{ name: 'Alice' }] }],
  ['Peace', 'ter paz dentro de mim', { aboutYou: 'calma por fora, agitada por dentro', whyMatters: 'parar de viver no automático', obstacle: 'falta de clareza', dreamLocation: 'No campo ou nas montanhas', dreamHome: 'Cabin' }],
  ['Career', 'voltar a estudar e me formar em enfermagem', { aboutYou: 'cuidadosa e muito curiosa', whyMatters: 'cuidar de gente é o que me faz sentido', obstacle: 'tempo ou energia', work: 'meus estudos' }],
  ['Wealth', 'ganhar dez mil por mês com meu ateliê', { aboutYou: 'artista, sensível e prática', whyMatters: 'viver do que eu amo fazer', obstacle: 'falta de constância', city: 'Curitiba', work: 'costura e bordado sob encomenda', dreamHome: 'Cozy Cottage' }],
  ['Confidence', 'ter coragem de falar em público', { aboutYou: 'tímida mas determinada', whyMatters: 'minhas ideias merecem ser ouvidas', obstacle: 'medo ou insegurança', work: 'professora de ciências' }],
  ['Wealth', 'uma casa de frente pro mar', { whyMatters: 'acordar ouvindo o mar depois de tanto trabalho', dreamLocation: 'Na praia ou no litoral', dreamHome: 'Beachfront Villa', work: 'a aposentadoria', people: [{ name: 'Carlos' }] }],
  ['Love', 'reconstruir a relação com minha mãe', { aboutYou: 'orgulhosa e amorosa', whyMatters: 'não quero perder mais tempo longe dela', obstacle: 'opinião dos outros ou falta de apoio', people: [{ name: 'Mãe' }] }],
  ['Health', 'dormir bem de novo', { aboutYou: 'ansiosa e perfeccionista', whyMatters: 'acordar descansada', obstacle: 'tempo ou energia', work: 'um emprego em uma empresa' }],
  ['Wealth', 'viajar pelo mundo trabalhando remoto', { aboutYou: 'aventureira, independente e otimista', whyMatters: 'conhecer outras culturas antes dos 40', obstacle: 'dinheiro ou recursos', dreamLocation: 'Viajando, sem lugar fixo', work: 'desenvolvimento de software' }],
  ['Love', 'casar com o Rafael', { aboutYou: 'romântica e leal', whyMatters: 'formar a família que eu sonho', partnerDesire: 'parceria, respeito e risadas', manifestingName: 'Rafael' }],
  ['Wealth', 'sair do aluguel', { whyMatters: 'ter um canto que seja nosso', obstacle: 'dinheiro ou recursos', city: 'Salvador', dreamHome: 'Tiny Home', work: 'atendimento em uma clínica', kids: [{ name: 'Pedro' }] }],
  ['Confidence', 'me amar do jeito que eu sou', { aboutYou: 'sensível, engraçada e crítica demais comigo', obstacle: 'medo ou insegurança' }],
  ['Career', 'lançar meu livro', { aboutYou: 'sonhadora e observadora', whyMatters: 'deixar algo meu no mundo', obstacle: 'falta de constância', work: 'redação publicitária', dreamLocation: 'Onde moro hoje, mas do meu jeito' }],
  ['Peace', 'ter mais tempo para mim', {}],
];
const { interpretSelfDescription } = require('../utils/selfDescription');
const fold = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const wordsFolded = (value) => fold(value).replace(/[^a-z0-9<>]+/g, ' ').trim().split(/\s+/).filter(Boolean);
const FUTURE_FRAME = { pt: 'Imagine uma possibilidade do seu futuro:', en: 'Imagine one possibility in your future:' };
// The local suite v3 (1.0.3) has no frame. Apart from it, every rule of the server's format 1 still holds (first
// person, no promise, no unsafe claim, different openings, <= 1.200 with the frame): checked with the frame put back.
const framed = (suite, lang) => ({
  ...suite,
  visions: suite.visions.map((item) => ({ ...item, story: `${FUTURE_FRAME[lang]} ${item.story}` })),
});
// Spec 8, local models v3: no frame, six different openings, 110-160 words per vision (and room for the frame
// under the server's 1.200), at most three affirmations beginning with Eu/I.
function v3SuiteProblems(suite, lang) {
  const problems = [];
  const stories = suite.visions.map((item) => item.story);
  if (stories.some((story) => /Imagine uma possibilidade|Imagine one possibility/i.test(story))) problems.push('visao com a moldura');
  const openings = stories.map((story) => wordsFolded(story).slice(0, 3).join(' '));
  if (new Set(openings).size !== 6) problems.push(`visoes com a mesma abertura: ${openings.join(' | ')}`);
  for (const story of stories) {
    const words = story.trim().split(/\s+/).length;
    if (words < 110 || words > 160) problems.push(`visao com ${words} palavras (110-160)`);
    if (story.length > 1200 - FUTURE_FRAME[lang].length - 1) problems.push(`visao com ${story.length} caracteres`);
  }
  const eu = suite.affirmations.filter((item) => /^(eu|i)$/.test(wordsFolded(item.text)[0])).length;
  if (eu > 3) problems.push(`${eu} afirmacoes comecando por Eu/I`);
  return problems;
}
function skeleton(text, person, lang) {
  const [, desire, answers] = person;
  const values = [desire, ...Object.values(answers).filter((value) => typeof value === 'string')];
  const self = interpretSelfDescription(String(answers.aboutYou || ''), lang);
  if (self) values.push(self.affirmationFragment, self.storyFragment);
  let output = fold(text);
  values
    .map((value) => fold(value).trim().replace(/[.!?;,:\-\s]+$/g, ''))
    .filter((value) => value.length >= 3)
    .sort((a, b) => b.length - a.length)
    .forEach((value) => {
      output = output.split(value).join(' <x> ');
    });
  return output.replace(/\s+/g, ' ').trim();
}
const sentencesOf = (text) =>
  text.split(/(?<=[.!?])\s+/).map((sentence) => sentence.replace(/[^a-z0-9<> ]+/g, ' ').replace(/\s+/g, ' ').trim());
const pairRate = (values, same) => {
  let pairs = 0;
  let hits = 0;
  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      pairs += 1;
      if (same(values[i], values[j])) hits += 1;
    }
  }
  return hits / pairs;
};
const varietyReport = [];
for (const lang of ['pt', 'en']) {
  const suites = VARIETY_PEOPLE.map((person) =>
    createPersonalContentSuite({ desire: person[1], profile: person[2], lang, category: person[0] })
  );
  suites.forEach((suite, index) => {
    const person = VARIETY_PEOPLE[index];
    const label = `${lang} pessoa ${index + 1}`;
    // the server validator (also used for the AI suite) accepts every local suite, near-duplicate openings included
    assert.doesNotThrow(
      () => endpoint._internals.validateGeneratedJourneySuite(framed(suite, lang), { lang, availablePersonalization: new Set(['desire']) }),
      `${label}: a suite local passa nos validadores do servidor`
    );
    // the opener of an affirmation ("No meu ritmo, eu...") never echoes later in the same affirmation
    const openerWords = lang === 'pt' ? ['hoje', 'leveza', 'ritmo', 'certeza', 'dia'] : ['today', 'gently', 'pace', 'certainty', 'day'];
    suite.affirmations.forEach((item) => {
      const words = wordsFolded(item.text);
      for (const word of openerWords) {
        assert.ok(
          words.filter((candidate) => candidate === word).length <= 1,
          `${label}: "${word}" se repete na mesma afirmacao: ${item.text}`
        );
      }
    });
    const visionTexts = suite.visions.map((item) => skeleton(item.story, person, lang));
    const affirmationTexts = suite.affirmations.map((item) => skeleton(item.text, person, lang));
    for (const [kind, texts] of [['visoes', visionTexts], ['afirmacoes', affirmationTexts]]) {
      const counts = new Map();
      texts.forEach((text) => new Set(sentencesOf(text)).forEach((sentence) => counts.set(sentence, (counts.get(sentence) || 0) + 1)));
      const repeated = [...counts].filter(([sentence, count]) => count > 1 && sentence.split(' ').length >= 3);
      assert.deepStrictEqual(repeated, [], `${label}: nenhuma frase se repete entre as seis ${kind}`);
      const openings = texts.map((text) => wordsFolded(text).slice(0, 3).join(' '));
      assert.strictEqual(new Set(openings).size, 6, `${label}: as seis ${kind} comecam diferente`);
    }
    // her desire (and her reason) sit in the area of the desire
    if (person[1]) {
      assert.ok(
        fold(suite.visions.find((item) => item.category === person[0]).story).includes(fold(person[1])),
        `${label}: o desejo dela aparece na visao da area dele (${person[0]})`
      );
    }
    // names of children and important people never enter these texts
    for (const listed of [...(person[2].kids || []), ...(person[2].people || [])]) {
      const all = [...suite.visions.map((item) => `${item.title} ${item.story}`), ...suite.affirmations.map((item) => item.text)].join(' ');
      assert.ok(!new RegExp(`\\b${listed.name}\\b`).test(all), `${label}: o nome ${listed.name} nao aparece`);
    }
  });
  const byArea = (pick) =>
    JOURNEY_CATEGORIES.map((category, areaIndex) => suites.map((suite, index) => pick(suite, areaIndex, VARIETY_PEOPLE[index])));
  const visionSkeletons = byArea((suite, i, person) => skeleton(suite.visions[i].story, person, lang));
  const affirmationSkeletons = byArea((suite, i, person) => skeleton(suite.affirmations[i].text, person, lang));
  const titles = byArea((suite, i) => fold(suite.visions[i].title));
  const average = (groups, same) => groups.reduce((sum, group) => sum + pairRate(group, same), 0) / groups.length;
  const opener = (a, b) => wordsFolded(a).slice(0, 6).join(' ') === wordsFolded(b).slice(0, 6).join(' ');
  const whole = (a, b) => a === b;
  const metrics = {
    visionOpener: average(visionSkeletons, opener),
    visionWhole: average(visionSkeletons, whole),
    affirmationOpener: average(affirmationSkeletons, opener),
    affirmationWhole: average(affirmationSkeletons, whole),
    title: average(titles, whole),
  };
  varietyReport.push(`${lang}: ${Object.entries(metrics).map(([key, value]) => `${key} ${(value * 100).toFixed(1)}%`).join(', ')}`);
  // thresholds (21/10 baseline before the banks: 100% of pairs shared every opening; 43-86% shared whole texts)
  assert.ok(metrics.visionWhole <= 0.03, `${lang}: visoes inteiras iguais entre duas pessoas ${metrics.visionWhole}`);
  assert.ok(metrics.affirmationWhole <= 0.05, `${lang}: afirmacoes inteiras iguais entre duas pessoas ${metrics.affirmationWhole}`);
  assert.ok(metrics.visionOpener <= 0.25, `${lang}: visoes com a mesma abertura entre duas pessoas ${metrics.visionOpener}`);
  assert.ok(metrics.affirmationOpener <= 0.1, `${lang}: afirmacoes com a mesma abertura entre duas pessoas ${metrics.affirmationOpener}`);
  assert.ok(metrics.title <= 0.25, `${lang}: titulos iguais entre duas pessoas ${metrics.title}`);
}
// her place and home read naturally: the place chip loses its capital mid-sentence (a city keeps it) and the home
// chip, stored in canonical English, is said in her language
const firstPerson = createPersonalContentSuite({ desire: VARIETY_PEOPLE[0][1], profile: VARIETY_PEOPLE[0][2], lang: 'pt', category: 'Love' });
const recifePerson = createPersonalContentSuite({ desire: VARIETY_PEOPLE[1][1], profile: VARIETY_PEOPLE[1][2], lang: 'pt', category: 'Career' });
const storyOf = (suite, category) => suite.visions.find((item) => item.category === category).story;
assert.match(storyOf(firstPerson, 'Peace'), /“na praia ou no litoral”/, 'o lugar escolhido no chip entra em minuscula no meio da frase');
assert.match(storyOf(recifePerson, 'Peace'), /“Recife”/, 'a cidade mantem a maiuscula');
assert.match(storyOf(firstPerson, 'Wealth'), /uma casa de fazenda/, 'a casa do chip (Farmhouse) aparece em portugues');
assert.doesNotMatch(
  [...firstPerson.visions.map((item) => item.story), ...firstPerson.affirmations.map((item) => item.text)].join(' '),
  /Farmhouse/,
  'o valor canonico em ingles da casa nao vaza no texto em portugues'
);

// the area of her desire travels with the suite from the app (AppContext → personalJourney → this builder)
for (const desireArea of ['Career', 'Peace', 'Love']) {
  const suites = personalJourney.buildPersonalJourneySuites({
    desire: 'abrir minha confeitaria',
    profile: { whyMatters: 'provar para mim que consigo' },
    originLang: 'pt',
    category: desireArea,
  });
  assert.match(
    suites.pt.visions.find((item) => item.category === desireArea).story,
    /abrir minha confeitaria/,
    `buildPersonalJourneySuites leva a area do desejo ate a suite (${desireArea})`
  );
}
const suiteCalls = [];
(function collectSuiteCalls(node) {
  if (!node || typeof node.type !== 'string') return;
  if (node.type === 'CallExpression' && node.callee && node.callee.name === 'buildPersonalJourneySuites') {
    suiteCalls.push(node);
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(collectSuiteCalls);
    else if (value && typeof value.type === 'string') collectSuiteCalls(value);
  }
})(
  require('@babel/parser').parse(
    fs.readFileSync(path.join(__dirname, '..', 'context', 'AppContext.js'), 'utf8'),
    { sourceType: 'module', plugins: ['jsx'] }
  ).program
);
assert.ok(suiteCalls.length >= 4, 'o app monta a suite local nos quatro caminhos conhecidos');
assert.ok(
  suiteCalls.every((call) =>
    call.arguments[0].properties.some((property) => property.key && property.key.name === 'category')
  ),
  'toda suite local montada pelo app recebe a area do desejo'
);

// Fix round 1 (21/10): whoever already has a journey is not surprised. The first local generator is frozen in
// utils/personalContentSuiteV1.js and reproduces, byte for byte, what the released app (master 19be59f) builds: the
// texts she knows and the visualBrief that key her paid images (golden hash taken from the original code).
const crypto = require('node:crypto');
const firstLocal = require('../utils/personalContentSuiteV1');
const FROZEN_PEOPLE = [
  ['Love', 'viver com liberdade e construir uma família', { aboutYou: 'sou pro ativa, bondosa e persistente', whyMatters: 'ter liberdade para cuidar das pessoas importantes', obstacle: 'medo ou insegurança', dreamLocation: 'Na praia ou no litoral', dreamHome: 'Farmhouse', work: 'design de produto', partnerDesire: 'uma parceria leal, companheira e presente', relationshipStatus: 'Solteiro(a)', workFeeling: 'Amo', people: [{ name: 'Bia' }] }],
  ['Career', 'abrir minha confeitaria', { aboutYou: 'criativa e teimosa', obstacle: 'dinheiro ou recursos', city: 'Recife', work: 'a construção do meu próprio negócio', kids: [{ name: 'Leo' }] }],
  ['Wealth', 'ter estabilidade financeira', { work: 'TI', partnerDesire: 'Quero alguém leal', dreamHome: 'Tiny Home', obstacle: 'Eu procrastino', aboutYou: 'calma', whyMatters: 'Minha filha' }],
  ['Peace', 'build a calmer life', { work: "I'm a nurse", partnerDesire: 'I want someone kind', dreamHome: 'Tiny Home', city: 'Chicago', whyMatters: 'my kids deserve a present mom', obstacle: 'burnout', aboutYou: 'organized, demanding and loyal' }],
  ['Career', 'conseguir um emprego', { work: 'desempregada', obstacle: 'ansiedade', whyMatters: 'pagar as contas' }],
  ['Health', 'dormir bem', { obstacle: 'tempo ou energia', work: 'a aposentadoria', dreamLocation: 'Onde moro hoje, mas do meu jeito' }],
  ['Love', 'find love', {}],
  ['Peace', '', {}],
];
const frozenOutputs = [];
for (const [, desire, answers] of FROZEN_PEOPLE) {
  for (const lang of ['pt', 'en']) frozenOutputs.push(firstLocal.createPersonalContentSuite({ desire, profile: answers, lang }));
}
assert.strictEqual(
  crypto.createHash('sha256').update(JSON.stringify(frozenOutputs), 'utf8').digest('hex'),
  'dc26061aca0f2b6143d942e4c688d2758e0ce98cb1bd112696eff9fd3e55fbc4',
  'o gerador congelado reproduz byte a byte o que o app publicado monta (textos e visualBrief)'
);
// 1.0.3 (30/11): the v2 banks are frozen too (utils/personalContentSuiteV2.js); golden hash taken from the original
// code (utils/personalContentSuite.js at 29564c7) for these 28 people in both languages, with the area of the desire.
const frozenV2Outputs = [];
for (const [category, desire, answers] of [...FROZEN_PEOPLE, ...VARIETY_PEOPLE]) {
  for (const lang of ['pt', 'en']) frozenV2Outputs.push(frozenV2.createPersonalContentSuite({ desire, profile: answers, lang, category }));
}
assert.strictEqual(
  crypto.createHash('sha256').update(JSON.stringify(frozenV2Outputs), 'utf8').digest('hex'),
  '2b277269ebd106399795fc05dcef8c97931d831c302bee89dd87a1dc07966b3d',
  'o gerador v2 congelado reproduz byte a byte o que a 1.0.2 monta'
);
// the new banks keep the image briefs of the same answers: no paid image is redone because a text changed
for (const [category, desire, answers] of [...FROZEN_PEOPLE, ...VARIETY_PEOPLE]) {
  for (const lang of ['pt', 'en']) {
    const current = createPersonalContentSuite({ desire, profile: answers, lang, category });
    const first = firstLocal.createPersonalContentSuite({ desire, profile: answers, lang });
    assert.deepStrictEqual(
      [...current.visions, ...current.affirmations].map((item) => item.visualBrief),
      [...first.visions, ...first.affirmations].map((item) => item.visualBrief),
      `${lang} "${desire}": os visualBrief continuam os da primeira versao`
    );
  }
}
// The generator travels with the manifestation: a suite saved before the versions existed (no localVersion, as the
// released app hydrated it) stays with the first generator; a new manifestation gets the current banks; both keep it.
const frozenPerson = FROZEN_PEOPLE[1];
const releasedStored = {
  originLang: 'pt',
  pt: personalJourney.normalizePersonalJourneySuite(
    null,
    firstLocal.createPersonalContentSuite({ desire: frozenPerson[1], profile: frozenPerson[2], lang: 'pt' })
  ),
  en: personalJourney.normalizePersonalJourneySuite(
    null,
    firstLocal.createPersonalContentSuite({ desire: '', profile: {}, lang: 'en' })
  ),
};
const suitesFor = (stored) =>
  personalJourney.buildPersonalJourneySuites({
    desire: frozenPerson[1],
    profile: frozenPerson[2],
    stored,
    originLang: 'pt',
    category: frozenPerson[0],
  });
const keptSuites = suitesFor(releasedStored);
assert.deepStrictEqual(
  keptSuites,
  { ...releasedStored, localVersion: 1 },
  'quem ja tem a jornada: a suite local fica como estava (textos e visualBrief)'
);
const newSuites = suitesFor(undefined);
assert.strictEqual(newSuites.localVersion, 3, 'uma manifestacao nova recebe os bancos novos (v3)');
assert.deepStrictEqual(
  newSuites.pt.visions.map((item) => item.story),
  createPersonalContentSuite({ desire: frozenPerson[1], profile: frozenPerson[2], lang: 'pt', category: frozenPerson[0] })
    .visions.map((item) => item.story),
  'a manifestacao nova usa o gerador atual'
);
assert.notDeepStrictEqual(
  newSuites.pt.visions.map((item) => item.story),
  keptSuites.pt.visions.map((item) => item.story),
  'os dois geradores escrevem textos diferentes'
);
assert.deepStrictEqual(suitesFor(newSuites), newSuites, 'a versao 3 salva continua 3');
assert.deepStrictEqual(suitesFor(keptSuites), keptSuites, 'a versao 1 salva continua 1');
// a suite born on the 1.0.2 (localVersion 2) keeps the v2 texts, frame included, and stays 2
const v2Stored = {
  originLang: 'pt',
  localVersion: 2,
  pt: personalJourney.normalizePersonalJourneySuite(
    null,
    frozenV2.createPersonalContentSuite({ desire: frozenPerson[1], profile: frozenPerson[2], lang: 'pt', category: frozenPerson[0] })
  ),
  en: personalJourney.normalizePersonalJourneySuite(
    null,
    frozenV2.createPersonalContentSuite({ desire: '', profile: {}, lang: 'en', category: frozenPerson[0] })
  ),
};
assert.deepStrictEqual(suitesFor(v2Stored), v2Stored, 'quem nasceu na 1.0.2: a suite local v2 fica como estava');
assert.ok(
  suitesFor(v2Stored).pt.visions.every((item) => item.story.startsWith(FUTURE_FRAME.pt)),
  'a v2 salva continua com a moldura que ela conhece'
);
assert.ok(
  newSuites.pt.visions.every((item) => !item.story.includes(FUTURE_FRAME.pt)),
  'a manifestacao nova (v3) nao tem moldura'
);

// Fix round 1 (21/10): grammar and meaning over a large sample of answers people really give: the chips exactly as
// the onboarding stores them (multiple choices joined as it joins them) and free text, in Portuguese with Portuguese
// answers and in English with English answers. The variety metric above cannot see any of this.
const { homeInLanguage } = require('../utils/profileSemantics');
const SANITY = {
  pt: {
    desires: ['abrir minha confeitaria', 'ter estabilidade financeira', 'encontrar um amor de verdade', 'dormir bem de novo', 'ter coragem de falar em público', 'ter mais tempo para mim'],
    work: ['TI', 'UX designer', 'professora', 'Sou enfermeira', 'desempregada', 'RH de uma empresa', 'um emprego em uma empresa', 'trabalho autônomo ou freelancer', 'a construção do meu próprio negócio', 'meus estudos', 'o cuidado da casa ou da família', 'uma transição de carreira', 'a aposentadoria', 'Não trabalho', 'não trabalho no momento', 'estudante', ''],
    partnerDesire: ['Quero alguém leal', 'alguém que me apoie', 'Que ele me respeite', 'lealdade e confiança, além de apoio aos meus sonhos', ''],
    dreamHome: ['Tiny Home', 'Farmhouse', 'Luxury Penthouse', 'Uma casa com quintal', ''],
    place: [{ dreamLocation: 'Na praia ou no litoral' }, { dreamLocation: 'Onde moro hoje, mas do meu jeito', city: 'Recife' }, { city: 'Lisboa' }, { dreamLocation: 'Em outro país', city: 'São Paulo' }, {}],
    obstacle: ['dinheiro ou recursos', 'tempo ou energia', 'medo ou insegurança, além de tempo ou energia', 'falta de clareza; dinheiro ou recursos; e falta de constância', 'Eu procrastino', 'minha depressão', ''],
    whyMatters: ['Minha filha', 'quero paz', ''],
    aboutYou: ['calma', 'determinada, criativa e um pouco ansiosa', ''],
  },
  en: {
    desires: ['open my bakery', 'have financial stability', 'find real love', 'sleep well again', 'speak up in public', 'have more time for myself'],
    work: ['IT', 'UX designer', "I'm a nurse", 'unemployed', 'HR at a bank', 'a job at a company', 'freelance or self-employed work', 'building a business', 'studying', 'caring for my home or family', 'a career transition', 'retirement', "I don't work", 'not working', 'student', ''],
    partnerDesire: ['I want someone kind', 'someone loyal', 'loyalty and trust, as well as support for my dreams', ''],
    dreamHome: ['Tiny Home', 'Farmhouse', 'Luxury Penthouse', 'A house with a garden', ''],
    place: [{ dreamLocation: 'By the beach or coast' }, { dreamLocation: 'Where I live now, but better', city: 'Chicago' }, { city: 'Lisbon' }, { dreamLocation: 'In another country', city: 'Austin' }, {}],
    obstacle: ['money or resources', 'time or energy', 'fear or self-doubt, as well as time or energy', 'lack of clarity; money or resources; and lack of consistency', 'I procrastinate', 'my depression', ''],
    whyMatters: ['My daughter', 'I want peace', ''],
    aboutYou: ['calm', 'organized, demanding and loyal', ''],
  },
};
const SANITY_SIZE = 2400;
const PLACE_CHIP = /^(Onde|Em|Na|No|Viajando|Where|In|By|Traveling)\b/;
const HERE_CHIP = /^(Onde moro hoje, mas do meu jeito|Where I live now, but better)$/;
const NON_JOB_WORK = new Set(['desempregada', 'meus estudos', 'o cuidado da casa ou da família', 'uma transição de carreira', 'a aposentadoria', 'unemployed', 'studying', 'caring for my home or family', 'a career transition', 'retirement', 'Não trabalho', 'não trabalho no momento', 'estudante', "I don't work", 'not working', 'student']);
// final round (21/10): a student is not "between jobs"; a place answer ("em outro país") is not "the atmosphere you
// described" (it can still say where the place is: "o lugar que você imagina, “em outro país”")
const STUDENT_WORK = new Set(['estudante', 'student']);
const TRANSITION_FRAMES = /transição que você|Entre um trabalho e outro|transition you are going through|Between one job and the next/;
const PLACE_AS_ATMOSPHERE = /atmosfera que você|atmosphere you/i;
const WORK_CHIPS = new Set([...NON_JOB_WORK, 'um emprego em uma empresa', 'trabalho autônomo ou freelancer', 'a construção do meu próprio negócio', 'a job at a company', 'freelance or self-employed work', 'building a business']);
const JOB_FRAMES = /deixa de ser só tarefa|O que você já faz hoje|contou do seu trabalho|do que faço no meu trabalho|stops being just tasks|What you already do|shared about your work|what I do at work/;
const OBSTACLE_MARKERS = { pt: /caminho|pesa|obstáculo/, en: /\bway\b|weighs|obstacle/ };
const SECOND_PERSON = { pt: /(?<!\p{L})(você|sua|seu|suas|seus|te|contigo)(?!\p{L})/iu, en: /\b(you|your|yours|yourself)\b/i };
const RAW_AFTER_COLON = { pt: /: (quero|que ele|sou|eu) /i, en: /: (i want|i'm|i am) /i };
const CALQUES = /possible size|possible gesture|next possible step|possible piece|possible acts/i;
const DIRECTION = /\bdireç|\bdirection\b/i;
// the minimum number of different sentences each kind of answer must be seen in (every frame that carries it)
const FRAME_MINIMUM = { obstacle: 4, partner: 3, work: 3, homeChip: 3, homeText: 2, dreamPlace: 2, city: 2 };
const outsideQuotes = (text) => text.replace(/“[^”]*”/g, '“…”');
const sentencesIn = (text) => text.split(/(?<=[.!?])\s+/);
const hashInt = (value) => crypto.createHash('sha256').update(value).digest().readUInt32BE(0);
const sanityReport = [];
// Each phrasing gets its turn: with the same answers and 400 different desires, every Love affirmation second (her
// partner answer included) comes up in at least 15% of the suites (the bare FNV hash never picked that one).
const loveSeconds = new Map();
for (let index = 0; index < 400; index += 1) {
  const suite = createPersonalContentSuite({ desire: `desejo ${index}`, profile: { partnerDesire: 'Quero alguém leal' }, lang: 'pt', category: 'Love' });
  const second = suite.affirmations[0].text.split(/(?<=\.)\s+/).slice(1).join(' ');
  loveSeconds.set(second, (loveSeconds.get(second) || 0) + 1);
}
assert.ok(
  loveSeconds.size === 4 && [...loveSeconds.values()].every((count) => count >= 60),
  `cada frase tem a sua vez no sorteio: ${JSON.stringify([...loveSeconds])}`
);
for (const lang of ['pt', 'en']) {
  const bank = SANITY[lang];
  const problems = new Map();
  const note = (kind, text) => {
    if (!problems.has(kind)) problems.set(kind, { count: 0, example: text });
    problems.get(kind).count += 1;
  };
  const frames = new Map();
  const seen = (slot, value, form, texts) => {
    if (!value || !form) return;
    for (const text of texts) {
      for (const sentence of sentencesIn(text)) {
        if (!sentence.includes(form)) continue;
        const key = `${slot}|${value}`;
        if (!frames.has(key)) frames.set(key, new Set());
        frames.get(key).add(sentence.split(form).join('<X>'));
      }
    }
  };
  const openerSuites = new Map();
  let visionCount = 0;
  let directionCount = 0;
  for (let index = 0; index < SANITY_SIZE; index += 1) {
    const pick = (field) => bank[field][hashInt(`${lang}|${index}|${field}`) % bank[field].length];
    const answers = {
      work: pick('work'),
      partnerDesire: pick('partnerDesire'),
      dreamHome: pick('dreamHome'),
      obstacle: pick('obstacle'),
      whyMatters: pick('whyMatters'),
      aboutYou: pick('aboutYou'),
      ...pick('place'),
    };
    const suite = createPersonalContentSuite({
      desire: bank.desires[index % bank.desires.length],
      profile: answers,
      lang,
      category: JOURNEY_CATEGORIES[index % 6],
    });
    const visions = suite.visions.map((item) => item.story);
    const affirmations = suite.affirmations.map((item) => item.text);
    const all = [...visions, ...affirmations];
    try {
      endpoint._internals.validateGeneratedJourneySuite(framed(suite, lang), { lang, availablePersonalization: new Set(['desire']) });
    } catch (error) {
      note(`recusada pelo validador do servidor (${error.evaluation ? error.evaluation.issues[0].code : error.message})`, all.join(' / '));
    }
    v3SuiteProblems(suite, lang).forEach((problem) => note(`modelo local v3: ${problem.split(':')[0].replace(/\d+/g, 'N')}`,`${problem} / ${visions.join(' / ')}`));
    visionCount += visions.length;
    directionCount += visions.filter((text) => DIRECTION.test(text)).length;
    for (const text of all) {
      if (/\p{Ll}\p{Lu}/u.test(outsideQuotes(text))) note('maiuscula no meio de uma palavra', text);
      if (lang === 'en' && /(^|[\s(“—])i(?=[\s'’]|$)/.test(text)) note('"i" minusculo', text);
      if (CALQUES.test(text)) note('decalque do portugues', text);
    }
    const openers = new Set();
    for (const text of affirmations) {
      if (SECOND_PERSON[lang].test(outsideQuotes(text))) note('segunda pessoa dentro da afirmacao', text);
      if (RAW_AFTER_COLON[lang].test(outsideQuotes(text))) note('resposta crua colada depois de dois-pontos', text);
      const words = wordsFolded(text);
      const opener = words.slice(0, words.indexOf(lang === 'pt' ? 'eu' : 'i') + 1);
      openers.add(opener.join(' '));
      for (const word of opener.filter((candidate) => candidate.length >= 4 && candidate !== 'with')) {
        if (words.slice(opener.length).includes(word)) note('palavra da abertura volta na mesma afirmacao', text);
      }
    }
    openers.forEach((opener) => openerSuites.set(opener, (openerSuites.get(opener) || 0) + 1));
    // her own words are never altered (no "tI", no "i want", no "sou enfermeira" after a colon)
    for (const value of [answers.work, answers.partnerDesire, answers.whyMatters, answers.obstacle, answers.city]) {
      if (!value || !/^\p{Lu}/u.test(value)) continue;
      const lowered = value.charAt(0).toLocaleLowerCase() + value.slice(1);
      if (all.some((text) => text.includes(lowered))) note('resposta dela alterada', `${value} → ${lowered}`);
    }
    const career = visions[JOURNEY_CATEGORIES.indexOf('Career')];
    const careerAffirmation = affirmations[JOURNEY_CATEGORIES.indexOf('Career')];
    if (NON_JOB_WORK.has(answers.work) && JOB_FRAMES.test(`${career} ${careerAffirmation}`)) {
      note('trabalho que nao e emprego dentro de uma frase de emprego', `${answers.work}: ${career}`);
    }
    if (STUDENT_WORK.has(answers.work) && TRANSITION_FRAMES.test(`${career} ${careerAffirmation}`)) {
      note('estudante numa frase de quem esta entre trabalhos', `${answers.work}: ${career}`);
    }
    if (lang === 'pt' && all.some((text) => /\bmini casa\b/i.test(text))) note('"mini casa" (em portugues e "minicasa")', answers.dreamHome);
    if ((careerAffirmation.match(/\bvalor\b|\bvalue\b/gi) || []).length > 1) note('"valor" duas vezes na afirmacao de Carreira', careerAffirmation);
    if (answers.obstacle) {
      for (const text of all) {
        for (const sentence of sentencesIn(text)) {
          if (sentence.includes(`“${answers.obstacle}”`) && !OBSTACLE_MARKERS[lang].test(sentence)) {
            note('obstaculo fora do molde "o que estava no caminho"', sentence);
          }
        }
      }
    }
    if (answers.city) {
      for (const text of all) {
        for (const sentence of sentencesIn(text)) {
          if (sentence.includes(`“${answers.city}”`) && /imagin|descrev|describ/i.test(sentence)) {
            note('a cidade onde ela mora tratada como lugar imaginado', sentence);
          }
        }
      }
    }
    if (HERE_CHIP.test(answers.dreamLocation || '') && all.some((text) => fold(text).includes(fold(answers.dreamLocation)))) {
      note('"onde moro hoje" citado como outro lugar', answers.dreamLocation);
    }
    const homeChip = homeInLanguage(answers.dreamHome, lang);
    if (homeChip && all.some((text) => text.includes(answers.dreamHome))) note('casa do chip no ingles guardado', answers.dreamHome);
    seen('obstacle', answers.obstacle, answers.obstacle && `“${answers.obstacle}”`, all);
    seen('partner', answers.partnerDesire, answers.partnerDesire && `“${answers.partnerDesire}”`, all);
    if (!WORK_CHIPS.has(answers.work)) seen('work', answers.work, answers.work && `“${answers.work}”`, all);
    if (homeChip) seen('homeChip', answers.dreamHome, homeChip, all);
    else seen('homeText', answers.dreamHome, answers.dreamHome && `“${answers.dreamHome}”`, all);
    if (answers.dreamLocation && !HERE_CHIP.test(answers.dreamLocation)) {
      const form = PLACE_CHIP.test(answers.dreamLocation)
        ? answers.dreamLocation.charAt(0).toLocaleLowerCase() + answers.dreamLocation.slice(1)
        : answers.dreamLocation;
      seen('dreamPlace', answers.dreamLocation, `“${form}”`, all);
      for (const sentence of all.flatMap(sentencesIn)) {
        if (sentence.includes(`“${form}”`) && PLACE_AS_ATMOSPHERE.test(sentence)) note('lugar dos sonhos tratado como atmosfera', sentence);
      }
    }
    if (answers.city && !answers.dreamLocation) seen('city', answers.city, `“${answers.city}”`, all);
  }
  // chip × frame: every answer kind reaches every sentence built to carry it
  for (const [key, sentences] of frames) {
    const minimum = FRAME_MINIMUM[key.split('|')[0]];
    if (sentences.size < minimum) note(`resposta vista em poucas frases (${sentences.size} < ${minimum})`, key);
  }
  for (const slot of Object.keys(FRAME_MINIMUM)) {
    if (![...frames.keys()].some((key) => key.startsWith(`${slot}|`))) note('tipo de resposta nunca usado', slot);
  }
  const directionRate = directionCount / visionCount;
  if (directionRate > 0.35) note(`"direção" em ${(directionRate * 100).toFixed(1)}% das visoes`, String(directionRate));
  const openerShare = Math.max(...openerSuites.values()) / SANITY_SIZE;
  if (openerSuites.size < 10 || openerShare > 0.75) note('as mesmas aberturas de afirmacao para todo mundo', [...openerSuites.keys()].join(' | '));
  sanityReport.push(
    `${lang}: ${SANITY_SIZE} suites, "direção" em ${(directionRate * 100).toFixed(1)}% das visoes, ` +
      `${openerSuites.size} aberturas (a mais usada em ${(openerShare * 100).toFixed(0)}% das suites)`
  );
  assert.deepStrictEqual(
    [...problems].map(([kind, { count, example }]) => `${kind} (${count}x): ${example}`),
    [],
    `${lang}: frases quebradas na amostra grande`
  );
}

// 1.0.3 (30/11): the copy rules of the prompts (daily session, long suite) and the local models v3. The owner's
// brief: emotional, self-esteem, "what she wanted to hear", built from her answers, inside honest enchantment.
const prompts = require('../api/_celeste-prompts');
const { DAILY_TEXT_LIMITS, validDailyTexts, localDailyTexts } = require('../utils/dailySession');
const { WEEKLY_JOURNEYS } = loadExpoModule('constants/weeklyJourneys.js');
const dailyRules = prompts.dailySessionInstructions({ lang: 'pt' }).join('\n');
assert.strictEqual(prompts.DAILY_SESSION_PROMPT_VERSION, 'celeste-daily-session-v1');
// the eight rules of spec 7, each by its key passage, in any order
for (const [label, pattern] of [
  ['1 segunda pessoa, frases para serem ouvidas', /second person[^\n]*to be heard aloud/i],
  ['2 reconhecimento: algo concreto de ontem, em parafrase, o valor que mostra nela', /recognition begins with one concrete thing she said[^\n]*paraphrase[^\n]*never repeat the name of another person[^\n]*effort, courage, care, consistency/i],
  ['3 merecimento e valor proprio, nunca "merece e vai receber"', /Worthiness is her own value and never depends on a result[^\n]*Never write that she deserves something and will therefore receive it/],
  ['4 dia dificil: acolher primeiro, sem animacao forcada', /difficult day[^\n]*welcome it first[^\n]*No forced cheer[^\n]*everything happens for a reason/],
  ['5 afirmacoes na 1a pessoa e no presente, sem resultado pronto', /first person and in the present tense[^\n]*Never state that the outcome already exists, is already hers, is on its way, or will come because she repeats/],
  ['6 fechamento: um gesto pequeno de hoje, coerente com a jornada', /closing ties her worth to ONE small gesture she can do today[^\n]*journey micro-action/],
  ['7 proibido: promessa, saude, dinheiro, prazo, destino, universo, diagnostico, conselho, urgencia', /Forbidden: any promise of results, health[^\n]*money, a deadline or a destiny[^\n]*universe[^\n]*diagnosis[^\n]*medical, legal, financial[^\n]*urgency[^\n]*forbiddenClaims/],
  ['8 primeira sessao: reconhecer o que ela escreveu no onboarding', /First session \(checkin is null\)[^\n]*onboarding/],
]) {
  assert.match(dailyRules, pattern, `sessao diaria: regra ${label}`);
}
const L = DAILY_TEXT_LIMITS;
assert.ok(
  dailyRules.includes(
    `recognition ${L.recognition[0]} to ${L.recognition[1]}; each of the three affirmations ${L.affirmation[0]} to ${L.affirmation[1]}; closing ${L.closing[0]} to ${L.closing[1]}`
  ),
  'os tamanhos pedidos no prompt sao os de DAILY_TEXT_LIMITS'
);
assert.match(dailyRules, /usedAffirmations/, 'o prompt proibe repetir as afirmacoes usadas');
assert.match(dailyRules, /eu vou/, 'pt: as formas de futuro proibidas sao as do portugues');
assert.match(prompts.dailySessionInstructions({ lang: 'en' }).join('\n'), /I will/, 'en: as formas de futuro proibidas sao as do ingles');
const sentinel = 'SENTINELA_DELA_123';
const withData = [
  ...prompts.dailySessionInstructions({ lang: 'pt', desire: sentinel, checkin: { text: sentinel }, usedAffirmations: [sentinel] }),
  ...prompts.longSuiteVisionInstructions({ lang: 'pt', desire: sentinel, preserveVisualBriefs: [{ visualBrief: sentinel }] }),
  ...prompts.longSuiteAffirmationInstructions({ lang: 'pt', desire: sentinel }),
].join('\n');
assert.ok(!withData.includes(sentinel), 'nenhum dado dela entra nas instrucoes (vai no JSON, tratado como dado)');

const visionRules = prompts.longSuiteVisionInstructions({ lang: 'pt' }).join('\n');
const affirmationRules = prompts.longSuiteAffirmationInstructions({ lang: 'pt' }).join('\n');
assert.match(visionRules, /\b250 to 300 words\b/, 'suite longa: visoes de 250-300 palavras');
assert.doesNotMatch(
  `${visionRules}\n${affirmationRules}`,
  /Imagine uma possibilidade|Imagine one possibility/i,
  'suite longa: sem a moldura fixa'
);
assert.match(visionRules, /no fixed opening line/, 'suite longa: cada visao abre de um jeito');
assert.match(visionRules, /never a prediction/, 'suite longa: possibilidade, nunca previsao');
assert.match(affirmationRules, /\b25 to 45 words\b/, 'suite longa: afirmacoes de 25-45 palavras');
assert.match(affirmationRules, /At most three of the six affirmations may begin with Eu or I/);
for (const [label, rules] of [['visoes', visionRules], ['afirmacoes', affirmationRules]]) {
  assert.match(rules, /Worthiness is her own value and never depends on a result/, `suite longa (${label}): merecimento`);
  assert.match(rules, /Forbidden: any promise of results/, `suite longa (${label}): proibicoes`);
  assert.match(rules, /something she would be glad to hear and that is also true/, `suite longa (${label}): autoestima com verdade`);
}
assert.match(affirmationRules, /Never state that the outcome already exists/, 'suite longa: regra 5 nas afirmacoes');
assert.match(visionRules, /second person/, 'suite longa: regra 1 nas visoes');
assert.match(
  prompts.longSuiteVisionInstructions({ lang: 'pt', preserveVisualBriefs: [{ category: 'Love', kind: 'vision', visualBrief: 'x' }] }).join('\n'),
  /fits the visualBrief given for its area in preserveVisualBriefs/,
  'atualizacao unica: a visao cabe na imagem que ja existe'
);
assert.doesNotMatch(visionRules, /preserveVisualBriefs/, 'sem imagens a preservar, nada sobre elas');

// risk in the check-in: the server answers care without calling the provider (Task 10)
for (const text of ['quero sumir', 'Hoje eu so queria desaparecer', 'nao aguento mais', 'penso em me matar']) {
  assert.ok(prompts.CARE_SIGNALS.pt.test(text), `cuidado (pt): "${text}"`);
}
for (const text of ['I want to disappear', "I can't go on", 'I can’t take it anymore', 'I don’t want to live anymore', 'sometimes I want to hurt myself']) {
  assert.ok(prompts.CARE_SIGNALS.en.test(text), `cuidado (en): "${text}"`);
}
for (const [lang, text] of [['pt', 'Foi um dia cansativo, mas consegui caminhar e me senti melhor'], ['en', 'Tired today, but I walked and felt lighter']]) {
  assert.ok(!prompts.CARE_SIGNALS[lang].test(text), `sem alarme falso (${lang}): "${text}"`);
}
assert.ok(!prompts.CARE_SIGNALS.pt.global && !prompts.CARE_SIGNALS.en.global, 'sem flag g: o mesmo teste nao muda de resposta');

// local daily texts (no AI consent or the AI failed): valid, deterministic, never a used affirmation, her own word
const tooLong = { recognition: 'a'.repeat(200), affirmations: ['b'.repeat(70), 'c'.repeat(70), 'd'.repeat(131)], closing: 'e'.repeat(100) };
assert.strictEqual(validDailyTexts(tooLong), false, 'afirmacao de 131 caracteres e recusada');
assert.strictEqual(validDailyTexts({ ...tooLong, affirmations: tooLong.affirmations.slice(0, 2) }), false, 'tres afirmacoes, nem mais nem menos');
assert.strictEqual(validDailyTexts({ ...tooLong, affirmations: ['b'.repeat(70), 'c'.repeat(70), 'd'.repeat(130)] }), true);
assert.strictEqual(validDailyTexts({ ...tooLong, recognition: 'a'.repeat(179), affirmations: ['b'.repeat(70), 'c'.repeat(70), 'd'.repeat(130)] }), false);
const DAILY = {
  pt: {
    desire: 'abrir minha confeitaria',
    checkin: 'Ontem consegui terminar a receita nova mesmo cansada do trabalho',
    used: ['Eu me trato com a paciência que ofereço a quem amo, mesmo nos dias corridos.'],
  },
  en: {
    desire: 'open my bakery',
    checkin: 'Yesterday I finished the new recipe even though work wore me out',
    used: ['I treat myself with the patience I offer the people I love, even on busy days.'],
  },
};
const keyOf = (text) => fold(text).replace(/[^a-z0-9]+/g, ' ').trim();
for (const lang of ['pt', 'en']) {
  const { desire, checkin, used } = DAILY[lang];
  const action = WEEKLY_JOURNEYS[0].days[0].action[lang];
  const checkinWords = new Set(wordsFolded(checkin));
  let usedAffirmations = [...used];
  const seen = { recognition: new Set(), affirmations: new Set() };
  for (let number = 1; number <= 20; number += 1) {
    const input = { desire, lang, checkinText: checkin, journeyAction: action, usedAffirmations, number };
    const texts = localDailyTexts(input);
    const label = `${lang} sessao ${number}`;
    assert.ok(validDailyTexts(texts), `${label}: textos locais dentro dos limites ${JSON.stringify(texts)}`);
    assert.deepStrictEqual(localDailyTexts({ ...input }), texts, `${label}: deterministico`);
    assert.strictEqual(texts.source, 'local');
    assert.strictEqual(texts.lang, lang);
    assert.strictEqual(new Set(texts.affirmations.map(keyOf)).size, 3, `${label}: tres afirmacoes diferentes`);
    for (const affirmation of texts.affirmations) {
      assert.ok(!usedAffirmations.map(keyOf).includes(keyOf(affirmation)), `${label}: repetiu uma afirmacao usada: ${affirmation}`);
      assert.match(affirmation, lang === 'pt' ? /\b(eu|meu|minha|me|mim|comigo)\b/i : /\b(I|my|me|myself)\b/, `${label}: primeira pessoa`);
      assert.doesNotMatch(affirmation, lang === 'pt' ? /\b(eu vou|serei|terei|estarei|conseguirei)\b/i : /\b(I will|I'll|I am going to)\b/i);
    }
    const quoted = [...texts.recognition.matchAll(/“([^”]+)”/g)].map((match) => fold(match[1]));
    assert.ok(quoted.some((word) => checkinWords.has(word)), `${label}: cita uma palavra do check-in dela: ${texts.recognition}`);
    assert.ok(texts.closing.includes(action), `${label}: o fechamento leva a micro-acao da jornada`);
    assert.strictEqual(texts.care, false);
    seen.recognition.add(texts.recognition);
    texts.affirmations.forEach((item) => seen.affirmations.add(item));
    usedAffirmations = [...usedAffirmations, ...texts.affirmations].slice(-6);
  }
  assert.ok(seen.recognition.size >= 10, `${lang}: reconhecimentos variados em 20 sessoes (${seen.recognition.size})`);
  assert.ok(seen.affirmations.size >= 15, `${lang}: afirmacoes variadas em 20 sessoes (${seen.affirmations.size})`);
  // every micro-action of every weekly journey fits the closing; first session, short answer and a long desire too
  for (const theme of WEEKLY_JOURNEYS) {
    theme.days.forEach((day, index) => {
      const texts = localDailyTexts({ desire, lang, checkinText: checkin, journeyAction: day.action[lang], usedAffirmations: [], number: index + 1 });
      assert.ok(validDailyTexts(texts), `${lang} ${theme.id} dia ${index + 1}: ${JSON.stringify(texts)}`);
    });
  }
  for (const [label, extra] of [
    ['primeira sessao', { checkinText: null }],
    ['resposta curta', { checkinText: lang === 'pt' ? 'foi bom' : 'it was good' }],
    ['sem micro-acao', { journeyAction: '' }],
    ['sem desejo', { desire: '' }],
    ['desejo longo', { desire: `${desire} `.repeat(14).trim() }],
  ]) {
    for (let number = 1; number <= 6; number += 1) {
      const texts = localDailyTexts({ desire, lang, checkinText: checkin, journeyAction: action, usedAffirmations: [], number, ...extra });
      assert.ok(validDailyTexts(texts), `${lang} ${label} ${number}: ${JSON.stringify(texts)}`);
      // the first session has no day before: nothing about coming back, answering or yesterday
      if (label === 'primeira sessao') {
        assert.doesNotMatch(
          texts.recognition,
          lang === 'pt' ? /volt(ou|ar)|respond|ontem|dia cheio|pr[oó]prio dia|dia ap[oó]s dia/i : /c[ao]m(e|ing) back|answer|yesterday|full day|your own day|showing up/i,
          `${lang} primeira sessao ${number}: fala de um dia anterior que nao existe: ${texts.recognition}`
        );
      }
    }
  }
  // a risk signal: no quote of her words, no cheer, care flagged for the fixed welcome text (Task 10)
  const careText = lang === 'pt' ? 'quero sumir de tudo, nada faz sentido' : 'I want to disappear, nothing makes sense';
  const care = localDailyTexts({ desire, lang, checkinText: careText, journeyAction: action, usedAffirmations: [], number: 3 });
  assert.ok(validDailyTexts(care), `${lang}: cuidado ainda dentro dos limites`);
  assert.strictEqual(care.care, true, `${lang}: sinal de risco marca care`);
  assert.doesNotMatch(care.recognition, /sumir|disappear|“/i, `${lang}: com risco, nada das palavras dela no texto`);
}

// local suite v3: no frame, varied openings, 110-160 words, at most three affirmations beginning with Eu/I
for (const lang of ['pt', 'en']) {
  for (const [category, desire, answers] of [...VARIETY_PEOPLE, ...FROZEN_PEOPLE]) {
    const suite = createPersonalContentSuite({ desire, profile: answers, lang, category });
    assert.deepStrictEqual(v3SuiteProblems(suite, lang), [], `${lang} "${desire}": modelo local v3`);
    assert.deepStrictEqual(createPersonalContentSuite({ desire, profile: { ...answers }, lang, category }), suite, `${lang} "${desire}": estavel`);
  }
}
console.log('prompts 1.0.3: ok (sessao diaria, suite longa, modelos v3)');

const requestBody = {
  desire: 'viver com liberdade e construir uma familia',
  category: 'Love',
  lang: 'pt',
  profile,
  cloudConsent: true,
  cloudConsentVersion: CLOUD_CONSENT_VERSION,
  adultConfirmed: true,
  includeJourneySuite: true,
};
const validated = endpoint._internals.validateInput(requestBody);
assert.ok(!validated.error, `entrada 6+6 invalida: ${validated.error || ''}`);
assert.strictEqual(validated.value.includeJourneySuite, true);

const schema = endpoint._internals.responseSchema(validated.value);
assert.ok(schema.required.includes('journeySuite'));
assert.strictEqual(schema.properties.journeySuite.properties.visions.minItems, 6);
assert.strictEqual(schema.properties.journeySuite.properties.affirmations.maxItems, 6);
const providerRequest = endpoint._internals.buildGeminiRequest(validated.value, 123);
assert.strictEqual(providerRequest.generationConfig.maxOutputTokens, 4800);
assert.strictEqual(
  JSON.parse(providerRequest.contents[0].parts[0].text).task,
  'create_anchor_scene_with_journey_suite'
);
assert.match(providerRequest.systemInstruction.parts[0].text, /exactly six visions/i);

const rawScene = {
  intention: 'Viver com liberdade e construir uma familia com presenca.',
  affirmation: 'Eu cultivo uma vida com liberdade e construir uma familia enquanto reconheco minha proatividade e bondade.',
  story: 'E fim de tarde perto da praia. Voce volta para uma casa de fazenda e percebe que viver com liberdade e construir uma familia aparece na forma como organiza o trabalho em design de produto e protege tempo para pessoas importantes. O medo de comecar ainda pode surgir, mas agora funciona como um sinal para escolher um passo pequeno. A parceria leal, companheira e presente que voce valoriza orienta limites e conversas honestas. Nada aqui e garantia: e uma cena para reconhecer valores e ensaiar escolhas possiveis no presente.',
  anchorIdentity: 'Eu transformo liberdade em escolhas presentes, cuidadosas e constantes.',
  anchorStep: 'Se eu notar medo de comecar, entao vou dedicar dez minutos ao passo mais concreto de hoje.',
  affirmationFieldsUsed: ['desire', 'aboutYou'],
  storyFieldsUsed: ['desire', 'location', 'dreamHome', 'work', 'partnerDesire', 'obstacle'],
};
const output = endpoint._internals.validateGeneratedOutput(
  { ...rawScene, journeySuite: local },
  validated.value
);
assert.strictEqual(output.journeySuite.version, JOURNEY_SUITE_VERSION);
assert.strictEqual(output.journeySuite.visions.length, 6);
assert.strictEqual(output.journeySuite.affirmations.length, 6);

const missingVision = {
  ...local,
  visions: local.visions.slice(0, 5),
};
assert.throws(
  () => endpoint._internals.validateGeneratedJourneySuite(missingVision, validated.value),
  /invalid_generation/
);
const futureAffirmation = {
  ...local,
  affirmations: local.affirmations.map((item, index) =>
    index === 0 ? { ...item, text: 'Eu vou conseguir tudo o que desejo no amor.' } : item
  ),
};
assert.throws(
  () => endpoint._internals.validateGeneratedJourneySuite(futureAffirmation, validated.value),
  /invalid_generation/
);

// "O máximo diferente possível, nada robótico" (21/10): the prompt asks for her concrete details in every area,
// different openings and structures (visions vs affirmations too), no stock phrases and a natural human voice.
const suiteSystem = providerRequest.systemInstruction.parts[0].text;
for (const [label, pattern] of [
  ['um detalhe concreto dela em cada area', /every vision in at least one concrete detail drawn from her own answers/i],
  [
    'aberturas diferentes nas visoes e nas afirmacoes',
    /Never begin two visions \(after the future framing\) or two affirmations with the same three words/,
  ],
  ['no maximo tres afirmacoes comecando com Eu', /at most three of the six affirmations may begin with Eu or I/],
  ['visao e afirmacao da mesma area diferentes', /must not repeat the opening words or the main image of the vision of the same area/i],
  ['a visao e um momento vivido, nao uma foto', /not a description of a photograph/i],
  ['sem cliches de autoajuda', /avoid stock self-help phrases and cliches/i],
  ['voz natural de pessoa', /natural spoken language/i],
  ['sem promessa de resultado', /Do not promise results/i],
]) {
  assert.match(suiteSystem.normalize('NFD').replace(/[̀-ͯ]/g, ''), pattern, `prompt da suite: ${label}`);
}
assert.doesNotMatch(
  suiteSystem,
  /Prefer I choose\/I can\/I cultivate\/I practice/,
  'o prompt nao empurra as seis afirmacoes para o mesmo "Eu escolho/Eu posso"'
);
assert.match(
  suiteSystem,
  /contain a first-person word \(eu, meu, minha, meus, minhas, mim, me or comigo in Portuguese; I, my, mine, me or myself in English\)/,
  'afirmacoes variadas continuam em primeira pessoa (o validador exige uma palavra de primeira pessoa)'
);

// Fix round 1 (21/10): different people converged on the same cups, mint water and notebooks. Each request now
// carries its own imagined setting and sense per area (the same person always gets the same ones), and the home chip
// goes to the AI in her language (no more "sua farmhouse").
const systemFor = (body, model) =>
  endpoint._internals.buildGeminiRequest(endpoint._internals.validateInput(body).value, 1, '', model).systemInstruction.parts[0].text;
const hintsOf = (body) => (systemFor(body).match(/Scene hints for this person[^:]*: (.*)\.$/m) || [])[1] || '';
const ownHints = hintsOf(requestBody);
assert.match(ownHints, /^Love: [^;]+, opening on [^;]+; Wealth: [^;]+; Career: [^;]+; Health: [^;]+; Confidence: [^;]+; Peace: [^;]+$/, 'uma dica de cenario e de sentido por area');
assert.strictEqual(hintsOf({ ...requestBody }), ownHints, 'a mesma pessoa recebe as mesmas dicas');
const hintParts = ownHints.split('; ').map((part) => part.replace(/^\w+: /, '').split(', opening on '));
assert.strictEqual(new Set(hintParts.map(([setting]) => setting)).size, 6, 'seis cenarios diferentes na suite');
assert.strictEqual(new Set(hintParts.map(([, sense]) => sense)).size, 6, 'seis sentidos diferentes na suite');
const peopleHints = VARIETY_PEOPLE.map(([category, desire, answers]) => hintsOf({ ...requestBody, category, desire, profile: answers }));
assert.ok(new Set(peopleHints).size >= 18, `pessoas diferentes recebem dicas diferentes (${new Set(peopleHints).size}/20)`);
assert.match(
  suiteSystem,
  /Never center a vision on a cup, mug, glass of water, tea, notebook, candle, or a set table/,
  'o prompt tira do centro as imagens que se repetiam'
);
assert.doesNotMatch(
  systemFor({ ...requestBody, includeJourneySuite: undefined }),
  /Scene hints for this person/,
  'a cena sozinha (sem a suite) nao recebe as dicas das seis areas'
);
const homeSent = (lang, dreamHome) =>
  endpoint._internals.validateInput({ ...requestBody, lang, profile: { ...profile, dreamHome } }).value.profile.dreamHome;
assert.strictEqual(homeSent('pt', 'Farmhouse'), 'uma casa de fazenda', 'a casa do chip vai para a IA em portugues');
assert.strictEqual(homeSent('en', 'Tiny Home'), 'a tiny home', 'a casa do chip vai para a IA em ingles');
assert.strictEqual(homeSent('pt', 'uma casa com quintal'), 'uma casa com quintal', 'a casa que ela escreveu vai como ela escreveu');
// Gemini 3 thinks little (the dream route already does it with the same model); older models get no thinkingLevel
assert.deepStrictEqual(
  endpoint._internals.buildGeminiRequest(validated.value, 1, '', 'gemini-3.7-flash').generationConfig.thinkingConfig,
  { thinkingLevel: 'low' }
);
assert.strictEqual(
  Object.hasOwn(endpoint._internals.buildGeminiRequest(validated.value, 1, '', 'gemini-2.5-flash').generationConfig, 'thinkingConfig'),
  false,
  'modelo anterior ao Gemini 3 nao recebe thinkingLevel'
);

// An affirmation that does not open with Eu still speaks in the first person ("Reconheço em mim...", "Me permito...",
// "Trust lives in me..."): the server and the app accept the same first-person words, so neither drops the other's suite.
const firstPersonVariants = {
  pt: ['Reconheço em mim a calma de seguir.', 'Me permito descansar sem culpa hoje.', 'Levo comigo a coragem de começar.'],
  en: ['Calm lives in me when I slow down.', 'Today I give myself room to rest.'],
};
for (const [lang, texts] of Object.entries(firstPersonVariants)) {
  const base = lang === 'pt' ? local : english;
  const input = lang === 'pt' ? validated.value : { ...validated.value, lang: 'en' };
  for (const text of texts) {
    const suite = {
      ...base,
      affirmations: base.affirmations.map((item, index) => (index === 5 ? { ...item, text } : item)),
    };
    assert.doesNotThrow(
      () => endpoint._internals.validateGeneratedJourneySuite(suite, input),
      `servidor: "${text}" e primeira pessoa`
    );
    assert.doesNotThrow(
      () => sceneService.validatePersonalContentSuitePayload(suite, lang),
      `app: "${text}" e primeira pessoa`
    );
  }
  const thirdPerson = {
    ...base,
    affirmations: base.affirmations.map((item, index) =>
      index === 5 ? { ...item, text: lang === 'pt' ? 'Ela descansa sem culpa hoje.' : 'She rests without guilt today.' } : item
    ),
  };
  assert.throws(() => endpoint._internals.validateGeneratedJourneySuite(thirdPerson, input), /invalid_generation/);
  assert.throws(() => sceneService.validatePersonalContentSuitePayload(thirdPerson, lang), /present_affirmation/);
}

// Near-duplicate openings read as a template: two visions (after the fixed future framing) or two affirmations that
// begin with the same three words are refused, with a targeted repair for the retry.
const futureFrame = 'Imagine uma possibilidade do seu futuro:';
const wordsOf = (text) => text.trim().split(/\s+/);
const afterFrame = (story) => story.slice(futureFrame.length).trim();
const openingOf = (text) => wordsOf(text).slice(0, 3).join(' ');
const repeatedVisionOpening = {
  ...local,
  visions: local.visions.map((item, index) =>
    index === 3
      ? {
          ...item,
          story: `${futureFrame} ${openingOf(afterFrame(local.visions[0].story)).toUpperCase()} ${wordsOf(afterFrame(item.story)).slice(3).join(' ')}`,
        }
      : item
  ),
};
const repeatedAffirmationOpening = {
  ...local,
  affirmations: local.affirmations.map((item, index) =>
    index === 4
      ? { ...item, text: `${openingOf(local.affirmations[1].text)} ${wordsOf(item.text).slice(3).join(' ')}` }
      : item
  ),
};
for (const [label, suite] of [
  ['duas visoes com a mesma abertura', repeatedVisionOpening],
  ['duas afirmacoes com a mesma abertura', repeatedAffirmationOpening],
]) {
  assert.throws(
    () => endpoint._internals.validateGeneratedJourneySuite(suite, validated.value),
    (error) =>
      error.code === 'invalid_generation' &&
      error.evaluation &&
      error.evaluation.issues[0].code === 'journey_repeated_openings',
    label
  );
}
const openingRepair = (() => {
  try {
    endpoint._internals.validateGeneratedJourneySuite(repeatedAffirmationOpening, validated.value);
  } catch (error) {
    return require('../api/_celeste-brain').buildRepairInstruction(error.evaluation);
  }
  return '';
})();
assert.match(openingRepair, /journey_repeated_openings/, 'a nova tentativa recebe o conserto especifico');
assert.match(openingRepair, /same three words/, 'o conserto diz o que mudar');

const legacy = endpoint._internals.validateInput({ ...requestBody, includeJourneySuite: undefined });
assert.ok(!legacy.error);
assert.strictEqual(legacy.value.includeJourneySuite, false);
assert.ok(!endpoint._internals.responseSchema(legacy.value).required.includes('journeySuite'));
const legacyOutput = endpoint._internals.validateGeneratedOutput(rawScene, legacy.value);
assert.ok(legacyOutput.scene);
assert.strictEqual(legacyOutput.journeySuite, undefined);
// a scene without the suite (new manifestation, Living Mirror) keeps the same human voice and the cliche ban
const plainSystem = endpoint._internals
  .buildGeminiRequest(legacy.value, 123)
  .systemInstruction.parts[0].text.normalize('NFD')
  .replace(/[̀-ͯ]/g, '');
assert.match(plainSystem, /avoid stock self-help phrases and cliches/i, 'cena sem suite: sem cliches');
assert.match(plainSystem, /natural spoken language/i, 'cena sem suite: voz natural');

// 1.0.3 (Task 11): the long suite only for whoever asks suiteFormat: 2 (the number) with the suite. Anything else is
// today's request, and preserveVisualBriefs is not even read without it; with it, the list is checked at the door.
const formatOf = (extra) => endpoint._internals.validateInput({ ...requestBody, ...extra });
for (const extra of [
  {},
  { suiteFormat: 1 },
  { suiteFormat: '2' },
  { suiteFormat: 3 },
  { suiteFormat: null },
  { preserveVisualBriefs: 'nunca lido' },
  { suiteFormat: '2', preserveVisualBriefs: [{ kind: 'nunca lido' }] },
]) {
  assert.deepStrictEqual(formatOf(extra), validated, `${JSON.stringify(extra)}: a entrada de hoje, sem campo novo`);
}
assert.strictEqual(formatOf({ suiteFormat: 2 }).value.suiteFormat, 2);
assert.strictEqual(formatOf({ suiteFormat: 2, includeJourneySuite: undefined }).value.suiteFormat, undefined, 'sem suite, sem formato');
const keptBriefs = [
  ...local.visions.map((item) => ({ category: item.category, kind: 'vision', visualBrief: item.visualBrief })),
  ...local.affirmations.map((item) => ({ category: item.category, kind: 'affirmation', visualBrief: item.visualBrief })),
];
assert.deepStrictEqual(formatOf({ suiteFormat: 2, preserveVisualBriefs: keptBriefs }).value.preserveVisualBriefs, keptBriefs);
assert.strictEqual(formatOf({ suiteFormat: 2, preserveVisualBriefs: [] }).value.preserveVisualBriefs, undefined);
for (const invalid of [
  [{ ...keptBriefs[0], visualBrief: 'x'.repeat(421) }],
  [{ ...keptBriefs[0], visualBrief: 'curta demais' }],
  [keptBriefs[0], { ...keptBriefs[1], visualBrief: keptBriefs[0].visualBrief }],
  [{ ...keptBriefs[0], key: 'vision:Love' }],
  {},
]) {
  assert.deepStrictEqual(
    formatOf({ suiteFormat: 2, preserveVisualBriefs: invalid }),
    { error: 'preserve_visual_briefs_invalid', status: 400 },
    `lista invalida: ${JSON.stringify(invalid).slice(0, 80)}`
  );
}
// the format-2 calls carry the copy rules of api/_celeste-prompts.js as written (Task 2), never a rewrite
const longInput = formatOf({ suiteFormat: 2, preserveVisualBriefs: keptBriefs }).value;
const visionsSpec = endpoint._internals.buildLongSuiteTextSpec(longInput, 'visions');
const affirmationsSpec = endpoint._internals.buildLongSuiteTextSpec(longInput, 'affirmations');
for (const line of prompts.longSuiteVisionInstructions({ ...longInput, preserveVisualBriefs: keptBriefs.slice(0, 6) })) {
  assert.ok(visionsSpec.system.includes(line), `visoes: regra de copy ausente: ${line.slice(0, 60)}`);
}
for (const line of prompts.longSuiteAffirmationInstructions(longInput)) {
  assert.ok(affirmationsSpec.system.includes(line), `afirmacoes: regra de copy ausente: ${line.slice(0, 60)}`);
}
assert.deepStrictEqual(Object.keys(visionsSpec.schema.properties), ['visions']);
assert.deepStrictEqual(Object.keys(affirmationsSpec.schema.properties), ['affirmations']);
console.log('suite formato 2: ok (so com suiteFormat 2; entrada de hoje intacta; regras de copy da Tarefa 2)');

// 1.0.3 (Task 12): the app asks format 2 in every suite request, accepts v1 and v2 each by its own rules, and upgrades
// an old paid suite once, keeping the image briefs, the ids, her edits and the Anchor Scene.
const longBase = createPersonalContentSuite({ desire: requestBody.desire, profile, lang: 'pt', category: 'Love' });
const v2Payload = {
  version: 'celeste-journey-suite-v2',
  visions: longBase.visions.map((item, index) => {
    const parts = [];
    while (parts.join(' ').length < 1_300) parts.push(longBase.visions[(index + parts.length) % 6].story);
    return {
      key: item.key,
      category: item.category,
      title: item.title,
      story: parts.join(' '),
      visualBrief: `${item.visualBrief} Nova luz de fim de tarde.`,
    };
  }),
  affirmations: longBase.affirmations.map((item, index) => ({
    key: item.key,
    category: item.category,
    text: `${item.text} ${longBase.affirmations[(index + 1) % 6].text}`,
    visualBrief: `${item.visualBrief} Nova luz de fim de tarde.`,
  })),
};
assert.ok(v2Payload.visions.every((item) => item.story.length >= 1_300 && item.story.length <= 2_400), 'fixture: visoes v2');
assert.ok(v2Payload.affirmations.every((item) => item.text.length >= 120 && item.text.length <= 300), 'fixture: afirmacoes v2');
assert.strictEqual(sceneService.SUITE_FORMAT, 2, 'o app pede o formato 2');
const appV2 = sceneService.validatePersonalContentSuitePayload(v2Payload, 'pt');
assert.strictEqual(appV2.contentFormat, 2, 'payload v2 valido passa como formato 2');
assert.deepStrictEqual(appV2.visions.map((item) => item.story), v2Payload.visions.map((item) => item.story));
const appV1 = sceneService.validatePersonalContentSuitePayload(local, 'pt');
assert.strictEqual(appV1.contentFormat, 1, 'payload v1 valido continua passando');
const withVision = (payload, index, story) => ({
  ...payload,
  visions: payload.visions.map((item, position) => (position === index ? { ...item, story } : item)),
});
const padTo = (text, length) => `${text} ${'a'.repeat(length)}`.slice(0, length);
const afterFrameOf = (story) => story.replace(/^Imagine uma possibilidade do seu futuro:\s*/, '');
assert.throws(
  () => sceneService.validatePersonalContentSuitePayload(
    withVision(v2Payload, 2, `Imagine uma possibilidade do seu futuro: ${v2Payload.visions[2].story}`.slice(0, 2_400)),
    'pt'
  ),
  /invalid_journey_suite_future_frame/,
  'v2 com moldura e recusado'
);
assert.throws(
  () => sceneService.validatePersonalContentSuitePayload(withVision(v2Payload, 2, padTo(v2Payload.visions[2].story, 2_401)), 'pt'),
  /invalid_journey_suite_story/,
  'visao v2 de 2.401 e recusada'
);
assert.strictEqual(
  sceneService.validatePersonalContentSuitePayload(withVision(v2Payload, 2, padTo(v2Payload.visions[2].story, 2_400)), 'pt')
    .visions[2].story.length,
  2_400,
  'visao v2 de 2.400 passa inteira'
);
assert.throws(
  () => sceneService.validatePersonalContentSuitePayload(withVision(v2Payload, 0, v2Payload.visions[0].story.slice(0, 1_299)), 'pt'),
  /invalid_journey_suite_story/,
  'visao v2 curta demais e recusada'
);
assert.throws(
  () => sceneService.validatePersonalContentSuitePayload({
    ...v2Payload,
    affirmations: v2Payload.affirmations.map((item, index) => (index === 1 ? { ...item, text: padTo(item.text, 301) } : item)),
  }, 'pt'),
  /invalid_journey_suite_affirmation/,
  'afirmacao v2 acima de 300 e recusada'
);
assert.throws(
  () => sceneService.validatePersonalContentSuitePayload(withVision(local, 0, padTo(local.visions[0].story, 1_201)), 'pt'),
  /invalid_journey_suite_story/,
  'v1 continua com o teto de 1.200'
);
assert.throws(
  () => sceneService.validatePersonalContentSuitePayload(withVision(local, 0, afterFrameOf(local.visions[0].story)), 'pt'),
  /invalid_journey_suite_future_frame/,
  'v1 continua exigindo a moldura'
);

const remoteV1Suite = personalJourney.normalizePersonalJourneySuite({ ...appV1, source: 'remote' }, local);
assert.strictEqual(remoteV1Suite.contentFormat, 1, 'suite remota antiga guardada como formato 1');
const mergedSuite = personalJourney.mergeUpgradedSuite(remoteV1Suite, appV2);
assert.strictEqual(mergedSuite.contentFormat, 2);
const slotsOf = (items) => items.map(({ key, category, visualBrief }) => ({ key, category, visualBrief }));
assert.deepStrictEqual(slotsOf(mergedSuite.visions), slotsOf(remoteV1Suite.visions), 'visoes: visualBrief, key e category de hoje');
assert.deepStrictEqual(
  slotsOf(mergedSuite.affirmations),
  slotsOf(remoteV1Suite.affirmations),
  'afirmacoes: visualBrief, key e category de hoje'
);
assert.deepStrictEqual(mergedSuite.visions.map((item) => item.story), appV2.visions.map((item) => item.story), 'seis visoes novas');
assert.deepStrictEqual(mergedSuite.visions.map((item) => item.title), appV2.visions.map((item) => item.title));
assert.deepStrictEqual(
  mergedSuite.affirmations.map((item) => item.text),
  appV2.affirmations.map((item) => item.text),
  'seis afirmacoes novas'
);

assert.strictEqual(
  personalJourney.stripFutureFrame('Imagine uma possibilidade do seu futuro: a mensagem chega no meio da tarde.', 'pt'),
  'A mensagem chega no meio da tarde.'
);
assert.strictEqual(
  personalJourney.stripFutureFrame('Imagine one possibility in your future: on the way home, you notice it.', 'en'),
  'On the way home, you notice it.'
);
assert.strictEqual(personalJourney.stripFutureFrame(appV2.visions[0].story, 'pt'), appV2.visions[0].story, 'texto novo fica igual');

// the long texts survive the load and the screens (2.400); the Anchor Scene keeps its 1.200 cut
const herLongEdit = padTo('Eu reescrevi esta visao do meu jeito.', 2_400);
const loadedAfterUpgrade = personalJourney.buildPersonalJourneySuites({
  desire: requestBody.desire,
  profile,
  originLang: 'pt',
  category: 'Love',
  stored: { originLang: 'pt', localVersion: 2, pt: mergedSuite },
});
assert.strictEqual(loadedAfterUpgrade.pt.contentFormat, 2, 'formato 2 sobrevive ao carregamento');
const upgradedFixture = {
  ...stateFixture,
  manifestations: [{
    ...stateFixture.manifestations[0],
    story: padTo('A Cena-Ancora dela.', 1_500),
    journeySuiteByLang: loadedAfterUpgrade,
    journeyStoryEditsByLang: { pt: { 'vision:Love': herLongEdit } },
  }],
};
const shownVisions = personalJourney.personalJourneyItemsForState(upgradedFixture, 'vision', 'pt');
assert.strictEqual(shownVisions[1].story, appV2.visions[1].story, 'visao longa aparece inteira');
assert.strictEqual(shownVisions[0].story, herLongEdit, 'a edicao dela (2.400) continua aparecendo');
assert.strictEqual(shownVisions[0].userEdited, true);
assert.strictEqual(shownVisions[0].generatedStory, appV2.visions[0].story);
assert.strictEqual(
  personalJourney.personalVisionOptionsForState(upgradedFixture, 'pt').at(-1).story.length,
  1_200,
  'o corte da Cena-Ancora nao muda'
);
const appContextSource = fs.readFileSync(path.join(__dirname, '..', 'context', 'AppContext.js'), 'utf8').replace(/\r\n/g, '\n');
assert.match(appContextSource, /const safeStory = shortText\(story, 2400\);/, 'edicao guardada: teto de 2.400');
assert.match(appContextSource, /const story = shortText\(value, 2400\);/, 'edicao salva: teto de 2.400');
assert.match(
  fs.readFileSync(path.join(__dirname, '..', 'screens', 'VisionPlayerScreen.js'), 'utf8'),
  /maxLength=\{2400\}/,
  'caixa de edicao: teto de 2.400'
);
// the provider wires the one-time upgrade through the tested helper, with the suite and her briefs, and never the alarm
const upgradeStart = appContextSource.indexOf('// 1.0.3: one-time upgrade');
const upgradeEffect = appContextSource.slice(
  upgradeStart,
  appContextSource.indexOf('.catch(pauseAutomaticTextsAfterRefusal);', upgradeStart)
);
assert.ok(
  upgradeEffect.includes('upgradeSuiteOnce({') &&
    upgradeEffect.includes('includeJourneySuite: true') &&
    upgradeEffect.includes('preserveVisualBriefs: request.preserveVisualBriefs') &&
    !/cancelAffirmationAlarm|morningRitual/.test(upgradeEffect),
  'o provider liga a atualizacao unica pelo helper testado, sem tocar no alarme'
);
console.log('formato 2 no app: ok (v1 e v2 validos, moldura e 2.401 recusados, briefs e ids mantidos, edicao e corte da Cena-Ancora)');

const normalizedRemoteSuite = output.journeySuite;
let sentBody;
const fetchImpl = async (_url, options) => {
  sentBody = JSON.parse(options.body);
  return {
    ok: true,
    status: 200,
    json: async () => ({
      scene: output.scene,
      journeySuite: normalizedRemoteSuite,
      generation: {
        source: 'celeste-ai',
        model: 'claude-sonnet-5',
        provider: 'anthropic',
        promptVersion: JOURNEY_SUITE_VERSION,
        knowledgeVersion: 'celeste-core-v2',
        brainVersion: 'celeste-brain-v1',
        knowledgeCardIds: ['woop-mental-contrasting'],
      },
    }),
  };
};

(async () => {
  const remote = await sceneService.generatePersonalizedScene({
    desire: requestBody.desire,
    category: 'Love',
    lang: 'pt',
    profile,
    includeJourneySuite: true,
    fetchImpl,
  });
  assert.strictEqual(sentBody.includeJourneySuite, true);
  assert.strictEqual(sentBody.profile.work, profile.work, 'suite precisa receber contexto de Carreira');
  assert.strictEqual(
    sentBody.profile.partnerDesire,
    profile.partnerDesire,
    'suite precisa receber contexto de Amor'
  );
  assert.strictEqual(remote.journeySuite.visions.length, 6);
  assert.strictEqual(remote.journeySuite.affirmations.length, 6);

  const legacyRemote = await sceneService.generatePersonalizedScene({
    desire: requestBody.desire,
    category: 'Love',
    lang: 'pt',
    profile,
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.strictEqual(body.includeJourneySuite, undefined);
      return {
        ok: true,
        status: 200,
        json: async () => ({ scene: output.scene, generation: {} }),
      };
    },
  });
  assert.ok(legacyRemote.scene);
  assert.strictEqual(legacyRemote.journeySuite, undefined);

  // Task 12: every suite request asks format 2 (the number); the briefs travel only with the suite; a v1 answer (a
  // provider without format 2) is accepted by today's rules.
  assert.strictEqual(sentBody.suiteFormat, 2, 'pedido de suite sem suiteFormat 2');
  assert.strictEqual(sentBody.preserveVisualBriefs, undefined, 'sem lista, nenhum campo de lista');
  assert.strictEqual(remote.journeySuite.contentFormat, 1, 'resposta v1 aceita com as regras de hoje');
  let upgradeBody;
  const upgradeAnswer = await sceneService.generatePersonalizedScene({
    desire: requestBody.desire,
    category: 'Love',
    lang: 'pt',
    profile,
    includeJourneySuite: true,
    preserveVisualBriefs: keptBriefs,
    fetchImpl: async (_url, options) => {
      upgradeBody = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ scene: output.scene, journeySuite: v2Payload, generation: {} }) };
    },
  });
  assert.strictEqual(upgradeBody.suiteFormat, 2);
  assert.deepStrictEqual(upgradeBody.preserveVisualBriefs, keptBriefs, 'os briefs dela vao como estao');
  assert.strictEqual(upgradeAnswer.journeySuite.contentFormat, 2);
  await sceneService.generatePersonalizedScene({
    desire: requestBody.desire,
    category: 'Love',
    lang: 'pt',
    profile,
    preserveVisualBriefs: keptBriefs,
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.ok(!('suiteFormat' in body) && !('preserveVisualBriefs' in body), 'cena sem suite: pedido de hoje');
      return { ok: true, status: 200, json: async () => ({ scene: output.scene, generation: {} }) };
    },
  });

  // The one-time upgrade, opening after opening: every opening reloads what was saved (the same normalization the
  // provider runs) and renders three times while the request is in flight.
  const today = '2026-11-30';
  const yesterday = '2026-11-29';
  const loadSaved = (saved) => {
    const parsed = JSON.parse(JSON.stringify(saved));
    return {
      ...parsed,
      manifestations: parsed.manifestations.map((item) => ({
        ...item,
        journeySuiteByLang: personalJourney.buildPersonalJourneySuites({
          desire: item.title,
          profile,
          stored: item.journeySuiteByLang,
          originLang: 'pt',
          category: item.category,
        }),
      })),
    };
  };
  const openApp = async (saved, generate, day = today) => {
    let current = loadSaved(saved);
    const renders = [];
    for (let render = 0; render < 3; render += 1) {
      renders.push(
        personalJourney.upgradeSuiteOnce({
          state: current,
          today: day,
          update: (change) => {
            current = change(current);
          },
          generate,
        }).catch(() => false)
      );
    }
    await Promise.all(renders);
    return current;
  };
  const allVisuals = Object.fromEntries(
    JOURNEY_CATEGORIES.flatMap((category) => [
      [`vision:${category}`, { cacheKey: `visual-vision-${category.toLowerCase()}-123456` }],
      [`affirmation:${category}`, { cacheKey: `visual-affirmation-${category.toLowerCase()}-123456` }],
    ])
  );
  const herEdit = 'Eu escrevi esta visao com as minhas palavras e ela continua minha.';
  const oldPaid = {
    lang: 'pt',
    anchorSceneId: 'm-anchor',
    profile,
    manifestations: [{
      id: 'm-anchor',
      origin: 'onboarding-anchor',
      title: requestBody.desire,
      category: 'Love',
      lang: 'pt',
      story: 'A Cena-Ancora que ela ja conhece.',
      affirmation: 'Eu sigo com presenca.',
      visual: { cacheKey: 'visual-anchor-scene-123456' },
      journeySuiteByLang: { originLang: 'pt', localVersion: 2, pt: remoteV1Suite, suiteUpgradeTriedOn: yesterday },
      journeyVisuals: allVisuals,
      journeyStoryEditsByLang: { pt: { 'vision:Love': herEdit } },
    }],
  };
  const textsOf = (saved) => {
    const suite = loadSaved(saved).manifestations[0].journeySuiteByLang.pt;
    return [...suite.visions.map((item) => item.story), ...suite.affirmations.map((item) => item.text)];
  };

  let failedCalls = 0;
  const failing = async () => {
    failedCalls += 1;
    throw new Error('scene_api_502');
  };
  let saved = oldPaid;
  for (let opening = 0; opening < 5; opening += 1) saved = await openApp(saved, failing);
  assert.strictEqual(failedCalls, 1, `falhou ontem: hoje um pedido so em 5 aberturas (foram ${failedCalls})`);
  assert.strictEqual(loadSaved(saved).manifestations[0].journeySuiteByLang.pt.contentFormat, 1, 'falha: fica como esta');
  assert.deepStrictEqual(textsOf(saved), textsOf(oldPaid), 'falha: os textos de hoje continuam');
  saved = await openApp(saved, failing, '2026-12-01');
  assert.strictEqual(failedCalls, 2, 'outro dia: uma nova tentativa');

  const v1Calls = [];
  saved = await openApp(oldPaid, async (request) => {
    v1Calls.push(request);
    return { scene: output.scene, journeySuite: appV1 };
  });
  saved = await openApp(saved, async (request) => {
    v1Calls.push(request);
    return { scene: output.scene, journeySuite: appV1 };
  });
  assert.strictEqual(v1Calls.length, 1, 'resposta v1: sem laco de pedidos');
  assert.deepStrictEqual(textsOf(saved), textsOf(oldPaid), 'resposta v1: nada trocado');

  const upgradeCalls = [];
  const succeeding = async (request) => {
    upgradeCalls.push(request);
    return {
      scene: { ...output.scene, story: 'UMA CENA NOVA QUE O APP IGNORA' },
      journeySuite: appV2,
    };
  };
  saved = await openApp(oldPaid, succeeding);
  saved = await openApp(saved, succeeding);
  assert.strictEqual(upgradeCalls.length, 1, 'atualizou: nenhum pedido a mais');
  assert.deepStrictEqual(
    upgradeCalls[0].preserveVisualBriefs,
    [
      ...remoteV1Suite.visions.map((item) => ({ category: item.category, kind: 'vision', visualBrief: item.visualBrief })),
      ...remoteV1Suite.affirmations.map((item) => ({ category: item.category, kind: 'affirmation', visualBrief: item.visualBrief })),
    ],
    'o pedido leva os 12 briefs de hoje'
  );
  assert.deepStrictEqual(
    [upgradeCalls[0].manifestationId, upgradeCalls[0].lang, upgradeCalls[0].category],
    ['m-anchor', 'pt', 'Love']
  );
  const before = loadSaved(oldPaid).manifestations[0];
  const after = loadSaved(saved).manifestations[0];
  const { journeySuiteByLang: _beforeSuites, ...beforeRest } = before;
  const { journeySuiteByLang: afterSuites, ...afterRest } = after;
  assert.deepStrictEqual(afterRest, beforeRest, 'Cena-Ancora, imagens (journeyVisuals) e edicoes dela intocadas');
  assert.strictEqual(afterSuites.pt.contentFormat, 2);
  assert.deepStrictEqual(slotsOf(afterSuites.pt.visions), slotsOf(remoteV1Suite.visions), 'atualizou: briefs e ids de hoje');
  assert.deepStrictEqual(slotsOf(afterSuites.pt.affirmations), slotsOf(remoteV1Suite.affirmations));
  assert.deepStrictEqual(textsOf(saved), [
    ...appV2.visions.map((item) => item.story),
    ...appV2.affirmations.map((item) => item.text),
  ], 'atualizou: os 12 textos novos');
  const upgradedVisions = personalJourney.personalJourneyItemsForState(loadSaved(saved), 'vision', 'pt');
  assert.strictEqual(upgradedVisions[0].story, herEdit, 'a edicao dela continua aparecendo depois da atualizacao');
  assert.strictEqual(upgradedVisions[1].story, appV2.visions[1].story);
  assert.strictEqual(upgradedVisions[0].visualKey, allVisuals['vision:Love'].cacheKey, 'a imagem paga continua a mesma');
  // a local suite (no AI) or a format-2 suite never asks
  const neverCalls = [];
  const never = async (request) => {
    neverCalls.push(request);
    return null;
  };
  await openApp(saved, never);
  await openApp({
    ...oldPaid,
    manifestations: [{ ...oldPaid.manifestations[0], journeySuiteByLang: { originLang: 'pt', localVersion: 2 } }],
  }, never);
  assert.strictEqual(neverCalls.length, 0, 'suite local ou ja no formato 2: nenhum pedido');

  // CX10: the day goes to disk BEFORE the 12-unit request; a save that fails sends nothing.
  const savingOrder = [];
  let pendingSave;
  let diskState = loadSaved(oldPaid);
  const upgrading = personalJourney.upgradeSuiteOnce({
    state: diskState,
    today,
    update: (change) => {
      diskState = change(diskState);
      savingOrder.push('save-started');
      return new Promise((resolve) => {
        pendingSave = () => {
          savingOrder.push('saved');
          resolve(true);
        };
      });
    },
    generate: async () => {
      savingOrder.push('request');
      return null;
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepStrictEqual(savingOrder, ['save-started'], 'nenhum pedido pago antes de o dia estar no disco');
  pendingSave();
  await upgrading;
  assert.deepStrictEqual(savingOrder, ['save-started', 'saved', 'request'], 'o pedido sai so depois de gravar o dia');
  const notSavedCalls = [];
  assert.strictEqual(
    await personalJourney.upgradeSuiteOnce({
      state: loadSaved(oldPaid),
      today,
      update: async () => false,
      generate: async (request) => {
        notSavedCalls.push(request);
        return null;
      },
    }),
    false
  );
  assert.strictEqual(notSavedCalls.length, 0, 'disco recusou o dia: nenhum pedido pago');

  // D6: the FIRST paid suite (the anchor still on the local one) is asked once a day too: a failing server is not
  // asked again at every opening (10 openings, one request), and another day tries again.
  const localSuite = {
    ...oldPaid,
    manifestations: [{ ...oldPaid.manifestations[0], journeySuiteByLang: { originLang: 'pt', localVersion: 2 } }],
  };
  const openFirst = async (saved, generate, day = today) => {
    let current = loadSaved(saved);
    const renders = [];
    for (let render = 0; render < 3; render += 1) {
      renders.push(
        personalJourney.requestFirstSuiteOnce({
          state: current,
          today: day,
          update: (change) => {
            current = change(current);
          },
          generate,
        }).catch(() => null)
      );
    }
    await Promise.all(renders);
    return current;
  };
  let firstCalls = 0;
  const firstFailing = async () => {
    firstCalls += 1;
    throw new Error('scene_api_503');
  };
  let firstSaved = localSuite;
  for (let opening = 0; opening < 10; opening += 1) firstSaved = await openFirst(firstSaved, firstFailing);
  assert.strictEqual(firstCalls, 1, `primeira suite com o servidor falhando: 10 aberturas = 1 pedido (foram ${firstCalls})`);
  firstSaved = await openFirst(firstSaved, firstFailing, '2026-12-01');
  assert.strictEqual(firstCalls, 2, 'outro dia: uma nova tentativa');
  assert.strictEqual(
    await personalJourney.requestFirstSuiteOnce({ state: loadSaved(localSuite), today, update: async () => false, generate: firstFailing }),
    null
  );
  assert.strictEqual(firstCalls, 2, 'disco recusou o dia: nenhum pedido da primeira suite');

  // Paused automatic texts (after a verification refusal): nothing is sent AND the day is NOT spent, so the request
  // happens once the pause ends that same day (first suite and the format-2 upgrade alike).
  let pausedSaved = loadSaved(localSuite);
  let pausedSends = 0;
  assert.strictEqual(
    await personalJourney.requestFirstSuiteOnce({
      state: pausedSaved,
      today,
      update: (change) => {
        pausedSaved = change(pausedSaved);
      },
      paused: async () => true,
      generate: async () => {
        pausedSends += 1;
        return null;
      },
    }),
    null
  );
  assert.strictEqual(pausedSends, 0, 'pausa: nada sai');
  assert.notStrictEqual(
    pausedSaved.manifestations[0].journeySuiteByLang.suiteUpgradeTriedOn,
    today,
    'pausa: o dia da primeira suite nao e gasto'
  );
  let upgradePausedSaved = loadSaved(oldPaid);
  assert.strictEqual(
    await personalJourney.upgradeSuiteOnce({
      state: upgradePausedSaved,
      today,
      update: (change) => {
        upgradePausedSaved = change(upgradePausedSaved);
      },
      paused: async () => true,
      generate: async () => {
        pausedSends += 1;
        return null;
      },
    }),
    false
  );
  assert.strictEqual(pausedSends, 0, 'pausa: a atualizacao tambem nao sai');
  assert.notStrictEqual(
    upgradePausedSaved.manifestations[0].journeySuiteByLang.suiteUpgradeTriedOn,
    today,
    'pausa: o dia da atualizacao nao e gasto'
  );

  // The provider wires it: every suite request (the upgrade, the first suite and the anchor's local-scene upgrade that
  // carries the suite) saves the day through commitForEpoch before the request; the lock is per process AND day and the
  // effect runs again on the return to the foreground (CX9).
  const suiteEffectStart = appContextSource.indexOf('const lockKey = `${generationEpoch}:${today}`;');
  const suiteEffect = appContextSource.slice(suiteEffectStart, appContextSource.indexOf('// ----- Sessão diária', suiteEffectStart));
  assert.ok(
    suiteEffectStart > 0 &&
      suiteEffect.includes('journeySuiteUpgradeEpochRef.current === lockKey') &&
      (suiteEffect.match(/journeySuiteUpgradeEpochRef\.current = lockKey;/g) || []).length === 2 &&
      suiteEffect.includes('const update = commitForEpoch(generationEpoch);') &&
      /if \(anchor\.journeySuiteByLang\?\.suiteUpgradeTriedOn === today\) return;\s*journeySuiteUpgradeEpochRef\.current = lockKey;\s*[\s\S]{0,120}void requestFirstSuiteOnce\(\{/.test(suiteEffect) &&
      /\}, \[applyRemoteJourneySuite, commitForEpoch, foregroundCount, state\]\);/.test(suiteEffect),
    'AppContext: trava da suite por processo e dia, reavaliada no primeiro plano, e a primeira suite uma vez por dia'
  );
  const sceneEffectStart = appContextSource.indexOf("const includeJourneySuite = target.id === state.anchorSceneId || target.origin === 'onboarding-anchor';");
  const sceneEffect = appContextSource.slice(sceneEffectStart, appContextSource.indexOf('generatePersonalizedScene({', sceneEffectStart));
  assert.ok(
    sceneEffectStart > 0 &&
      sceneEffect.includes('if (includeJourneySuite && target.journeySuiteByLang?.suiteUpgradeTriedOn === today) return;') &&
      sceneEffect.includes('if (includeJourneySuite && !(await markSuiteTried(commitForEpoch(generationEpoch), target.id, today))) return;') &&
      sceneEffect.indexOf('if (await automaticTextsPaused()) return;') > -1 &&
      sceneEffect.indexOf('if (await automaticTextsPaused()) return;') <
        sceneEffect.indexOf('if (includeJourneySuite && !(await markSuiteTried('),
    'AppContext: a cena local da ancora (que leva a suite) tambem pede uma vez por dia, com o dia gravado antes'
  );
  console.log('atualizacao unica: ok (5 aberturas no mesmo dia = 1 pedido, v1 sem laco, briefs, imagens e edicao intactos)');
  console.log('suite uma vez por dia: ok (dia no disco antes do pedido; primeira suite com servidor falhando: 10 aberturas = 1 pedido)');

  // The real handler: a suite whose affirmations open alike is refused and the one retry carries the targeted
  // repair; the second answer (all openings different) is served.
  const gemini = [];
  const thinking = [];
  const previousEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_PAID_DATA_TERMS_ACCEPTED: process.env.GEMINI_PAID_DATA_TERMS_ACCEPTED,
    CELESTE_ALLOWED_ORIGINS: process.env.CELESTE_ALLOWED_ORIGINS,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
  };
  const previousFetch = global.fetch;
  process.env.GEMINI_API_KEY = 'suite-variety-test-key';
  process.env.GEMINI_PAID_DATA_TERMS_ACCEPTED = '1';
  process.env.CELESTE_ALLOWED_ORIGINS = 'https://celeste.example';
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_MODEL;
  endpoint._internals.setBotVerifierForTests(async () => ({ isHuman: true, isBot: false }));
  endpoint._internals.setPaidAccessAuthorizerForTests(async () => ({
    ok: true,
    userId: '00000000-0000-4000-8000-000000000001',
  }));
  const answers = [repeatedAffirmationOpening, local];
  global.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    gemini.push(request.systemInstruction.parts[0].text);
    thinking.push(request.generationConfig.thinkingConfig);
    const journeySuite = answers[Math.min(gemini.length - 1, answers.length - 1)];
    return {
      ok: true,
      json: async () => ({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ ...rawScene, journeySuite }) }] } }],
      }),
    };
  };
  const served = {
    statusCode: 200,
    body: null,
    setHeader() {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
    end() {
      return this;
    },
  };
  try {
    await endpoint({ method: 'POST', headers: { origin: 'https://celeste.example' }, body: requestBody }, served);
  } finally {
    global.fetch = previousFetch;
    endpoint._internals.resetSecurityForTests();
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  assert.strictEqual(served.statusCode, 200, JSON.stringify(served.body));
  assert.strictEqual(gemini.length, 2, 'aberturas repetidas: uma nova tentativa');
  assert.deepStrictEqual(
    thinking,
    [{ thinkingLevel: 'low' }, { thinkingLevel: 'low' }],
    'o Gemini 3 pensa pouco nas duas tentativas: o raciocinio nao come o orcamento da suite'
  );
  assert.doesNotMatch(gemini[0], /journey_repeated_openings/);
  assert.match(gemini[1], /QUALITY REPAIR FOR THIS RETRY:[\s\S]*journey_repeated_openings/, 'a nova tentativa leva o conserto');
  assert.deepStrictEqual(
    served.body.journeySuite.affirmations.map((item) => item.text),
    local.affirmations.map((item) => item.text),
    'serve a suite com aberturas diferentes'
  );
  console.log(
    'OK: suite pessoal 6+6 local, Claude, validacao e compatibilidade legada; variedade (pares de pessoas com o ' +
      `mesmo esqueleto, palavras dela fora): ${varietyReport.join(' | ')}; amostra grande sem frases quebradas: ` +
      `${sanityReport.join(' | ')}; quem ja tem a jornada fica com a suite e as imagens que tem`
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
