// Textos locais da versao atual. Eles descrevem apenas o que o produto faz
// hoje; conta e comunidade devem ganhar termos proprios antes de serem
// ativadas. TERMS_SECTIONS tambem vira as paginas publicas /termos e /terms:
// depois de mudar os termos, rode
//   node scripts/verificar-paginas-publicas.js --escrever-termos
export const SUPPORT_EMAIL = 'suporte@celestegroup.biz';

export const LEGAL_UPDATED = {
  en: 'Updated November 30, 2026',
  pt: 'Atualizado em 30 de novembro de 2026',
};

export const PRIVACY_SECTIONS = [
  {
    title: { en: 'In short', pt: 'Em resumo' },
    paragraphs: [
      {
        en: 'Celeste stores your practice on this device. There is no personal sign-in in this version. On iPhone, access depends on a subscription bought through Apple, described in Subscription on iPhone below. Optional cloud requests and AI-content reports use a pseudonymous technical session to authorize requests, enforce limits and prevent abuse; this is not a personal account.',
        pt: 'O Celeste guarda sua prática neste aparelho. Não há login pessoal nesta versão. No iPhone, o acesso depende de uma assinatura comprada pela Apple, descrita em Assinatura no iPhone, abaixo. Solicitações opcionais em nuvem e denúncias de conteúdo de IA usam uma sessão técnica pseudônima para autorizar pedidos, aplicar limites e prevenir abuso; ela não é uma conta pessoal.',
      },
      {
        en: 'Your onboarding answers personalize the experience. Onboarding creates the first practice on the device and leaves cloud processing off. After onboarding, a single adult cloud control covers optional requests through Celeste\'s backend. Anthropic normally generates personalized scene text and OpenAI is its failover; if neither text provider is configured and approved Gemini processing is available, Google Gemini may generate the scene. Gemini also handles translations, images and dream interpretations, while ElevenLabs handles text-to-speech. In the iPhone and Android apps, that control enables ElevenLabs narration, the AI-written Anchor Scene, visions and affirmations, and the Google Gemini translation of the scene when you change the language; images, dreams and the Living Mirror remain website-only. The same control lets AI write each new daily session from your latest check-in, as described in Daily session and check-in. Profiles marked Under 18 always use the on-device options.',
        pt: 'Suas respostas do questionário personalizam a experiência. O questionário cria a primeira prática no aparelho e deixa o processamento em nuvem desligado. Depois do questionário, um único controle adulto de nuvem abrange solicitações opcionais pelo backend do Celeste. A Anthropic normalmente gera textos de cenas personalizadas e a OpenAI é sua alternativa; se nenhum desses provedores de texto estiver configurado e o processamento aprovado do Gemini estiver disponível, o Google Gemini poderá gerar a cena. O Gemini também faz traduções, imagens e interpretações de sonhos, enquanto a ElevenLabs faz texto para fala. Nos apps de iPhone e Android, esse controle libera a narração da ElevenLabs, a Cena-Âncora, as visões e as afirmações escritas com IA e a tradução da cena pelo Google Gemini quando você troca o idioma; imagens, sonhos e Espelho Vivo ficam apenas no site. O mesmo controle permite que a IA escreva cada nova sessão diária a partir do seu último check-in, como descrito em Sessão diária e check-in. Perfis marcados como Menos de 18 sempre usam as opções no aparelho.',
      },
      {
        en: `The data controller is VENUZPAY TECNOLOGIA EM VENDAS ONLINE LTDA (CNPJ 56.970.099/0001-09, Ibipitanga, BA, Brazil), holder of the Celeste account on the App Store and Google Play. Public support and privacy contact: ${SUPPORT_EMAIL}.`,
        pt: `O controlador dos dados é a VENUZPAY TECNOLOGIA EM VENDAS ONLINE LTDA (CNPJ 56.970.099/0001-09, Ibipitanga, BA, Brasil), titular da conta da Celeste na App Store e no Google Play. Contato público de suporte e privacidade: ${SUPPORT_EMAIL}.`,
      },
    ],
  },
  {
    title: { en: 'Data stored on your device', pt: 'Dados guardados no seu aparelho' },
    bullets: [
      {
        en: 'Your name, language, visual preference and onboarding answers.',
        pt: 'Seu nome, idioma, preferência visual e respostas do questionário.',
      },
      {
        en: 'Manifestations, personal scenes and earlier chapters, affirmations, private traces and completed daily bridges.',
        pt: 'Manifestações, cenas pessoais e capítulos anteriores, afirmações, rastros privados e pontes diárias concluídas.',
      },
      {
        en: 'Favorites and practice history used to calculate your journey and streak.',
        pt: 'Favoritos e histórico de práticas usados para calcular sua jornada e sequência.',
      },
      {
        en: 'The answers you give after each daily session (the check-in, spoken or typed): only the 30 most recent are kept, and only on this device.',
        pt: 'As respostas que você dá depois de cada sessão diária (o check-in, falado ou escrito): só as 30 mais recentes ficam guardadas, e só neste aparelho.',
      },
      {
        en: 'On a compatible iPhone, the time and sound for your selected alarm content: an affirmation, vision, Anchor Scene, dream phrase or your own phrase. On Android, only ordinary reminder times and days are available in this release. Dream notes and locally generated affirmations you choose to save also stay on the device.',
        pt: 'Em iPhone compatível, o horário e o som do conteúdo escolhido para o despertador: uma afirmação, visão, Cena-Âncora, frase de sonho ou frase própria. No Android, somente horários e dias de lembretes comuns estão disponíveis nesta versão. Sonhos e afirmações geradas localmente que você decidir guardar também ficam no aparelho.',
      },
    ],
  },
  {
    title: { en: 'Cloud personalization and processors', pt: 'Personalização e processadores em nuvem' },
    paragraphs: [
      {
        en: 'Celeste presents one cloud-processing control for personal scenes, dream reflection, images, translations and neural narration. With adult permission, personalized scene text normally goes to Anthropic; OpenAI may receive the same minimized request as failover. If neither text provider is configured and approved Gemini processing is available, Google Gemini may receive that minimized request to generate the scene. Gemini also receives only the content needed for a translation, personal image or dream interpretation. ElevenLabs receives only the selected text and narrator needed for text-to-speech. Turning the control off prevents new cloud requests and does not change content already saved.',
        pt: 'O Celeste apresenta um único controle de processamento em nuvem para cenas pessoais, reflexão de sonhos, imagens, traduções e narração neural. Com permissão adulta, o texto da cena personalizada normalmente vai para a Anthropic; a OpenAI pode receber a mesma solicitação reduzida como alternativa. Se nenhum desses provedores de texto estiver configurado e o processamento aprovado do Gemini estiver disponível, o Google Gemini poderá receber essa solicitação reduzida para gerar a cena. O Gemini também recebe somente o conteúdo necessário para tradução, imagem pessoal ou interpretação de sonho. A ElevenLabs recebe apenas o texto selecionado e o narrador necessários para texto para fala. Desligar o controle impede novas solicitações em nuvem e não altera o conteúdo já salvo.',
      },
      {
        en: 'Age range, gender and sexuality are not sent for scene generation. Names entered in the dedicated fields for children, important people or a specific person also stay on this device. Celeste removes those known names if they reappear in a selected free-text answer; still, avoid entering another person\'s name in free text. Without current consent, Celeste keeps or creates the on-device version.',
        pt: 'Faixa etária, gênero e sexualidade não são enviados para gerar cenas. Nomes cadastrados nos campos de filhos, pessoas importantes ou de uma pessoa específica também ficam neste aparelho. O Celeste remove esses nomes conhecidos caso reapareçam numa resposta livre selecionada; ainda assim, evite escrever o nome de outra pessoa em textos livres. Sem consentimento atual, o Celeste mantém ou cria a versão no aparelho.',
      },
      {
        en: 'When you request a new Living Mirror chapter, Celeste sends the prior generated scene and structured progress counts through the same disclosed scene-provider path. Private trace text and full dream reports are never included. A dream contributes only its selected theme and waking feeling after you turn on that choice for the individual dream.',
        pt: 'Quando você pede um novo capítulo do Espelho Vivo, o Celeste envia a cena anterior já gerada e contagens estruturadas do progresso pelo mesmo caminho de provedores de cena informado acima. O texto dos Rastros privados e o relato completo dos sonhos nunca são incluídos. Um sonho contribui somente com o tema escolhido e como você acordou depois que você ativa essa opção naquele sonho.',
      },
      {
        en: 'In the iPhone and Android apps, the same adult consent that enables your chosen voice also lets AI write your Anchor Scene and the visions and affirmations for the six areas. After that consent, the app sends to Celeste\'s server, hosted on Vercel, your desire, its chosen area, the language and the selected onboarding answers (such as your name, city, work, relationship, why it matters and what gets in the way), minimized as described above, together with the pseudonymous technical session, which authorizes the request and enforces usage limits. The server passes that minimized request to the same scene-text providers: Anthropic, with OpenAI as failover, and Google Gemini only if neither is configured. To prevent abuse, the request carries a device check tied to it by a hash, without sending your answers to Google or Apple. On Android it is Google Play Integrity, and the texts are requested only for the official app installed from Google Play on a certified device. On iPhone it is Apple\'s App Attest: the app creates a key on the device that Apple certifies once, and each request carries that key\'s signature; the texts are requested only for the official Celeste app on a genuine Apple device. For this check, Celeste\'s server stores an identifier of the device\'s key, its public key and Apple\'s receipt, linked to the pseudonymous technical session. Without consent, that confirmation or a connection, or if the service fails, the texts are assembled on your phone from your answers, without AI. When you change the app language, the scene being translated (the AI-written one or, if the AI has not rewritten it, the one assembled on your phone from your answers) goes through the same server, with the same check, to Google Gemini to be translated: its title, intention, affirmation, story, the identity phrase and step of the bridge to today, and the labels of the answers it used. Before sending, saved names of children, important people and the specific person are replaced with “someone close to me”; those names stay on this device. No images are generated in the apps. The texts are saved on this device, and every screen that shows them in full offers Report this AI content; providers may keep technical records under their own terms and the contracts of the accounts Celeste uses.',
        pt: 'Nos apps de iPhone e Android, o mesmo consentimento adulto que libera a voz escolhida também permite que a IA escreva sua Cena-Âncora e as visões e afirmações das seis áreas. Depois desse consentimento, o app envia ao servidor do Celeste, hospedado na Vercel, seu desejo, a área escolhida, o idioma e as respostas selecionadas do questionário (como seu nome, cidade, trabalho, relacionamento, por que isso importa e o que atrapalha), reduzidas como descrito acima, junto com a sessão técnica pseudônima, que autoriza o pedido e aplica limites de uso. O servidor repassa esse pedido reduzido aos mesmos provedores de texto de cena: a Anthropic, com a OpenAI como alternativa, e o Google Gemini somente se nenhum dos dois estiver configurado. Para prevenir abuso, o pedido leva uma verificação do aparelho presa a ele por um resumo (hash), sem enviar suas respostas ao Google nem à Apple. No Android, é o Google Play Integrity, e os textos só são pedidos para o app oficial instalado pela Google Play num aparelho certificado. No iPhone, é o App Attest da Apple: o app cria no aparelho uma chave que a Apple certifica uma vez, e cada pedido leva a assinatura dessa chave; os textos só são pedidos para o app oficial do Celeste num aparelho Apple genuíno. Para essa verificação, o servidor do Celeste guarda um identificador da chave do aparelho, a chave pública e o recibo da Apple, ligados à sessão técnica pseudônima. Sem consentimento, sem essa confirmação, sem conexão ou se o serviço falhar, os textos são montados no próprio celular a partir das suas respostas, sem IA. Quando você troca o idioma do app, a cena que vai ser traduzida (a escrita pela IA ou, se a IA não chegou a reescrevê-la, a montada no celular com as suas respostas) vai pelo mesmo servidor, com a mesma verificação, ao Google Gemini para ser traduzida: o título, a intenção, a afirmação, a história, a frase de identidade e o passo da ponte para hoje e os rótulos das respostas usadas nela. Antes do envio, os nomes guardados de filhos, de pessoas importantes e da pessoa específica são trocados por “uma pessoa próxima”; esses nomes ficam neste aparelho. Nenhuma imagem é gerada nos apps. Os textos ficam guardados neste aparelho, e toda tela que os mostra por inteiro oferece Denunciar este conteúdo de IA; os fornecedores podem manter registros técnicos conforme os próprios termos e os contratos das contas usadas pelo Celeste.',
      },
    ],
  },
  {
    title: { en: 'Daily session and check-in', pt: 'Sessão diária e check-in' },
    paragraphs: [
      {
        en: 'After each daily session, you say how it went, by speaking or typing: this is the check-in. The check-in text is stored on the device, keeping at most the 30 most recent, and is not stored on Celeste\'s server. With the same adult consent that enables AI-written texts, the latest check-in (up to 600 characters) goes through Celeste\'s server, with the pseudonymous technical session and the same abuse protections as the other AI-written texts, to Anthropic, with OpenAI as failover, to write the next session, together with the onboarding answers minimized as described above, your desire and the scene title, the theme and day of the weekly journey, and the last six affirmations used. The server does not store or log the check-in content; providers may keep technical records under their own terms and the contracts of the accounts Celeste uses. Without consent, nothing leaves the device: the next session is assembled on the device from built-in templates and the words of your check-in.',
        pt: 'Depois de cada sessão diária, você conta como foi, falando ou escrevendo: é o check-in. O texto do check-in fica guardado no aparelho, com no máximo os 30 mais recentes, e não é guardado no servidor do Celeste. Com o mesmo consentimento adulto que libera os textos com IA, o check-in mais recente (até 600 caracteres) segue pelo servidor do Celeste, com a sessão técnica pseudônima e as mesmas proteções contra abuso dos outros textos com IA, até a Anthropic, com a OpenAI como alternativa, para escrever a próxima sessão, junto com as respostas do questionário reduzidas como descrito acima, o seu desejo e o título da cena, o tema e o dia da jornada da semana e as seis últimas afirmações usadas. O servidor não guarda nem registra o conteúdo do check-in; os fornecedores podem manter registros técnicos conforme os próprios termos e os contratos das contas usadas pelo Celeste. Sem o consentimento, nada sai do aparelho: a próxima sessão é montada no próprio aparelho com modelos prontos e as palavras do seu check-in.',
      },
      {
        en: 'With the same consent, the personal parts of the next session (the words about your last answer, the three affirmations and the closing) go to ElevenLabs right after the check-in, through the narration path described in Voice and media, so the audio is already on the device the next day. The fixed lines of the session and its music come inside the app and make no cloud request. Without consent, those fixed lines play the same way and the personal parts are read by your phone\'s own voice.',
        pt: 'Com o mesmo consentimento, os trechos pessoais da próxima sessão (as palavras sobre a sua última resposta, as três afirmações e o fechamento) seguem para a ElevenLabs logo depois do check-in, pelo caminho da narração descrito em Voz e mídia, para que o áudio já esteja no aparelho no dia seguinte. As falas fixas da sessão e a música vêm dentro do app e não fazem nenhum pedido à nuvem. Sem o consentimento, essas falas fixas tocam do mesmo jeito e os trechos pessoais são lidos pela voz do próprio celular.',
      },
      {
        en: 'If you answer by speaking, the microphone starts only after a tap, for up to 60 seconds. On iPhone and Android your speech is transcribed on the device (on-device recognition only); on the website, recognition is provided by the browser and may follow that provider\'s rules. The transcript lands in the text field, where you can correct it before sending. If permission is denied or on-device recognition is not available, you answer by typing. Celeste never stores or sends the microphone audio.',
        pt: 'Se você responder falando, o microfone só começa depois de um toque, por até 60 segundos. No iPhone e no Android, a fala é transcrita no próprio aparelho (só reconhecimento no dispositivo); no site, o reconhecimento é do navegador e pode seguir as regras desse fornecedor. A transcrição cai no campo de texto, onde você pode corrigi-la antes de enviar. Se a permissão for negada ou o reconhecimento no dispositivo não estiver disponível, você responde escrevendo. O Celeste nunca guarda nem envia o áudio do microfone.',
      },
      {
        en: 'During the 7-minute daily session, the music and the voice keep playing with the screen locked or the app in the background, and the lock screen shows play and pause controls. This applies only to the session: when it ends or you leave it, the app returns to its usual audio mode, and other narration in the app does not play in the background.',
        pt: 'Durante a sessão diária de 7 minutos, a música e a voz continuam tocando com a tela bloqueada ou com o app em segundo plano, e a tela bloqueada mostra o controle de tocar e pausar. Isso vale só para a sessão: quando ela termina ou você sai dela, o app volta ao modo de áudio de sempre, e as outras narrações do app não tocam em segundo plano.',
      },
    ],
  },
  {
    title: { en: 'AI-content reports', pt: 'Denúncias de conteúdo de IA' },
    paragraphs: [
      {
        en: 'Reporting is optional. Celeste sends only the generated output you select, or its visual reference, together with the reason, an optional note, language, minimum generation provenance, platform and app version. The prompt, original onboarding answers and raw dream report are not included. Because generated output can repeat personal details, review the exact preview before sending and do not add personal data to the note.',
        pt: 'A denúncia é opcional. O Celeste envia somente a saída gerada que você selecionar, ou sua referência visual, junto com o motivo, uma nota opcional, idioma, procedência técnica mínima da geração, plataforma e versão do app. O prompt, as respostas originais do questionário e o relato bruto do sonho não são incluídos. Como a saída gerada pode repetir detalhes pessoais, confira a prévia exata antes de enviar e não acrescente dados pessoais à nota.',
      },
      {
        en: `A pseudonymous technical identifier authorizes the report and helps rate-limit, deduplicate and prevent abuse. Submitted report records, including that identifier in the report row, are kept for no more than 180 days. While this installation still has its session, use “Delete submitted AI-content reports” in Profile to remove all report rows linked to the current identifier sooner. If app data is cleared or the app is uninstalled first, that local link may be lost and any remaining rows expire within 180 days. The pseudonymous technical session itself may remain for abuse prevention and is not a personal account. ${SUPPORT_EMAIL} can help with questions, but cannot promise to locate a lost pseudonymous session.`,
        pt: `Um identificador técnico pseudônimo autoriza a denúncia e ajuda a limitar frequência, evitar duplicidade e prevenir abuso. Os registros enviados, incluindo esse identificador na linha da denúncia, ficam guardados por no máximo 180 dias. Enquanto esta instalação ainda tiver sua sessão, use “Excluir denúncias de conteúdo de IA enviadas” no Perfil para remover antes todas as linhas vinculadas ao identificador atual. Se os dados do app forem limpos ou ele for desinstalado antes, esse vínculo local poderá ser perdido e os registros restantes expirarão em até 180 dias. A sessão técnica pseudônima em si pode permanecer para prevenção de abuso e não é uma conta pessoal. ${SUPPORT_EMAIL} pode ajudar com dúvidas, mas não garante localizar uma sessão pseudônima perdida.`,
      },
    ],
  },
  {
    title: { en: 'Voice and media', pt: 'Voz e mídia' },
    paragraphs: [
      {
        en: 'With explicit adult consent, pressing Play sends the selected personal text and narrator choice through Celeste\'s backend to ElevenLabs text-to-speech. ElevenLabs returns audio for that request; Celeste does not publish it or use it as a shared voice catalog. Personal audio may be cached privately on that device so replaying it does not require another paid generation; items unused for 30 days are removed periodically, and resetting the journey clears the cache. Narrator previews are fixed samples bundled with the app, contain no questionnaire answers and do not make a cloud request when played.',
        pt: 'Com consentimento adulto explícito, tocar em Reproduzir envia pelo backend do Celeste à ElevenLabs de texto para fala o texto pessoal selecionado e a voz escolhida. A ElevenLabs devolve o áudio daquela solicitação; o Celeste não o publica nem o usa como catálogo compartilhado. O áudio pessoal pode ficar em cache privado naquele aparelho para que uma nova reprodução não exija outra geração paga; itens sem uso por 30 dias são removidos periodicamente, e recomeçar a jornada limpa o cache. As prévias dos narradores são amostras fixas incluídas no app, não contêm respostas do questionário e não fazem uma solicitação à nuvem quando são reproduzidas.',
      },
      {
        en: 'In the iPhone and Android apps, personal images are not generated. After that consent, each tap to listen sends to Celeste\'s server, hosted on Vercel, the text you asked to hear (an affirmation, vision, story or Anchor Scene), its language, the chosen voice and the pseudonymous technical session, which authorizes the request and enforces usage limits. The server passes only the text and voice to ElevenLabs, which processes them to create the audio. Because that text is what you see on screen, it can repeat personal details you wrote. To prevent abuse, the request also carries the device check described above, tied to it by a hash, without sending the text to Google or Apple: on Android, Celeste\'s server confirms the Google Play Integrity check with Google and creates the voice only for the official app installed from Google Play on a certified device; on iPhone, it checks the App Attest signature against the device key that Apple certified and creates the voice only for the official Celeste app on a genuine Apple device. The result does not tell Celeste who you are. After consent, without that confirmation or a connection, your phone\'s own voice plays instead and the app tells you. Without consent, nothing goes to the cloud: the narration does not play and the screen offers the text to read; the wake-up and the Celeste Plan practice read with your phone\'s own voice. The audio follows the cache rules above; providers may keep technical records under their own terms and the contracts of the accounts Celeste uses.',
        pt: 'Nos apps de iPhone e Android, imagens pessoais não são geradas. Depois desse consentimento, cada toque para ouvir envia ao servidor do Celeste, hospedado na Vercel, o texto que você pediu para ouvir (afirmação, visão, história ou Cena-Âncora), o idioma, a voz escolhida e a sessão técnica pseudônima, que autoriza o pedido e aplica limites de uso. O servidor repassa somente o texto e a voz à ElevenLabs, que os processa para criar o áudio. Como esse texto é o que aparece na tela, ele pode repetir detalhes pessoais que você escreveu. Para prevenir abuso, o pedido também leva a verificação do aparelho descrita acima, presa a ele por um resumo (hash), sem enviar o texto ao Google nem à Apple: no Android, o servidor do Celeste confere com o Google a verificação do Google Play Integrity e só cria a voz para o app oficial instalado pela Google Play num aparelho certificado; no iPhone, confere a assinatura do App Attest com a chave do aparelho que a Apple certificou e só cria a voz para o app oficial do Celeste num aparelho Apple genuíno. O resultado não informa ao Celeste quem você é. Depois do consentimento, sem essa confirmação ou sem conexão, toca a voz do próprio celular e o app avisa. Sem o consentimento, nada vai para a nuvem: a narração não toca e a tela oferece o texto para ler; o despertar e a prática do Plano Celeste leem com a voz do próprio celular. O áudio segue as regras de cache acima; os fornecedores podem manter registros técnicos conforme os próprios termos e os contratos das contas usadas pelo Celeste.',
      },
      {
        en: 'If you dictate a dream, speech recognition is provided by your browser or operating system and may be processed under that provider\'s rules. Celeste receives only the transcript, never uploads the recording itself, and sends the transcript to Gemini only when you request cloud reflection with consent; otherwise it uses the local fallback.',
        pt: 'Se você ditar um sonho, o reconhecimento de voz é fornecido pelo navegador ou sistema operacional e pode ser processado conforme as regras desse fornecedor. O Celeste recebe apenas a transcrição, nunca envia a gravação por conta própria e só envia o texto ao Gemini quando você pedir a reflexão em nuvem com consentimento; caso contrário, usa a alternativa local.',
      },
      {
        en: 'Only the installed app on a compatible iPhone offers the personal-content system alarm in this release. It may request Alarm access and create a private on-device audio file for the selected affirmation, vision, Anchor Scene, dream phrase or personal phrase. Android does not offer this exact alarm; it offers ordinary notifications only. An iPhone on a version before iOS 26 does not offer it either: there, the wake-up is an ordinary notification reminder, with sound and generic text. The website cannot schedule either system alarm or reminder.',
        pt: 'Somente o app instalado em um iPhone compatível oferece o despertador do sistema com conteúdo pessoal nesta versão. Ele pode pedir acesso aos Alarmes e criar um áudio privado no aparelho para a afirmação, visão, Cena-Âncora, frase de sonho ou frase própria escolhida. O Android não oferece esse despertador exato; oferece apenas notificações comuns. O iPhone com versão anterior ao iOS 26 também não oferece: nele, o despertar é um lembrete por notificação comum, com som e texto genérico. O site não agenda alarmes nem lembretes do sistema.',
      },
      {
        en: 'If you enable the daily ritual reminder in the installed app, Celeste asks for notification permission and schedules it on that device. The lock-screen text is deliberately generic and never includes your desire, dream, vision, Anchor Scene or affirmation. The website cannot schedule this system reminder.',
        pt: 'Se você ativar o lembrete do ritual diário no app instalado, o Celeste pede permissão para notificações e o agenda naquele aparelho. O texto na tela bloqueada é propositalmente genérico e nunca inclui seu desejo, sonho, visão, Cena-Âncora ou afirmação. O site não consegue agendar esse lembrete do sistema.',
      },
      {
        en: 'When you share a card or short video, Celeste creates the image or video on this device as a temporary cache file, removed after sharing, and hands it to the system share sheet; on the website, the browser shares or downloads the file. You choose the destination. The included link carries only campaign tags (utm_source, utm_medium and utm_campaign) and no personal data, and Celeste receives nothing from that share. On Android, your My wake-up sequence and reminder times stay on this device; the reminder is an ordinary local notification with generic text and no exact alarm, and none of that is sent to servers. When the sequence plays in your chosen voice, only each item\'s text follows the narration path described above. The installed app may show the store\'s own review dialog once per installation; the rating is handled by Google or Apple under their own policies, and Celeste does not learn who rated.',
        pt: 'Ao compartilhar um cartão ou vídeo curto, o Celeste cria a imagem ou o vídeo neste aparelho, num arquivo temporário de cache removido depois do compartilhamento, e o entrega à folha de compartilhamento do sistema; no site, o navegador compartilha ou baixa o arquivo. Você escolhe o destino. O link incluído leva apenas marcadores de campanha (utm_source, utm_medium e utm_campaign), sem dados pessoais, e o Celeste não recebe nada desse compartilhamento. No Android, a sequência do Meu despertar e os horários do lembrete ficam neste aparelho; o lembrete é uma notificação local comum, com texto genérico e sem alarme exato, e nada disso é enviado a servidores. Quando a sequência toca com a voz escolhida, somente o texto de cada item segue o caminho da narração descrito acima. O app instalado pode mostrar uma vez por instalação a janela de avaliação da própria loja; a avaliação é tratada pelo Google ou pela Apple conforme as regras de cada um, e o Celeste não fica sabendo quem avaliou.',
      },
    ],
  },
  {
    title: { en: 'Your controls', pt: 'Seus controles' },
    bullets: [
      {
        en: 'Turn cloud processing off at any time in your profile. Turning it off also clears the saved adult confirmation for new cloud generation.',
        pt: 'Desative o processamento em nuvem a qualquer momento no seu perfil. Ao desligar, a confirmação adulta salva para novas gerações em nuvem também é removida.',
      },
      {
        en: 'Edit or delete private traces and manifestations from the app.',
        pt: 'Edite ou exclua rastros privados e manifestações dentro do app.',
      },
      {
        en: 'Delete an individual dream and its generated affirmation from the Dreams area, or use Reset my journey to remove all locally saved entries.',
        pt: 'Apague um sonho e sua afirmação gerada na área Sonhos, ou use Recomeçar minha jornada para remover todos os registros salvos localmente.',
      },
      {
        en: 'Use Reset my journey to remove the saved practice and redo onboarding. Clearing this site or app data from the device also removes the local copy.',
        pt: 'Use Recomeçar minha jornada para apagar a prática salva e refazer o questionário. Limpar os dados deste site ou app no aparelho também remove a cópia local.',
      },
      {
        en: 'Use Delete submitted AI-content reports in Profile to remove the remote report rows linked to your current pseudonymous reporting identifier before the 180-day limit.',
        pt: 'Use Excluir denúncias de conteúdo de IA enviadas no Perfil para remover os registros remotos vinculados ao seu identificador pseudônimo atual antes do limite de 180 dias.',
      },
      {
        en: 'A backup is a readable, unencrypted JSON file containing the local practice and local Community drafts. It excludes submitted AI-content reports, the pseudonymous reporting session, device consents, scheduled notifications and generated image files. On an installed app, Celeste opens the system share sheet; on the web, it downloads the file. Protect the file and share it only with a destination you trust.',
        pt: 'A cópia de segurança é um arquivo JSON legível e sem criptografia com a prática e os rascunhos locais da Comunidade. Ela não inclui denúncias de conteúdo de IA enviadas, a sessão pseudônima de denúncia, consentimentos do aparelho, notificações agendadas nem arquivos de imagens geradas. No app instalado, o Celeste abre a folha de compartilhamento do sistema; na web, baixa o arquivo. Proteja a cópia e compartilhe somente com um destino de confiança.',
      },
    ],
  },
  {
    title: { en: 'Ad cookies on the website', pt: 'Cookies de anúncio no site' },
    paragraphs: [
      {
        en: 'Only the website, in a browser, uses ad cookies, and only after you accept them in the cookie notice: the Meta Pixel and, when configured, the Google Ads tag measure visits, the App Store badge tap and the end of onboarding. The events carry only the event name, never your answers or texts. The iPhone and Android apps do not use these cookies.',
        pt: 'Só o site, no navegador, usa cookies de anúncio, e só depois que você aceita no aviso de cookies: o Pixel da Meta e, quando configurada, a tag do Google Ads medem as visitas, o toque no selo da App Store e o fim do questionário. Os eventos levam só o nome do evento, nunca suas respostas ou textos. Os apps de iPhone e Android não usam esses cookies.',
      },
      {
        en: 'To review or withdraw your choice, open Profile > Ad cookies on this website, or the review link in the public policy. Declining removes the ad cookies from this browser.',
        pt: 'Para rever ou retirar a sua escolha, abra Perfil > Cookies de anúncio neste site, ou o link de revisão da política pública. Recusar apaga os cookies de anúncio deste navegador.',
      },
    ],
  },
    {
    title: { en: 'Subscription on iPhone', pt: 'Assinatura no iPhone' },
    paragraphs: [
      {
        en: 'Only the iPhone app sells a subscription. The purchase is processed by Apple, on your Apple account: Celeste never receives your card or payment details. Billing, renewal, cancellation and refunds follow Apple\'s rules and are described in the Terms.',
        pt: 'Só o app do iPhone vende assinatura. A compra é processada pela Apple, na sua conta da Apple: o Celeste nunca recebe os dados do seu cartão ou do pagamento. Cobrança, renovação, cancelamento e reembolso seguem as regras da Apple e estão descritos nos Termos.',
      },
      {
        en: 'To confirm that your subscription is active, the app uses RevenueCat. RevenueCat receives an anonymous app identifier, created for this installation, and the purchase history of the subscription (plan, dates and status), along with basic technical data from the request, such as the app and system version and the IP address. It receives none of your content (answers, desires, scenes, dreams or audio), nor your name or e-mail. The website and the Android app do not use RevenueCat and charge nothing in this version.',
        pt: 'Para confirmar que a sua assinatura está ativa, o app usa o RevenueCat. O RevenueCat recebe um identificador anônimo do app, criado para esta instalação, e o histórico de compra da assinatura (plano, datas e situação), além de dados técnicos básicos do pedido, como a versão do app e do sistema e o endereço IP. Ele não recebe nenhum conteúdo seu (respostas, desejos, cenas, sonhos ou áudios), nem seu nome ou e-mail. O site e o app de Android não usam o RevenueCat e não cobram nada nesta versão.',
      },
    ],
  },
  {
    title: { en: 'Future services', pt: 'Serviços futuros' },
    paragraphs: [
      {
        en: 'Accounts are not active in this release. Community publication requires its own explicit consent and moderation. Before any materially different data use is enabled, Celeste must explain what is collected, why it is needed, who receives it and how it can be deleted.',
        pt: 'Contas não estão ativas nesta versão. A publicação na comunidade exige consentimento próprio e moderação. Antes de qualquer uso de dados materialmente diferente ser habilitado, o Celeste deverá explicar o que é coletado, por que é necessário, quem recebe e como apagar.',
      },
      {
        en: 'A community story created without an authenticated account and configured community service remains a private draft on this device; it is not a public testimonial.',
        pt: 'Um relato de comunidade criado sem conta autenticada e serviço de comunidade configurado continua como rascunho privado neste aparelho; ele não é um depoimento público.',
      },
    ],
  },
];

export const TERMS_SECTIONS = [
  {
    title: { en: 'Using Celeste', pt: 'Uso do Celeste' },
    paragraphs: [
      {
        en: 'Celeste is a tool for personal reflection, visualization and building a consistent practice. By using this version, you agree to use it lawfully and without harming other people.',
        pt: 'O Celeste é uma ferramenta de reflexão pessoal, visualização e construção de uma prática consistente. Ao usar esta versão, você concorda em utilizá-la de forma legal e sem prejudicar outras pessoas.',
      },
    ],
  },
  {
    title: { en: 'No guaranteed outcome', pt: 'Sem promessa de resultado' },
    paragraphs: [
      {
        en: 'Affirmations, stories and suggested actions do not guarantee money, relationships, health, contact from another person or any result within a deadline. Your choices and actions remain your responsibility.',
        pt: 'Afirmações, histórias e ações sugeridas não garantem dinheiro, relacionamentos, saúde, contato de outra pessoa nem qualquer resultado dentro de um prazo. Suas escolhas e ações continuam sendo sua responsabilidade.',
      },
    ],
  },
  {
    title: { en: 'Well-being notice', pt: 'Aviso de bem-estar' },
    paragraphs: [
      {
        en: 'Celeste does not provide medical, psychological, legal or financial advice and is not a substitute for qualified professional support. Seek appropriate help when a situation involves health, safety, crisis or important financial and legal decisions.',
        pt: 'O Celeste não oferece aconselhamento médico, psicológico, jurídico ou financeiro e não substitui apoio profissional qualificado. Procure ajuda adequada quando uma situação envolver saúde, segurança, crise ou decisões financeiras e jurídicas importantes.',
      },
    ],
  },
  {
    title: { en: 'Your content', pt: 'Seu conteúdo' },
    paragraphs: [
      {
        en: 'You remain responsible for the information you enter. Do not include passwords, financial credentials, document numbers, another person\'s name in free-text answers, or information you are not comfortable keeping on this device or, when enabled, sending to the cloud processor identified for that feature.',
        pt: 'Você continua responsável pelas informações que insere. Não inclua senhas, credenciais financeiras, números de documentos, o nome de outra pessoa em respostas livres nem informações que não queira manter neste aparelho ou, quando ativado, enviar ao processador em nuvem identificado para aquele recurso.',
      },
      {
        en: 'Community drafts are private by default. Sending a story requires explicit publication consent, and it can become visible to other people only after moderation. Without an authenticated account and configured community service, it remains only on this device.',
        pt: 'Rascunhos da comunidade são privados por padrão. Enviar um relato exige autorização expressa de publicação, e ele só pode ficar visível para outras pessoas depois da moderação. Sem conta autenticada e serviço de comunidade configurado, ele permanece apenas neste aparelho.',
      },
    ],
  },
  {
    title: { en: 'Third-party services', pt: 'Serviços de terceiros' },
    paragraphs: [
      {
        en: 'Optional cloud features depend on Anthropic for personalized scene text, OpenAI as scene-text failover, Google Gemini for translations, images and dream interpretations, and ElevenLabs for text-to-speech, as well as each provider\'s applicable terms and availability. If neither Anthropic nor OpenAI text processing is configured and approved Gemini processing is available, Gemini may generate scene text instead. Celeste may use the on-device version when a service fails or a response cannot be used safely.',
        pt: 'Os recursos opcionais em nuvem dependem da Anthropic para textos de cenas personalizadas, da OpenAI como alternativa do texto da cena, do Google Gemini para traduções, imagens e interpretações de sonhos, e da ElevenLabs para texto para fala, além dos termos aplicáveis e da disponibilidade de cada fornecedor. Se nem o processamento de texto da Anthropic nem o da OpenAI estiver configurado e o processamento aprovado do Gemini estiver disponível, o Gemini poderá gerar o texto da cena. O Celeste pode usar a versão no aparelho quando um serviço falhar ou uma resposta não puder ser usada com segurança.',
      },
    ],
  },
  {
        title: { en: 'Subscription on iPhone', pt: 'Assinatura no iPhone' },
    paragraphs: [
      {
        en: 'On iPhone, Celeste requires a subscription after onboarding. There are two plans, annual and monthly, and both start with a 7-day free trial when Apple offers the trial to your account. The price, the billing period and the trial are shown on the purchase screen before you confirm.',
        pt: 'No iPhone, o Celeste exige uma assinatura depois do questionário inicial. Há dois planos, anual e mensal, e os dois começam com um teste grátis de 7 dias quando a Apple oferece o teste para a sua conta. O preço, o período de cobrança e o teste aparecem na tela de compra antes de você confirmar.',
      },
      {
        en: 'Payment is charged to your Apple account when you confirm the purchase or, if there is a free trial, when the trial ends. The subscription renews automatically at the end of each period unless you cancel at least 24 hours before the renewal. To cancel, open Settings > your name > Subscriptions on your iPhone. Canceling stops the next renewal, and you keep access until the end of the period already paid. Deleting the app does not cancel the subscription.',
        pt: 'A cobrança é feita na sua conta da Apple quando você confirma a compra ou, se houver teste grátis, quando o teste termina. A assinatura renova automaticamente ao fim de cada período, a menos que você cancele até 24 horas antes da renovação. Para cancelar, abra Ajustes > seu nome > Assinaturas no iPhone. Cancelar interrompe a próxima renovação, e você mantém o acesso até o fim do período já pago. Apagar o app não cancela a assinatura.',
      },
      {
        en: 'Billing and refunds are handled by Apple. Celeste does not see or store your card details and cannot issue a refund itself: refund requests go to Apple, at reportaproblem.apple.com.',
        pt: 'A cobrança e o reembolso são feitos pela Apple. O Celeste não vê nem guarda os dados do seu cartão e não consegue reembolsar por conta própria: o pedido de reembolso é feito à Apple, em reportaproblem.apple.com.',
      },
      {
        en: 'The website and the Android app are free in this version: nothing is charged there. The subscription unlocks the app on iPhone and does not guarantee any result, as stated in No guaranteed outcome.',
        pt: 'O site e o app de Android são gratuitos nesta versão: nada é cobrado neles. A assinatura libera o uso do app no iPhone e não garante nenhum resultado, como diz a seção Sem promessa de resultado.',
      },
    ],
  },
  {
    title: { en: 'Availability and changes', pt: 'Disponibilidade e mudanças' },
    paragraphs: [
      {
        en: 'Features may change while Celeste is being developed, and uninterrupted availability cannot be guaranteed. Material changes to data use, payments or community features must be presented before they take effect.',
        pt: 'Os recursos podem mudar enquanto o Celeste está em desenvolvimento, e não é possível garantir disponibilidade sem interrupções. Mudanças relevantes no uso de dados, pagamentos ou comunidade deverão ser apresentadas antes de entrarem em vigor.',
      },
    ],
  },
];
