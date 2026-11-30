// Biblioteca gravada da sessão de 7 minutos (lote 1, spec 9): toca para TODAS as pessoas, na voz da narradora
// escolhida. Nunca cita o desejo dela (quem cita é a voz pessoal do dia). pt e en escritos para o ouvido, nenhum é
// tradução do outro; pt sem marca de gênero (vale para quem ouve e para as 6 vozes).
// As pausas `<break time="Xs" />` contam no teto e na conta da ElevenLabs. Mudar um texto obriga a gravar de novo.
// Conferido por scripts/verificar-biblioteca-sessao.js.
export const SESSION_LIBRARY_LIMITS = {
  abertura: 600,
  viagem: 850,
  encerramento: 300,
  respiro: 250,
  ponte_cena: 70,
  ponte_afirmacoes: 70,
  repita: 40,
};

export const SESSION_LIBRARY_COUNTS = {
  abertura: 3,
  viagem: 3,
  encerramento: 3,
  respiro: 2,
  ponte_cena: 2,
  ponte_afirmacoes: 2,
  repita: 3,
};

export const SESSION_LIBRARY_MAX_CHARS_PER_COMBO = 6150; // × 12 combinações (6 vozes × pt/en) = 73.800

export const SESSION_LIBRARY = {
  // acolhida + 4 respirações contadas em voz alta (~60 s)
  abertura: [
    {
      pt: `Que bom ter você aqui. Durante estes minutos, ninguém precisa de nada de você. Feche os olhos, se quiser, e deixe os ombros descerem. Vamos respirar quatro vezes, sem pressa. Um. Inspire pelo nariz… devagar… e solte pela boca. <break time="2s" /> Dois. O ar entra fresco… e sai levando um pouco do cansaço. <break time="2s" /> Três. Inspire mais fundo… e solte, como quem pousa uma sacola pesada no chão. <break time="2s" /> Quatro. A última… e solte tudo. <break time="2s" /> Veja o que você acabou de fazer: parou o mundo por alguns minutos para cuidar de você. Isso tem valor.`,
      en: `Hi. I'm glad you're here. For the next few minutes, nobody needs anything from you. Close your eyes if that feels good, and let your shoulders drop. We'll take four slow breaths together. One. Breathe in through your nose… slowly… and out through your mouth. <break time="2s" /> Two. Cool air in… and out goes a little of the tiredness. <break time="2s" /> Three. A deeper one… and let it go, like setting down a heavy bag. <break time="2s" /> Four. The last one… and let it all go. <break time="2s" /> Notice what you just did: you pressed pause on the world to take care of yourself. That counts.`,
    },
    {
      pt: `Seja qual for o dia que você teve, ele pode esperar do lado de fora agora. Acomode o corpo do jeito que ficar mais confortável e, se quiser, feche os olhos. Respire comigo. Inspire pelo nariz enquanto eu conto: um, dois, três, quatro. E solte pela boca, devagar. <break time="2s" /> De novo: um, dois, três, quatro… e solte. <break time="2s" /> Essa foi a segunda. A terceira, um pouco mais cheia… e deixe ir. <break time="2s" /> E a quarta, a mais lenta de todas… e solte. <break time="2s" /> O seu corpo sabe descansar. Ele só estava esperando você deixar. E você deixou.`,
      en: `Whatever kind of day it's been, it can wait outside for now. Get comfortable, any way your body likes, and close your eyes if you want. Breathe with me. In through your nose while I count: one, two, three, four. And out through your mouth, slowly. <break time="2s" /> Again: one, two, three, four… and out. <break time="2s" /> That's two. Number three, a little fuller… and let it go. <break time="2s" /> And four, the slowest of all… and release. <break time="2s" /> Your body knows how to rest. It was just waiting for you to let it. And you did.`,
    },
    {
      pt: `Você chegou. Feche os olhos, se quiser, e deixe o corpo pesar no lugar onde ele está. Aqui não existe nada para acertar, nem ninguém para agradar. Vou contar quatro respirações, de trás para frente. Quatro: inspire pelo nariz… e solte pela boca, num sopro longo. <break time="2s" /> Três: o peito se abre… e se solta. <break time="2s" /> Dois: o ar desce até a barriga… e sai devagar. <break time="2s" /> Um: a mais lenta de todas… e deixe ir. <break time="2.5s" /> Agora você está aqui por inteiro. Do jeito que você é, você merece estar aqui.`,
      en: `You made it. Close your eyes if you like, and let your body get heavy wherever it is right now. There's nothing to get right here, and no one to please. I'll count four breaths, backwards. Four: in through your nose… and a long breath out. <break time="2s" /> Three: let your chest open… and soften. <break time="2s" /> Two: breathe all the way down to your belly… and slowly out. <break time="2s" /> One: the slowest of all… and let it go. <break time="2.5s" /> Now you're fully here. Exactly as you are, you deserve to be here.`,
    },
  ],
  // visualização longa que cabe em qualquer desejo; autoestima: calor, reconhecimento, merecimento (~68 s)
  viagem: [
    {
      pt: `Imagine uma manhã sem pressa. A luz entra pela janela e esquenta devagar o seu rosto. Lá fora, um som baixinho, e você não precisa ir até ele. Olhe para as suas mãos. Essas mãos já seguraram tanta coisa: compromissos, gente querida, dias que pareciam pesados demais. E você continuou. Nem sempre alguém viu. Mas eu quero que você veja agora. <break time="2s" /> Coloque uma das mãos no peito. Sinta o calor dela. É o mesmo cuidado que você oferece a todo mundo, voltando para você. Você não precisa acertar tudo para merecer esse cuidado. Você merece porque é você. Agora traga para perto aquilo que você deseja. Não aperte, não cobre. Segure como quem segura uma xícara quente com as duas mãos, perto do peito. Querer isso não é exagero. É um jeito de dizer que a sua vida importa. Fique com essa sensação, no seu tempo.`,
      en: `Picture a slow morning. Light comes through the window and slowly warms your face. There's a soft sound somewhere outside, and you don't have to get up for it. Look down at your hands. These hands have held so much: plans, people you love, days that felt too heavy. And you kept going. Not everyone saw it. But I want you to see it now. <break time="2s" /> Rest one hand on your chest. Feel how warm it is. That's the same care you give everyone else, finally coming back to you. You don't have to get everything right to deserve it. You deserve it because you're you. Now bring close whatever you're longing for. Don't squeeze it, don't push. Hold it like a warm mug in both hands, close to your chest. Wanting this isn't asking too much. It's a way of saying your life matters. Stay with that feeling, as long as you like.`,
    },
    {
      pt: `Há um caminho de terra macia na sua frente, com árvores dos dois lados. O ar tem cheiro de chuva que acabou de passar. Cada passo seu é calmo. No fim do caminho, uma água parada, clara, e um banco de madeira. Sente-se. Alguém que você conhece bem chega e se senta ao seu lado: é você, alguns anos atrás, num dia difícil. Olhe para essa pessoa com carinho. Ela não sabia o que você sabe hoje. Teve medo, e mesmo assim seguiu em frente. <break time="2s" /> Diga a ela, em pensamento, aquilo que você precisava ouvir naquela época. Talvez: eu tenho orgulho de você. Talvez: você nunca foi demais. Talvez: você fez o que dava, e já era muito. Repare como essa pessoa respira melhor ao ouvir isso. E repare que você também. Tudo o que você atravessou trouxe você até este banco, até este momento, até o que você deseja hoje.`,
      en: `There's a path of soft earth in front of you, with trees on both sides. The air smells like rain that just stopped. Every step you take is easy. At the end of the path there's still, clear water, and a wooden bench. Sit down. Someone you know well comes and sits beside you: it's you, a few years ago, on a hard day. Look at that younger you with kindness. You didn't know then what you know now. You were scared, and you kept going anyway. <break time="2s" /> In your mind, say what you needed to hear back then. Maybe: I'm proud of you. Maybe: you were never too much. Maybe: you did what you could, and that was a lot. Notice how that younger you breathes a little easier. Notice that you do too. Everything you've been through brought you to this bench, to this moment, to what you want today.`,
    },
    {
      pt: `Você está num lugar aberto, no fim da tarde. Um campo amplo, a grama na altura dos tornozelos, o céu mudando de cor bem devagar. Sinta os pés firmes no chão, a terra morna embaixo deles. O vento passa pelo seu rosto, pelos seus braços, e não pede nada. Aqui ninguém está olhando, ninguém está medindo. Então, aos poucos, abra o peito. Deixe os ombros irem para trás. Levante um pouco o queixo. Repare quanto espaço o seu corpo ocupa quando você para de se encolher. <break time="2s" /> Talvez você tenha passado muito tempo baixando a própria voz para caber. Aqui, você cabe do seu tamanho. Você tem o direito de querer o que quer, de pedir, de ocupar espaço, sem pedir desculpas. O seu desejo não precisa de licença. Respire o ar desse campo e guarde no corpo esta sensação: de pé, com calma, do seu tamanho.`,
      en: `You're somewhere wide open, late in the afternoon. A big field, grass up to your ankles, the sky slowly changing color. Feel your feet steady on the ground, the earth warm beneath them. The wind moves across your face and your arms, and it asks nothing of you. No one's watching here. No one's keeping score. So, little by little, open your chest. Let your shoulders roll back. Lift your chin, just a bit. Notice how much room your body takes up when you stop shrinking. <break time="2s" /> Maybe you've spent a long time turning your voice down to fit in. Here, there's room for all of you. You're allowed to want what you want, to ask for it, to take up space, without apologizing. Your wish doesn't need permission. Breathe in this open air and let your body keep the feeling: standing tall, calm, with room for all of you.`,
    },
  ],
  // abrir os olhos e RESPONDER (falar ou escrever): a resposta faz a sessão seguinte (~20 s)
  encerramento: [
    {
      pt: `Devagar, mexa os dedos das mãos e dos pés. Quando quiser, abra os olhos. Antes de voltar para o resto do dia, me conte: o que ficou com você desta sessão? Fale ou escreva, do jeito que vier. Eu quero ouvir você. É da sua resposta que nasce a sessão de amanhã.`,
      en: `Slowly, wiggle your fingers and toes. Open your eyes whenever you're ready. Before you head back into your day, tell me: what's staying with you from this? Say it out loud or write it down, however it comes. I want to hear from you. Your answer is what tomorrow's session is made of.`,
    },
    {
      pt: `Vá voltando aos poucos. Sinta o peso do corpo, o ar no rosto. Abra os olhos no seu tempo. Agora é a sua vez de falar: como você está, de verdade, neste momento? Pode ser uma palavra só. Diga em voz alta ou escreva. O que você disser vira o começo da próxima sessão.`,
      en: `Come back little by little. Feel the weight of your body, the air on your face. Open your eyes in your own time. Now it's your turn: how are you, really, right now? One word is enough. Say it or type it. Whatever you share becomes the start of your next session.`,
    },
    {
      pt: `Respire fundo mais uma vez e abra os olhos devagar. Olhe em volta. Você ficou até o fim, e isso diz muito sobre você. Me conte uma coisa, falando ou escrevendo: o que você fez nos últimos dias, por menor que seja, que merece ser lembrado? Amanhã, eu começo por aí.`,
      en: `Take one more deep breath, and slowly open your eyes. Look around you. You stayed all the way to the end, and that says a lot about you. Tell me one thing, out loud or in writing: what's something you did lately, however small, that deserves to be noticed? Tomorrow, I'll start right there.`,
    },
  ],
  // um ciclo de respiração guiado, para completar o tempo (~18 s)
  respiro: [
    {
      pt: `Vamos fazer uma pausa para respirar. Inspire pelo nariz, contando comigo: um, dois, três, quatro. Segure um instante. <break time="1.5s" /> Agora solte pela boca, bem devagar, até o fim. <break time="2s" /> Sinta o corpo um pouco mais leve.`,
      en: `Let's pause for a breath. In through your nose, counting with me: one, two, three, four. Hold it for a moment. <break time="1.5s" /> Then let it out through your mouth, slowly, all the way. <break time="2s" /> Feel your body get a little lighter.`,
    },
    {
      pt: `Mais uma respiração, só para você. Encha o peito devagar, como quem sente o cheiro de uma coisa boa… <break time="1.5s" /> e deixe o ar sair pela boca, sem pressa. <break time="2s" /> Os ombros descem. A testa se solta. Fique aqui mais um pouco.`,
      en: `One more breath, just for you. Fill your chest slowly, like smelling something lovely… <break time="1.5s" /> and let the air out through your mouth, no rush. <break time="2s" /> Shoulders drop. Your forehead softens. Stay here a little longer.`,
    },
  ],
  ponte_cena: [
    { pt: `Entre na sua cena, devagar. Deixe que ela chegue até você.`, en: `Step into your scene. Let it come to you.` },
    { pt: `Esta é a sua cena. Ouça como quem volta para casa.`, en: `This is your scene. Listen like you're coming home.` },
  ],
  ponte_afirmacoes: [
    { pt: `Três frases para você. Ouça cada uma e depois diga comigo.`, en: `Three lines, just for you. Listen, then say them with me.` },
    { pt: `Chegou a vez das suas afirmações. Receba cada uma com calma.`, en: `Here come your affirmations. Let each one land, slowly.` },
  ],
  repita: [
    { pt: `Diga comigo.`, en: `Say it with me.` },
    { pt: `Mais uma vez, mais devagar.`, en: `Once more, slower.` },
    { pt: `Repita baixinho comigo.`, en: `Whisper it with me.` },
  ],
};

export const libraryClipId = (segment, index) => `b_${segment}_${index + 1}`;
