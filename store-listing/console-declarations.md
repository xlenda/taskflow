# Declarações dos consoles

Guia de preenchimento para a versão `1.0.0`. Respostas marcadas como
`confirmar` não devem ser copiadas para produção sem comparar com o binário e
os contratos vigentes dos provedores.

Para o Google Play, usar como fonte principal
`google-play-console-prefill.md`. A primeira v1 Android tem uma fronteira mais
restrita do que o site e o iOS; as tabelas multiplataforma deste arquivo não
devem ser copiadas para o Data Safety Android sem aplicar essa fronteira.

## Identidade e distribuição

| Campo | Resposta preparada | Estado |
|---|---|---|
| Tipo | App | pronto |
| Idioma principal | Português (Brasil) | pronto |
| Idioma adicional | Inglês (Estados Unidos) | pronto |
| Bundle ID / package | `com.celesteapp.affirmations` | pronto |
| Versão | `1.0.0` | pronto |
| Categoria | Saúde e fitness / Health & Fitness | pronto |
| Categoria Apple secundária | Estilo de vida / Lifestyle | pronto |
| Login obrigatório | Não, na versão atual | pronto |
| Anúncios | Nenhum SDK de anúncios identificado | confirmar no binário |
| Compra ou assinatura | Só no iPhone (1.0.2): Celeste Premium anual e mensal pela Apple, teste de 7 dias; Android e site grátis | confirmar antes do envio |
| Público inicial | Recomendação: somente 18 anos ou mais | decisão do titular |
| Países, preço e liberação | Não definidos | conta da loja |
| Direitos e copyright | Titular ainda não informado | bloqueado |

## Classificação indicativa

Respostas candidatas para o questionário vigente de cada console:

- violência, conteúdo sexual, drogas, apostas e linguagem imprópria: não há
  conteúdo editorial desse tipo no produto atual;
- comunicação direta entre pessoas: não;
- conteúdo público criado por usuários: não nesta submissão; a Comunidade deve
  permanecer privada/desativada;
- conteúdo gerado/personalizado: sim; na v1 Android a criação paga em nuvem
  fica bloqueada, exceto a voz da narração (ElevenLabs), os textos da
  Cena-Âncora e das visões e afirmações (provedor de texto de cena) e a tradução
  da cena (escrita pela IA ou montada no aparelho) pelo Google Gemini quando a
  pessoa troca o idioma, desde 21/10, com
  consentimento adulto e verificação Play Integrity; o conteúdo local permanece
  disponível e existe denúncia dentro do app em toda tela que mostra por inteiro
  texto escrito pela IA ou onde a voz gerada toca;
- saúde: reflexão e bem-estar, sem diagnóstico, tratamento ou aconselhamento
  médico;
- acesso irrestrito à web: não;
- compras, ativos financeiros, empréstimos ou negociação: não;
- anúncios: não no código auditado.

O console pode usar rótulos diferentes. Responda pelo comportamento do binário,
não apenas pelo texto desta lista.

## Google Play: declarações adicionais

| Declaração | Resposta candidata | Verificação final |
|---|---|---|
| Público-alvo | 18+ | titular e política da conta |
| App de notícias | Não | binário final |
| App governamental | Não | binário final |
| Recursos financeiros | Não | binário final |
| Criação de conta | Não; a sessão pseudônima de denúncia não é uma conta visível | manter login e Supabase social fora do Android |
| Exclusão de conta | Não se aplica nesta v1 | a ação no Perfil exclui denúncias, não uma conta ou sessão técnica |
| Health Apps Declaration | `Stress management, relaxation, mental acuity`; não médico | conferir no AAB e salvar no console |
| Foreground service | Não na v1 Android | confirmar no AAB que `FOREGROUND_SERVICE` e `FOREGROUND_SERVICE_MEDIA_PLAYBACK` estão ausentes |
| Acesso do revisor | Fluxo inteiro sem login | testar build de produção |
| IARC | Sem categorias maduras conhecidas | preencher no console |

Tags candidatas: `Personal growth`, `Mindfulness`, `Journal`, `Meditation` e
`Well-being`. A taxonomia disponível varia no console; selecionar somente tags
que apareçam e descrevam o app real.

## Apple App Privacy e Google Data Safety

### Fronteira Data Safety da v1 Android

No Android, as APIs pagas de imagem, sonho e Espelho Vivo falham antes de criar
sessão ou fazer a chamada. Os fluxos controlados pelo app para fora do aparelho
são quatro. O primeiro é a denúncia opcional de conteúdo, que envia pelo
gateway Celeste ao Supabase um UUID pseudônimo, somente a saída gerada escolhida
(ou referência visual), motivo, nota opcional e metadados mínimos da geração. As
linhas ficam por no máximo 180 dias e podem ser excluídas no Perfil enquanto a
sessão desta instalação existir. O segundo, desde 21/10, é a narração com a voz
escolhida: depois do consentimento adulto, o texto que a pessoa pediu para
ouvir, o idioma, a voz e a sessão pseudônima vão ao backend (Vercel), que confere
com o Google a verificação Play Integrity do pedido e repassa somente texto,
idioma e voz à ElevenLabs. O terceiro, também desde 21/10, são os textos com
IA: depois do mesmo consentimento, o desejo, a área, o idioma, as respostas
selecionadas do questionário (inclusive nome e cidade) e a sessão pseudônima vão
ao backend, que confere a verificação Play Integrity e repassa o pedido reduzido
ao provedor de texto de cena (Anthropic; OpenAI como failover; Gemini só se
nenhum dos dois estiver configurado) para escrever a Cena-Âncora e as visões e
afirmações das seis áreas. O quarto, também desde 21/10, é a tradução da cena:
quando a pessoa troca o idioma do app, a cena que vai ser traduzida (a escrita
pela IA ou, se a IA não a reescreveu, a montada no aparelho com as respostas) vai
pelo mesmo backend, com a mesma verificação Play Integrity, ao Google Gemini para
ser traduzida: título, intenção, afirmação, história, frase de identidade e passo
da ponte e os rótulos das respostas usadas, com os nomes guardados de filhos,
pessoas importantes e da pessoa específica trocados por "uma pessoa próxima"
(`services/translateManifestationScene.js`). O preenchimento exato está em
`google-play-console-prefill.md`.

O Plano Celeste mostra a imagem e o texto da visão ou Cena-Âncora. A narração
completa começa somente após toque e, no Android, usa a voz escolhida da
ElevenLabs quando o consentimento está ativo e a verificação Play Integrity
passa; caso contrário, usa o sintetizador do sistema. A implementação não deve ser
descrita como necessariamente offline: a engine ou voz padrão do aparelho pode
usar rede e precisa ser verificada no AAB e no tráfego de um Android físico.
Depois da narração, ou da confirmação acessível de leitura integral, o Plano
libera duas repetições da afirmação (`1/2` e `2/2`).
O microfone começa após outro toque e o reconhecimento aceito pelo app permanece
no dispositivo quando suportado. Áudio e transcrição captados pelo microfone são
descartados sem envio ou armazenamento; somente um recibo mínimo fica local.
`expo-speech` não acrescenta uma nova permissão sensível, mas exige novo prebuild
e novos binários Android/iOS; publicar somente a web não atualiza o app instalado.

As linhas de provedores pagos abaixo continuam sendo o inventário para web/iOS;
na v1 Android valem somente as linhas de nome próprio e de respostas e desejos
(textos com IA), a da tradução da cena (Google Gemini), a da
narração ElevenLabs, a da verificação Play Integrity, a de IP/logs e a da
denúncia. A linha do sintetizador do sistema
ou navegador também deve ser conferida na plataforma em que a prática for
executada.

### Dados transmitidos fora do aparelho

| Tipo provável | Quando | Finalidade | Obrigatório | Tracking | Estado |
|---|---|---|---|---|---|
| Nome próprio | personalização em nuvem autorizada | funcionalidade do app | opcional | não identificado | Anthropic; OpenAI como failover; Gemini somente quando nenhum deles estiver configurado e o processamento aprovado estiver disponível; no Android, só com Play Integrity confirmado; confirmar retenção |
| Respostas e desejos | geração autorizada da cena e das visões e afirmações | funcionalidade do app | opcional | não identificado | Anthropic; OpenAI como failover; mesmo fallback condicionado para Gemini; no Android, só com Play Integrity confirmado |
| Cena salva e contexto visual reduzido | tradução ou imagem autorizada | funcionalidade do app | opcional | não identificado | Google Gemini |
| Cena que vai ser traduzida, escrita pela IA ou montada no aparelho (título, intenção, afirmação, história, frase de identidade, passo da ponte e rótulos das respostas usadas) e idiomas | troca do idioma do app no Android, com o consentimento ativo | traduzir a cena | opcional | não identificado | Google Gemini; só com Play Integrity confirmado; nomes guardados de filhos, pessoas importantes e da pessoa específica trocados por "uma pessoa próxima" antes do envio |
| Texto da narração, idioma e narrador | toque em Play quando o consentimento de nuvem já está ativo | gerar áudio neural | opcional | não identificado | ElevenLabs TTS; no Android, só com Play Integrity confirmado |
| Verificação Play Integrity (token do pedido, conferido pelo Google) | pedido de voz, de textos ou de tradução no Android | prevenção de abuso | opcional | não identificado | Google Play; o pedido vai preso por hash, sem o texto nem as respostas |
| Texto da visão e idioma | toque em ouvir sem consentimento de nuvem ativo | sintetizar a narração no ambiente da pessoa | opcional | não identificado | sintetizador do sistema ou navegador; confirmar se a voz efetiva usa rede e como o fornecedor trata o texto |
| Relato de sonho | reflexão em nuvem autorizada | gerar reflexão e afirmação | opcional | não identificado | Google Gemini; fallback local disponível |
| Sentimento e tema do sonho | reflexão/Espelho Vivo autorizados | personalização | opcional | não identificado | confirmar retenção |
| Cena anterior e contagens de progresso | novo capítulo do Espelho Vivo | personalização | opcional | não identificado | texto de Rastro não é enviado |
| IP, sinais de abuso e logs técnicos | chamadas ao backend | segurança e operação | técnico | não identificado | confirmar Vercel/BotID |
| UUID pseudônimo, saída gerada/visual, motivo, nota e metadados mínimos | denúncia opcional | segurança e moderação | opcional | não identificado | gateway Celeste/Supabase; linhas por até 180 dias; exclusão no Perfil |

### Dados que permanecem locais no desenho atual

- manifestações, afirmações e histórico de prática;
- relato completo dos Rastros de Mudança;
- favoritos e visões salvas;
- configuração dos lembretes locais e, somente no iPhone compatível, do despertador com conteúdo pessoal escolhido;
- horários, dias, seleção e recibos mínimos do Plano Celeste, sem áudio ou
  transcrição reconhecida;
- imagem e texto exibidos na prática continuam sendo os conteúdos pessoais já
  existentes; a Celeste não grava um arquivo novo para a narração do sistema;
- nomes de filhos, pessoas importantes e pessoa específica nos campos próprios;
- áudio bruto de ditado: a Celeste recebe a transcrição fornecida pelo sistema,
  não envia a gravação por conta própria.
- áudio e transcrição do microfone no Plano Celeste: efêmeros e locais; a
  prática não faz fallback silencioso para reconhecimento em nuvem. Essa
  garantia não deve ser estendida ao sintetizador de saída sem validar a voz e
  o fornecedor usados pelo sistema ou navegador.

### Respostas que ainda dependem de contrato ou binário

- se cada dado é retido por Anthropic, OpenAI, Google Gemini, ElevenLabs,
  Vercel ou BotID e por quanto tempo;
- se o processamento pode ser marcado como efêmero;
- se a transferência ao provedor se qualifica como compartilhamento em cada
  loja;
- se dados técnicos ou identificadores são vinculados à pessoa;
- confirmação de criptografia em trânsito em todas as rotas;
- SDKs efetivamente incluídos no binário e suas coletas automáticas;
- política de exclusão quando contas ou comunidade pública forem ativadas.

Não marcar `dados não coletados`, `dados não compartilhados` ou
`processamento efêmero` por inferência. A revisão final deve usar o binário
assinado e os contratos ativos.

## Acessibilidade Apple

Preparar evidência no build nativo antes de selecionar os rótulos:

- VoiceOver e nomes acessíveis nos controles;
- Voice Control;
- texto ampliado sem corte;
- contraste suficiente;
- redução de movimento respeitada na abertura;
- legendas no preview da loja;
- áudio não ser o único meio de receber uma visão ou afirmação;
- imagem possuir contexto textual equivalente e a visão permanecer legível;
- afirmação permanecer visível durante a escuta e conclusão manual acessível
  existir quando o reconhecimento local não puder ser usado.

## Acesso para revisão

1. Escolher português ou inglês e concluir o questionário.
2. Confirmar que a primeira Cena-Âncora é criada localmente por padrão, sem
   pergunta de consentimento de nuvem no onboarding.
3. Abrir Cena-Âncora, Ponte de Hoje e Ritual de Um Minuto.
4. Registrar um sonho curto e gerar a afirmação local.
5. Ativar o controle único com confirmação adulta para testar cena, sonho,
   imagem, tradução e narração em nuvem.
6. Testar notificações no app instalado.
7. Abrir o Plano Celeste, escolher uma visão ou Cena-Âncora e uma afirmação,
   conferir imagem e texto, tocar em `Ouvir visão completa` e esperar a narração
   terminar. Depois, tocar para iniciar o microfone e ler a afirmação visível
   duas vezes; conferir `1/2`, `2/2`, cancelamento, `Agora não`, `Adiar 10 min`
   e conclusão manual.
8. Testar o despertador somente em iPhone compatível com o módulo nativo,
   incluindo afirmação, visão, Cena-Âncora, frase de sonho e frase própria; ele
   é separado dos lembretes comuns do Plano Celeste.
9. Enviar uma denúncia e usar `Perfil > Excluir denúncias de conteúdo de IA
   enviadas`; verificar também a mensagem de ausência quando não existe sessão.
10. Em Jornada, exportar o JSON legível; no app conferir a folha de
    compartilhamento do sistema e, na web, o download e a restauração.
