# Celeste 1.0.3 — Sessão diária contínua, textos longos e despertador — plano

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendada) ou
> superpowers:executing-plans, tarefa por tarefa. Os passos usam caixas (`- [ ]`).

**Goal:** um toque e a sessão de 7 minutos toca sozinha até o fim, com música por baixo e a tela bloqueada; toda
sessão respondida (voz ou texto) gera a do dia seguinte; visões e afirmações longas e variadas; despertador que
aceita visão/afirmação, tem teste e não falha calado; preço novo sem resto do antigo. Sai como iOS 1.0.3 + site.

**Architecture:** a sessão vira tela própria (`screens/SessionScreen.js`) sobre o tocador único
(`context/NarrationContext.js`). Uma trilha contínua de 540 s num `AudioPlayer` próprio mantém a sessão de áudio
viva em segundo plano e é o **relógio** da sessão; um motor puro (`utils/sessionEngine.js`) recebe eventos de áudio
e devolve comandos — sem `setTimeout` no caminho. A regra do dia (ouvir + responder) é uma máquina pura
(`utils/dailySession.js`). O texto pessoal do dia é um modo novo de `api/gerar-cena.js`. A suíte longa só vai para
quem pede `suiteFormat: 2`. Biblioteca gravada uma vez, embutida.

**Tech Stack:** Expo SDK 57, React Native 0.86.3, RN Web, JS. `expo-audio` 57.0.5 (já instalado; nenhuma
dependência nova). Portões em node (`scripts/`), no molde de `scripts/verificar-despertar-sequencia.js` (Babel nos
arquivos do projeto, leitura normalizando `\r\n`). E2E com `puppeteer-core`.

**Spec:** `docs/superpowers/specs/2026-11-30-celeste-sessao-diaria-103-design.md` (ler antes; as seções citadas
aqui como "spec N" são dela).

**Lido em 30/11/2026 no pacote instalado** (`node_modules/expo-audio/build/*.d.ts`, plugin `withAudio.js`):
`AudioPlayerOptions.keepAudioSessionActive` (iOS), `AudioMode.shouldPlayInBackground` e `interruptionMode`,
`AudioPlayer.setActiveForLockScreen(active, metadata, options)` / `clearLockScreenControls()`,
`createAudioPlayer(source, options)`, `setPlaybackRate(rate, pitchCorrectionQuality)`, `AudioPlaylist` (existe, não
usada); o plugin com `enableBackgroundPlayback: true` grava `UIBackgroundModes: ['audio']` e, no Android, o serviço
`AudioControlsService` + `FOREGROUND_SERVICE` e `FOREGROUND_SERVICE_MEDIA_PLAYBACK`. **Nenhum nome de API é para
ser adivinhado:** a Tarefa 6 confere cada um no `.d.ts` e o portão cai se algum não existir.

## Global Constraints (leis da casa, valem por cima de tudo)

- **Deploy web SÓ por `scripts/deploy-web-from-vercel.ps1` com
  `CELESTE_NODE_HOME=C:\tmp\celeste-node24\node-v24.20.0-win-x64`; iOS SÓ por `scripts/publicar-app-store.ps1`.**
  Quem publica é o coordenador. Nenhuma tarefa roda deploy, build, ElevenLabs ou API paga, salvo onde este plano
  diz, depois da parada de aprovação.
- **Commit com caminhos explícitos** (`git add <caminhos>` e `git commit -F <arquivo>`), a mensagem termina com
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; **nunca `git add -A`** (há capturas modificadas no
  diretório que não são desta entrega); **nunca force-push**; nunca push. O dono roda várias sessões no mesmo
  repositório: ramo `feat/sessao-diaria-103`, nada em `master`.
- **Não mexer** em `constants/ads.js`, `vercel.json`, `scripts/verificar-anuncios-site.js` (outra frente).
- **Encantamento honesto:** nada de promessa de resultado, saúde, dinheiro, prazo ou destino.
- **Um idioma por tela.** Textos sempre `{ pt, en }`; inglês nativo, não tradução.
- **App limpo:** ícone, foto, número, rótulo curto; explicação só atrás do botão de informação (ⓘ).
- **Testar como usuária NOVA** (contexto limpo) a **390×844**; conferir com os próprios olhos; `/code-review`
  antes de pronto.
- **Prova por mutação nos verificadores:** aplicar cada mutação listada, ver o portão cair, desfazer, colar a
  saída no relato. Mutação que não derruba é defeito do portão (agente já relatou teste falso).
- **Aprovar antes de gerar:** nenhum caractere de ElevenLabs sem a Parada A.
- Menor mudança que funciona; nenhuma abstração com uma implementação só; `.ps1` só em ASCII; portões normalizam
  `\r\n`. Antes de dar pronto em qualquer tarefa: o portão dela + `node scripts/i18n-parity.js` +
  `node scripts/caca-ingles.js`.
- **Modelo por função:** Fable = telas que a cliente vê, pagamento/acesso/segurança, revisão final; Opus =
  construção bem definida com teste automático e copy; Sonnet = lote repetitivo. Cada tarefa diz o seu.

## Review Focus (as 5 quebras mais prováveis no mundo real)

1. **iPhone, tela bloqueada:** a voz não começa o item seguinte, ou a trilha é cortada, quando trilha e voz tocam
   juntas em segundo plano; e o inverso — o modo de áudio da sessão vazar e a narração comum passar a tocar em
   segundo plano. Só aparelho prova (TestFlight, lista na Tarefa 19).
2. **Toque → som:** o cartão da Home tem de destravar os DOIS tocadores dentro do toque, antes de navegar.
   Qualquer `await` antes disso e o Safari do iPhone descarta o som. O e2e roda sem a flag de autoplay por isso.
3. **App 1.0.2 recebendo o formato novo:** sem `suiteFormat` o servidor tem de devolver exatamente o formato
   antigo (moldura, ≤ 1.200, rótulo v1), senão o app antigo recusa e repete o pedido a cada abertura.
4. **Atualização única da suíte:** perder `visualBrief`/imagem/edição dela, repetir o pedido em laço (custo) ou
   cancelar/trocar o alarme agendado.
5. **Regra do dia:** contar duas vezes, liberar sessão nova sem resposta, reouvir contando de novo, virada da
   meia-noite (dia local congelado ao abrir), e quem vem da 1.0.2 com `guidedSession.lastDoneOn` já preenchido.

## Mapa de arquivos

| Arquivo | Papel | Tarefa |
|---|---|---|
| `constants/sessionLibrary.js` (novo), `scripts/verificar-biblioteca-sessao.js` (novo) | Roteiro da biblioteca e portão de copy | 1 |
| `api/_celeste-prompts.js` (novo) | Regras de copy dos prompts (sessão diária, suíte formato 2) | 2 |
| `utils/personalContentSuite.js` (v3), `utils/dailySession.js` (só `localDailyTexts`) | Modelos locais | 2 |
| `scripts/gerar-trilha-sessao.js`, `assets/audio/trilha/*`, `constants/sessionMusic.js` (novos) | Trilha | 3 |
| `scripts/gerar-audio-sessao.js`, `constants/sessionAudio.js` (gerado), `assets/audio/sessao/**`, `scripts/verificar-audio-sessao.js` | Gravação do lote 1 | 4 |
| `utils/dailySession.js`, `utils/sessionTimeline.js`, `utils/sessionEngine.js`, `scripts/verificar-sessao-diaria.js` (novos) | Regra do dia, linha do tempo, motor | 5 |
| `context/NarrationContext.js`, `app.json` (plugin e permissões) | Trilha, segundo plano, pré-carga, ritmo | 6 |
| `screens/SessionScreen.js` (novo), `screens/HomeScreen.js`, `screens/WakeSequenceScreen.js`, `App.js` (rota), `context/AppContext.js` (estado) | Tela e cartão | 7 |
| `scripts/e2e-sessao-sozinha.js` (novo), `scripts/e2e-sessao.js` | Prova do avanço sozinho | 8 |
| `components/SessionCheckin.js` (novo), `services/practiceSpeech.js`, `modules/celeste-practice-speech/**`, `app.json` (textos do microfone), `locales/pt.json` | Check-in | 9 |
| `api/gerar-cena.js` (modo `daily_session`), `services/generateDailySession.js` (novo), `context/AppContext.js` | Geração diária | 10 |
| `api/gerar-cena.js` (suíte) | Suíte formato 2 no servidor | 11 |
| `services/generatePersonalizedScene.js`, `utils/personalJourney.js`, `context/AppContext.js`, `App.js` (sincronia do alarme) | Formato 2 no app, atualização única | 12 |
| `screens/VisionsScreen.js`, `screens/VisionPlayerScreen.js`, tela de Afirmações | Telas dos textos longos | 13 |
| `supabase/migrations/016_audio_quota_103.sql` (novo), `services/narrationAudioStorage.js` | Cotas e caches | 14 |
| `services/affirmationAlarm.js`, `utils/wakeSequence.js`, `App.js` (qual sincronia monta) | Despertador: regras | 15 |
| `screens/AffirmationAlarmScreen.js` | Despertador: tela | 16 |
| `constants/legal.js`, `public/privacy`, `public/privacidade`, `store-listing/**`, `scripts/verificar-assinatura.js` | Preço, legal, ficha | 17 |
| `app.json` (versão), `package.json`, `scripts/publicar-app-store.ps1`, `scripts/deploy-celeste.js` | Versão e portões de release | 18 |

Frentes que não se pisam: **Copy** (1, 2, 3 → Parada A → 4), **Motor** (5 → 6 → 7 → 8 → 9 → 10), **Textos**
(11 → 12 → 13, 14), **Despertador** (15 → 16), **Fecho** (17, 18, 19). Arquivos com mais de um dono, na ordem:
`api/gerar-cena.js` 2 → 11 → 10; `context/AppContext.js` 7 → 10 → 12; `app.json` 6 → 9 → 18; `App.js` 7 → 12 → 15.
Quem chega depois rebaseia.

---

## Fase 0 — Copy, música e aprovação (antes de gastar um caractere)

### Tarefa 1 — Roteiro da biblioteca gravada + portão de copy · **Opus (copy, com o copy-chief)**

**Arquivos:** criar `constants/sessionLibrary.js`, `scripts/verificar-biblioteca-sessao.js`; alterar `package.json`
(`"verify:session-library"`).

**Interfaces**

```js
// constants/sessionLibrary.js   (Produz; consumido pelas Tarefas 4 e 5)
export const SESSION_LIBRARY_LIMITS = { abertura: 600, viagem: 850, encerramento: 300, respiro: 250,
                                        ponte_cena: 70, ponte_afirmacoes: 70, repita: 40 };
export const SESSION_LIBRARY_COUNTS = { abertura: 3, viagem: 3, encerramento: 3, respiro: 2,
                                        ponte_cena: 2, ponte_afirmacoes: 2, repita: 3 };
export const SESSION_LIBRARY_MAX_CHARS_PER_COMBO = 6150;      // × 12 combinações = 73.800
export const SESSION_LIBRARY = { abertura: [{ pt, en }, ...], viagem: [...], ... };
export const libraryClipId = (segment, index) => `b_${segment}_${index + 1}`;   // /^[a-z0-9_]+$/
```

Regras da copy (spec 5, 7 e 9): segunda pessoa, para ser OUVIDA; `abertura` acolhe e conduz 4 ciclos de
respiração contando em voz alta (pausas com `<break time="1.5s" />`, que contam no teto); `viagem` é uma
visualização que cabe em qualquer desejo (não cita o desejo: quem cita é a voz pessoal) e eleva a autoestima —
calor, reconhecimento, merecimento como valor próprio; `encerramento` convida a abrir os olhos e **responder**
(falar ou escrever), nunca "registrar o dia"; `respiro` é um ciclo de respiração guiado; deixas são uma frase.
Nenhuma variante repete a abertura de outra (primeiras 4 palavras diferentes).

- [ ] **Passo 1 — portão que falha.** `scripts/verificar-biblioteca-sessao.js` afirma: contagem por segmento =
  `SESSION_LIBRARY_COUNTS`; todo clipe com `pt` e `en` não vazios e ≤ teto do segmento; soma por idioma ≤ 6.150;
  ids em `/^[a-z0-9_]+$/`; primeiras 4 palavras únicas dentro do segmento e do idioma; nenhuma frase proibida
  (`/\bcur[ae]r?\b|doença|emagre|garantid|guarantee|\bheal|R\$|US\$|\$\d|universo (vai|te)|já é (seu|sua)|está a caminho|on its way|will come true|registr(e|ar) (o )?(seu )?dia|silêncio por um minuto/i`);
  `<break` só com `time` entre `0.5s` e `3.0s`.
- [ ] **Passo 2 — rodar e ver falhar:** `node scripts/verificar-biblioteca-sessao.js` → erro de módulo ausente.
- [ ] **Passo 3 — escrever** os 18 textos × 2 idiomas.
- [ ] **Passo 4 — rodar:** → `biblioteca da sessao: ok (18 clipes por idioma, pt <n> / en <n> caracteres, teto 6150)`.
- [ ] **Passo 5 — mutações:** M1 um `viagem` com 851 caracteres; M2 "está a caminho" numa `abertura`; M3 apagar
  o `en` de um `respiro`; M4 duas `abertura` começando igual; M5 `<break time="5s" />`.
- [ ] **Passo 6 — commit:** `feat(sessao): roteiro da biblioteca gravada (lote 1) e portao de copy`.

### Tarefa 2 — Regras dos prompts e modelos locais · **Opus (copy)**

**Arquivos:** criar `api/_celeste-prompts.js`; alterar `utils/personalContentSuite.js` (banco v3),
`utils/personalJourney.js` (`LOCAL_SUITE_GENERATORS[3]`, `LOCAL_SUITE_VERSION = 3`; a v2 atual vira arquivo
congelado como a v1), criar `utils/dailySession.js` só com `localDailyTexts` e limites; alterar
`scripts/verificar-conteudo-pessoal-suite.js`.

**Interfaces**

```js
// api/_celeste-prompts.js   (CommonJS; Produz; consumido pelas Tarefas 10 e 11)
exports.DAILY_SESSION_PROMPT_VERSION = 'celeste-daily-session-v1';
exports.dailySessionInstructions = (input) => string[];        // regras 1–8 da spec 7
exports.longSuiteVisionInstructions = (input) => string[];     // 250–300 palavras, sem abertura fixa
exports.longSuiteAffirmationInstructions = (input) => string[];// 25–45 palavras
exports.CARE_SIGNALS = { pt: RegExp, en: RegExp };             // sinal de risco no check-in

// utils/dailySession.js   (Produz)
export const DAILY_TEXT_LIMITS = { recognition: [180, 320], affirmation: [60, 130], closing: [90, 190], checkin: 600 };
export function validDailyTexts(texts)   // { recognition, affirmations: [3], closing } dentro dos limites
export function localDailyTexts({ desire, lang, checkinText, journeyAction, usedAffirmations, number })
// -> { recognition, affirmations: [3], closing, lang, source: 'local' }; determinístico por `number`
```

- [ ] **Passo 1 — portão que falha** (em `verificar-conteudo-pessoal-suite.js`, bloco novo):
  `dailySessionInstructions` contém as 8 regras (afirmar por trecho-chave de cada uma, sem depender da ordem);
  `longSuiteVisionInstructions` diz 250–300 palavras e NÃO contém "Imagine uma possibilidade" nem "Imagine one
  possibility"; `localDailyTexts` devolve textos válidos (`validDailyTexts`) para 20 `number` seguidos em pt e
  en, nunca repete uma afirmação de `usedAffirmations`, e cita uma palavra do `checkinText` quando ele tem ≥ 3
  palavras; suíte local v3: nenhuma visão começa com a moldura, as 6 visões têm primeiras 3 palavras diferentes,
  110–160 palavras cada, no máximo 3 afirmações começando por "Eu"/"I"; `CARE_SIGNALS.pt.test('quero sumir')`.
- [ ] **Passo 2 — rodar e ver falhar:** `node scripts/verificar-conteudo-pessoal-suite.js` → falha no bloco novo.
- [ ] **Passo 3 — escrever** as regras e os bancos v3 (pt e en nativos).
- [ ] **Passo 4 — rodar:** → termina com `suite pessoal: ok` (a linha final de hoje) e a linha nova
  `prompts 1.0.3: ok (sessao diaria, suite longa, modelos v3)`.
- [ ] **Passo 5 — mutações:** M6 tirar a regra de merecimento; M7 recolocar a moldura na regra das visões; M8
  banco v3 com duas visões de mesma abertura; M9 `localDailyTexts` devolvendo uma afirmação de 131 caracteres.
- [ ] **Passo 6 — commit:** `feat(textos): regras de copy dos prompts 1.0.3 e modelos locais v3`.

### Tarefa 3 — Trilha da sessão · **Sonnet**

**Arquivos:** criar `scripts/gerar-trilha-sessao.js`, `assets/audio/trilha/aurora.mp3`, `assets/audio/trilha/mare.mp3`,
`assets/audio/trilha/ORIGEM.md`, `constants/sessionMusic.js`.

**Interfaces:** `export const SESSION_TRACKS = { aurora: require('../assets/audio/trilha/aurora.mp3'), mare: ... };`
`export const SESSION_TRACK_SECONDS = 540;` `export const sessionTrackFor = (number) => (number % 2 ? 'aurora' : 'mare');`

- Síntese só com o `ffmpeg` local (`lavfi`): camadas de senoides afinadas (aurora em lá, maré em ré), vibrato
  lento, ruído rosa filtrado baixo, eco longo, entrada de 3 s gravada no arquivo. MP3 estéreo 64 kbps, 540 s
  exatos, pico ≤ −3 dBFS. `ORIGEM.md`: comando completo, versão do ffmpeg, data, "obra gerada por este script".
- [ ] **Passo 1 — gerar** e conferir com `ffprobe`: duração entre 539,5 e 540,5 s; tamanho ≤ 4,6 MB cada.
- [ ] **Passo 2 — ouvir** 30 s do começo, do meio e do fim de cada uma (sem clique na emenda, sem chiado).
- [ ] **Passo 3 — commit:** `feat(sessao): duas trilhas sintetizadas e a origem delas`.

> ### PARADA A — aprovação do dono (nada de ElevenLabs antes disto)
> O coordenador leva ao Lenda, num só lugar: (1) o roteiro inteiro da Tarefa 1 em pt e en; (2) as regras da
> Tarefa 2 **com 3 sessões diárias e 1 suíte longa de exemplo** geradas em ambiente local com a chave de texto
> que já está no plano (centavos; dizer quanto gastou); (3) as duas trilhas; (4) as 4 perguntas da spec 18.
> Texto mudado depois da gravação = áudio pago de novo. **Sem o "aprovado" dele, a Tarefa 4 não começa.**

### Tarefa 4 — Gravar o lote 1 · **Sonnet** (só depois da Parada A)

**Arquivos:** alterar `scripts/gerar-audio-sessao.js`, `scripts/verificar-audio-sessao.js`; gerados:
`assets/audio/sessao/<voz>/<idioma>/b_*.mp3`, manifesto, `constants/sessionAudio.js`.

**Consome:** `SESSION_LIBRARY`, `libraryClipId`. **Produz:** `SESSION_AUDIO[voz][idioma][clipId]` (mapa `require`),
e no manifesto `seconds` de cada clipe (lido com `ffprobe`) — a Tarefa 5 usa para a mola.

- [ ] **Passo 1 — portão:** `verificar-audio-sessao.js` passa a exigir 672 `j_*` + 216 `b_*` = **888**, hash do
  texto = manifesto, `seconds > 0` em todo `b_*`, total ≤ **70 MB**, as duas trilhas presentes. Aceita
  `--sem-biblioteca` (só para o desenvolvimento antes desta tarefa; a release roda sem a opção).
- [ ] **Passo 2 — conta antes de gastar:** `node scripts/gerar-audio-sessao.js --lote biblioteca --dry-run` →
  imprime caracteres por combinação e o total. Esperado: **≤ 73.800**. Maior: parar e avisar.
- [ ] **Passo 3 — saldo:** coordenador confere `GET /v1/user/subscription`; saldo < total → parar e perguntar.
- [ ] **Passo 4 — gerar:** `node scripts/gerar-audio-sessao.js --lote biblioteca --confirm-chars <total>` (retoma
  sem pagar de novo o que já existe, como hoje).
- [ ] **Passo 5 — ouvir** uma `abertura`, uma `viagem` e um `encerramento` de cada voz em pt e en; regravar só o
  clipe ruim (a sobra é de ~8.200 caracteres; passou disso, parar e perguntar).
- [ ] **Passo 6 — rodar:** `node scripts/verificar-audio-sessao.js` → `audio da sessao: ok (888 clipes, <n> MB)`.
- [ ] **Passo 7 — mutações:** M10 apagar um `b_*`; M11 trocar uma vírgula num texto; M12 zerar um `seconds`.
- [ ] **Passo 8 — commit** (caminhos explícitos por pasta de voz): `feat(sessao): 216 clipes da biblioteca gravada (lote 1, <total> caracteres)`.

---

## Fase 1 — Motor da sessão

### Tarefa 5 — Regra do dia, linha do tempo e motor (funções puras) · **Opus**

**Arquivos:** completar `utils/dailySession.js`; criar `utils/sessionTimeline.js`, `utils/sessionEngine.js`,
`scripts/verificar-sessao-diaria.js`; `package.json` (`"verify:daily-session"`).

**Consome:** `SESSION_LIBRARY`, `libraryClipId`, `journeyForDay`, `anchorManifestationForState`,
`wakeSequenceOptionsForState`, `CHARS_PER_SECOND`, `applyGuidedSessionDone`.

**Produz**

```js
// utils/dailySession.js
export function nextDayISO(dayISO)
export function normalizeDailySession(value)             // forma válida ou null
export function createDailySession(texts)                // { number: 1, texts, heardOn: null, answeredOn: null, next: null, checkins: [] }
export function markHeard(ds, dayISO)                    // grava só a 1ª vez
export function answerCheckin(ds, { day, text, via })    // -> { ds, countedDay }; countedDay = ds.heardOn; null sem heardOn, já respondida ou texto < 2 letras
export function attachNext(ds, texts)                    // só com answeredOn; next = { number + 1, texts, availableOn: nextDayISO(heardOn) }
export function rollover(ds, todayISO)                   // next vira a atual quando todayISO >= availableOn
export function sessionCardState(ds, todayISO)           // 'listen' | 'answer' | 'tomorrow'
export const DAILY_CHECKINS_KEPT = 30;

// utils/sessionTimeline.js
export const SESSION_TARGET_SECONDS = 420;
export const SESSION_RANGE_SECONDS = [405, 435];
export const GAP_RANGE_MS = [3000, 8000];
export const MAX_FILLERS = 3;
export const FILLER_THRESHOLD_SECONDS = 21;
export const REPEAT_RATE = 0.85;
export const BED_VOLUME = 0.28;
export function libraryPick(number)   // { abertura: n%3, viagem: (n+⌊n/3⌋)%3, encerramento: (n+⌊n/9⌋)%3, respiro, ponte_cena, ponte_afirmacoes, repita }
export function buildSessionTimeline({ state, lang, dailyTexts, number, dayISO, clipSeconds })
// -> [{ id, kind, source: 'library'|'personal'|'cached'|'journey', clipId?, text, lang, rate, gapMs, seconds }]
// kind: abertura | reconhecimento | ponte_cena | anchor | viagem | ponte_afirmacoes | affirmation | repita |
//       affirmation_repeat | journey | fechamento | encerramento | respiro
export function timelineSeconds(items)

// utils/sessionEngine.js   (puro; nenhum timer, nenhum Date.now)
export function createEngine(items)
export function sessionEngineStep(engine, event)   // -> { engine, commands }
// eventos:  start | voice_ended | voice_failed | bed_time { seconds } | bed_paused | bed_resumed | stop
// comandos: play { index } | show_text { index, seconds } | pause_voice | resume_voice | fade_out | done
```

- [ ] **Passo 1 — portão que falha** (`verificar-sessao-diaria.js`), três blocos:
  - **Regra do dia:** `answerCheckin` sem `heardOn` → `countedDay === null`; ouvir 30/11 e responder 30/11 →
    `countedDay '2026-11-30'`, `attachNext` dá `availableOn '2026-12-01'`, `sessionCardState(…, '2026-11-30')` =
    `'tomorrow'`, `rollover(…, '2026-11-30')` não troca, `rollover(…, '2026-12-01')` troca e zera
    `heardOn`/`answeredOn`; ouvir 30/11 e responder 02/12 → `countedDay '2026-11-30'` e a próxima já disponível
    em 02/12; ouvir sem responder → `'answer'` e `next === null` em qualquer dia; responder duas vezes → a
    segunda devolve `countedDay null`; `markHeard` duas vezes mantém a primeira data; `checkins` nunca passa de 30.
  - **Linha do tempo:** para histórias de 700, 1.100 e 1.500 caracteres, `timelineSeconds` fica em 405–435;
    nenhum `gapMs` fora de 3.000–8.000; no máximo 3 `respiro`; ordem dos `kind` da spec 5; cada afirmação gera
    `affirmation` → `repita` → `affirmation_repeat` com `rate === 0.85` e o mesmo `text`; `libraryPick` de 0 a 26
    dá 27 trios diferentes e o de 27 repete o de 0; sem Cena-Âncora → `[]`.
  - **Motor (a prova de que anda sozinho, sem navegador):** alimentar só `start`, e depois, para cada `play`
    recebido, um `voice_ended` e eventos `bed_time` de 0,25 em 0,25 s: chega a `done` com exatamente
    `items.length` comandos `play`, em ordem, e nenhum evento além desses três tipos é usado; um `voice_failed`
    em qualquer item vira `show_text` e a sessão ainda chega a `done`; `bed_paused` congela (nenhum `play` com
    `bed_time` parado) e `bed_resumed` segue; um salto de `bed_time` de 30 s (JS parado) avança um item por vez,
    sem pular nenhum.
- [ ] **Passo 2 — rodar e ver falhar:** `node scripts/verificar-sessao-diaria.js` → erro de módulo ausente.
- [ ] **Passo 3 — implementar.**
- [ ] **Passo 4 — rodar:** → `sessao diaria: ok (regra do dia, linha do tempo, motor)`.
- [ ] **Passo 5 — mutações:** M13 `answerCheckin` aceitando sem `heardOn`; M14 `availableOn` = o próprio
  `heardOn`; M15 teto do respiro de 8.000 para 20.000; M16 **tirar do motor o `play` do item seguinte quando o
  respiro termina** (tem de travar no item 1 e derrubar o bloco do motor); M17 `voice_failed` devolvendo `stop`
  em vez de `show_text`; M18 `libraryPick` usando só `n % 3` nos três.
- [ ] **Passo 6 — commit:** `feat(sessao): regra do dia, linha do tempo e motor da sessao diaria`.

### Tarefa 6 — Áudio: trilha, segundo plano, pré-carga e ritmo · **Opus**

**Arquivos:** alterar `context/NarrationContext.js`, `app.json`, `scripts/verificar-controles-reproducao-audio.js`,
`scripts/verificar-fronteira-release-android.js`, `scripts/verify-store-listing.js`,
`scripts/verificar-alarme-afirmacao.js` (os três últimos afirmam hoje que as duas permissões estão bloqueadas).

**Consome:** `SESSION_TRACKS`, `BED_VOLUME`. **Produz** (em `useNarration()`):

```js
startSessionBed({ trackId, title, artworkUri })   // SÍNCRONO, dentro do toque; devolve boolean
pauseSessionBed(); resumeSessionBed();
stopSessionBed({ fadeMs = 6000 })                 // saída suave contada no relógio da trilha; volta o modo de áudio
sessionBed                                        // { active, playing, seconds }  (status a cada 250 ms)
ensurePersonalCached(items /* [{ text, lang }] */)// Promise<boolean[]>; baixa para o cache, nunca toca
playPersonal({ ..., rate })  /  playBundled({ ..., rate })   // rate opcional; 0.85 na repetição
```

- `app.json`: plugin `expo-audio` com `enableBackgroundPlayback: true`; tirar `FOREGROUND_SERVICE` e
  `FOREGROUND_SERVICE_MEDIA_PLAYBACK` de `blockedPermissions` (as outras cinco ficam).
- Nativo: a trilha é `createAudioPlayer(SESSION_TRACKS[trackId], { keepAudioSessionActive: true, updateInterval: 250 })`;
  ao iniciar, `setAudioModeAsync({ ...NARRATION_AUDIO_MODE, shouldPlayInBackground: true })` e
  `setActiveForLockScreen(true, { title, artist: 'Celeste', artworkUrl })`; ao parar,
  `clearLockScreenControls()`, `remove()` e o modo volta a `NARRATION_AUDIO_MODE` (`shouldPlayInBackground: false`).
- Site: um segundo `Audio()` para a trilha, criado e tocado no mesmo toque; `navigator.mediaSession.metadata` se existir.
- A trilha é a mestra: `sessionBed.playing === false` (tela bloqueada, ligação) é o que a tela usa para pausar a voz.

- [ ] **Passo 1 — portão que falha:** `verificar-controles-reproducao-audio.js` ganha: cada nome usado
  (`createAudioPlayer`, `keepAudioSessionActive`, `setActiveForLockScreen`, `clearLockScreenControls`,
  `shouldPlayInBackground`, `setPlaybackRate`) existe nos `.d.ts` de `node_modules/expo-audio/build`;
  `NARRATION_AUDIO_MODE.shouldPlayInBackground` continua `false`; o fonte de `stopSessionBed` restaura esse modo;
  `startSessionBed` não tem `await` nem `.then` antes do `play()` da trilha; `app.json` com
  `enableBackgroundPlayback === true` e sem as duas permissões em `blockedPermissions`; com o tocador de teste
  injetado (como o portão já faz), `ensurePersonalCached` não chama `play`.
- [ ] **Passo 2 — rodar e ver falhar:** `node scripts/verificar-controles-reproducao-audio.js`.
- [ ] **Passo 3 — implementar** e alinhar os três portões que travavam as permissões (trocar a afirmação, não
  apagar: passam a exigir que `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `SYSTEM_ALERT_WINDOW` e as de
  armazenamento sigam bloqueadas).
- [ ] **Passo 4 — rodar:** `node scripts/verificar-controles-reproducao-audio.js && node scripts/verificar-fronteira-release-android.js && node scripts/verify-store-listing.js && node scripts/verificar-alarme-afirmacao.js`
  → as quatro linhas finais de `ok` de cada portão.
- [ ] **Passo 5 — mutações:** M19 `shouldPlayInBackground: true` no modo padrão; M20 `stopSessionBed` sem
  restaurar o modo; M21 um `await` antes do `play()` da trilha; M22 `enableBackgroundPlayback: false`.
- [ ] **Passo 6 — commit:** `feat(audio): trilha continua, audio em segundo plano so na sessao e pre-carga da voz`.

### Tarefa 7 — Tela da sessão e cartão da Home · **Fable**

**Arquivos:** criar `screens/SessionScreen.js`; alterar `screens/HomeScreen.js`, `App.js` (rota: o endereço
`/despertar/ouvir/session` passa a abrir `SessionScreen`), `context/AppContext.js` (estado `dailySession`:
normalizar ao hidratar, `rollover` na abertura e ao voltar ao primeiro plano, ações abaixo),
`screens/WakeSequenceScreen.js` (sai o modo sessão; `wake-open-session` navega para a tela nova); apagar
`constants/sessionGuide.js`, `scripts/verificar-sessao-7min.js` e as 72 falas antigas do guia (o mapa é refeito pelo próprio
`node scripts/gerar-audio-sessao.js` sem nada a gerar: ele só reescreve o mapa e não chama a API — conferir com
`--dry-run` antes); ajustar `scripts/verificar-jornada-semanal.js` (sai o
orçamento do guia) e `utils/guidedSession.js` (fica `applyGuidedSessionDone`; sai o roteiro antigo).

**Consome:** tudo das Tarefas 5 e 6. **Produz** (em `useApp()`):
`markSessionHeard(day)`, `answerSessionCheckin({ day, text, via })` (aplica `answerCheckin` + `applyGuidedSessionDone`
com `countedDay` numa gravação só), `setNextSessionTexts(texts)`.

Comportamento:
- Cartão da Home (`open-session`): foto da cena, fone, "7 min", número da sessão e a sequência; três estados por
  `sessionCardState`: ouvir / responder / "Feita hoje · volta amanhã". O `onPress` chama `narration.prime()` e
  `narration.startSessionBed(...)` **antes** de navegar.
- A tela monta já tocando (`start` no motor). Aberta sem trilha ativa (link, lembrete, recarga): um único botão
  ▶ (`session-start`). Sem as 3 estrelas.
- Liga motor e áudio: `play` → clipe embutido (`playBundled`) ou voz pessoal (`playPersonal`, com `rate`);
  fim do áudio → `voice_ended`; qualquer falha ou áudio pessoal ainda não pronto → `voice_failed`;
  `sessionBed.seconds` → `bed_time`; `sessionBed.playing` → `bed_paused`/`bed_resumed`; `done` →
  `stopSessionBed`, `markSessionHeard(day)` e o cartão de check-in.
- Durante a `abertura`: `ensurePersonalCached` dos trechos pessoais do dia e da Cena-Âncora.
- Na tela, com os olhos dela fechados: foto da cena, anel de progresso, rótulo curto do segmento, pausa e parar.
  Nada de "Próximo", "Tocar de novo" ou "Continuar". Um aviso de uma linha só quando a voz do aparelho assume.
- A tela não pausa por `AppState` nem por foco; `data-item-index` (web) / `testID="session-item-<index>"` expõe o
  item atual para o e2e.
- Dia congelado ao abrir (`useState(todayISO)`), como hoje.

- [ ] **Passo 1 — portão que falha:** em `verificar-sessao-diaria.js`, bloco "tela": o fonte de `SessionScreen.js`
  não tem `setTimeout(`, `wake-next`, `wake-resume`, `wake-retry-voice`, `AppState.addEventListener`;
  `HomeScreen.js` chama `startSessionBed(` antes de `navigate(` dentro do `onPress` do cartão;
  `WakeSequenceScreen.js` não contém mais `mode === 'session'`; a rota `despertar/ouvir/session` aponta para a
  tela nova; `answerSessionCheckin` no estado de referência grava o dia em `sessions` uma vez e não duas.
- [ ] **Passo 2 — rodar e ver falhar.**
- [ ] **Passo 3 — implementar.**
- [ ] **Passo 4 — rodar:** `node scripts/verificar-sessao-diaria.js && node scripts/verificar-despertar-sequencia.js && node scripts/verificar-jornada-semanal.js && node scripts/verificar-audio-sessao.js --sem-biblioteca`.
- [ ] **Passo 5 — olhos:** export local, usuária nova, 390×844: cartão nos três estados e a tela tocando (prints).
- [ ] **Passo 6 — mutações:** M23 um `setTimeout` de avanço na tela; M24 `navigate` antes de `startSessionBed`;
  M25 `answerSessionCheckin` chamando `applyGuidedSessionDone` com o dia de hoje em vez de `countedDay`.
- [ ] **Passo 7 — commit:** `feat(sessao): tela propria da sessao diaria, um toque e nenhum no meio`.

### Tarefa 8 — Prova: a sessão anda sozinha do começo ao fim · **Opus**

**Arquivos:** criar `scripts/e2e-sessao-sozinha.js`; `package.json` (`"verify:session-autoplay"`); alterar
`scripts/e2e-sessao.js` (fluxo novo: cartão → sessão → check-in por texto → "volta amanhã"; sai o laço de
`wake-next`).

Como o teste é montado (nada disto entra no app):
- Chrome **sem** `--autoplay-policy=no-user-gesture-required`. Um único `page.click` no cartão `open-session`
  (clique real pelo protocolo do navegador). Depois disso o script **não envia nenhum evento de entrada**.
- Para caber em ~1 min: `evaluateOnNewDocument` embrulha `HTMLMediaElement.prototype.play` e põe
  `playbackRate = 8` em todo elemento. Como o relógio da sessão é a trilha, voz e respiros encolhem juntos.
- `/api/gerar-audio` é interceptado: cenário A responde um WAV válido curto; cenário B responde 500.
- Estado semeado de usuária nova com Cena-Âncora e `dailySession` na sessão 1.

Afirmações:
1. Sem o clique, nenhum `<audio>` toca (prova de que o teste não está com autoplay liberado).
2. Cenário A: `data-item-index` passa por todos os índices em ordem crescente, sem repetir nem pular, e o cartão
   `session-checkin` aparece em até 120 s; a trilha esteve com `paused === false` e `currentTime` crescente em
   toda amostra; nunca existiu na página `wake-next`, `wake-resume` nem `wake-retry-voice`.
3. Cenário B (voz pessoal falhando): chega ao `session-checkin` do mesmo jeito.
4. Cenário C (aba em segundo plano: abrir outra aba e trazê-la para a frente no meio): chega ao fim.
5. O contador de eventos de entrada enviados pelo script depois do primeiro clique é 0 (o script conta os
   próprios `click`/`type`/`keyboard` e afirma o número).

- [ ] **Passo 1 — escrever o teste e ver falhar** contra um export sem a Tarefa 7 (ou com a M16 aplicada).
- [ ] **Passo 2 — rodar:** `npx expo export -p web --clear` e `node scripts/e2e-sessao-sozinha.js` →
  `sessao sozinha: ok (A <n> itens em <s> s, B falha de voz, C aba oculta, 0 toques depois do primeiro)`.
- [ ] **Passo 3 — mutações (cada uma exige novo export e tem de derrubar):** M16 de novo, no pacote real (trava
  no item 1 → estoura o prazo do cenário A); M26 a tela ignorando `voice_ended`; M27 `voice_failed` parando a
  sessão (derruba só o B); M28 a tela sem ligar `sessionBed.seconds` ao motor (trava no primeiro respiro);
  M29 rodar o próprio teste COM a flag de autoplay → a afirmação 1 cai (prova que ela mede alguma coisa).
- [ ] **Passo 4 — rodar o fluxo:** `node scripts/e2e-sessao.js` → a linha final de `ok` com o cartão em
  "Feita hoje".
- [ ] **Passo 5 — commit:** `test(sessao): e2e prova o avanco sozinho sem flag de autoplay e sem toque`.

### Tarefa 9 — Check-in por voz ou texto · **Fable**

**Arquivos:** criar `components/SessionCheckin.js`; alterar `screens/SessionScreen.js`, `services/practiceSpeech.js`,
`modules/celeste-practice-speech/ios/CelestePracticeSpeechModule.swift` e o equivalente Android (opção
`maxSeconds`, padrão o de hoje: 20), `app.json` (`NSMicrophoneUsageDescription`,
`NSSpeechRecognitionUsageDescription`, `microphonePermission` do plugin), `locales/pt.json`,
`scripts/verificar-plano-celeste-voz.js`, `scripts/verificar-privacidade-voz.js`.

**Consome:** `practiceSpeech.recognize({ locale, maxSeconds })`, `answerSessionCheckin`, `DAILY_TEXT_LIMITS.checkin`.
**Produz:** `<SessionCheckin onSubmit({ text, via }) />` com `session-checkin`, `checkin-mic`, `checkin-text`,
`checkin-send`.

- Tela: uma pergunta curta ("Como foi? Como está o seu dia?"), microfone grande, campo de texto, enviar. O ditado
  cai no campo e ela pode corrigir. Enviar desliga com menos de 2 letras. Depois de enviar: número da sequência e
  "Volta amanhã". ⓘ explica o que acontece com a resposta (spec 14).
- Microfone negado ou reconhecimento indisponível: o campo de texto continua; uma linha diz por quê.
- Textos de permissão: passam a citar o check-in ("…e para ditar a sua resposta depois da sessão. O áudio não é
  guardado."), em en no `app.json` e em pt no `locales/pt.json`.

- [ ] **Passo 1 — portão que falha:** `verificar-plano-celeste-voz.js`: `recognize` repassa `maxSeconds` limitado a
  5–60; o Swift usa a opção e mantém `requiresOnDeviceRecognition = true`; `verificar-privacidade-voz.js`: os três
  textos de permissão citam a resposta da sessão e "not stored"/"não é guardado"; o componente não grava áudio
  (nenhum `useAudioRecorder`, nenhum `fetch` com corpo de áudio) e corta o texto em 600.
- [ ] **Passo 2 — rodar e ver falhar.** **Passo 3 — implementar.**
- [ ] **Passo 4 — rodar:** `node scripts/verificar-plano-celeste-voz.js && node scripts/verificar-privacidade-voz.js && node scripts/e2e-sessao.js`.
- [ ] **Passo 5 — olhos:** 390×844, usuária nova, com e sem microfone.
- [ ] **Passo 6 — mutações:** M30 `requiresOnDeviceRecognition = false`; M31 `maxSeconds` sem teto; M32 texto de
  permissão sem a resposta da sessão; M33 enviar aceitando texto vazio.
- [ ] **Passo 7 — commit:** `feat(sessao): check-in por voz no aparelho ou por texto`.

### Tarefa 10 — Geração diária: servidor e app · **Opus** (revisão do Fable na 19: é rota paga)

**Arquivos:** alterar `api/gerar-cena.js`, `context/AppContext.js`; criar `services/generateDailySession.js`;
alterar `scripts/verificar-provedores-texto.js`, `scripts/verificar-esteira-deploy.js`,
`scripts/deploy-celeste-guards.js`, `scripts/verificar-sessao-diaria.js`.

**Consome:** `dailySessionInstructions`, `CARE_SIGNALS`, `DAILY_TEXT_LIMITS`, `validDailyTexts`, `localDailyTexts`,
`attachNext`, `ensurePersonalCached`. **Produz**

```js
// pedido: POST /api/gerar-cena  { task: 'daily_session', lang, profile, desire, sceneTitle,
//          journey: { theme, action }, checkin: { text } | null, usedAffirmations: string[<=6], number }
// resposta 200: { dailySession: { version: 'celeste-daily-session-v1', recognition, affirmations: [3], closing, care } }
// services/generateDailySession.js
export async function requestDailySession(input, { signal })   // -> { ok, texts } | { ok: false, error }
```

- Servidor: mesma entrada de `authorizePaidRequest` da cena (nenhuma linha dela muda), operação `scene`, 4
  unidades; resposta pedida ≤ 2.048 tokens; valida limites, 1ª pessoa/presente nas afirmações, `UNSAFE_OUTPUT`,
  nenhuma afirmação igual a `usedAffirmations`; `CARE_SIGNALS` no check-in → `care: true` com o texto fixo de
  acolhimento (sem chamada ao provedor). O conteúdo do check-in nunca vai para `console`/recibos.
- App: ao responder, `requestDailySession` (com consentimento de texto por IA) → `setNextSessionTexts`; falhou ou
  sem consentimento → `localDailyTexts` na hora e nova tentativa na abertura seguinte enquanto a próxima não foi
  ouvida (no máximo 3 tentativas por sessão). Em seguida, `ensurePersonalCached` dos trechos novos. Sessão 1: no
  fim do onboarding e, para quem vem da 1.0.2, na primeira abertura.

- [ ] **Passo 1 — portão que falha** (provedor falso, sem rede): resposta dentro do contrato passa; afirmação com
  "eu vou"/"I will" é recusada; `recognition` de 321 caracteres é recusado; afirmação repetida de
  `usedAffirmations` é recusada; check-in com sinal de risco → `care: true` e **zero** chamadas ao provedor;
  pedido sem prova do app/BotID → a mesma recusa da cena; o corpo do check-in não aparece em nenhuma saída de
  log capturada; no app: provedor falhando → `next.texts.source === 'local'` e uma nova tentativa agendada;
  4ª tentativa não acontece.
- [ ] **Passo 2 — rodar e ver falhar.** **Passo 3 — implementar.**
- [ ] **Passo 4 — rodar:** `node scripts/verificar-provedores-texto.js && node scripts/verificar-esteira-deploy.js && node scripts/verificar-sessao-diaria.js` → três linhas de `ok`.
- [ ] **Passo 5 — mutações:** M34 tirar `UNSAFE_OUTPUT` do modo novo; M35 `care` chamando o provedor; M36 logar o
  check-in; M37 teto de tentativas removido; M38 o modo novo fora de `authorizePaidRequest`.
- [ ] **Passo 6 — medir:** o coordenador roda UMA geração real em ambiente local e anota aqui tokens de entrada,
  de saída e o custo cobrado (spec 7).
- [ ] **Passo 7 — commit:** `feat(sessao): texto pessoal do dia pela IA, com queda para o aparelho`.

---

## Fase 2 — Visões e afirmações longas

### Tarefa 11 — Servidor: suíte no formato 2 · **Opus**

**Arquivos:** alterar `api/gerar-cena.js`, `scripts/verificar-conteudo-pessoal-suite.js`,
`scripts/verificar-provedores-texto.js`, `scripts/verificar-esteira-deploy.js`, `scripts/deploy-celeste-guards.js`.

**Produz**

```js
// pedido: { ..., suiteFormat: 2, preserveVisualBriefs?: [{ category, kind: 'vision'|'affirmation', visualBrief }] }
// resposta: journeySuite.version === 'celeste-journey-suite-v2'
const JOURNEY_OUTPUT_LIMITS_V2 = { title: [5, 120], story: [1300, 2400], text: [120, 300], visualBrief: [24, 420] };
const JOURNEY_SUITE_PROMPT_VERSION_V2 = 'celeste-journey-suite-v6';
```

- Sem `suiteFormat` (ou ≠ 2): **nenhuma** mudança — mesmas instruções, limites, moldura obrigatória, rótulo v1.
- Formato 2: duas chamadas em paralelo (visões com `max_tokens` 12.288 e repetição 16.384; afirmações com 6.036),
  tudo ou nada, mesmas 12 unidades; visões de 250–300 palavras contadas no servidor (aceito 230–330);
  primeiras 3 palavras diferentes entre visões; **proibida** a moldura; honestidade por regra + `UNSAFE_OUTPUT`;
  com `preserveVisualBriefs`, o `visualBrief` devolvido é o recebido (o servidor sobrescreve) e a instrução manda
  escrever a visão para caber nele.

- [ ] **Passo 1 — portão que falha** (provedor falso): pedido sem `suiteFormat` → resposta idêntica byte a byte
  à do portão de hoje para a mesma semente (rótulo v1, moldura, ≤ 1.200); com `suiteFormat: 2` → rótulo v2, uma
  visão de 229 palavras é recusada, uma que começa com a moldura é recusada, duas com as mesmas 3 primeiras
  palavras são recusadas, afirmação de 301 caracteres é recusada; `preserveVisualBriefs` volta intacto mesmo se
  o provedor devolver outro; exatamente 2 chamadas ao provedor no caminho feliz.
- [ ] **Passo 2 — rodar e ver falhar.** **Passo 3 — implementar.**
- [ ] **Passo 4 — rodar:** `node scripts/verificar-conteudo-pessoal-suite.js && node scripts/verificar-provedores-texto.js && node scripts/verificar-esteira-deploy.js` → três `ok`.
- [ ] **Passo 5 — mutações:** M39 formato 2 como padrão quando o campo falta; M40 aceitar a moldura no formato 2;
  M41 devolver o `visualBrief` do provedor; M42 teto da visão de volta a 1.200 no formato 2.
- [ ] **Passo 6 — commit:** `feat(textos): suite longa e variada so para quem pede suiteFormat 2`.

### Tarefa 12 — App: formato 2, atualização única e alarme seguro · **Opus**

**Arquivos:** alterar `services/generatePersonalizedScene.js`, `utils/personalJourney.js`, `context/AppContext.js`,
`utils/personalAffirmations.js` (nada no corte de 280), `App.js` (sincronia do alarme),
`scripts/verificar-conteudo-pessoal-suite.js`, `scripts/verificar-alarme-afirmacao.js`.

**Produz**

```js
export const SUITE_FORMAT = 2;                                   // enviado em todo pedido de suíte
export function validatePersonalContentSuitePayload(value, lang) // aceita v1 (regras de hoje) e v2 (limites novos, sem moldura)
export function mergeUpgradedSuite(current, upgraded)            // textos novos; visualBrief, key e category de `current`
export function stripFutureFrame(story, lang)                    // só para exibição de texto antigo
// suíte guardada ganha: contentFormat: 1 | 2
```

- Cortes de 1.200 passam a 2.400 em `personalJourney.js` (:49, :148, :152), `AppContext.js` (:351, :2630) e na
  edição (`VisionPlayerScreen.js:726`). O corte da Cena-Âncora (`personalJourney.js:182`) **não muda**.
- Atualização única: suíte `source === 'remote'` com `contentFormat !== 2` e consentimento de IA → um pedido com
  `suiteFormat: 2` e `preserveVisualBriefs`; sucesso → `mergeUpgradedSuite`; falha → fica como está, nova
  tentativa só em outro dia (`suiteUpgradeTriedOn`). `journeyVisuals` e `journeyStoryEditsByLang` não são tocados.
- Alarme: se a frase do alarme mudou com a atualização, a sincronia prepara o som novo e só então substitui;
  falhou → continua o som antigo, `reminderEnabled` segue `true`, **nenhum** `cancelAffirmationAlarm`.

- [ ] **Passo 1 — portão que falha:** payload v2 válido passa e v1 válido continua passando; v2 com moldura ou
  visão de 2.401 é recusado; `mergeUpgradedSuite` mantém os 12 `visualBrief` e ids e troca os 12 textos;
  estado com edição dela continua mostrando a edição; estado atualizado ontem com falha não pede de novo hoje
  mais de uma vez (contar chamadas do serviço falso em 5 aberturas no mesmo dia = 1); com alarme ativo numa
  afirmação que muda: 0 chamadas a `cancelAffirmationAlarm`, e com a voz falhando o alarme guardado é o antigo.
- [ ] **Passo 2 — rodar e ver falhar.** **Passo 3 — implementar.**
- [ ] **Passo 4 — rodar:** `node scripts/verificar-conteudo-pessoal-suite.js && node scripts/verificar-alarme-afirmacao.js && node scripts/verificar-despertar-sequencia.js` → três `ok`.
- [ ] **Passo 5 — mutações:** M43 `mergeUpgradedSuite` levando o `visualBrief` novo; M44 sem `suiteUpgradeTriedOn`
  (laço de pedidos); M45 a atualização apagando `journeyStoryEditsByLang`; M46 a sincronia cancelando o alarme
  antes de o som novo existir; M47 pedido de suíte sem `suiteFormat`.
- [ ] **Passo 6 — commit:** `feat(textos): app pede o formato 2 e atualiza uma vez sem perder imagem, edicao nem alarme`.

### Tarefa 13 — Telas dos textos longos · **Fable**

**Arquivos:** alterar `screens/VisionsScreen.js`, `screens/VisionPlayerScreen.js`, a tela de Afirmações,
`scripts/verificar-melhorias-visoes-compartilhamento.js`.

- Visões: uma linha única sob o título — "Visões são possibilidades, não previsões." / "Visions are
  possibilities, not predictions." (`visions-honesty`). Cartão com a primeira frase sem moldura
  (`stripFutureFrame`), 2 linhas no máximo.
- Tocador da visão: texto longo rolável com a legenda acompanhando; botão ⏰ (`vision-add-to-wake`) que põe a
  visão no topo da sequência do despertar (`addToWakeSequence`), com confirmação de uma linha.
- Afirmações: cartão que comporta 300 caracteres a 390 de largura sem cortar; o mesmo ⏰
  (`affirmation-add-to-wake`).
- Suíte local: um toque "Deixar a Celeste escrever" que leva ao consentimento que já existe.

- [ ] **Passo 1 — portão que falha:** a linha de honestidade existe uma vez na tela e em nenhum cartão; nenhum
  cartão renderiza "Imagine uma possibilidade"/"Imagine one possibility" com o estado antigo de referência; os
  dois botões ⏰ chamam `addToWakeSequence` com o id do item.
- [ ] **Passo 2 — rodar e ver falhar.** **Passo 3 — implementar.**
- [ ] **Passo 4 — rodar:** `node scripts/verificar-melhorias-visoes-compartilhamento.js && node scripts/qa-novos-recursos.js`.
- [ ] **Passo 5 — olhos:** 390×844, usuária nova, com suíte longa de exemplo e com suíte antiga (prints, largura medida).
- [ ] **Passo 6 — mutações:** M48 tirar a linha de honestidade; M49 cartão mostrando a moldura; M50 ⏰ sem id.
- [ ] **Passo 7 — commit:** `feat(visoes): textos longos, uma linha de honestidade e despertador a um toque`.

### Tarefa 14 — Cotas e caches · **Opus**

**Arquivos:** criar `supabase/migrations/016_audio_quota_103.sql`; alterar `services/narrationAudioStorage.js`
(`MAX_CACHE_BYTES = 192 * 1024 * 1024`, `MAX_CACHE_ENTRIES = 120`), `scripts/verificar-audio-gemini.js` e
`scripts/verificar-acesso-pago.js` (conferir com `grep` quais afirmam hoje 320, 40 e 64 e alinhar os dois).

- Migração: `update celeste_generation_operation_policy set user_daily_units = 480, actor_daily_units = 960 where operation = 'audio'`
  (idempotente). Aplicada pelo coordenador com `scripts/apply-supabase-migrations-from-vercel.ps1`.
- [ ] **Passo 1 — portão que falha:** o SQL contém 480 e 960 só para `audio` e nenhuma outra operação muda; o
  cache guarda 120 pedaços e expulsa o 121º menos usado; 32 pedaços de 2,7 MB cabem sem expulsão.
- [ ] **Passo 2–4 — falhar, implementar, rodar** os portões tocados → `ok`.
- [ ] **Passo 5 — mutações:** M51 teto de volta a 40; M52 a migração mudando `scene`.
- [ ] **Passo 6 — commit:** `feat(voz): cota diaria e cache para os textos longos`.

---

## Fase 3 — Despertador

### Tarefa 15 — Despertador: regras e adaptador · **Opus**

**Arquivos:** alterar `services/affirmationAlarm.js`, `utils/wakeSequence.js`, `App.js`,
`scripts/verificar-alarme-afirmacao.js`, `scripts/verificar-despertar-sequencia.js`.

**Produz**

```js
export const testAffirmationAlarm = serializedAlarm.test;     // { affirmation, locale, audioBase64Wav?, delaySeconds: 10 } -> { ok, reason? }
export function wakeModeForPlatform(platform)                  // 'alarm' | 'reminder' | 'none'  (iOS >= 26 alarm; iOS < 26 e Android reminder; web none)
export function firstPhraseForAlarm(items, state)              // agora: o PRIMEIRO item da sequência, de qualquer tipo
```

- `REQUIRED_NATIVE_METHODS` passa a incluir `test`; `canTest` verdadeiro quando existe.
- Som = primeiro item (visão/Cena cortada por `alarmAffirmationText`, 280); sequência vazia → afirmação da cena, como hoje.
- Voz na nuvem falhou ao ativar ou sincronizar → agenda sem `audioBase64Wav` (fala do aparelho,
  `soundSource: 'local_speech'`) em vez de desistir.
- `App.js`: monta `NativeAlarmContentSync` só com `wakeModeForPlatform(Platform) === 'alarm'`; com `'reminder'`
  monta `WakeReminderSync` (hoje só o Android).

- [ ] **Passo 1 — portão que falha:** sequência [visão, afirmação] → o som é a visão cortada em ≤ 280 no fim de
  frase; `wakeModeForPlatform({ OS: 'ios', Version: '18.5' })` = `'reminder'`, `'26.0'` = `'alarm'`; adaptador
  com nativo falso: `testAffirmationAlarm` chama `test` com `delaySeconds` 10; voz falhando → `schedule` é
  chamado sem WAV e o resultado guarda `local_speech`.
- [ ] **Passo 2–4 — falhar, implementar, rodar** `node scripts/verificar-alarme-afirmacao.js && node scripts/verificar-despertar-sequencia.js` → `ok`.
- [ ] **Passo 5 — mutações:** M53 som voltando a ser só a primeira afirmação; M54 iOS 18 caindo em `'alarm'`;
  M55 voz falhando sem agendar; M56 `test` fora de `REQUIRED_NATIVE_METHODS`.
- [ ] **Passo 6 — commit:** `feat(despertar): som de qualquer item, teste exportado, fala do aparelho e lembrete no iOS antigo`.

### Tarefa 16 — Despertador: tela · **Fable**

**Arquivos:** alterar `screens/AffirmationAlarmScreen.js`, `scripts/verificar-tela-despertador.js`.

- `reminderMode` deixa de ser constante do módulo e vem de `wakeModeForPlatform`.
- Botão "Testar despertador" (`test-affirmation-alarm`): toca em 10 s com o som que será usado; estado em uma
  linha ("Toca em 10 s" → "Tocou?"). Só no modo alarme.
- Linha de estado em palavras para cada motivo (`ios_version_unsupported`, `native_module_missing`,
  `native_module_incomplete`, permissão negada, voz do aparelho em uso); o código técnico só atrás do ⓘ.
- Modo lembrete no iPhone: rótulo "Lembrete com som"; no ⓘ, que não toca no modo silencioso nem em Foco.
- Trocar hora ou dias com o alarme ligado mostra o botão "Salvar alterações" em destaque (hoje fica em rascunho
  sem chamar atenção).

- [ ] **Passo 1 — portão que falha:** cada motivo tem texto em pt e en e nenhum cai no genérico; o botão de teste
  existe só com `canTest`; no modo lembrete não aparece a palavra "alarme"/"alarm" no rótulo principal.
- [ ] **Passo 2–4 — falhar, implementar, rodar** `node scripts/verificar-tela-despertador.js` → `ok`.
- [ ] **Passo 5 — olhos:** 390×844 nos dois modos. **Passo 6 — mutações:** M57 motivo sem texto; M58 teste
  aparecendo sem `canTest`.
- [ ] **Passo 7 — commit:** `feat(despertar): testar despertador e estado dito em palavras`.

---

## Fase 4 — Preço, legal e release

### Tarefa 17 — Preço, privacidade, termos e ficha · **Opus (copy)** (revisão do Fable na 19: é texto legal)

**Arquivos:** alterar `scripts/verificar-assinatura.js`, `constants/legal.js`, `public/privacy/index.html`,
`public/privacidade/index.html`, `store-listing/**` (descrição, novidades 1.0.3, notas de revisão,
`privacy-review.md`, `PREENCHER-APP-STORE-CONNECT.md`), `scripts/verificar-paginas-publicas.js`,
`scripts/verificar-privacidade-voz.js`; uma linha de "ver a spec de 30/11" no topo da spec e do plano de 24/11.

- Preço: os valores de exemplo do portão viram `US$ 49.99` (anual) e `US$ 9.99` (mensal); onde o exemplo era em
  reais, um valor só de formato que não seja preço antigo nem sugerido (`R$ 1,23`) — os valores em R$ são do
  coordenador na loja. O portão ganha uma varredura: nenhum `29[.,]99`, `6[.,]99`, `99[.,]90`,
  `19[.,]90` em `screens/`, `components/`, `constants/`, `public/`, `store-listing/`, `utils/`, `services/`, `api/`.
- Privacidade (spec 14): check-in guardado no aparelho; com consentimento, o último check-in vai à Anthropic
  (OpenAI de reserva) pelo servidor da Celeste, sem ficar guardado; voz transcrita no aparelho (site: navegador);
  áudio nunca guardado; áudio em segundo plano só durante a sessão.
- Ficha: novidades da 1.0.3 em pt e en (sessão contínua com música e tela bloqueada, sessão nova a cada resposta,
  visões longas, testar despertador); nota de revisão explicando `UIBackgroundModes: audio` e o microfone.
- Se o dono responder que o mensal fica sem teste (spec 18.1): trocar "os dois começam com um teste" nos termos,
  nas páginas e na ficha. Sem resposta: não mexer.

- [ ] **Passo 1 — portão que falha:** a varredura de preço; as páginas e `legal.js` contêm o check-in em pt e en
  e dizem a mesma coisa (o portão de páginas públicas já compara fonte e página).
- [ ] **Passo 2–4 — falhar, escrever, rodar** `node scripts/verificar-assinatura.js && node scripts/verificar-paginas-publicas.js && node scripts/verificar-privacidade-voz.js && npm run verify:store` → `ok`.
- [ ] **Passo 5 — mutações:** M59 "US$ 29,99" numa descrição da loja; M60 tirar o parágrafo do check-in da página pt.
- [ ] **Passo 6 — commit:** `docs(legal): check-in, audio em segundo plano e preco novo sem resto do antigo`.

### Tarefa 18 — Versão 1.0.3 e portões de release · **Opus**

**Arquivos:** `app.json` (`version: "1.0.3"`), `package.json` (scripts novos; sai `verify:session`),
`scripts/publicar-app-store.ps1` e `scripts/celeste-release-lib.ps1` (rodar `verify:daily-session`,
`verify:session-library`, `verify:session-audio` sem `--sem-biblioteca`), `scripts/deploy-celeste.js`
(`STATIC_GATES`: entram os dois novos, sai o da sessão antiga), `scripts/verificar-esteira-deploy.js`.

- [ ] **Passo 1 — portão que falha:** `verificar-esteira-deploy.js` exige os portões novos nas duas esteiras e
  recusa a opção `--sem-biblioteca` em qualquer uma.
- [ ] **Passo 2–4 — falhar, implementar, rodar** `node scripts/verificar-esteira-deploy.js` e
  `powershell -NoProfile -File scripts/publicar-app-store.ps1 -CheckOnly` (só confere; não constrói) → `ok`.
- [ ] **Passo 5 — mutações:** M61 tirar `verify:daily-session` do `.ps1`; M62 `--sem-biblioteca` na release.
- [ ] **Passo 6 — commit:** `build: versao 1.0.3 e portoes da sessao diaria nas duas esteiras`.

### Tarefa 19 — Revisão final e teste como cliente · **Fable** (segunda revisão do código: Codex)

- [ ] Todos os portões: `npm run verify:daily-session && npm run verify:session-library && npm run verify:session-audio && npm run verify:session-autoplay && npm run verify:session-e2e && npm run verify:personal-content-suite && npm run verify:text-providers && npm run verify:deploy-pipeline && npm run verify:alarm && npm run verify:alarm-screen && npm run verify:subscription && npm run verify:store && npm run verify:public-pages && npm run verify:android-release && node scripts/i18n-parity.js && node scripts/caca-ingles.js`.
- [ ] `/code-review` no diff inteiro; depois a segunda revisão pelo Codex. Foco: os 5 itens do Review Focus, a
  rota paga da Tarefa 10 e os textos legais da 17.
- [ ] Usuária NOVA, contexto limpo, 390×844, em pt e em en: onboarding → cartão → sessão inteira **em tempo
  real, sem tocar** → check-in por texto → "volta amanhã" → (relógio do sistema no dia seguinte) sessão 2 com
  texto novo → Visões → ⏰ → Meu despertar. Prints e largura medida em cada tela.
- [ ] Lista de aparelho para o coordenador (TestFlight, antes de enviar à revisão): sessão inteira com a tela
  bloqueada; com o app em segundo plano; pausar e retomar pela tela bloqueada; ligação no meio; modo silencioso;
  fone Bluetooth; "Testar despertador"; alarme real no dia seguinte; check-in por voz. Android: o mesmo no emulador.

## Do coordenador (não é tarefa de agente)

1. Parada A com o dono (copy, exemplos, trilhas, perguntas da spec 18).
2. Saldo da ElevenLabs antes da Tarefa 4; qualquer falta é dinheiro novo → perguntar.
3. Migração 016 por `scripts/apply-supabase-migrations-from-vercel.ps1`.
4. Site: `scripts/deploy-web-from-vercel.ps1` com `CELESTE_NODE_HOME=C:\tmp\celeste-node24\node-v24.20.0-win-x64`;
   depois, teste como usuária nova a 390×844 em produção.
5. iPhone: conferir no log do build 8 o Xcode da imagem do EAS (AlarmKit exige SDK do iOS 26); `scripts/publicar-app-store.ps1`.
6. App Store Connect e RevenueCat: US$ 49,99/ano com 7 dias grátis e US$ 9,99/mês; valores em R$; novidades;
   nota de revisão; rótulo de privacidade. Atualizar o kit em `Downloads\Celeste - assinatura iPhone\`.
7. Anotar no quadro e na memória; anúncios só depois da 1.0.3 aprovada.
