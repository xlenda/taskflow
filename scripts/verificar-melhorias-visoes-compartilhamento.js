const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('@babel/parser');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const parse = (file) => parser.parse(read(file), {
  sourceType: 'module',
  plugins: ['jsx', 'optionalChaining'],
});

const files = [
  'screens/VisionPlayerScreen.js',
  'screens/AffirmationsScreen.js',
  'components/ShareCard.js',
  'components/ShareSheet.js',
  'components/GradientCover.js',
  'utils/shareAffirmationCard.js',
  'utils/shareContent.js',
  'utils/personalJourney.js',
  'context/AppContext.js',
];
files.forEach(parse);

const player = read('screens/VisionPlayerScreen.js');
const affirmations = read('screens/AffirmationsScreen.js');
// o compartilhar de Afirmações virou a folha de tudo que é compartilhado: cartão 9:16 (ShareCard), folha com prévia,
// imagem, vídeo e link (ShareSheet), captura do cartão (shareAffirmationCard) e envio (shareContent)
const genericShareCard = read('components/ShareCard.js');
const shareSheet = read('components/ShareSheet.js');
const shareHelper = read('utils/shareAffirmationCard.js');
const shareContent = read('utils/shareContent.js');
const gradientCover = read('components/GradientCover.js');
const context = read('context/AppContext.js');
const deployGuard = read('scripts/deploy-celeste-guards.js');
const migration = read('supabase/migrations/012_secondary_vision_visual_capacity.sql');

assert.match(player, /const caption = lines\[safeIdx\]/);
assert.match(player, /buildNarrationTimeline/);
assert.match(player, /timeline\.ends\.findIndex/);
assert.match(player, /Animated\.timing\(captionOpacity/);
assert.match(player, /duration: 260/);
assert.match(player, /secondaryVisualKey/);
assert.match(player, /secondaryStatusRelevant/);
assert.match(player, /vision-player-secondary-visual/);
assert.match(player, /duration: 420/);
assert.match(player, /visualRef=\{activeVisualKey\}/);
assert.match(player, /updateJourneyVisionStory/);
assert.match(player, /vision-player-story-input/);
assert.match(player, /navigation\.replace\('VisionPlayer'/);
assert.match(player, /vision-player-next-up/);

assert.match(context, /`vision:\$\{category\}:secondary`/);
assert.match(context, /const updateJourneyVisionStory = useCallback/);
assert.match(context, /journeyStoryEditsByLang/);
assert.match(
  context,
  /itemChangesVisualSubject[\s\S]{0,900}journeyVisuals: \{\},[\s\S]{0,120}journeyStoryEditsByLang: \{\}/
);
assert.match(context, /journeyKey\.endsWith\(':secondary'\)/);
assert.match(gradientCover, /transition=\{imageTransition\}/);

// cartão 9:16: tamanho, marca e link, imagem pessoal pela chave, captura nítida, fonte do sistema travada
assert.match(genericShareCard, /SHARE_CARD_ASPECT_RATIO = 9 \/ 16/);
assert.match(genericShareCard, /SHARE_CARD_LAYOUT_SIZE = Object\.freeze\(\{ width: 360, height: 640 \}\)/);
assert.match(genericShareCard, /APP_NAME/);
assert.match(genericShareCard, /APP_URL/);
assert.match(genericShareCard, /acquirePersonalVisual\(visualKey\)/);
assert.match(genericShareCard, /transition=\{0\}/);
assert.ok((genericShareCard.match(/maxFontSizeMultiplier=\{1\}/g) || []).length >= 4);
// Afirmações abre a folha nova (prévia, imagem, vídeo e link)
assert.match(affirmations, /useShareSheet\(\)/);
assert.match(affirmations, /testID="share-open-afirmacao"/);
assert.match(affirmations, /campaign: 'afirmacao'/);
// folha: Modal com a prévia escalada; no site o cartão em tamanho real fora da tela, capturado antes do toque
assert.match(shareSheet, /<Modal/);
assert.match(shareSheet, /testID="share-sheet-preview"/);
assert.match(shareSheet, /scale: previewWidth \/ SHARE_CARD_LAYOUT_SIZE\.width/);
assert.match(shareSheet, /testID="share-capture-card"/);
assert.match(shareSheet, /left: -10000/);
assert.match(shareSheet, /createAffirmationShareFile\(\{ viewRef: captureRef/);
assert.match(shareSheet, /captureShareImage\(\{ viewRef: previewRef/);
// captura: JPEG 1080×1920 (pontos no iOS)
assert.match(shareHelper, /format: 'jpg'/);
assert.match(shareHelper, /width: AFFIRMATION_SHARE_CAPTURE_SIZE\.width \/ scale/);
assert.match(shareHelper, /height: AFFIRMATION_SHARE_CAPTURE_SIZE\.height \/ scale/);
assert.match(shareHelper, /Platform\.OS === 'ios'/);
assert.match(shareHelper, /new File/);
// envio: navigator.share com arquivo (site) ou download + link; expo-sharing com mime (app); cancelar = cancelled;
// o arquivo do app sai do cache depois (Android 90 s)
assert.match(shareContent, /nav\.share/);
assert.match(shareContent, /nav\.canShare\(\{ files: \[file\] \}\) === true/);
assert.match(shareContent, /downloadWithLink/);
assert.match(shareContent, /Sharing\.isAvailableAsync\(\)/);
assert.match(shareContent, /Sharing\.shareAsync/);
assert.match(shareContent, /STATUS\.CANCELLED/);
assert.match(shareContent, /ANDROID_GRACE_MS = 90_000/);

assert.match(deployGuard, /JOURNEY_VISUAL_COUNT = 19/);
assert.match(migration, /\('visual', 176, 352, array\[8\]::smallint\[\], true\)/i);
assert.doesNotMatch(migration.slice(migration.indexOf('on conflict')), /enabled\s*=\s*true/i);

const personalJourney = require(path.join(root, 'utils', 'personalJourney'));
const manifestationId = 'm-test';
const journeySuiteByLang = personalJourney.buildPersonalJourneySuites({
  desire: 'Uma vida serena',
  profile: {},
  originLang: 'pt',
});
const state = {
  lang: 'pt',
  anchorSceneId: manifestationId,
  manifestations: [{
    id: manifestationId,
    journeySuiteByLang,
    journeyVisuals: {
      'vision:Love': { cacheKey: 'visual-primary-test-1234' },
      'vision:Love:secondary': { cacheKey: 'visual-secondary-test-1234' },
    },
    journeyStoryEditsByLang: {
      pt: { 'vision:Love': 'Primeira frase pessoal. Segunda frase pessoal.' },
    },
  }],
};
const vision = personalJourney.personalJourneyItemsForState(state, 'vision', 'pt')[0];
assert.strictEqual(vision.story, 'Primeira frase pessoal. Segunda frase pessoal.');
assert.strictEqual(vision.userEdited, true);
assert.strictEqual(vision.visualKey, 'visual-primary-test-1234');
assert.strictEqual(vision.secondaryVisualKey, 'visual-secondary-test-1234');
assert.match(vision.secondaryVisualStatusKey, /vision:Love:secondary$/);

// ── Tarefa 13 (1.0.3): textos longos, uma linha de honestidade e despertador a um toque ──────────────────────────
const traverse = require('@babel/traverse').default;
const unix = (file) => read(file).replace(/\r\n/g, '\n');
const visionsScreen = unix('screens/VisionsScreen.js');
const playerScreen = unix('screens/VisionPlayerScreen.js');
const affirmationsScreen = unix('screens/AffirmationsScreen.js');
const wakeButton = unix('components/AddToWakeButton.js');
const celesteWrites = unix('components/CelesteWritesButton.js');

// o nome e os atributos (em texto) do elemento JSX que leva um testID
function jsxElement(file, testID) {
  const source = read(file);
  let found = null;
  traverse(parse(file), {
    JSXOpeningElement(nodePath) {
      const attrs = {};
      for (const attr of nodePath.node.attributes) {
        if (attr.type !== 'JSXAttribute') continue;
        attrs[attr.name.name] = attr.value === null ? 'true' : source.slice(attr.value.start, attr.value.end);
      }
      if (attrs.testID === `"${testID}"`) {
        found = { name: source.slice(nodePath.node.name.start, nodePath.node.name.end), attrs };
      }
    },
  });
  assert.ok(found, `${file}: falta o elemento com testID ${testID}`);
  return found;
}

// 1. A linha de honestidade: uma vez na tela, sob o título, fora de qualquer cartão.
assert.ok(
  visionsScreen.includes(
    "honesty: { en: 'Visions are possibilities, not predictions.', pt: 'Visões são possibilidades, não previsões.' }"
  ),
  'Visões: a linha de honestidade com o texto exato nos dois idiomas'
);
assert.strictEqual(
  (visionsScreen.match(/testID="visions-honesty"/g) || []).length,
  1,
  'Visões: a linha de honestidade aparece UMA vez'
);
assert.strictEqual((visionsScreen.match(/t\(S\.honesty\)/g) || []).length, 1, 'Visões: o texto da honestidade é usado uma vez só');
const honestyAt = visionsScreen.indexOf('testID="visions-honesty"');
assert.ok(
  honestyAt > visionsScreen.lastIndexOf('<Header title={t(S.title)}') &&
    honestyAt < visionsScreen.indexOf('{visions.map((vision) => {'),
  'Visões: a linha fica sob o título, antes do carrossel (em nenhum cartão)'
);
for (const [name, source] of [['Tocador', playerScreen], ['Afirmações', affirmationsScreen]]) {
  assert.ok(
    !/possibilities, not predictions|possibilidades, não previsões/.test(source),
    `${name}: a linha de honestidade mora só na tela de Visões`
  );
}

// 2. Nenhum cartão mostra a moldura antiga: a frase do cartão é a primeira SEM moldura, em 2 linhas no máximo.
const captionSource = (visionsScreen.match(/const cardCaption = (\(story, lang\) =>[\s\S]*?);\n/) || [])[1];
assert.ok(captionSource, 'Visões: cardCaption(story, lang) decide a frase do cartão');
const cardCaption = new Function('stripFutureFrame', `return ${captionSource}`)(personalJourney.stripFutureFrame);
assert.match(visionsScreen, /caption: cardCaption\(vision\.story, vision\.lang\)/, 'Visões: o cartão usa cardCaption');
assert.strictEqual(
  jsxElement('screens/VisionsScreen.js', 'vision-card-caption').attrs.numberOfLines,
  '{2}',
  'Visões: a frase do cartão cabe em 2 linhas'
);
// estado antigo de referência: suíte paga do formato 1, toda visão abrindo com a moldura
const FRAME = { pt: 'Imagine uma possibilidade do seu futuro: ', en: 'Imagine one possibility in your future: ' };
const oldSuite = (lang) => ({
  ...journeySuiteByLang[lang],
  source: 'remote',
  contentFormat: 1,
  visions: journeySuiteByLang[lang].visions.map((item, order) => ({
    ...item,
    story:
      lang === 'pt'
        ? `${FRAME.pt}você abre a janela ${order}. O dia entra devagar.`
        : `${FRAME.en}you open the window ${order}. The day comes in slowly.`,
  })),
});
for (const lang of ['pt', 'en']) {
  const oldState = {
    lang,
    anchorSceneId: manifestationId,
    manifestations: [{ id: manifestationId, journeySuiteByLang: { pt: oldSuite('pt'), en: oldSuite('en') } }],
  };
  const oldVisions = personalJourney.personalJourneyItemsForState(oldState, 'vision', lang);
  assert.strictEqual(oldVisions.length, 6);
  oldVisions.forEach((item, order) => {
    assert.match(item.story, /^Imagine (uma possibilidade|one possibility)/, 'o estado antigo de referência guarda a moldura');
    const shown = cardCaption(item.story, item.lang);
    assert.doesNotMatch(shown, /Imagine uma possibilidade|Imagine one possibility/i, `cartão ${lang} ${order} mostra a moldura`);
    assert.strictEqual(shown, lang === 'pt' ? `Você abre a janela ${order}.` : `You open the window ${order}.`);
  });
}
// texto do formato 2 (sem moldura) passa inteiro; texto sem ponto final não some
assert.strictEqual(cardCaption('A chuva bate no telhado. Você sorri.', 'pt'), 'A chuva bate no telhado.');
assert.strictEqual(cardCaption('Sem ponto final', 'pt'), 'Sem ponto final');
// o tocador mostra e conta a história antiga sem a moldura (frases, legenda e voz saem do mesmo texto)
assert.match(
  playerScreen,
  /const story = useMemo\(\(\) => stripFutureFrame\(vision\.story, vision\.lang\), \[vision\.story, vision\.lang\]\)/
);
assert.match(playerScreen, /const lines = useMemo\(\(\) => splitNarration\(story\), \[story\]\)/);

// 3. Os dois ⏰ põem o item no TOPO da sequência por addToWakeSequence, com o id do item.
// utils/wakeSequence.js é ESM (com imports aninhados): Babel nos arquivos do projeto, só durante este require
const Module = require('node:module');
const { transformSync } = require('@babel/core');
const plainJs = Module._extensions['.js'];
Module._extensions['.js'] = (loaded, filename) => {
  if (!filename.startsWith(root) || filename.includes(`${path.sep}node_modules${path.sep}`)) {
    plainJs(loaded, filename);
    return;
  }
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    presets: ['babel-preset-expo'],
    sourceType: 'module',
  });
  loaded._compile(code, filename);
};
const wakeSequence = require(path.join(root, 'utils', 'wakeSequence'));
Module._extensions['.js'] = plainJs;
const visionWake = jsxElement('screens/VisionPlayerScreen.js', 'vision-add-to-wake');
assert.strictEqual(visionWake.name, 'AddToWakeButton');
assert.strictEqual(visionWake.attrs.kind, '"vision"');
assert.strictEqual(visionWake.attrs.id, '{vision.id}', 'Tocador: o ⏰ leva o id da visão');
assert.strictEqual(visionWake.attrs.top, 'true', 'Tocador: o ⏰ põe a visão no topo');
const affirmationWake = jsxElement('screens/AffirmationsScreen.js', 'affirmation-add-to-wake');
assert.strictEqual(affirmationWake.name, 'AddToWakeButton');
assert.strictEqual(affirmationWake.attrs.kind, '"affirmation"');
assert.strictEqual(affirmationWake.attrs.id, '{current.id}', 'Afirmações: o ⏰ leva o id da afirmação');
assert.strictEqual(affirmationWake.attrs.top, 'true', 'Afirmações: o ⏰ põe a afirmação no topo');
assert.match(
  wakeButton,
  /const entry = useMemo\(\(\) => \(\{ kind, id, top \}\), \[kind, id, top\]\)/,
  'botão: o pedido leva tipo, id e topo'
);
assert.match(wakeButton, /if \(addToWakeSequence\(entry\)\.ok\) setAddedId\(id\)/, 'botão: chama addToWakeSequence com o id do item');
assert.match(wakeButton, /testID=\{testID \|\| `add-to-wake-\$\{campaign\}`\}/);
assert.ok(
  wakeButton.includes("{ pt: 'Vai tocar no seu despertar.', en: 'This will play when you wake up.' }") &&
    wakeButton.includes('accessibilityLiveRegion="polite"'),
  'botão: confirmação de uma linha, em palavras simples'
);
assert.match(context, /appendToWakeSequence\(stateRef\.current, entry\)/, 'provider repassa o pedido inteiro (com topo)');
// comportamento: topo de verdade, quem já estava sobe, o primeiro não repete, a 7ª vaga não existe
const wakeState = (sequence) => ({
  ...state,
  morningRitual: { reminderEnabled: false, wakeCustomText: '', entries: [], wakeSequence: sequence },
});
const wakeId = (kind, category) => `${manifestationId}:${kind}:${category}`;
const two = [
  { kind: 'affirmation', id: wakeId('affirmation', 'Love') },
  { kind: 'vision', id: wakeId('vision', 'Peace') },
];
const onTop = wakeSequence.appendToWakeSequence(wakeState(two), {
  kind: 'vision',
  id: wakeId('vision', 'Love'),
  top: true,
});
assert.deepStrictEqual(
  onTop,
  { ok: true, sequence: [{ kind: 'vision', id: wakeId('vision', 'Love') }, ...two] },
  'a visão entra no topo'
);
assert.strictEqual(
  wakeSequence.firstPhraseForAlarm(onTop.sequence, wakeState(onTop.sequence)).id,
  wakeId('vision', 'Love'),
  'o primeiro item (a visão) é o som do alarme'
);
assert.deepStrictEqual(
  wakeSequence.appendToWakeSequence(wakeState(two), { kind: 'vision', id: two[1].id, top: true }),
  { ok: true, sequence: [two[1], two[0]] },
  'quem já estava na sequência sobe para o topo, sem duplicar'
);
assert.deepStrictEqual(
  wakeSequence.appendToWakeSequence(wakeState(two), { kind: 'affirmation', id: two[0].id, top: true }),
  { ok: false, reason: 'duplicate' },
  'quem já é o primeiro não entra de novo'
);
const six = ['Love', 'Wealth', 'Career', 'Health', 'Confidence', 'Peace'].map((category) => ({
  kind: 'vision',
  id: wakeId('vision', category),
}));
assert.deepStrictEqual(
  wakeSequence.appendToWakeSequence(wakeState(six), { kind: 'affirmation', id: wakeId('affirmation', 'Love'), top: true }),
  { ok: false, reason: 'full' }
);
assert.strictEqual(
  wakeSequence.appendToWakeSequence(wakeState(six), { kind: 'vision', id: six[5].id, top: true }).sequence[0].id,
  six[5].id,
  'sequência cheia: quem já está nela ainda pode subir'
);
assert.deepStrictEqual(
  wakeSequence
    .appendToWakeSequence(wakeState(two), { kind: 'vision', id: wakeId('vision', 'Love') })
    .sequence.map((item) => item.id),
  [...two.map((item) => item.id), wakeId('vision', 'Love')],
  'sem topo, continua entrando no fim'
);

// 4. Afirmação longa (até 300 caracteres) cabe inteira: sem corte de linhas, letra menor quando o texto é longo.
const affirmationCard = unix('components/AffirmationCard.js');
assert.ok(!/numberOfLines/.test(affirmationCard), 'cartão da afirmação nunca corta o texto');
assert.match(
  affirmationCard,
  /affirmation\.text\.length > 160 && styles\.longText/,
  'cartão da afirmação: letra menor para o texto longo'
);

// 5. Suíte local: um toque para deixar a Celeste escrever, que leva ao consentimento que já existe.
assert.ok(
  celesteWrites.includes("{ pt: 'Deixar a Celeste escrever', en: 'Let Celeste write them' }") &&
    celesteWrites.includes('testID="let-celeste-write"') &&
    /onPress=\{\(\) => \{[\s\S]{0,200}ensureCloudMediaConsent\(\)/.test(celesteWrites) &&
    celesteWrites.includes("suite.source !== 'local'") &&
    celesteWrites.includes('RELEASE_FEATURES.cloudText'),
  'um toque leva ao consentimento existente, só para a suíte local'
);
for (const [name, source] of [['Visões', visionsScreen], ['Afirmações', affirmationsScreen]]) {
  assert.match(source, /<CelesteWritesButton /, `${name}: oferece deixar a Celeste escrever`);
}

// a sequência do despertar (e o som do alarme, que é o 1º item) ouve a visão antiga sem a moldura
for (const lang of ['pt', 'en']) {
  const oldWakeState = {
    lang,
    anchorSceneId: manifestationId,
    manifestations: [{ id: manifestationId, journeySuiteByLang: { pt: oldSuite('pt'), en: oldSuite('en') } }],
    morningRitual: { reminderEnabled: false, wakeCustomText: '', entries: [], wakeSequence: [] },
  };
  const wakeVisions = wakeSequence.wakeSequenceOptionsForState(oldWakeState, lang).filter((item) => item.kind === 'vision');
  assert.ok(wakeVisions.length > 0, `despertar ${lang}: há visões para escolher`);
  wakeVisions.forEach((item) => {
    assert.ok(item.text && item.text.length > 10, `despertar ${lang}: visão com texto`);
    assert.doesNotMatch(item.text, /Imagine uma possibilidade|Imagine one possibility/i, `despertar ${lang}: visão antiga sem a moldura`);
  });
}

console.log(
  'OK: frases sincronizadas, duas imagens, edicao, Proximo, share 9:16, textos longos e despertador a um toque verificados'
);
