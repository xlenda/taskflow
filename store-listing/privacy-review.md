# App Privacy e Data Safety

Esta e uma matriz de engenharia, nao uma declaracao juridica final. Conferir com
os contratos dos provedores e com a versao exata enviada para as lojas.

## Fluxos observados no produto

| Fluxo | Origem | Destino | Finalidade | Controle atual |
|---|---|---|---|---|
| Cena personalizada | respostas selecionadas | backend Celeste e Anthropic; OpenAI como failover; Gemini somente se nenhum dos dois estiver configurado e o processamento aprovado estiver disponível | gerar Cena-Âncora, as visões e afirmações das seis áreas e capítulos do Espelho Vivo | controle único de nuvem com confirmação adulta; uma chamada de texto por vez; no Android (desde 21/10), só Cena-Âncora, visões e afirmações, também com verificação Play Integrity; sem ela, textos montados no aparelho |
| Traducao | cena salva e idioma de destino | backend Celeste e Google Gemini | traduzir a cena solicitada | controle único de nuvem; fallback local neutro |
| Imagem personalizada | contexto visual reduzido | backend Celeste e Google Gemini | criar a imagem da cena, visão ou afirmação | controle único de nuvem; imagem privada no aparelho |
| Narracao | texto final, idioma e narrador | backend Celeste e ElevenLabs TTS | devolver audio solicitado | play manual e controle único de nuvem; no Android (desde 21/10), também verificação Play Integrity |
| Verificação Play Integrity (Android) | token do pedido, preso por hash, sem o texto | backend Celeste e Google Play Integrity | confirmar app oficial da Play em aparelho certificado; prevenir abuso | só existe nos pedidos de voz e de textos autorizados; sem confirmação, voz do aparelho com aviso e textos montados no aparelho |
| Sonho em nuvem | transcricao, sentimento, tema e contexto reduzido | backend Celeste e Google Gemini | interpretar o sonho e criar reflexao e afirmacao | controle único de nuvem; fallback local |
| Espelho Vivo | cena anterior e progresso estruturado | backend Celeste e Anthropic; OpenAI somente como failover | criar novo capitulo | acao explicita; rastros completos ficam fora |
| Pratica local | manifestacoes, sonhos e historico | aparelho | continuidade do produto | edicao, exclusao e reset local |
| Plano Celeste | visão ou Cena-Âncora, imagem pessoal quando existente, afirmação escolhida e áudio temporário captado pelo microfone | tela do aparelho; ElevenLabs somente quando o consentimento de nuvem já estiver ativo; caso contrário, sintetizador do sistema ou navegador; reconhecedor no dispositivo quando suportado | apresentar e narrar a visão completa após toque, liberar e comparar duas repetições da afirmação e registrar a prática | imagem e texto visíveis; narração iniciada somente por toque; microfone separado e explícito; áudio/transcrição da leitura descartados; conclusão manual acessível |
| Check-in da sessão diária (1.0.3) | texto da resposta depois da sessão, escrito ou ditado, até 600 caracteres; os 30 mais recentes no aparelho | aparelho; com consentimento, o mais recente vai ao backend Celeste e à Anthropic (OpenAI como failover), com respostas do questionário reduzidas, desejo, título da cena, tema e dia da jornada e as 6 últimas afirmações | escrever a próxima sessão diária | controle único de nuvem com confirmação adulta; o servidor não guarda nem registra o check-in; sem consentimento, modelos locais no aparelho |
| Voz do check-in (1.0.3) | áudio do microfone, até 60 s, depois de um toque | reconhecedor no dispositivo (iPhone e Android); no site, reconhecedor do navegador | transcrever a resposta para o campo de texto | microfone só por toque; áudio nunca guardado nem enviado pela Celeste; texto editável antes de enviar; sem permissão, resposta escrita |
| Voz pessoal da sessão diária (1.0.3) | textos pessoais da próxima sessão (fala sobre a última resposta, três afirmações, fechamento) | backend Celeste e ElevenLabs, logo depois do check-in | deixar o áudio da próxima sessão pronto no aparelho | mesmo controle de nuvem; sem ele, voz do aparelho; falas fixas do guia e música embutidas, sem rede |
| Áudio em segundo plano (1.0.3) | nenhum dado | aparelho (`UIBackgroundModes: audio` no iPhone; `AudioControlsService` no Android) | a sessão de 7 minutos segue com a tela bloqueada | só durante a sessão; no fim volta o modo comum; tocar e pausar na tela bloqueada |
| Comunidade | rascunho escolhido | local hoje; Supabase planejado | envio moderado futuro | nao anunciar como publico nesta versao |
| Denuncia de IA | somente saída gerada ou referência visual, motivo, nota opcional e metadados mínimos | gateway Celeste e Supabase | análise de segurança/moderação | identificador pseudônimo antiabuso; retenção máxima de 180 dias; exclusão no Perfil enquanto a sessão local existir |
| Backup pessoal | prática e rascunhos locais da Comunidade | destino escolhido pela pessoa | cópia pessoal | JSON legível sem criptografia; share sheet no app e download na web; exclui denúncias, consentimentos, notificações e arquivos de imagem |
| Compras (só iPhone, 1.0.2) | identificador anônimo do RevenueCat criado na instalação e histórico de compra da assinatura (plano, datas e situação), com dados técnicos do pedido (versão do app e do sistema, IP) | Apple (cobrança) e RevenueCat (confirma a permissão `premium`) | liberar o app para quem assina ou está no teste; histórico e gráficos do painel do RevenueCat | sem nome, e-mail ou conteúdo da pessoa; o Celeste nunca recebe cartão nem pagamento; site e Android não carregam o SDK; a permissão não entra no estado salvo nem no backup |

## Pontos a declarar ou confirmar

- Compras (iPhone, 1.0.2): na Privacidade do app da Apple, declarar **Compras →
  Histórico de compras**, não vinculado à identidade, sem rastreamento, com as
  finalidades **Funcionalidade do app** e **Análise**. A documentação do
  RevenueCat (Apple App Privacy, lida em 24/11/2026) manda marcar as duas para
  todo app com o SDK: funcionalidade (validar a compra e liberar a permissão) e
  análise (histórico e gráficos do painel do RevenueCat). O identificador
  anônimo do RevenueCat não é ligado a conta, nome ou e-mail (não há `logIn`),
  por isso "não vinculado". Conferir no binário final que nenhum outro dado de
  compra sai do aparelho.
- Conteudo do usuario enviado para gerar cenas, sonhos e voz.
- Check-in (1.0.3): o texto só sai do aparelho com o consentimento e entra em
  **Conteúdo do usuário → Outro conteúdo do usuário** (já marcado). O áudio do
  ditado não sai do iPhone (reconhecimento no dispositivo): continua **Áudio não
  coletado**, a provar no build assinado como o do Plano Celeste. No site, o
  reconhecedor do navegador pode tratar o áudio pelas regras do fornecedor do
  navegador; a política já diz isso.
- Nome e dados de perfil que permanecem locais versus campos realmente enviados.
  No Android (desde 21/10), nome, cidade, estado civil, trabalho e as respostas
  livres selecionadas saem do aparelho, depois do consentimento, para os textos
  com IA.
- Retencao e uso dos dados por Anthropic, OpenAI, Google Gemini e ElevenLabs
  conforme os contratos ativos de cada finalidade.
- Supabase, autenticacao e dados sociais somente quando forem habilitados.
- A retenção das linhas de denúncia é limitada a 180 dias; confirmar separadamente
  a retenção da sessão técnica anônima e dos registros próprios do Supabase.
- Logs operacionais, IP, protecao contra abuso e prazos de retencao na Vercel.
- Play Integrity no Android: o Google descreve os dados que a Play trata para
  gerar e conferir o token em https://developer.android.com/google/play/integrity/terms.
- Qualquer analytics, crash reporting ou attribution adicionado ao build nativo.
- Permissoes de notificacao, microfone/reconhecimento de fala e AlarmKit.
- No Plano Celeste, `RECORD_AUDIO` nao significa coleta: confirmar no binario e
  no trafego que audio e transcricao permanecem efemeros e locais, enquanto o
  recibo minimo sem texto reconhecido fica somente no aparelho.
- A narração completa da visão é um fluxo separado do microfone. Ela usa
  ElevenLabs somente quando o consentimento de nuvem já está ativo; sem esse
  consentimento, usa o sintetizador do sistema ou navegador. Não presumir que
  toda voz de sistema funciona offline: conferir a voz efetiva e o tráfego do
  binário final. `expo-speech` não acrescenta uma nova permissão sensível.

## Respostas que nao podem ser presumidas

- `Dados nao coletados`: nao marcar sem revisar a definicao especifica de cada loja.
- `Dados nao compartilhados`: processamento por provedor precisa ser classificado
  conforme finalidade, retencao e papel contratual.
- `Criptografado em transito`: confirmar em todos os endpoints do build final.
- `Exclusao disponivel`: o reset remove dados locais; a ação no Perfil remove as
  linhas de denúncia ligadas à sessão pseudônima atual. Ela não exclui a sessão
  técnica anônima e não funciona depois que o vínculo local é perdido. Se contas
  pessoais forem ativadas, as lojas exigirão exclusão da conta e dos dados associados.
- `Audio Data nao coletado`: para o microfone do Plano Celeste, marcar assim
  somente depois de provar no build assinado que nao ha fallback de
  reconhecimento em rede, log, backup ou SDK que transmita a leitura.
- `Conteúdo da visão não transmitido pelo sintetizador`: não presumir. Em
  especial no Android e na web, a voz selecionada pelo sistema ou navegador
  pode depender de serviço de rede. Classificar o texto transmitido conforme o
  comportamento observado e os termos do fornecedor.

## Bloqueios antes da revisao

- publicar e conferir em HTTPS as páginas preparadas de privacidade e suporte;
- validar no build final o envio e a exclusão de denúncias pelo Perfil;
- validar permissoes e manifests do build nativo;
- testar em Android e iPhone fisicos imagem e texto visíveis, narração completa
  iniciada somente por toque, liberação das duas repetições após a narração
  ou confirmação acessível da leitura integral,
  reconhecimento local, progresso (`1/2` e `2/2`), cancelamento, adiamento e
  fallback manual;
- testar o sintetizador com e sem rede, voz instalada/indisponível e, no iPhone,
  com o modo silencioso; inspecionar o tráfego antes de concluir que o TTS não
  transmite texto;
- testar no iPhone físico (1.0.3) a sessão com a tela bloqueada e em segundo
  plano, a volta ao modo de áudio comum no fim, e o check-in por voz com e sem
  permissão, conferindo no tráfego que só o texto sai (e só com consentimento);
- preencher App Privacy e Data Safety a partir do binario final;
- se Comunidade for ativada, publicar regras, moderacao, denuncia e bloqueio;
- se contas forem ativadas, oferecer exclusao dentro do app e pela web.

Fontes:

- https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy
- https://developer.apple.com/app-store/review/guidelines/
- https://support.google.com/googleplay/android-developer/answer/10787469
- https://support.google.com/googleplay/android-developer/answer/13985936
- https://support.google.com/googleplay/android-developer/answer/9876937
