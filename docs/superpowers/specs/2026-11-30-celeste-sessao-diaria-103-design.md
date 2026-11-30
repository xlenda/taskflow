# Celeste 1.0.3 — Sessão diária contínua, textos longos e despertador (30/11/2026)

Base lida: `master` em `57bcf15`. Tudo que está marcado **[decisão do planejador]** foi escolha minha e o Lenda
pode corrigir; o que está em "Decisões do Lenda" é lei e não foi reaberto.

## 1. Intenção e porquê (palavras do dono)

A 1.0.2 está no ar nos EUA com assinatura obrigatória no iPhone. O que ela entrega hoje não segura a pessoa:

- A sessão de 7 minutos tem vazios de 20 s a 2 min de silêncio e pede toques (3 estrelas, "Registrar meu dia",
  "Tocar de novo", "Continuar"). O dono quer: **"ela tem que pegar e ouvir de uma vez, relaxada"**, **"ficar
  bastante tempo ouvindo"**, com a tela bloqueada.
- A sessão é a mesma todo dia. O dono quer **sessão nova todo dia**, feita **das respostas dela**, e que **o dia só
  conte quando ela OUVE e RESPONDE**.
- As visões começam todas com "Imagine uma possibilidade do seu futuro:" e **"todas as frases são praticamente
  iguais"**. O dono quer textos longos, variados e pessoais, com copy **"emocionante, de autoestima, o que ela
  queria ouvir"**, sem sair do encantamento honesto.
- **"Ponho no meu despertador e não vai."**
- Preço novo: US$ 49,99/ano (7 dias grátis) e US$ 9,99/mês. Os anúncios esperam a 1.0.3.

## 2. Decisões do Lenda (30/11/2026, não reabrir)

1. Sessão de 7 minutos sem silêncio longo: música suave por baixo de tudo + voz. Zero toque do começo ao fim,
   inclusive com tela bloqueada ou app em segundo plano.
2. Sessão nova todo dia. Depois dela, a pessoa responde por áudio ou escrevendo; a sessão seguinte (mesma linha de
   afirmação, texto novo) nasce dessa resposta e das respostas do onboarding.
3. Voz: 1–2 min pessoais por dia (ElevenLabs) + biblioteca grande gravada UMA vez (6 vozes × pt/en) + música.
   Meta de custo: ~US$ 1–2 por cliente ativo/mês.
4. Visões e afirmações longas, variadas, todas pessoais (IA); ~250–300 palavras por visão; sem abertura fixa;
   honestidade no prompt e numa linha única na tela de Visões.
5. Visões e afirmações entram no despertador.
6. Preço US$ 49,99/ano com 7 dias grátis e US$ 9,99/mês; a troca na loja é do coordenador.
7. Anúncios só depois da 1.0.3 no ar.
8. Plano maior da ElevenLabs é dinheiro novo do dono; a gravação única cabe na cota atual (~82 mil caracteres até
   25/12) ou espera.
9. O dia só conta quando ela ouve E responde. Sem resposta não há sessão nova (pode reouvir a última) e o dia não
   entra na sequência.
10. Os 7 minutos são feitos das respostas dela (onboarding + check-ins).
11. Copy de autoestima, calor, reconhecimento e merecimento, dentro do encantamento honesto, no prompt da IA E na
    biblioteca gravada. Copy e prompts aprovados pelo dono ANTES de gastar ElevenLabs.

## 3. Objetivos, não-objetivos e anti-objetivos

**Objetivos**

1. Um toque no cartão da Home e a sessão toca até o fim sozinha, em primeiro plano, com a tela bloqueada e com o
   app em segundo plano (iPhone e Android); no site, em primeiro plano sempre e em segundo plano no melhor esforço.
2. Nenhum trecho só de música passa de 8 s. Nenhuma falha de voz para a sessão.
3. Toda sessão respondida gera a seguinte; a seguinte só aparece no dia seguinte ao que ela ouviu.
4. Visões com 250–300 palavras e afirmações de 25–45 palavras, sem abertura fixa, para apps novos; apps antigos
   continuam recebendo o formato antigo.
5. O despertador aceita qualquer item da sequência como som, tem "Testar despertador" e nunca fica sem agendar
   por falha da voz na nuvem.
6. Nenhum preço fixo errado em código, texto, legal ou verificador.
7. Custo da voz por cliente dentro da meta, com a conta escrita em caracteres.

**Não-objetivos (fora da 1.0.3)**

- Lote 2 da biblioteca (mais viagens por tema) — depende de cota nova (seção 9).
- Trocar o modelo de voz (Flash) — só depois de o dono ouvir a comparação (pergunta aberta).
- Checar assinatura no servidor; assinatura no Android/site; publicação do Android na Play.
- Refazer imagens (Gemini sem crédito): os `visualBrief` antigos ficam.
- Consertar `api/traduzir-cena.js` (Gemini) e a suíte do 2º idioma feita com desejo vazio.
- Baixar a biblioteca sob demanda: nesta versão ela segue embutida no app (teto e caminho de subida em 9).
- Guardar check-ins no servidor ou sincronizar entre aparelhos.

**Anti-objetivos (fracasso mesmo funcionando)**

- Sessão que para e espera um toque no meio (qualquer "Tocar de novo"/"Continuar" no caminho feliz ou na falha).
- Voz genérica: sessão que não cita nada do que ela respondeu.
- Promessa de resultado, de saúde ou de dinheiro; "já é seu", "está a caminho", "o universo vai".
- Gastar ElevenLabs com copy não aprovada. Música sem licença clara.
- Usuária atual perder imagem paga, texto editado por ela ou o alarme agendado por causa da atualização dos textos.
- Tela "cheia de escrita": ícone, foto, número, rótulo curto; explicação só atrás do ⓘ. Um idioma por tela.

## 4. Fluxo dia a dia

Estado novo, só no aparelho (`state.dailySession`, dentro de `@stella_state_v2`):

```
{ number, texts: { recognition, affirmations[3], closing, lang, source: 'ai'|'local' },
  heardOn: 'AAAA-MM-DD'|null, answeredOn: 'AAAA-MM-DD'|null,
  next: null | { number, texts, availableOn },
  checkins: [{ day, number, text, via: 'voice'|'text' }]   // últimos 30 }
```

| Momento | O que acontece |
|---|---|
| Onboarding | Perguntas → Revelação da Cena-Âncora → paywall (iPhone). Junto com a cena nasce a **sessão 1**: com consentimento de texto por IA, o servidor escreve os textos pessoais só com as respostas do onboarding; sem ele, o aparelho monta com os modelos locais. |
| Dia 1, Home | Cartão "Sessão 1 · 7 min" (foto da cena, fone, número). Um toque abre e a sessão começa. |
| Dia 1, sessão | Toca sozinha até o fim (seção 5). Ao terminar, `heardOn = hoje`. Sair antes do fim não marca nada. |
| Dia 1, check-in | Cartão final: microfone grande, campo de texto, "Enviar". Uma das duas formas basta. Ao enviar: `answeredOn = hoje`, o dia de `heardOn` entra na sequência (mesmo efeito de `applyGuidedSessionDone`), e a geração da sessão 2 dispara na hora, com os áudios pessoais já baixados em seguida. |
| Dia 1, depois | Cartão da Home: "Feita hoje · volta amanhã" com a sequência em número. Tocar reouve a sessão 1 (não conta de novo). |
| Dia 2 | A sessão 2 aparece (`availableOn` = dia seguinte ao `heardOn`). Mesma linha de afirmação, texto novo, biblioteca girada. |
| Ouviu e não respondeu | Cartão vira "Responder" (leva direto ao check-in). Não há sessão nova e o dia não conta. Quando responder, conta o dia em que ouviu e a próxima fica disponível no dia seguinte a esse (se já passou, na hora). |
| Sem internet ou IA falhou | A próxima sessão é montada no aparelho (modelos locais + palavras do check-in) e a biblioteca gravada toca igual; a IA é tentada de novo enquanto a sessão ainda não foi ouvida. |
| Usuária da 1.0.2 que atualiza | `dailySession` nasce como sessão 1 com texto local na hora e pedido à IA em segundo plano. |

**[decisão do planejador]** O dia contado é o dia em que ela OUVIU, e só passa a contar quando ela responde. Uma
sessão nova por dia de calendário, no máximo.

**[decisão do planejador]** O cartão final é só o check-in. "Fiz a ponte" e a linha de diário saem da sessão (a
ponte continua no ritual de 1 minuto). O texto do check-in fica em `dailySession.checkins`, não no diário de sinais.

**[decisão do planejador]** A sessão começa com UM toque no cartão (o toque destrava o áudio e a tela já abre
tocando); as 3 estrelas ficam só no despertar. Aberta sem toque (link, lembrete, recarga), mostra um único ▶.

**Check-in por voz.** Reusa `services/practiceSpeech.js` (`recognize`), que no iPhone e no Android transcreve no
aparelho (`requiresOnDeviceRecognition = true`, custo zero) e no site usa o reconhecedor do navegador (mesmo
caso já descrito na política para o ditado do sonho). O módulo nativo hoje corta em 20 s: ganha a opção
`maxSeconds` (check-in usa 60). A transcrição cai no campo de texto, editável, até 600 caracteres. O áudio nunca
é guardado nem enviado pela Celeste.

**Cuidado.** Se a resposta trouxer sinal de risco (autoagressão, desespero), o servidor não escreve texto de
incentivo: devolve `care: true` e o app usa um texto fixo de acolhimento, sem conselho, com a linha de sempre
("a Celeste não substitui ajuda profissional"). **[decisão do planejador]**

## 5. A sessão de 7 minutos, segmento por segmento

Alvo 420 s (aceito 405–435). Música do primeiro ao último segundo. Ritmo de fala do projeto: 14 caracteres/s.

| # | Segmento | Fonte da voz | Texto | Tempo |
|---|---|---|---|---|
| 1 | `abertura` — acolhida + respiração guiada (4 ciclos, a voz conta) | biblioteca gravada | ≤ 600 car. | ~60 s |
| 2 | `reconhecimento` — o que ela disse ontem, devolvido com calor, + o desejo | **voz pessoal do dia** | ≤ 320 car. | ~22 s |
| 3 | `ponte_cena` — "entre na sua cena" | biblioteca (deixa curta) | ≤ 70 car. | ~5 s |
| 4 | Cena-Âncora (a história dela) | voz pessoal em cache (paga uma vez) | 700–1.500 car. | 50–107 s |
| 5 | `viagem` — visualização guiada longa | biblioteca gravada | ≤ 850 car. | ~68 s |
| 6 | `ponte_afirmacoes` | biblioteca (deixa curta) | ≤ 70 car. | ~5 s |
| 7–9 | Afirmação do dia ×3: fala → deixa `repita` → **a mesma gravação de novo a 0,85×** → 4 s de música | **voz pessoal do dia** + deixa + repetição sem custo | ≤ 130 car. cada | ~27 s cada |
| 10 | Frase da jornada da semana (clipe `j_*` que já existe); a micro-ação fica na tela | clipe existente | ≤ 80 car. | ~12 s |
| 11 | `fechamento` pessoal — merecimento + o passo de hoje | **voz pessoal do dia** | ≤ 190 car. | ~13 s |
| 12 | `encerramento` — convida a responder ao abrir os olhos | biblioteca gravada | ≤ 300 car. | ~20 s |
| — | `respiro` — 0 a 3 clipes de respiração para completar o tempo | biblioteca gravada | ≤ 250 car. | ~18 s cada |

- **Voz pessoal nova por dia:** 320 + 3 × 130 + 190 = **até 900 caracteres ≈ 64 s** gerados; com a repetição das
  afirmações ela ouve ~1 min 40 s de voz pessoal nova (dentro do "1–2 min" do dono) pagando 64 s. A Cena-Âncora
  soma mais ~80 s de voz dela sem custo novo. **[decisão do planejador]**
- **A mola** (fecha 420 s sem silêncio): respiro entre itens começa em 3 s; faltando 21 s ou mais entra um
  `respiro` (até 3: depois da cena, depois da viagem, antes do fechamento); o resto é dividido entre os respiros
  de música, até 8 s cada. Exemplo com história de 1.100 caracteres: 365 s de voz + 11 respiros × 3 s + 1
  `respiro` = 419 s.
- **Giro da biblioteca** pela sessão número `n` (não pela data, porque a sessão só avança quando ela responde):
  abertura `n mod 3`, viagem `(n + ⌊n/3⌋) mod 3`, encerramento `(n + ⌊n/9⌋) mod 3` — a mesma combinação só volta
  depois de 27 sessões. As 3 afirmações do dia são novas (IA) e nunca repetem as 6 últimas.
- **Uma falha nunca para a sessão.** Áudio pessoal que não chegou a tempo, clipe que não tocou, servidor que
  recusou: o texto aparece na tela pelo tempo estimado e a sessão segue com a música. Sem botão no meio.
- **Biblioteca sempre na voz gravada**, mesmo para quem não aceitou a voz na nuvem: os clipes vêm dentro do app e
  não mandam dado nenhum para fora. Só os trechos pessoais caem para a voz do aparelho nesse caso. Isso troca a
  regra antiga "uma voz só por sessão" (que era decisão minha na 1.0.2). **[decisão do planejador]**

## 6. Tela bloqueada e segundo plano

### O problema
Hoje o avanço é `setTimeout` depois do fim de cada áudio (`WakeSequenceScreen.js:256-274`), o app declara
"sem áudio em segundo plano" (`app.json:57`, `NarrationContext.js:47`) e sair do primeiro plano chama
`holdForContinue` (`:537-548`). No iOS, sem som tocando, o app é suspenso em segundos e nenhum timer roda.

### As três saídas, contra o que o `expo-audio` 57.0.5 instalado oferece
| Saída | O que exige | Veredito |
|---|---|---|
| Pré-mixar a sessão num arquivo só | Decodificar MP3 e WAV e mixar no aparelho (não há API para isso no `expo-audio`) ou mixar no servidor (ffmpeg em função, banda e custo por pessoa por dia) | Recusada: mais cara e mais frágil que o problema |
| Fila nativa (`AudioPlaylist`, existe nesta versão: `createAudioPlaylist`, `trackChanged`) | Todos os áudios prontos antes de começar; pausas viram arquivos de silêncio; não toca a 0,85× por faixa; a fila não tem `setActiveForLockScreen` (só o `AudioPlayer` tem); ainda precisa de um segundo tocador para a música | Recusada: resolve o avanço, quebra a repetição lenta, o controle da tela bloqueada e a entrada tardia do áudio pessoal |
| **Trilha contínua mantém a sessão de áudio viva + a voz avança por evento** | `enableBackgroundPlayback: true` (plugin põe `UIBackgroundModes: audio`), `shouldPlayInBackground: true`, tocador da trilha com `keepAudioSessionActive: true` e `setActiveForLockScreen` | **Escolhida** |

**[decisão do planejador] Como a sessão avança sozinha:** a trilha é um arquivo único de 540 s que toca do começo
ao fim da sessão num `AudioPlayer` próprio. Enquanto ela toca, o iOS não suspende o app e o JavaScript continua
recebendo eventos. **O relógio da sessão é a posição da trilha**, não `setTimeout`:

- o fim de um item chega por evento do tocador da voz (`didJustFinish` nativo, `onended` no site);
- o respiro entre itens termina quando `trilha.currentTime ≥ fimDoItem + respiro`, conferido a cada evento de
  status da trilha (`updateInterval` 250 ms). Nenhum `setTimeout` no caminho da sessão;
- a trilha é a mestra: pausar na tela bloqueada, ligação ou outro app pausa a trilha, e a voz pausa junto; voltar
  retoma as duas. Como o tempo é o da trilha, pausar não desalinha nada;
- se o JavaScript ficar parado por algum motivo, ao voltar ele lê a posição da trilha e segue do ponto certo;
- o motor é uma função pura (`sessionEngineStep`) que recebe eventos e devolve comandos: é isso que o teste
  automático prova sem navegador e que o e2e prova com navegador.

Os áudios pessoais do dia são baixados logo depois do check-in da véspera; o que faltar é buscado durante os 60 s
da `abertura` (que é clipe embutido). A sessão nunca espera a rede para começar.

### Por plataforma
| Plataforma | Configuração | Garantia |
|---|---|---|
| **iOS** | plugin `expo-audio` com `enableBackgroundPlayback: true`; no início da sessão `setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix', shouldPlayInBackground: true })` e, no fim, volta ao modo de hoje; trilha com `keepAudioSessionActive: true` e `setActiveForLockScreen(true, { title, artist: 'Celeste', artworkUrl })` (só tocar/pausar) | Tela bloqueada e segundo plano: garantido. Voz do aparelho em segundo plano: melhor esforço (só é usada se a nuvem falhar) |
| **Android** | o mesmo plugin liga o serviço `AudioControlsService` e pede `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_MEDIA_PLAYBACK` (saem de `blockedPermissions`); `setActiveForLockScreen` é obrigatório (sem ele o sistema corta em ~3 min, nota do próprio `.d.ts`) | Garantido no build; a declaração de serviço em primeiro plano na Play Console é do coordenador quando o Android for publicado |
| **Site** | dois `<audio>` (trilha e voz) destravados no toque do cartão; `navigator.mediaSession` com título; tela acesa como hoje | Primeiro plano: garantido. Aba oculta no Chrome: segue (aba com som não é congelada). iPhone no Safari com a tela bloqueada: a trilha segue, a troca de faixa da voz pode ser barrada pelo Safari; ao voltar, a sessão continua do ponto da trilha. Teto conhecido, dito aqui |

As telas param de pausar a sessão ao perder o foco: o `holdForContinue` por `AppState` e por foco deixa de valer
para a sessão (continua valendo no despertar comum, que não tem trilha).

**[decisão do planejador]** A sessão ganha arquivo de tela próprio (`screens/SessionScreen.js`); o tocador
continua um só (`NarrationContext`). O "modo sessão" sai do `WakeSequenceScreen`, que volta a ser só o despertar.
A lei antiga era "não criar segundo tocador se um modo resolve": um modo já não resolve (trilha, relógio, zero
toque, check-in), e o tocador não é duplicado. O endereço continua `/despertar/ouvir/session` (lembretes já
agendados apontam para ele).

## 7. Geração diária (texto pessoal)

- **Onde:** um modo novo de `api/gerar-cena.js` (`task: 'daily_session'`), não uma função nova: reusa a mesma
  porta paga (`authorizePaidRequest`, App Attest/Play Integrity, BotID), a cota `scene` (4 unidades por pedido;
  32/dia por pessoa), o provedor (`claude-sonnet-5`, OpenAI de reserva), a base `knowledge/celeste-core-v2.json` e
  o filtro `UNSAFE_OUTPUT`. **[decisão do planejador]**
- **Entra:** idioma, respostas do onboarding (o mesmo `profile` já enviado na cena), desejo e título da cena, tema
  e dia da jornada da semana, o check-in mais recente (≤ 600 caracteres) e as 6 últimas afirmações usadas.
- **Sai (JSON com esquema, `celeste-daily-session-v1`):** `recognition` 180–320 caracteres; `affirmations` 3 itens
  de 60–130; `closing` 90–190; `care` booleano. Fora dos limites: uma tentativa de conserto, depois modelo local.
- **Regras do prompt (copy de autoestima, "o que ela queria ouvir"):**
  1. Fale com ela em segunda pessoa, voz baixa e próxima; frases para serem OUVIDAS (curtas, sem parênteses).
  2. O `recognition` começa por uma coisa concreta que ela disse ontem, em paráfrase (nunca copiar a frase crua,
     nunca repetir nomes de terceiros nem detalhe íntimo literal), e devolve o valor que aquilo mostra NELA:
     esforço, coragem, cuidado, constância. Reconhecer o que ela fez e é, não o que vai ganhar.
  3. Merecimento é valor próprio que não depende de resultado ("você merece cuidar disso com calma"), nunca
     "você merece e vai receber".
  4. Dia difícil no check-in: acolher primeiro, sem animação forçada, sem "tudo acontece por um motivo".
  5. Afirmações na 1ª pessoa, no presente, de valor e de postura; mesma linha do desejo dela, palavras novas;
     proibido afirmar que o resultado já existe, é dela, está a caminho ou virá por repetir.
  6. `closing` liga o merecimento a UM gesto pequeno de hoje, coerente com a micro-ação da jornada.
  7. Proibido: promessa de resultado, saúde, dinheiro, prazo, destino, universo que entrega; diagnóstico; conselho
     médico, legal ou financeiro; urgência. Vale a lista `forbiddenClaims` da base.
  8. Primeira sessão (sem check-in): reconhecer o que ela escreveu no onboarding.
- **Sem consentimento de texto por IA, ou falha:** `localDailyTexts(state, checkin)` monta os três textos com
  modelos locais e as palavras dela; a voz desses trechos é a do aparelho se também não houver voz na nuvem.
- **Custo do texto:** uma chamada curta por dia respondido (resposta pedida ≤ 2.048 tokens). O valor por chamada
  é medido na primeira execução real e anotado no plano; não fixo preço de modelo de cabeça.

## 8. Visões e afirmações longas e variadas

| Item | Hoje | 1.0.3 (formato 2) |
|---|---|---|
| Abertura da visão | fixa e obrigatória (`gerar-cena.js:718`, validada em `:1276-1288` e no app `generatePersonalizedScene.js:460-480`) | **sem abertura fixa**; cada visão abre de um jeito (hora do dia, som, gesto, fala de alguém, lugar) |
| Tamanho da visão | 70–130 palavras; teto 1.200 car. | **250–300 palavras**; aceito 1.300–2.400 car. |
| Afirmação | 20–500 car., na prática 17–21 palavras | **25–45 palavras**; aceito 120–300 car. (≤ 280 preserva o corte do alarme e da sessão em `personalAffirmations.js:11-18`) |
| Honestidade | moldura repetida em toda visão | regra no prompt ("momento possível, escrito como convite; nunca previsão") + filtro `UNSAFE_OUTPUT` + **uma linha única na tela de Visões**: "Visões são possibilidades, não previsões." |
| Copy | descritiva | regras de autoestima da seção 7 (itens 1, 3, 5, 7) também na suíte |
| Rótulo do payload | `celeste-journey-suite-v1` | `celeste-journey-suite-v2` |
| Chamadas à IA | 1 para a suíte | **2 em paralelo** (visões; afirmações), porque 6 visões longas não cabem no orçamento de 12.288 tokens com o raciocínio; mesmas 12 unidades de cota |

- **Apps antigos não quebram:** o servidor só escreve o formato 2 quando o pedido traz `suiteFormat: 2`. Sem o
  campo, tudo continua como hoje (moldura, 1.200, rótulo v1), porque a 1.0.2 recusa a suíte inteira fora disso e
  repete o pedido a cada abertura (`AppContext.js:138-141`).
- **Cartão da tela de Visões:** mostra a primeira frase SEM moldura (`VisionsScreen.js:176`); para texto antigo a
  moldura é só retirada na exibição.
- **Atualização única das usuárias atuais** (`contentFormat` por idioma na suíte guardada): na primeira abertura
  da 1.0.3 com consentimento de IA, o app pede a suíte no formato 2 uma vez, mandando os `visualBrief` atuais
  (`preserveVisualBriefs`). O servidor escreve cada visão para caber na imagem que já existe e devolve o mesmo
  `visualBrief`; o app troca só os textos. Ficam intactos: ids (`<cena>:vision:<Categoria>`), imagens
  (`journeyVisuals`), textos editados por ela (`journeyStoryEditsByLang`, teto de edição sobe para 2.400). Falhou:
  fica o texto antigo e tenta de novo na próxima abertura, no máximo uma vez por dia. **[decisão do planejador]**
- **Alarme seguro na atualização:** os ids não mudam; se a frase do alarme mudou, o som novo só substitui o
  antigo depois de pronto. A atualização nunca chama `cancelAffirmationAlarm`; com falha de voz, o alarme antigo
  continua tocando o som antigo.
- **Modelos locais v3** (quem não aceitou IA): sem moldura, aberturas variadas, no máximo 3 afirmações começando
  por "Eu", visões de 110–160 palavras. Não chegam a 300 palavras de propósito: texto de modelo esticado soa
  repetido; a tela oferece um toque para "deixar a Celeste escrever". **[decisão do planejador]**
- **Fica como está:** a Cena-Âncora (110–220 palavras) e o corte dela em 1.200 no app.

## 9. Biblioteca gravada

Textos em `constants/sessionLibrary.js` (pt e en nativos, não tradução), gravados por
`scripts/gerar-audio-sessao.js` (mesmas vozes, modelo e ajustes da voz que ela já ouve), embutidos como MP3.

**Lote 1 (cabe na cota atual; é o que a 1.0.3 leva)** — por voz e idioma:

| Segmento | Variantes | Teto por clipe | Caracteres |
|---|---|---|---|
| `abertura` | 3 | 600 | 1.800 |
| `viagem` | 3 | 850 | 2.550 |
| `encerramento` | 3 | 300 | 900 |
| `respiro` | 2 | 250 | 500 |
| deixas (`ponte_cena` ×2, `ponte_afirmacoes` ×2, `repita` ×3) | 7 | 70 / 70 / 40 | 400 |
| **Total por voz e idioma** | **18 clipes** | | **6.150** |

| Conta do lote 1 | Valor |
|---|---|
| Combinações | 6 vozes × 2 idiomas = 12 |
| Clipes | 216 |
| **Caracteres** | **até 73.800** (as marcações de pausa contam; o `--dry-run` mostra o número exato) |
| Sobra na cota de ~82 mil | ~8.200 (10%) para regravar um clipe ruim |
| Equivalente em dinheiro | ~88 min; a US$ 0,08/min ≈ US$ 7. **Sem dinheiro novo** se o saldo confirmar |
| Peso no app | ~37 MB (MP3 mono 48 kbps, o mesmo dos clipes atuais) |

- **Encaixe com os 744 atuais:** as 672 frases de jornada (`j_*`) continuam. As 72 falas antigas do guia saem
  (uma delas promete "um minuto de silêncio"; outra manda "registrar o dia"). Total embutido: 888 clipes, ~59 MB;
  o portão de tamanho sobe de 28 para 70 MB.
- **Lote 2 (NÃO cabe; só com a cota de 25/12 ou plano novo):** +4 aberturas, +11 viagens (uma por tema da
  jornada e além), +4 encerramentos, +2 respiros = 13.450 por combinação = **161.400 caracteres** (~US$ 15 a US$
  0,08/min). Entra por atualização de app, sem código novo.
- **Teto conhecido:** com o lote 2 o app passa de 100 MB de áudio. Nesse ponto a biblioteca deve passar a ser
  baixada por voz e idioma. Não faço isso agora: é um caminho novo de falha e a 1.0.3 não precisa.
- **Regra de dinheiro:** copy aprovada pelo dono antes; `--dry-run` antes; só gera com `--confirm-chars <total>`;
  saldo conferido em `GET /v1/user/subscription`. Saldo menor que o total: para e pergunta.

## 10. Música

**[decisão do planejador] Trilha sintetizada por script, não baixada.** `scripts/gerar-trilha-sessao.js` gera com o
`ffmpeg` local (já usado para os MP3) duas trilhas de 540 s — camadas de senoides afinadas com vibrato lento,
ruído rosa filtrado e eco longo, com entrada suave gravada no arquivo. Por quê: a obra é nossa (nenhuma licença
de terceiro para provar à Apple ou a um anunciante), custo zero, reproduzível pelo script commitado. CC0 de banco
de sons tem o risco de quem subiu não ser o dono; Pixabay não é CC0. `assets/audio/trilha/ORIGEM.md` registra o
comando e a data. Trilha a 0,28 de volume sob a voz; saída suave de 6 s no fim.

O dono ouve as duas antes de entrar (mesma parada da copy). **Plano B** se ele não gostar: uma faixa CC0 com
página de origem, autor, texto da licença e data anotados no mesmo `ORIGEM.md`.

## 11. Despertador

O que o código faz hoje (lido): o seletor de "Meu despertar" já lista Cena, Visões e Afirmações
(`AffirmationAlarmScreen.js:251-255`), mas **o som do alarme só aceita a primeira afirmação** da sequência
(`utils/wakeSequence.js`, `firstPhraseForAlarm`) — visão nunca vira som; em iPhone com iOS abaixo do 26 a tela
fica sem ação nenhuma; se a voz na nuvem falha nada é agendado (`:461-468`); a função nativa `test` existe e o
JS não a exporta.

| Mudança | Como |
|---|---|
| Visão ou afirmação como som do alarme | O som passa a ser o **primeiro item da sequência, de qualquer tipo**, cortado no fim de frase em até 280 caracteres (o som do AlarmKit aceita até 29 s); ao abrir, toca a sequência inteira |
| Entrar no despertador por um toque | Botão ⏰ no tocador da visão e no cartão da afirmação: põe o item no topo da sequência **[decisão do planejador]** |
| "Testar despertador" | Exporta `testAffirmationAlarm` (função nativa `test`, toca em 10 s com o som preparado). É também a prova no aparelho do dono |
| Voz na nuvem falhou | Agenda mesmo assim com a fala do aparelho (o nativo já aceita sem WAV, `soundSource: 'local_speech'`) e avisa em uma linha; troca pelo som da Celeste na próxima sincronia que conseguir |
| iOS abaixo do 26 | **Plano B viável:** lembrete com som por notificação local (o `WakeReminderSync` que o Android já usa), que abre a sequência. Rótulo honesto "Lembrete" e, no ⓘ, que não toca no modo silencioso/Foco. Escolha feita pela versão do iOS na abertura |
| Linha de estado | A frase embaixo do botão mostra o motivo real (permissão negada, versão, módulo ausente) em palavras, com o código atrás do ⓘ |

Ainda depende do aparelho do dono: versão do iOS, frase de estado, permissão de Alarmes, e o log do build 8
(se o build usou SDK anterior ao iOS 26 o módulo compila como "unsupported",
`CelesteAffirmationAlarmModule.swift:42-49`). O coordenador confere o Xcode da imagem do EAS antes do build 1.0.3.

## 12. Preço

Alvo: **US$ 49,99/ano com 7 dias grátis e US$ 9,99/mês**. Varredura feita em `master` e no commit `3ae2ce4`:

| Onde | Achado | Ação |
|---|---|---|
| Código do app, paywall, legal, páginas públicas, `store-listing/` | **nenhum valor fixo**: o paywall mostra o preço que a loja devolve; os textos dizem "7 dias grátis" sem valor | nada a trocar; o portão passa a varrer esses caminhos |
| `scripts/verificar-assinatura.js` (:115, 124, 178, 199, 203-215, 356, 408-410) | valores de exemplo `R$ 99,90`, `R$ 19,90`, `US$ 6.99`, `$6.99` | trocar por 49,99 / 9,99 para ninguém ler preço velho |
| Spec e plano de 24/11 | US$ 29,99 / 6,99 e R$ 99,90 / 19,90 | ficam como histórico, com uma linha apontando para este documento |
| Kit do dono (`Downloads\Celeste - assinatura iPhone\`, fora do repositório) | preços sugeridos antigos | atualizar |
| App Store Connect e RevenueCat | preço dos dois produtos | coordenador; os valores em R$ ele define lá |

## 13. Cotas e caches

| Limite | Hoje | 1.0.3 | Conta |
|---|---|---|---|
| Cota diária de voz por pessoa (`audio`, migração 010) | 320 unidades = 12.800 car. | **480 = 19.200 car.** (por ator: 640 → 960), migração 016 | pior dia: cena 1.500 + 6 visões 11.100 + 6 afirmações 1.500 + sessão 900 + alarme 280 = 15.280 |
| Cache de voz no aparelho (`narrationAudioStorage.js:13-16`) | 40 pedaços / 64 MB / 30 dias | **120 pedaços / 192 MB / 30 dias** | um idioma e uma voz completos = ~32 pedaços ≈ 52 MB em WAV |
| Texto por pedido de voz | 800 car., 12.000 por sequência | igual | visão de 2.400 = 3 pedaços |
| Cota `scene` | 32 unidades/dia | igual | sessão diária = 4 unidades |

**Custo de voz por cliente** (taxas informadas pelo dono: ~US$ 0,08/min no v2, ~US$ 0,04/min no Flash):

| Uso | Caracteres | v2 | Flash |
|---|---|---|---|
| Sessão respondida, por dia | 900 | US$ 0,086 | US$ 0,043 |
| 15 dias no mês | 13.500 | US$ 1,29 | US$ 0,64 |
| 22 dias no mês | 19.800 | US$ 1,89 | US$ 0,94 |
| 30 dias no mês | 27.000 | US$ 2,57 | US$ 1,29 |
| Uma vez por cliente: ouvir as 6 visões e as 6 afirmações novas | ~12.600 | US$ 1,20 | US$ 0,60 |

**[decisão do planejador]** A 1.0.3 fica no `eleven_multilingual_v2` (a mesma voz da biblioteca gravada; trocar de
modelo só no trecho pessoal pode soar como outra pessoa). A meta de US$ 1–2 fecha para até ~23 dias de uso no
mês; quem ouve os 30 dias custa US$ 2,57. Baixar disso é pergunta aberta (Flash ou teto de 700 caracteres).

## 14. Privacidade e textos legais

- **Check-in:** o texto fica só no aparelho (últimos 30). Com o consentimento de texto por IA, o check-in mais
  recente e as respostas do onboarding passam pelo servidor da Celeste até a Anthropic (OpenAI de reserva) para
  escrever a próxima sessão; o servidor não guarda nem registra o conteúdo. Sem o consentimento, nada sai.
- **Voz do check-in:** iPhone e Android transcrevem no aparelho; no site o reconhecimento é do navegador (mesma
  frase que a política já usa para o ditado do sonho). A gravação nunca é guardada nem enviada pela Celeste.
- **Onde mudar:** `constants/legal.js` (privacidade: seção de dados do check-in; microfone), `public/privacy` e
  `public/privacidade`, `app.json` (`NSMicrophoneUsageDescription`, `NSSpeechRecognitionUsageDescription`, o texto
  do plugin `expo-audio`) e `locales/pt.json` — hoje dizem que o microfone serve "só" para conferir repetições;
  `store-listing/privacy-review.md`, notas de revisão e novidades da versão. Rótulo de privacidade da loja:
  coordenador.
- **Áudio em segundo plano:** as notas de revisão explicam o `UIBackgroundModes: audio` (sessão guiada que toca
  com a tela bloqueada), senão a Apple pergunta.

## 15. Verificação (prova, não afirmação)

| Portão | Prova |
|---|---|
| `scripts/verificar-sessao-diaria.js` (novo) | regra do dia (ouvir + responder), linha do tempo e mola, giro da biblioteca, e o motor indo do começo ao fim só com eventos de áudio |
| `scripts/e2e-sessao-sozinha.js` (novo) | navegador **sem** a flag de autoplay, um clique real no cartão e mais nenhum: a sessão chega ao check-in sozinha; com a voz pessoal falhando também; mutar o avanço derruba |
| `scripts/verificar-biblioteca-sessao.js` (novo) | tetos por clipe, total ≤ 73.800, palavras proibidas, pt e en |
| `scripts/verificar-audio-sessao.js` | 888 clipes, hash do texto = manifesto, ≤ 70 MB, trilhas presentes |
| `verificar-conteudo-pessoal-suite.js`, `verificar-provedores-texto.js`, `verificar-esteira-deploy.js`, `deploy-celeste-guards.js` | formato 2 só com `suiteFormat: 2`; formato antigo intacto sem ele; atualização única preserva `visualBrief`, ids e edições |
| `verificar-alarme-afirmacao.js`, `verificar-tela-despertador.js`, `verificar-despertar-sequencia.js` | som = primeiro item; teste exportado; queda para a fala do aparelho; modo lembrete no iOS < 26; atualização de textos não cancela alarme |
| `verificar-assinatura.js` | nenhum valor de preço em código, legal, páginas e ficha |
| `scripts/e2e-sessao.js` | usuária nova a 390×844: cartão → sessão → check-in → "volta amanhã" |

Cada portão novo ou alterado lista as mutações no plano; mutação que não derruba é defeito do portão.

## 16. Riscos

| Risco | Tratamento |
|---|---|
| Dois tocadores ao mesmo tempo (trilha + voz) no iOS/Android reais | Suportado pelo `expo-audio` (cada `AudioPlayer` é independente), mas só o aparelho prova: emulador Android e TestFlight antes de enviar à revisão |
| Apple perguntar pelo áudio em segundo plano | Nota de revisão; o uso é real e visível na tela bloqueada |
| Safari do iPhone com a tela bloqueada | Teto dito na seção 6 |
| +37 MB no app | Portão de 70 MB; caminho de subida (baixar por voz) escrito |
| Regravação estourar a sobra de 8,2 mil | O script só regrava o clipe cujo texto mudou; passou da sobra, para e pergunta |
| Atualização da suíte trocar a frase do alarme | Som antigo fica até o novo estar pronto; teste dedicado |
| Check-in com conteúdo sensível indo à IA | Só com consentimento; 600 caracteres; sem registro no servidor; regra de cuidado |
| Custo acima da meta em quem ouve todo dia | Conta na seção 13; pergunta aberta ao dono |

## 17. Decisões que tomei (o Lenda pode corrigir)

1. Dia contado = dia em que ouviu, liberado pela resposta; uma sessão nova por dia.
2. Cartão final só com o check-in; ponte e diário saem da sessão.
3. Um toque no cartão começa a sessão (sem as 3 estrelas na sessão).
4. Trilha contínua como relógio da sessão; sem fila nativa e sem pré-mixagem.
5. Tela própria da sessão, tocador único.
6. Biblioteca sempre na voz gravada, mesmo sem consentimento de nuvem.
7. Voz pessoal do dia até 900 caracteres (64 s pagos, ~1 min 40 s ouvidos com a repetição a 0,85×).
8. Geração diária como modo de `api/gerar-cena.js`.
9. Regra de cuidado para check-in com sinal de risco.
10. Suíte longa em duas chamadas; atualização única que manda os `visualBrief` atuais ao servidor.
11. Modelos locais v3 mais curtos (110–160 palavras).
12. Lote 1 de 73.800 caracteres agora; lote 2 de 161.400 depois; biblioteca embutida nesta versão.
13. Música sintetizada por script.
14. Som do alarme = primeiro item de qualquer tipo; botão ⏰ nas visões e afirmações; lembrete no iOS < 26.
15. Cota de voz 480 unidades; cache 120 pedaços / 192 MB.
16. Modelo de voz continua o v2 nesta versão.
17. Check-in por voz também no site (reconhecedor do navegador, como o ditado do sonho).

## 18. Perguntas que só o dono responde

1. **Mensal com ou sem os 7 dias grátis?** A decisão diz "49,99/ano (7 dias grátis) e 9,99/mês". Hoje os dois
   planos têm teste e os textos legais e da loja dizem isso. Sem resposta, mantenho os dois com teste.
2. **Custo de quem ouve os 30 dias (US$ 2,57 no v2):** aceitar, testar o Flash (metade do preço; precisa ouvir
   se a voz continua a mesma) ou baixar o trecho pessoal para 700 caracteres?
3. **Aparelho do despertador:** versão do iOS do iPhone, a frase que aparece embaixo do botão e se a permissão
   de Alarmes está ligada em Ajustes.
4. **Aprovação** da copy da biblioteca, das regras dos prompts (com 3 sessões de exemplo) e das duas trilhas.
