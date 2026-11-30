const { interpretSelfDescription } = require('./selfDescription');
const { homeInLanguage, isNonInformativeProfileAnswer } = require('./profileSemantics');
// Local generator v3 (1.0.3, spec 2026-11-30 section 8): visions with no fixed framing, each opening its own way,
// 110-160 words, copy of warmth and worth inside honest enchantment. Suites born earlier keep their generator
// (utils/personalJourney.js: v1 and v2 are frozen files). Every suite keeps the first generator's image directions, so
// the same answers keep the same image briefs (they key the paid journey images).
const frozen = require('./personalContentSuiteV1');

const { JOURNEY_CATEGORIES, JOURNEY_SUITE_VERSION, itemKey } = frozen;
const VISION_WORDS = [110, 160];
// Room for the server's old frame under its 1.200 cut (format 1 validators and the app's 1.200 trims until Task 12).
const VISION_MAX_CHARS = 1150;
const countWords = (text) => text.split(/\s+/).filter(Boolean).length;

function clean(value, max = 400) {
  const source = Array.isArray(value) ? value.join(', ') : value;
  return typeof source === 'string'
    ? source
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : '';
}

function informative(value, max) {
  const text = clean(value, max);
  return text && !isNonInformativeProfileAnswer(text) ? text : '';
}

function trimSentence(value, max = 150) {
  return informative(value, max).replace(/[.!?;,:\-\s]+$/g, '');
}

// "Na praia ou no litoral" → "na praia ou no litoral"; an acronym ("TI", "UX") or the English "I" stays as written.
function lowerFirst(value) {
  const text = clean(value);
  if (!text || /^(\p{Lu}{2}|I\b)/u.test(text)) return text;
  return text.charAt(0).toLocaleLowerCase() + text.slice(1);
}

function stableHash(value) {
  let hash = 2166136261;
  for (const character of String(value || '')) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  // FNV alone leaves the low bits (what `% 4` reads) badly mixed: one phrasing of four came first in 8% of the
  // suites, another in 33%. murmur3's finalizer evens them out.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

function choose(values, seed) {
  return values[stableHash(seed) % values.length];
}

// The same answers always give the same order; different answers, a different one.
function shuffled(values, seed) {
  const output = [...values];
  for (let index = output.length - 1; index > 0; index -= 1) {
    const other = stableHash(`${seed}|${index}`) % (index + 1);
    [output[index], output[other]] = [output[other], output[index]];
  }
  return output;
}

// The place chips are stored capitalized ("Na praia ou no litoral"); a city keeps its capital letter.
function placeInSentence(value) {
  return /^(Onde|Em|Na|No|Viajando|Where|In|By|Traveling)\b/.test(value) ? lowerFirst(value) : value;
}

// "Where I live now, but better" is not an imagined elsewhere: it is where she lives.
const HERE_CHIPS = new Set(['onde moro hoje, mas do meu jeito', 'where i live now, but better']);

// The work chips are stored as her answer phrase and only some describe a job; free text describes her job unless it
// says she studies, is between jobs, retired or not working. Each kind has its own sentences, so "a aposentadoria" or
// "Não trabalho" never reads as a job.
const WORK_KINDS = {
  'um emprego em uma empresa': 'employee',
  'a job at a company': 'employee',
  'trabalho autônomo ou freelancer': 'freelance',
  'freelance or self-employed work': 'freelance',
  'a construção do meu próprio negócio': 'business',
  'building a business': 'business',
  'meus estudos': 'study',
  studying: 'study',
  'o cuidado da casa ou da família': 'care',
  'caring for my home or family': 'care',
  'uma transição de carreira': 'transition',
  'a career transition': 'transition',
  'a aposentadoria': 'retired',
  retirement: 'retired',
};

function workKind(work) {
  if (!work) return '';
  const chip = WORK_KINDS[work.toLocaleLowerCase()];
  if (chip) return chip;
  if (/\b(estudante|student)\b/i.test(work)) return 'study';
  if (/desempregad|sem emprego|sem trabalho|procurando (um )?(emprego|trabalho)|entre (um )?trabalhos?|unemployed|out of work|between jobs|looking for (a )?(job|work)/i.test(work)) {
    return 'transition';
  }
  if (/aposentad|retired/i.test(work)) return 'retired';
  // "Não trabalho (no momento)", "I don't work", "not working": no job to quote
  return /\bn[aã]o (trabalho|estou trabalhando)\b|\b(don['’]?t|do not) work\b|\bnot (currently )?working\b/i.test(work) ? 'transition' : 'job';
}

function profileFacts(profile, lang) {
  const source = profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : {};
  const self = interpretSelfDescription(informative(source.aboutYou, 400), lang);
  const homeAnswer = trimSentence(source.dreamHome, 100);
  const homeChip = homeInLanguage(homeAnswer, lang);
  const dreamPlace = trimSentence(source.dreamLocation, 100);
  const here = HERE_CHIPS.has(dreamPlace.toLocaleLowerCase());
  const work = trimSentence(source.work, 120);
  const listed = (key) => (Array.isArray(source[key]) ? source[key].filter(Boolean).length : 0);
  // Her own words go in quotes exactly as she wrote them (no lowercasing: "TI" and "I want" stay right).
  return {
    why: trimSentence(source.whyMatters, 180),
    obstacle: trimSentence(source.obstacle, 120),
    // the place she imagines; where she lives today (city) is never presented as imagined
    dreamPlace: here ? '' : placeInSentence(dreamPlace),
    city: trimSentence(source.city, 100),
    here,
    homeChip,
    homeText: homeChip ? '' : homeAnswer,
    work,
    workKind: workKind(work),
    partner: trimSentence(source.partnerDesire, 150),
    // only whether people matter to her: their names never enter these texts
    lovedOnes: listed('kids') + listed('people') > 0,
    selfAffirmation: self ? self.affirmationFragment : '',
    selfStory: self ? self.storyFragment : '',
  };
}

const WORK_STORY = {
  pt: {
    job: [
      (f) => `Aquilo que você contou do seu trabalho, “${f.work}”, deixa de ser só tarefa e vira assinatura.`,
      (f) => `O que você já faz hoje — “${f.work}” — ganha clareza e espaço para crescer.`,
    ],
    employee: [
      () => 'O trabalho na empresa deixa de ser só tarefa e passa a ter a sua assinatura.',
      () => 'No emprego de hoje, o que você entrega ganha clareza e espaço para crescer.',
    ],
    freelance: [
      () => 'No seu trabalho autônomo, cada entrega leva a sua assinatura.',
      () => 'Os clientes que você atende passam a reconhecer o seu jeito de trabalhar.',
    ],
    business: [
      () => 'O negócio que você está construindo ganha forma, um passo de cada vez.',
      () => 'Cada decisão no seu próprio negócio fica mais clara e mais sua.',
    ],
    study: [
      () => 'Os seus estudos deixam de ser só obrigação e viram caminho.',
      () => 'O que você aprende nos estudos começa a ter uso e sentido.',
    ],
    care: [
      () => 'O cuidado que você dedica à casa e à família é reconhecido como trabalho de verdade.',
      () => 'Cuidar da casa e da família ganha apoio, espaço e tempo para você também.',
    ],
    transition: [
      () => 'A transição que você está vivendo ganha um próximo passo claro.',
      () => 'Entre um trabalho e outro, o que você já sabe fazer continua sendo seu.',
    ],
    retired: [
      () => 'Na aposentadoria, o que você sabe fazer encontra novos usos, no seu ritmo.',
      () => 'O tempo livre da aposentadoria vira espaço para projetos com a sua cara.',
    ],
  },
  en: {
    job: [
      (f) => `What you shared about your work, “${f.work}”, stops being just tasks and becomes your signature.`,
      (f) => `What you already do — “${f.work}” — gains clarity and room to grow.`,
    ],
    employee: [
      () => 'Your job at the company stops being just tasks and starts to carry your signature.',
      () => 'In the job you have today, what you deliver gains clarity and room to grow.',
    ],
    freelance: [
      () => 'In your freelance work, every delivery carries your signature.',
      () => 'The clients you serve start to recognize the way you work.',
    ],
    business: [
      () => 'The business you are building takes shape, one step at a time.',
      () => 'Every decision in your own business becomes clearer and more yours.',
    ],
    study: [
      () => 'Your studies stop being just an obligation and become a path.',
      () => 'What you learn in your studies starts to have use and meaning.',
    ],
    care: [
      () => 'The care you give your home and family is recognized as real work.',
      () => 'Caring for your home and family gains support, room, and time for you too.',
    ],
    transition: [
      () => 'The transition you are going through gains a clear next step.',
      () => 'Between one job and the next, what you know how to do is still yours.',
    ],
    retired: [
      () => 'In retirement, what you know how to do finds new uses, at your own pace.',
      () => 'The free time of retirement becomes room for projects that look like you.',
    ],
  },
};

const workStory = (locale, index) => (f) => {
  const line = (WORK_STORY[locale][f.workKind] || [])[index];
  return line ? line(f) : '';
};

// Each area has its own titles and facts: her own answers come in quoted, a known chip as a phrase that fits the
// sentence. The rest of each vision lives in STORY.
const BANKS = {
  pt: {
    Love: {
      titles: [
        'Um amor que também é casa',
        'Reciprocidade no cotidiano',
        'Onde você pode ser você',
        'O afeto que cabe nos dias comuns',
        'Presença que se escolhe todo dia',
        'Amor sem plateia',
      ],
      facts: [
        (f) => (f.partner ? `Aquilo que você pediu numa parceria — “${f.partner}” — deixa de ser lista e vira convivência.` : ''),
        (f) => (f.partner ? `O que você disse buscar no amor, “${f.partner}”, cabe nos gestos simples do dia.` : ''),
        (f) => (f.partner ? 'Você reconhece na parceria as qualidades afetivas que escolheu como importantes.' : ''),
        (f) => (f.lovedOnes ? 'As pessoas que você ama fazem parte da cena, cada uma no seu lugar.' : ''),
      ],
    },
    Wealth: {
      titles: [
        'Prosperidade com sentido',
        'Margem para escolher',
        'Recursos com propósito',
        'Uma vida que cabe no que você valoriza',
        'Segurança para dizer sim',
        'Dinheiro a serviço da vida',
      ],
      facts: [
        (f) => (f.homeChip ? `A casa lembra a que você imaginou — ${f.homeChip} — com espaço para receber quem chega.` : ''),
        (f) => (f.homeChip ? `Há algo da casa que você escolheu, ${f.homeChip}, no jeito como o espaço acolhe a rotina.` : ''),
        (f) => (f.homeText ? `A casa lembra a que você descreveu, “${f.homeText}”, com espaço para receber quem chega.` : ''),
        (f) => (!f.homeChip && !f.homeText && f.dreamPlace ? `Você mora onde se imaginou morando — “${f.dreamPlace}” — e cada canto parece escolhido.` : ''),
        (f) => (!f.homeChip && !f.homeText && !f.dreamPlace && f.city ? `Sem mudar de cidade — “${f.city}” —, a casa ganha o seu jeito e cada canto parece escolhido.` : ''),
        (f) => (!f.homeChip && !f.homeText && !f.dreamPlace && !f.city && f.here ? 'Sem mudar de cidade, a casa ganha o seu jeito e cada canto parece escolhido.' : ''),
      ],
    },
    Career: {
      titles: [
        'Trabalho que tem a sua assinatura',
        'Autoria no que você entrega',
        'O valor do que você constrói',
        'Um ofício com espaço para respirar',
        'O crédito que é seu',
        'Competência com calma',
      ],
      facts: [workStory('pt', 0), workStory('pt', 1)],
    },
    Health: {
      titles: [
        'Um corpo tratado como aliado',
        'Cuidado que cabe no dia',
        'Energia sem cobrança',
        'O ritmo que o seu corpo pede',
        'Descanso como parte do caminho',
        'Cuidado sem guerra',
      ],
      facts: [
        (f) => (f.lovedOnes ? 'Sobra fôlego para estar presente com quem você ama.' : ''),
      ],
    },
    Confidence: {
      titles: [
        'A coragem de ocupar o próprio lugar',
        'Presença antes da certeza',
        'Sua voz na sala',
        'Firmeza sem armadura',
        'Um passo do tamanho possível',
        'Voz firme, coração calmo',
      ],
      facts: [],
    },
    Peace: {
      titles: [
        'Silêncio suficiente para se ouvir',
        'Um dia que cabe em você',
        'Atenção de volta para casa',
        'O ritmo mais humano',
        'Pausas que sustentam o dia',
        'Calma de verdade',
      ],
      facts: [
        (f) => (f.dreamPlace ? `A atmosfera lembra o lugar que você imagina, “${f.dreamPlace}”, onde a vida tem mais espaço.` : ''),
        (f) => (f.dreamPlace ? `Há um pouco do lugar que você descreveu, “${f.dreamPlace}”, no ar desse dia.` : ''),
        (f) => (!f.dreamPlace && f.city ? `Mesmo aí onde você mora, “${f.city}”, o dia encontra um canto de silêncio.` : ''),
        (f) => (!f.dreamPlace && f.city ? `No lugar onde você mora — “${f.city}” — as ruas conhecidas parecem menos apressadas.` : ''),
        (f) => (!f.dreamPlace && !f.city && f.here ? 'Mesmo aí onde você mora hoje, o dia encontra um canto de silêncio.' : ''),
      ],
    },
  },
  en: {
    Love: {
      titles: [
        'A love that also feels like home',
        'Reciprocity in ordinary days',
        'Where you can be yourself',
        'Affection that fits everyday life',
        'Presence chosen every day',
        'Love without an audience',
      ],
      facts: [
        (f) => (f.partner ? `What you asked for in a partnership — “${f.partner}” — stops being a list and becomes daily life.` : ''),
        (f) => (f.partner ? `What you said you seek in love, “${f.partner}”, lives in the simple gestures of the day.` : ''),
        (f) => (f.partner ? 'You recognize in the partnership the qualities you chose as important.' : ''),
        (f) => (f.lovedOnes ? 'The people you love are part of the scene, each in their own place.' : ''),
      ],
    },
    Wealth: {
      titles: [
        'Prosperity with meaning',
        'Room to choose',
        'Resources with a purpose',
        'A life that fits what you value',
        'Security to say yes',
        'Money in service of life',
      ],
      facts: [
        (f) => (f.homeChip ? `The home recalls the one you pictured — ${f.homeChip} — with room to welcome whoever arrives.` : ''),
        (f) => (f.homeChip ? `Something of the home you chose, ${f.homeChip}, lives in the way the space welcomes your routine.` : ''),
        (f) => (f.homeText ? `The home recalls the one you described, “${f.homeText}”, with room to welcome whoever arrives.` : ''),
        (f) => (!f.homeChip && !f.homeText && f.dreamPlace ? `You live where you pictured yourself living — “${f.dreamPlace}” — and every corner feels chosen.` : ''),
        (f) => (!f.homeChip && !f.homeText && !f.dreamPlace && f.city ? `Without changing cities — “${f.city}” — home takes on your way of living and every corner feels chosen.` : ''),
        (f) => (!f.homeChip && !f.homeText && !f.dreamPlace && !f.city && f.here ? 'Without changing cities, home takes on your way of living and every corner feels chosen.' : ''),
      ],
    },
    Career: {
      titles: [
        'Work that carries your signature',
        'Authorship in what you deliver',
        'The value of what you build',
        'A craft with room to breathe',
        'The credit that is yours',
        'Competence with calm',
      ],
      facts: [workStory('en', 0), workStory('en', 1)],
    },
    Health: {
      titles: [
        'A body treated as an ally',
        'Care that fits the day',
        'Energy without pressure',
        'The rhythm your body asks for',
        'Rest as part of the path',
        'Care without a fight',
      ],
      facts: [
        (f) => (f.lovedOnes ? 'There is breath left to be present with the people you love.' : ''),
      ],
    },
    Confidence: {
      titles: [
        'The courage to take up your place',
        'Presence before certainty',
        'Your voice in the room',
        'Steadiness without armor',
        'A step that fits',
        'Steady voice, calm heart',
      ],
      facts: [],
    },
    Peace: {
      titles: [
        'Enough quiet to hear yourself',
        'A day that fits you',
        'Attention coming home',
        'A more human rhythm',
        'Pauses that hold the day',
        'Real calm',
      ],
      facts: [
        (f) => (f.dreamPlace ? `The atmosphere recalls the place you imagine, “${f.dreamPlace}”, where life has more room.` : ''),
        (f) => (f.dreamPlace ? `A little of the place you described, “${f.dreamPlace}”, is in the air of this day.` : ''),
        (f) => (!f.dreamPlace && f.city ? `Even right where you live, “${f.city}”, the day finds a corner of quiet.` : ''),
        (f) => (!f.dreamPlace && f.city ? `Where you live — “${f.city}” — the familiar streets feel less hurried.` : ''),
        (f) => (!f.dreamPlace && !f.city && f.here ? 'Even right where you live now, the day finds a corner of quiet.' : ''),
      ],
    },
  },
};

// v3 (1.0.3): the vision is a moment she lives, with no fixed framing. Per area: openings (a full first sentence,
// each of a different kind: a moment of the day, a sound, something in her hands, a line someone says, a place; no
// two share their first three words across all areas), moments (what she does next), cores (what the area means,
// honestly), worth (recognition and worthiness as her own value, never tied to a result), closes (the honesty: a
// possibility, never a prediction, said differently in each area) and more (short extra moments, only when her few
// answers leave the vision under 110 words).
const STORY = {
  pt: {
    Love: {
      openings: [
        'Num fim de tarde comum, a porta se abre e alguém sorri só de ver você chegar.',
        'A chave gira na fechadura e, do outro lado, uma voz pergunta como foi o seu dia, com vontade de ouvir a resposta.',
        '“Fica mais um pouco”, alguém diz, e você percebe que não precisa inventar motivo para ficar.',
        'Suas mãos ajeitam a gola do casaco de alguém antes de sair, num gesto tão natural que ninguém comenta.',
        'O som de uma risada vem da sala, e você reconhece nele a sua casa.',
        'Na calçada, voltando a pé com alguém querido, vocês escolhem o caminho mais longo só para a conversa durar.',
        'Domingo de manhã, ninguém tem pressa, e o silêncio ao lado de quem você ama é confortável, não distante.',
      ],
      moments: [
        'Você conta uma coisa pequena do seu dia e vê que ela importa para alguém, sem precisar enfeitar nada.',
        'Há espaço para o seu cansaço e para a sua graça, e ninguém pede que você seja menos do que é.',
        'Você fala do que sente com a voz firme e calma, e a resposta vem com cuidado, não com defesa.',
        'O carinho circula nos dois sentidos: você oferece e também recebe, sem contar quem deu mais.',
      ],
      cores: [
        'Amor, aqui, não é cena de filme; é presença repetida, escuta de verdade e combinados que ninguém precisa cobrar.',
        'É um afeto que cabe numa noite qualquer da semana, com louça na pia e conversa boa, e é justamente por isso que parece real.',
        'Não se trata de achar alguém que complete você, e sim de dividir a vida com quem respeita o que você já é.',
        'Reciprocidade tem gosto de alívio: você pode baixar a guarda sem medo de se perder dentro da relação.',
      ],
      worth: [
        'Você merece um afeto que acolha quem você é hoje, sem pedir que você se encolha para caber.',
        'A ternura que você oferece aos outros também pode voltar para você, e aceitar isso não é egoísmo, é respeito por si.',
        'Seus limites não afastam quem ama você de verdade; eles mostram com clareza o quanto você se respeita.',
        'Antes de qualquer resposta de fora, você já vale o cuidado que procura, e isso não depende de ninguém confirmar.',
      ],
      closes: [
        'Não é promessa; é um retrato do amor que combina com você, para lembrar o que vale a pena cultivar.',
        'Guarde essa imagem como um lugar possível, não como previsão: ela ajuda a reconhecer o afeto que respeita você.',
        'Pode ser assim ou de outro jeito, e em qualquer caso o que você merece continua igual.',
      ],
      more: [
        'A conversa vai e volta sem esforço, e ninguém olha o relógio.',
        'Você repara em como os ombros descem quando se sente em casa ao lado de alguém.',
        'Até o silêncio tem calor, porque ninguém precisa preencher cada pausa.',
      ],
    },
    Wealth: {
      openings: [
        'No primeiro dia do mês, você abre o aplicativo do banco sem prender a respiração.',
        'A caneta risca o último item da lista de contas, e o som do papel é quase uma comemoração.',
        '“Pode deixar que essa eu pago”, você diz, e a frase sai leve, sem cálculo escondido.',
        'Sábado de manhã, você caminha pela feira escolhendo com calma, sem aquela conta apertada na cabeça.',
        'Uma notificação do banco chega e, desta vez, já existe um plano esperando por ela.',
        'Você fecha a porta de casa e passa a mão na parede, reparando em quanto daquele espaço foi escolhido por você.',
        'Na tela, a reserva que você começou com tão pouco já tem nome, número e propósito.',
      ],
      moments: [
        'Você decide para onde vai cada parte com a calma de quem conhece os próprios números e não tem medo deles.',
        'Sobra margem para um gosto pequeno e também para guardar, e as duas escolhas convivem sem culpa.',
        'Você diz sim ao que importa e não ao que só impressiona, e as duas respostas saem tranquilas.',
        'Você compara, pensa, espera um dia e decide, sem a pressa de quem compra para aliviar um aperto.',
      ],
      cores: [
        'Prosperidade, aqui, tem cara de folga: tempo, escolha e a tranquilidade de saber o que é seu e para que serve.',
        'Dinheiro não é vitrine nem placar; é ferramenta para sustentar a vida que você valoriza, com responsabilidade e generosidade.',
        'O conforto não vem de exibir, e sim de decisões pequenas e constantes que você toma mesmo quando ninguém está olhando.',
        'Cuidar dos recursos vira uma forma de cuidar de você, sem drama e sem promessa de enriquecer depressa.',
      ],
      worth: [
        'Você merece segurança e paz com o dinheiro, e esse merecimento não depende do saldo de hoje.',
        'A sua dedicação tem valor, e você pode tratar o próprio esforço com o respeito que ele sempre mereceu.',
        'Você não precisa se justificar por querer uma vida com folga; desejar cuidado não é ganância.',
        'Cada decisão consciente mostra alguém capaz de cuidar do que é seu, e isso já é motivo de orgulho.',
      ],
      closes: [
        'É uma cena possível, não uma previsão de números, e serve para iluminar a próxima escolha simples.',
        'Os meses de verdade têm surpresas; esta imagem oferece um jeito mais calmo de decidir, não uma certeza.',
        'Fica como possibilidade, um lugar para olhar sempre que precisar lembrar por que cuida do que tem.',
      ],
      more: [
        'Os números deixam de ser um susto e viram informação, só isso.',
        'Há uma calma nova no jeito como você olha para o fim do mês.',
        'Você percebe que tranquilidade também é uma forma de riqueza.',
      ],
    },
    Career: {
      openings: [
        'Alguém lê o que você fez e pergunta, com curiosidade, como você chegou àquela ideia.',
        'O último ajuste fica pronto, e você se afasta um passo para olhar, com o orgulho quieto de quem caprichou.',
        '“Isso tem a sua cara”, comentam, e você não desvia do elogio.',
        'De manhã cedo, antes de qualquer pedido chegar, você reserva uma hora para o que só você sabe fazer.',
        'O barulho das teclas para de repente: a frase que faltava apareceu, e ela é sua.',
        'Numa conversa difícil sobre trabalho, você explica o seu ponto com calma, e as pessoas escutam.',
        'A tarefa que parecia grande demais termina no meio da tarde, e ainda sobra fôlego para o resto do dia.',
      ],
      moments: [
        'Você reconhece no resultado as horas de dedicação que ninguém viu, e desta vez dá crédito a si.',
        'Você sabe por que faz o que faz e para quem, e isso deixa cada passo mais leve.',
        'Você pede ajuda quando precisa e oferece a sua quando pode, sem medo de parecer menos capaz.',
        'O que você aprendeu nos tropeços aparece agora como firmeza, não como cicatriz escondida.',
      ],
      cores: [
        'Competência, aqui, não é pressa de provar nada; é trabalho bem feito, limites claros e espaço para crescer.',
        'Crescer não exige virar outra pessoa: o que trouxe você até aqui continua valendo, só ganha mais espaço.',
        'Autoria é isso: colocar o seu jeito no que você entrega e assumir, sem pedir desculpas, que ele tem valor.',
        'Não há atalho mágico; há constância, conversas honestas e a decisão diária de levar o seu talento a sério.',
      ],
      worth: [
        'O valor do que você faz não começa quando alguém aplaude; ele já está nas horas de cuidado que você coloca em cada detalhe.',
        'Você merece ocupar espaço com o seu talento, sem diminuir o que sabe para deixar os outros confortáveis.',
        'Você pode se orgulhar do quanto já andou, inclusive dos desvios e das vezes em que recomeçou.',
        'A sua experiência conta, até a que não cabe num currículo, e você tem o direito de dizer isso em voz alta.',
      ],
      closes: [
        'Não é previsão de cargo nem de resultado; é um lugar para onde a sua confiança pode voltar.',
        'Escrita como convite, essa cena está aqui para lembrar o que você já sabe fazer quando a dúvida bater.',
        'A vida real pode ser diferente, e tudo bem: fica o lembrete de que o seu jeito de trabalhar merece espaço.',
      ],
      more: [
        'Você percebe que fez bem feito, e não precisa que ninguém confirme.',
        'O cansaço do fim da tarde vem acompanhado de uma satisfação calma.',
        'Cada detalhe resolvido carrega um pouco da sua paciência.',
      ],
    },
    Health: {
      openings: [
        'O despertador toca e, em vez de pular da cama num sobressalto, você se espreguiça devagar.',
        'Seus pés encontram o chão frio do banheiro, e você respira fundo antes de começar o dia.',
        'A luz do fim da tarde entra pela janela enquanto você alonga as costas no tapete da sala.',
        'Na caminhada de volta para casa, você repara no próprio passo, firme e sem pressa.',
        'O cheiro de comida feita em casa toma a cozinha, e você cozinha sem culpa e sem regra apertada.',
        '“Você está com uma cara boa”, alguém comenta, e você sabe que é o sono que você tem protegido.',
        'Às dez da noite, a tela já está desligada, e o corpo entende que é hora de descansar.',
      ],
      moments: [
        'Você escuta o corpo como escutaria alguém que ama: com atenção, sem bronca e sem pressa de resolver tudo.',
        'O movimento cabe na rotina real, do tamanho possível, e por isso continua.',
        'Você come, dorme e se move por cuidado, não por castigo, e essa gentileza muda o clima do dia inteiro.',
        'Nos dias de pouca disposição, você faz menos e não se culpa por isso.',
      ],
      cores: [
        'Saúde, aqui, não é perfeição nem número; é uma relação mais atenta com descanso, movimento e limites.',
        'O cuidado é pequeno e possível, por isso dura, e voltar a ele depois de um dia ruim faz parte do caminho.',
        'Não há guerra com o próprio corpo: há escuta, pausa e escolhas que você consegue sustentar.',
        'Cuidar de si não é luxo nem vaidade; é o que dá base para todo o resto que você ama.',
      ],
      worth: [
        'Você merece descanso sem ter que ganhá-lo com exaustão.',
        'O seu corpo merece gentileza hoje, exatamente como está, e não só depois de alguma mudança.',
        'Cuidar de você não tira nada de ninguém; é um jeito de honrar a vida que você carrega.',
        'Cada pausa que você se permite é uma forma de respeito, não de fraqueza.',
      ],
      closes: [
        'Nada aqui substitui cuidado profissional; é só um retrato do respeito que você pode ter consigo.',
        'Guarde essa cena como convite, não como meta: ela lembra que o cuidado começa pequeno.',
        'Isto não é promessa de saúde; é um gesto de carinho imaginado, para você voltar a ele sempre que o dia pesar.',
      ],
      more: [
        'Há tempo para respirar entre uma coisa e outra.',
        'Você percebe os sinais do corpo antes que eles precisem gritar.',
        'O dia tem pausas, e elas não parecem roubo de tempo.',
      ],
    },
    Confidence: {
      openings: [
        'Sua mão se levanta antes que a dúvida termine de falar, e a sua pergunta muda o rumo da conversa.',
        'Diante do espelho, ajeitando o cabelo antes de sair, você se olha com a gentileza que daria a uma amiga.',
        '“Prefiro de outro jeito”, você diz, e o mundo continua de pé.',
        'A porta da sala está entreaberta, e você entra sem pedir desculpas por ocupar espaço.',
        'O telefone toca com aquela ligação que você vinha adiando, e você atende com a voz firme.',
        'No meio de um grupo em que quase todo mundo fala alto, você escolhe falar no seu tom, e a sala se vira para ouvir.',
        'Você aperta “enviar” na mensagem que estava guardada havia semanas.',
      ],
      moments: [
        'O coração ainda acelera um pouco, e você segue assim mesmo, porque o medo pode vir junto sem tomar o volante.',
        'Você se apoia no que já atravessou, e lembrar disso deixa os ombros mais firmes.',
        'Você não ensaia a frase mil vezes; confia que, se tropeçar, encontra o chão no meio dela.',
        'Você aceita um elogio sem diminuí-lo, só com um obrigado tranquilo.',
      ],
      cores: [
        'Confiança, aqui, não é ser impecável; é agir com presença antes de ter todas as respostas.',
        'Firmeza não precisa de armadura: dá para falar com gentileza e clareza ao mesmo tempo.',
        'Coragem é um passo do tamanho possível, repetido até ficar familiar, sem esperar a certeza completa.',
        'O que os outros pensam continua existindo, mas deixou de decidir por você.',
      ],
      worth: [
        'A sua voz importa, mesmo quando treme, e você tem direito ao espaço que ocupa.',
        'Você não precisa conquistar o próprio lugar com perfeição; ter lugar no mundo não depende de nota.',
        'Tudo o que você viveu até aqui mostra uma força que não precisa de plateia para ser verdadeira.',
        'Você pode se tratar com o mesmo respeito que oferece a quem admira.',
      ],
      closes: [
        'É um ensaio possível, não uma profecia, para lembrar o seu tamanho real quando a insegurança crescer.',
        'Fica como convite: um gesto de cada vez, no seu tempo, sem precisar virar outra pessoa.',
        'Ninguém sabe como cada conversa vai terminar; esta cena só lembra que a sua voz tem lugar nela.',
      ],
      more: [
        'O medo fala, mas você escolhe o que fazer com o que ele diz.',
        'A postura muda: o queixo sobe um pouco, os ombros descem.',
        'Você se surpreende com a calma que encontra dentro de si nesse momento.',
      ],
    },
    Peace: {
      openings: [
        'Começa a chover de mansinho, e você desliga o que não precisa estar ligado.',
        'Com o celular esquecido numa gaveta, a tarde se estica e ninguém reclama.',
        'Do lado de fora, um vizinho varre a calçada, e esse barulho simples soa como companhia.',
        'À noite, você apaga a luz sem uma lista girando na cabeça.',
        'O vento mexe a cortina devagar, e você acompanha o movimento com os olhos, sem pressa de levantar.',
        '“Pode descansar, deixa comigo”, alguém diz, e você aceita.',
        'Num banco de praça, no meio da tarde, você observa as pessoas passarem e não sente que está perdendo tempo.',
      ],
      moments: [
        'A respiração encontra um compasso mais lento, e os pensamentos chegam um de cada vez, sem atropelo.',
        'Você sabe distinguir o que é urgente do que é só barulho, e escolhe o que merece a sua atenção.',
        'Você deixa uma mensagem para depois sem culpa, porque nem tudo precisa de resposta agora.',
        'O corpo solta o peso dos ombros, e o dia inteiro fica mais espaçoso.',
      ],
      cores: [
        'Paz, aqui, não é ausência de problema; é poder voltar ao próprio centro, proteger a atenção e escolher o que segue com você.',
        'A calma não espera a vida ficar perfeita: ela aparece quando você para de carregar o que não é seu.',
        'Silêncio, nesse dia, não é vazio; é o lugar onde você ouve o que realmente quer.',
        'Nada ao redor precisa parar para você ficar bem; a quietude vem de dentro e vai junto.',
      ],
      worth: [
        'A pausa não precisa esperar tudo ficar pronto: ela cabe agora, do jeito que você está.',
        'A sua paz importa tanto quanto as necessidades de quem você ama, e protegê-la é um ato de cuidado.',
        'Você pode dizer não ao excesso sem achar que está devendo algo a alguém.',
        'A sua pausa não precisa de autorização: você tem o direito de respirar no seu tempo.',
      ],
      closes: [
        'É uma possibilidade tranquila para visitar sempre que o mundo ficar barulhento, sem prazo e sem cobrança.',
        'Fica como lembrete, sem cobrança nenhuma: um dia mais calmo começa num minuto de atenção.',
        'Ninguém controla todos os dias; esta imagem só mostra que a quietude também cabe na sua vida.',
      ],
      more: [
        'Neste minuto, nada nem ninguém está esperando algo de você.',
        'O tempo parece mais largo, e você não tem pressa de preenchê-lo.',
        'Você escuta a própria respiração e, por um instante, isso basta.',
      ],
    },
  },
  en: {
    Love: {
      openings: [
        'On an ordinary evening, the door opens and someone smiles just because you walked in.',
        'Your key turns in the lock, and on the other side a voice asks how your day went and actually waits for the answer.',
        '“Stay a little longer,” someone says, and you realize you do not need an excuse to stay.',
        'Your hands straighten someone’s collar before they head out, a gesture so natural that neither of you mentions it.',
        'Laughter drifts in from the living room, and you recognize your home in it.',
        'Walking home with someone dear, you both choose the long way just so the conversation lasts.',
        'Sunday morning, nobody is in a hurry, and the quiet beside the people you love feels warm, not distant.',
      ],
      moments: [
        'You mention something small from your day and see that it matters to someone, without having to dress it up.',
        'There is room for your tiredness and for your humor, and nobody asks you to be less than you are.',
        'You say what you feel in a calm, steady voice, and the answer comes with care instead of defense.',
        'Affection moves both ways: you give and you receive, and nobody keeps score.',
      ],
      cores: [
        'Love here is not a movie scene; it is presence that repeats, real listening, and agreements no one has to chase.',
        'It is an affection that fits an ordinary weeknight, dishes in the sink and a good conversation, and that is exactly why it feels real.',
        'It is not about finding someone to complete you, but about sharing life with people who respect who you already are.',
        'Reciprocity feels like relief: you can lower your guard without fear of losing yourself in the relationship.',
      ],
      worth: [
        'You deserve an affection that welcomes who you are today, without asking you to shrink to fit.',
        'The tenderness you give others can come back to you too, and accepting it is not selfish; it is self-respect.',
        'Your boundaries do not push away the people who truly love you; they show how clearly you respect yourself.',
        'Before any answer from outside, you are already worth the care you are looking for, and no one needs to confirm it.',
      ],
      closes: [
        'It is not a promise; it is a portrait of a love that suits you, to remind you what is worth growing.',
        'Keep this picture as a possible place, not a forecast: it helps you recognize the affection that respects you.',
        'It may unfold like this or differently, and either way, what you deserve stays the same.',
      ],
      more: [
        'The conversation moves back and forth with no effort, and no one checks the time.',
        'You notice how your shoulders drop when you feel at home beside someone.',
        'Even the silence is warm, because nobody needs to fill every pause.',
      ],
    },
    Wealth: {
      openings: [
        'On the first of the month, you open your banking app without holding your breath.',
        'Your pen crosses off the last bill on the list, and the scratch of it sounds almost like a celebration.',
        '“Let me get this one,” you say, and the words come out light, with no hidden math behind them.',
        'Saturday morning, you wander through the market choosing slowly, without that tight sum running in your head.',
        'A notification from the bank arrives, and this time there is already a plan waiting for it.',
        'You close your front door and run a hand along the wall, noticing how much of this space you chose.',
        'On the screen, the savings you started with so little now have a name, a number, and a purpose.',
      ],
      moments: [
        'You decide where each part goes with the calm of knowing your own numbers and not being afraid of them.',
        'There is room for a small treat and for saving too, and both choices sit together without guilt.',
        'You say yes to what matters and no to what only impresses, and both answers come easily.',
        'You compare, think it over, wait a day, and decide, without the rush of buying to ease a tight feeling.',
      ],
      cores: [
        'Prosperity here looks like breathing room: time, choice, and the calm of knowing what is yours and what it is for.',
        'Money is not a showcase or a scoreboard; it is a tool for sustaining the life you value, with responsibility and generosity.',
        'Comfort does not come from display but from small, steady decisions you make even when nobody is watching.',
        'Looking after your resources becomes a way of looking after yourself, with no drama and no promise of getting rich fast.',
      ],
      worth: [
        'You deserve security and peace around money, and that worth does not depend on today’s balance.',
        'Your dedication has value, and you can treat your own effort with the respect it has always deserved.',
        'You do not have to justify wanting a life with some room in it; wanting care is not greed.',
        'Every conscious decision shows someone capable of looking after what is theirs, and that is already something to be proud of.',
      ],
      closes: [
        'It is a possible scene, not a forecast of numbers, and it can light up the next simple choice.',
        'Real months bring surprises; this picture offers a calmer way to decide, not a certainty.',
        'Let it stay a possibility, a place to look whenever you need to remember why you take care of what you have.',
      ],
      more: [
        'The numbers stop being a scare and become information, nothing more.',
        'There is a new calm in the way you look at the end of the month.',
        'You notice that peace of mind is also a kind of wealth.',
      ],
    },
    Career: {
      openings: [
        'Someone reads what you made and asks, curious, how you came up with that idea.',
        'The last adjustment is done, and you step back to look at it with the quiet pride of someone who took care.',
        '“This has your touch all over it,” someone says, and you do not brush the compliment away.',
        'Early in the morning, before any request arrives, you set aside an hour for what only you know how to do.',
        'The tapping of the keys stops all at once: the sentence you were missing has arrived, and it is yours.',
        'In a hard conversation about work, you explain your point calmly, and people listen.',
        'The task that seemed too big is finished by mid-afternoon, and you still have energy for the rest of the day.',
      ],
      moments: [
        'You recognize in the result the hours of care nobody saw, and this time you give yourself the credit.',
        'You know why you do what you do and for whom, and that makes every step lighter.',
        'You ask for help when you need it and offer yours when you can, without fear of looking less capable.',
        'What you learned from your stumbles now shows up as steadiness, not as a hidden scar.',
      ],
      cores: [
        'Competence here is not a rush to prove anything; it is good work, clear limits, and room to grow.',
        'Growing does not require becoming someone else: what brought you here still counts, it just gets more room.',
        'Authorship is this: putting your own way into what you make and owning, without apology, that it has value.',
        'There is no magic shortcut; there is consistency, honest conversations, and the daily decision to take your talent seriously.',
      ],
      worth: [
        'The value of what you do does not begin when someone applauds; it is already in the hours of care you put into every detail.',
        'You deserve to take up space with your talent, without shrinking what you know to keep others comfortable.',
        'You can be proud of how far you have come, including the detours and the times you started over.',
        'Your experience counts, including the parts that never fit on a résumé, and you have every right to say so out loud.',
      ],
      closes: [
        'It is not a forecast of a title or a result; it is a place your confidence can come back to.',
        'Written as an invitation, this scene is here to remind you of what you already know how to do whenever doubt knocks.',
        'Real life may look different, and that is fine: what stays is the reminder that your way of working deserves room.',
      ],
      more: [
        'You can tell you did it well, and you do not need anyone to confirm it.',
        'The tiredness at the end of the afternoon comes with a calm kind of satisfaction.',
        'Every detail you solved carries a little of your patience.',
      ],
    },
    Health: {
      openings: [
        'The alarm goes off and, instead of jumping out of bed in a fright, you stretch slowly.',
        'Your feet find the cool bathroom floor, and you take a deep breath before the day begins.',
        'Late-afternoon light comes through the window while you stretch your back on the living-room rug.',
        'On the walk home, you notice your own stride, steady and unhurried.',
        'The smell of home cooking fills the kitchen, and you cook without guilt or strict rules.',
        '“You look rested,” someone says, and you know it is the sleep you have been protecting.',
        'By ten at night the screen is off, and your body understands it is time to rest.',
      ],
      moments: [
        'You listen to your body the way you would listen to someone you love: closely, without scolding, without rushing to fix everything.',
        'Movement fits your real routine, sized to what is possible, and that is why it lasts.',
        'You eat, sleep, and move out of care, not punishment, and that kindness changes the feel of the whole day.',
        'On low-energy days, you do less and do not blame yourself for it.',
      ],
      cores: [
        'Health here is neither perfection nor a number; it is a more attentive relationship with rest, movement, and limits.',
        'The care is small and doable, so it lasts, and coming back to it after a bad day is part of the way.',
        'There is no war with your own body: there is listening, pausing, and choices you can sustain.',
        'Taking care of yourself is not a luxury or vanity; it is the ground for everything else you love.',
      ],
      worth: [
        'You deserve rest without having to earn it through exhaustion.',
        'Your body deserves kindness today, exactly as it is, not only after some change.',
        'Caring for yourself takes nothing away from anyone; it is a way of honoring the life you carry.',
        'Every pause you allow yourself is a form of respect, not weakness.',
      ],
      closes: [
        'Nothing here replaces professional care; it is only a picture of the respect you can have for yourself.',
        'Keep this scene as an invitation, not a goal: it is a reminder that care starts small.',
        'This is not a promise of health; it is a moment of imagined kindness to come back to whenever the day feels heavy.',
      ],
      more: [
        'There is time to breathe between one thing and the next.',
        'You notice your body’s signals before they need to shout.',
        'The day has pauses, and they do not feel like stolen time.',
      ],
    },
    Confidence: {
      openings: [
        'Your hand goes up before doubt finishes talking, and your question shifts the whole conversation.',
        'In front of the mirror, fixing your hair before you leave, you look at yourself with the kindness you would give a friend.',
        '“I would rather do it another way,” you say, and the world keeps turning.',
        'The door to the room is half open, and you walk in without apologizing for taking up space.',
        'The phone rings with the call you had been putting off, and you answer in a steady voice.',
        'In a group where almost everyone talks loudly, you choose to speak in your own tone, and the room turns to hear you.',
        'You press send on the message that had been waiting for weeks.',
      ],
      moments: [
        'Your heart still speeds up a little, and you keep going anyway, because fear can come along without taking the wheel.',
        'You lean on what you have already come through, and remembering it steadies your shoulders.',
        'You do not rehearse the sentence a thousand times; you trust that if you stumble, you can find your footing mid-sentence.',
        'You accept a compliment without shrinking it, with a simple, easy thank you.',
      ],
      cores: [
        'Confidence here is not being flawless; it is acting with presence before you have every answer.',
        'Steadiness does not need armor: you can speak with kindness and clarity at the same time.',
        'Courage is a step that fits, repeated until it feels familiar, without waiting for complete certainty.',
        'What other people think still exists, but it no longer decides for you.',
      ],
      worth: [
        'Your voice matters, even when it shakes, and you have a right to the space you take up.',
        'You do not have to earn your place through perfection; having a place in the world is not graded.',
        'Everything you have lived through so far shows a strength that needs no audience to be real.',
        'You can treat yourself with the same respect you offer the people you admire.',
      ],
      closes: [
        'It is a possible rehearsal, not a prophecy, to remind you of your real size when insecurity grows loud.',
        'Let it stand as an invitation: one gesture at a time, at your own speed, without becoming someone else.',
        'Nobody knows how each conversation will end; this scene only reminds you that your voice belongs in it.',
      ],
      more: [
        'Fear speaks, but you choose what to do with what it says.',
        'Your posture shifts: your chin lifts a little, your shoulders drop.',
        'You are surprised by the calm you find inside yourself in that moment.',
      ],
    },
    Peace: {
      openings: [
        'It starts to rain softly, and you switch off whatever does not need to be on.',
        'With your phone forgotten in a drawer, the afternoon stretches out and nobody complains.',
        'Outside, a neighbor sweeps the sidewalk, and that simple sound feels like company.',
        'At night, you turn off the light without a list spinning in your head.',
        'The breeze moves the curtain slowly, and you follow it with your eyes, in no hurry to get up.',
        '“Go rest, I’ve got this,” someone says, and you let them.',
        'On a park bench in the middle of the afternoon, you watch people go by and do not feel you are wasting time.',
      ],
      moments: [
        'Your breathing finds a slower rhythm, and thoughts arrive one at a time, without crowding.',
        'You can tell what is urgent from what is only noise, and you choose what deserves your attention.',
        'You leave a message for later without guilt, because not everything needs an answer right now.',
        'Your body lets go of the weight in your shoulders, and the whole day feels roomier.',
      ],
      cores: [
        'Peace here is not the absence of problems; it is being able to come back to your own center, protect your attention, and choose what comes along with you.',
        'Calm does not wait for life to be perfect: it shows up when you stop carrying what is not yours.',
        'Silence on this day is not empty; it is the place where you hear what you really want.',
        'Nothing around you has to stop for you to be well; the stillness comes from inside and travels with you.',
      ],
      worth: [
        'A pause does not have to wait until everything is done: it fits right now, just as you are.',
        'Your peace matters as much as the needs of the people you love, and protecting it is an act of care.',
        'You can say no to too much without feeling you owe anyone anything.',
        'Your pause needs no one’s permission: you have the right to breathe at your own speed.',
      ],
      closes: [
        'It is a quiet possibility to visit whenever the world gets loud, with no deadline and no pressure.',
        'Let it stay a reminder, with no demand attached: a calmer day starts with one minute of attention.',
        'No one controls every day; this picture only shows that stillness fits in your life too.',
      ],
      more: [
        'In this minute, no one is expecting anything from you.',
        'Time feels wider, and you are in no hurry to fill it.',
        'You hear your own breath and, for a moment, that is enough.',
      ],
    },
  },
};

// Sentences every area may carry; each area of one suite gets a different phrasing (never the same sentence twice).
// The obstacle is always framed as what she said stood in her way (the chip "dinheiro ou recursos" is a lack, never
// something that "appears"), with her answer quoted as she gave it, a multiple choice included.
const SHARED = {
  pt: {
    desire: [
      (f) => `O que você escreveu lá no começo, “${f.desire}”, continua sendo a bússola.`,
      (f) => `Seu desejo — “${f.desire}” — aparece aqui sem pressa e sem atalhos.`,
      (f) => `Tudo isso conversa com o que você pediu: “${f.desire}”.`,
      (f) => `É um pedaço possível de “${f.desire}”, vivido no presente.`,
    ],
    obstacle: [
      (f) => `O que parecia estar no seu caminho — “${f.obstacle}” — vira sinal para um passo menor, não sentença.`,
      (f) => `Você contou o que pesa agora — “${f.obstacle}” — e, mesmo assim, existe um passo que cabe nesse dia.`,
      (f) => `Sobre o que estava no seu caminho, “${f.obstacle}”, você já sabe qual é o próximo passo possível.`,
      (f) => `Mesmo com o obstáculo que você apontou, “${f.obstacle}”, existe uma ação pequena que depende só de você.`,
    ],
    obstacleSoft: [
      () => 'Quando o obstáculo que você reconheceu aparece, ele se torna um sinal para voltar ao próximo passo possível.',
      () => 'O que antes travava ainda dá sinal de vez em quando, e você responde com um gesto possível.',
      () => 'Aquilo que costumava travar você ainda aparece às vezes; agora vem com um plano pequeno ao lado.',
      () => 'O velho obstáculo perde força quando encontra um passo já combinado.',
    ],
    uncertainty: [
      () => 'Quando surge incerteza, você retorna ao próximo passo possível.',
      () => 'Nos dias confusos, você escolhe o menor passo que ainda faz sentido.',
      () => 'Se algo sai do roteiro, você ajusta o passo sem abandonar o caminho.',
      () => 'Quando a dúvida aparece, ela vira pergunta, não freio.',
      () => 'Num dia mais pesado, basta o gesto pequeno que ainda cabe.',
      () => 'O imprevisto não apaga a direção; só muda o tamanho do próximo passo.',
    ],
    reason: [
      (f) => `O motivo que você deu continua de pé: “${f.why}”.`,
      (f) => `Por trás de tudo, segue o seu porquê: “${f.why}”.`,
      (f) => `Você lembra por que começou: “${f.why}”.`,
    ],
    qualities: [
      (f) => `Você reconhece ${f.selfStory} na maneira como escolhe agir.`,
      (f) => `É com ${f.selfStory} que você atravessa esse dia.`,
      (f) => `Você leva ${f.selfStory} para cada conversa.`,
      (f) => `Quem olha de fora percebe ${f.selfStory} nas suas escolhas.`,
    ],
  },
  en: {
    desire: [
      (f) => `What you wrote at the start, “${f.desire}”, is still the compass.`,
      (f) => `Your desire — “${f.desire}” — shows up here without rush or shortcuts.`,
      (f) => `All of this speaks to what you asked for: “${f.desire}”.`,
      (f) => `It is one piece of “${f.desire}”, lived in the present.`,
    ],
    obstacle: [
      (f) => `What seemed to stand in your way — “${f.obstacle}” — becomes a cue for a smaller step, not a verdict.`,
      (f) => `You named what weighs on you now — “${f.obstacle}” — and still there is a step that fits this day.`,
      (f) => `About what stood in your way, “${f.obstacle}”, you already know what your next step is.`,
      (f) => `Even with the obstacle you named, “${f.obstacle}”, there is one small action that depends only on you.`,
    ],
    obstacleSoft: [
      () => 'When the obstacle you recognized shows up, it becomes a cue to return to the next step within reach.',
      () => 'What used to hold you back still signals now and then, and you answer with something small you can do.',
      () => 'What used to stop you still appears sometimes; now it comes with a small plan beside it.',
      () => 'The old obstacle loses strength when it meets a step you already agreed on.',
    ],
    uncertainty: [
      () => 'When uncertainty shows up, you return to the next step within reach.',
      () => 'On confusing days, you choose the smallest step that still makes sense.',
      () => 'If something goes off script, you adjust the step without leaving the path.',
      () => 'When doubt appears, it becomes a question, not a brake.',
      () => 'On a heavier day, the small gesture that still fits is enough.',
      () => 'The unexpected does not erase the direction; it only changes the size of the next step.',
    ],
    reason: [
      (f) => `The reason you gave still stands: “${f.why}”.`,
      (f) => `Behind it all, your why remains: “${f.why}”.`,
      (f) => `You remember why you started: “${f.why}”.`,
    ],
    qualities: [
      (f) => `You recognize ${f.selfStory} in the way you choose to act.`,
      (f) => `It is with ${f.selfStory} that you move through this day.`,
      (f) => `You bring ${f.selfStory} into every conversation.`,
      (f) => `Anyone watching notices ${f.selfStory} in your choices.`,
    ],
  },
};

const CAREER_SECONDS = {
  pt: {
    job: (f) => `Eu me orgulho do que faço no meu trabalho: “${f.work}”.`,
    employee: () => 'Eu me orgulho do que entrego no meu emprego.',
    freelance: () => 'Eu me orgulho das entregas do meu trabalho autônomo.',
    business: () => 'Eu me orgulho do negócio que estou construindo.',
    study: () => 'Eu me orgulho do que aprendo nos meus estudos.',
    care: () => 'Eu me orgulho do cuidado que dedico à casa e à família.',
    transition: () => 'Entre um trabalho e outro, eu me orgulho do que já construí.',
    retired: () => 'Eu me orgulho do que a experiência me ensinou.',
  },
  en: {
    job: (f) => `I take pride in what I do at work: “${f.work}”.`,
    employee: () => 'I take pride in what I deliver at my job.',
    freelance: () => 'I take pride in the work I deliver as a freelancer.',
    business: () => 'I take pride in the business I am building.',
    study: () => 'I take pride in what I learn in my studies.',
    care: () => 'I take pride in the care I give my home and family.',
    transition: () => 'Between one job and the next, I take pride in what I have built.',
    retired: () => 'I take pride in what experience has taught me.',
  },
};

// Affirmations: present tense, first person, no promises. Each suite draws six of ten openers (never the same six for
// everyone; only one opener is a bare "Eu"/"I", so at most one of the six begins with it); no opener word comes back
// later in the same affirmation. Her own words go in quotes after "what I asked for" or "what I described", never
// pasted raw after a colon. v3: the second sentence speaks of her worth, never of a result.
const AFFIRMATIONS = {
  pt: {
    openers: [
      'Eu',
      'Hoje eu',
      'Com leveza, eu',
      'No meu ritmo, eu',
      'Mesmo sem certeza, eu',
      'A cada dia, eu',
      'Aos poucos, eu',
      'Do meu jeito, eu',
      'Sem pressa, eu',
      'De coração aberto, eu',
    ],
    Love: {
      bodies: [
        'acolho o afeto que me respeita e ofereço o meu sem me perder.',
        'escolho relações em que posso ser quem sou, por inteiro.',
        'reconheço o amor nos gestos pequenos e deixo que cuidem de mim também.',
        'abro espaço para receber tanto carinho quanto ofereço.',
        'trato a minha sensibilidade com a ternura que dou a quem amo.',
      ],
      seconds: [
        (f) => (f.partner ? `Eu honro o que pedi no amor: “${f.partner}”.` : ''),
        () => 'Meus limites também são uma forma de amor, inclusive por mim.',
        () => 'Eu mereço um amor que não me peça para encolher.',
        () => 'Eu posso acolher afeto sem abandonar quem eu sou.',
      ],
    },
    Wealth: {
      bodies: [
        'cuido dos meus recursos com a mesma atenção que dou ao que amo.',
        'direciono o que tenho para o que faz sentido na minha vida.',
        'tomo decisões de dinheiro com calma, clareza e sem culpa.',
        'construo margem para escolher com liberdade, passo a passo.',
        'reconheço o valor do meu esforço e o trato com respeito.',
      ],
      seconds: [
        (f) =>
          f.homeChip
            ? `Eu guardo comigo a imagem da casa que desejo: ${f.homeChip}.`
            : f.homeText
            ? `Eu guardo comigo a imagem da casa que descrevi: “${f.homeText}”.`
            : '',
        () => 'Minha tranquilidade vale tanto quanto qualquer conquista.',
        () => 'Eu mereço segurança sem precisar provar nada a ninguém.',
        () => 'Desejar uma vida com folga é cuidado, não ganância.',
      ],
    },
    Career: {
      bodies: [
        'coloco a minha assinatura no que faço, sem diminuí-la.',
        'reconheço o valor do que aprendo e do que termino.',
        'trato o meu talento com seriedade e paciência.',
        'ocupo espaço com o que sei, sem pedir desculpas.',
        'dou crédito às horas de cuidado que ninguém vê.',
      ],
      seconds: [
        (f) => (CAREER_SECONDS.pt[f.workKind] ? CAREER_SECONDS.pt[f.workKind](f) : ''),
        () => 'Eu posso crescer sem me desgastar nem me comparar.',
        () => 'Minha constância também é uma forma de competência.',
        () => 'Eu mereço reconhecimento, a começar pelo meu.',
      ],
    },
    Health: {
      bodies: [
        'trato o meu corpo como aliado, não como adversário.',
        'escolho cuidados possíveis que cabem na minha rotina real.',
        'respeito o meu descanso como parte do caminho.',
        'escuto os sinais do meu corpo com gentileza.',
        'movimento o meu corpo por carinho, não por castigo.',
      ],
      seconds: [
        (f) => (f.lovedOnes ? 'Cuidar de mim também é um presente para quem eu amo.' : ''),
        () => 'Eu mereço descanso sem precisar ganhá-lo.',
        () => 'Todo cuidado pequeno conta, e eu conto também.',
        () => 'Eu posso recomeçar o cuidado quantas vezes precisar.',
      ],
    },
    Confidence: {
      bodies: [
        'ajo com presença antes de ter todas as respostas.',
        'ocupo o meu lugar sem pedir licença para existir.',
        'digo o que penso com respeito e firmeza.',
        'confio no que já atravessei.',
        'dou um passo do tamanho possível e sigo.',
      ],
      seconds: [
        (f) => (f.selfAffirmation ? `Eu levo comigo ${f.selfAffirmation}.` : ''),
        (f) => (f.selfAffirmation ? `Eu conto com ${f.selfAffirmation} nas minhas escolhas.` : ''),
        () => 'Minha voz importa, ainda que trema.',
        () => 'Eu não preciso de perfeição para merecer o meu lugar.',
        () => 'Eu me trato com o respeito que dou a quem admiro.',
      ],
    },
    Peace: {
      bodies: [
        'protejo a minha atenção e crio espaço por dentro.',
        'escolho o que pode entrar na minha rotina.',
        'volto ao que importa com calma e discernimento.',
        'desacelero sem culpa.',
        'respiro antes de responder.',
      ],
      seconds: [
        () => 'Eu posso descansar sem precisar merecer.',
        () => 'O silêncio também me orienta.',
        () => 'Eu solto o que não é meu para carregar.',
        () => 'Minha paz importa tanto quanto as necessidades dos outros.',
      ],
    },
  },
  en: {
    openers: [
      'I',
      'Today I',
      'Gently, I',
      'At my own pace, I',
      'Even when unsure, I',
      'Each day, I',
      'Little by little, I',
      'On my own terms, I',
      'Unhurried, I',
      'With an open heart, I',
    ],
    Love: {
      bodies: [
        'welcome affection that respects me and offer mine without losing myself.',
        'choose relationships where I can be all of who I am.',
        'recognize love in small gestures and let others care for me too.',
        'make room to receive as much tenderness as I give.',
        'treat my sensitivity with the tenderness I give the people I love.',
      ],
      seconds: [
        (f) => (f.partner ? `I honor what I asked for in love: “${f.partner}”.` : ''),
        () => 'My boundaries are a form of love too, including for myself.',
        () => 'I deserve a love that never asks me to shrink.',
        () => 'I can welcome affection without abandoning who I am.',
      ],
    },
    Wealth: {
      bodies: [
        'look after my resources with the same attention I give to what I love.',
        'direct what I have toward what carries meaning in my life.',
        'make money decisions with calm, clarity, and no guilt.',
        'build room to choose freely, step by step.',
        'recognize the value of my effort and treat it with respect.',
      ],
      seconds: [
        (f) =>
          f.homeChip
            ? `I keep with me the image of the home I want: ${f.homeChip}.`
            : f.homeText
            ? `I keep with me the image of the home I described: “${f.homeText}”.`
            : '',
        () => 'My peace of mind is worth as much as any achievement.',
        () => 'I deserve security without having to prove anything to anyone.',
        () => 'Wanting a life with some room in it is care, not greed.',
      ],
    },
    Career: {
      bodies: [
        'put my signature on what I do, without making it smaller.',
        'recognize the value of what I learn and what I finish.',
        'treat my talent with seriousness and patience.',
        'take up space with what I know, without apologizing.',
        'give credit to the hours of care nobody sees.',
      ],
      seconds: [
        (f) => (CAREER_SECONDS.en[f.workKind] ? CAREER_SECONDS.en[f.workKind](f) : ''),
        () => 'I can grow without wearing myself out or comparing myself.',
        () => 'My consistency is also a form of competence.',
        () => 'I deserve recognition, starting with my own.',
      ],
    },
    Health: {
      bodies: [
        'treat my body as an ally, not an opponent.',
        'choose small acts of care that fit my real routine.',
        'respect my rest as part of the path.',
        'listen to my body’s signals with kindness.',
        'move my body out of care, not punishment.',
      ],
      seconds: [
        (f) => (f.lovedOnes ? 'Caring for myself is also a gift to the people I love.' : ''),
        () => 'I deserve rest without having to earn it.',
        () => 'Every small act of care counts, and so do I.',
        () => 'I can begin caring again as many times as I need.',
      ],
    },
    Confidence: {
      bodies: [
        'act with presence before I have every answer.',
        'take up my place without asking permission to exist.',
        'say what I think with respect and steadiness.',
        'trust what I have already come through.',
        'take a step that fits and keep going.',
      ],
      seconds: [
        (f) => (f.selfAffirmation ? `I bring ${f.selfAffirmation} with me.` : ''),
        (f) => (f.selfAffirmation ? `I count on ${f.selfAffirmation} in my choices.` : ''),
        () => 'My voice matters, steady or shaky.',
        () => 'I do not need perfection to deserve my place.',
        () => 'I treat myself with the respect I give the people I admire.',
      ],
    },
    Peace: {
      bodies: [
        'protect my attention and create room inside.',
        'choose what gets into my routine.',
        'return to what matters with calm and discernment.',
        'slow down without guilt.',
        'breathe before I answer.',
      ],
      seconds: [
        () => 'I can rest without having to earn it.',
        () => 'Silence guides me too.',
        () => 'I let go of what is not mine to carry.',
        () => 'My peace matters as much as other people’s needs.',
      ],
    },
  },
};

// First phrasing in `bank` that has the facts it needs (a phrasing without them returns '').
function firstAvailable(bank, facts, seed) {
  for (const phrasing of shuffled(bank, seed)) {
    const sentence = phrasing(facts);
    if (sentence) return sentence;
  }
  return '';
}

function buildVisions(locale, facts, seed, desireCategory) {
  const banks = BANKS[locale];
  const shared = SHARED[locale];
  // Her desire and her reason live in the area of the desire; her qualities in Confidence (or the next area when the
  // desire is about confidence); the obstacle or the uncertainty in two other areas, quoted once, so each area carries
  // at most two of these sentences and none repeats.
  const order = shuffled(JOURNEY_CATEGORIES, `${seed}|areas`);
  const desireArea = JOURNEY_CATEGORIES.includes(desireCategory) ? desireCategory : order[0];
  const others = order.filter((area) => area !== desireArea);
  const qualityArea = desireArea === 'Confidence' ? others[0] : 'Confidence';
  const processAreas = others.filter((area) => area !== qualityArea).slice(0, 2);
  const processSentences = facts.obstacle
    ? [choose(shared.obstacle, `${seed}|obstacle`), choose(shared.obstacleSoft, `${seed}|obstacle-soft`)]
    : shuffled(shared.uncertainty, `${seed}|uncertainty`).slice(0, 2);

  return JOURNEY_CATEGORIES.map((category) => {
    const bank = banks[category];
    const story = STORY[locale][category];
    const areaSeed = `${seed}|${category}`;
    const opening = choose(story.openings, `${areaSeed}|opening`);
    const moment = choose(story.moments, `${areaSeed}|moment`);
    const core = choose(story.cores, `${areaSeed}|core`);
    const fact = firstAvailable(bank.facts, facts, `${areaSeed}|fact`);
    const middle = stableHash(`${areaSeed}|order`) % 2 ? [fact, core] : [core, fact];
    const quality = category === qualityArea && facts.selfStory ? choose(shared.qualities, `${seed}|qualities`)(facts) : '';
    const wish = category === desireArea && facts.desire ? choose(shared.desire, `${seed}|desire`)(facts) : '';
    const reason = category === desireArea && facts.why ? choose(shared.reason, `${seed}|reason`)(facts) : '';
    const process = processAreas.includes(category) ? processSentences[processAreas.indexOf(category)](facts) : '';
    let sentences = [opening, moment, ...middle, quality, wish, reason, process,
      choose(story.worth, `${areaSeed}|worth`), choose(story.closes, `${areaSeed}|close`)].filter(Boolean);
    const fits = (list) => countWords(list.join(' ')) <= VISION_WORDS[1] && list.join(' ').length <= VISION_MAX_CHARS;
    // her long answers: the least needed sentences go first; the opening, her desire, her worth and the honesty stay
    for (const optional of [moment, core, process, reason, fact, quality]) {
      if (fits(sentences)) break;
      sentences = sentences.filter((sentence) => sentence !== optional);
    }
    // few answers: a second moment, then short extra ones, right after the opening sentences, while they fit
    let at = sentences.indexOf(moment) + 1 || 1;
    const extras = [
      ...shuffled(story.moments.filter((item) => item !== moment), `${areaSeed}|moment2`).slice(0, 1),
      ...shuffled(story.more, `${areaSeed}|more`),
    ];
    for (const extra of extras) {
      if (countWords(sentences.join(' ')) >= VISION_WORDS[0]) break;
      const longer = [...sentences.slice(0, at), extra, ...sentences.slice(at)];
      if (fits(longer)) {
        sentences = longer;
        at += 1;
      }
    }
    return {
      key: itemKey('vision', category),
      category,
      title: choose(bank.titles, `${areaSeed}|title`),
      story: sentences.join(' '),
    };
  });
}

function buildAffirmations(locale, facts, seed) {
  const bank = AFFIRMATIONS[locale];
  const openers = shuffled(bank.openers, `${seed}|openers`);
  return JOURNEY_CATEGORIES.map((category, index) => {
    const areaSeed = `${seed}|${category}`;
    const body = choose(bank[category].bodies, `${areaSeed}|body`);
    const second = firstAvailable(bank[category].seconds, facts, `${areaSeed}|second`);
    return {
      key: itemKey('affirmation', category),
      category,
      text: `${openers[index]} ${body} ${second}`.trim(),
    };
  });
}

// `category` is the area of her desire (the manifestation's category), when known.
function createPersonalContentSuite({ desire, profile = {}, lang = 'pt', category } = {}) {
  const locale = lang === 'en' ? 'en' : 'pt';
  const ownDesire = trimSentence(desire, 240);
  const facts = { ...profileFacts(profile, locale), desire: ownDesire };
  const desireCategory = JOURNEY_CATEGORIES.includes(category) ? category : '';
  // The same answers always give the same suite; different answers (or a different area), different choices.
  const seed = `${locale}|${ownDesire}|${desireCategory}|${JSON.stringify(facts)}`;
  const images = frozen.createPersonalContentSuite({ desire, profile, lang: locale });

  return {
    version: JOURNEY_SUITE_VERSION,
    visions: buildVisions(locale, facts, seed, desireCategory).map((item, index) => ({
      ...item,
      visualBrief: images.visions[index].visualBrief,
    })),
    affirmations: buildAffirmations(locale, facts, seed).map((item, index) => ({
      ...item,
      visualBrief: images.affirmations[index].visualBrief,
    })),
  };
}

module.exports = {
  JOURNEY_CATEGORIES,
  JOURNEY_SUITE_VERSION,
  createPersonalContentSuite,
  itemKey,
};
