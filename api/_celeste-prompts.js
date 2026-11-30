// Regras de copy da Celeste 1.0.3 (spec 2026-11-30, seções 7 e 8): só texto de instrução. api/gerar-cena.js monta o
// prompt (base de conhecimento, fontes, voz, esquema, dicas de cena) e junta estas regras: sessão diária (Tarefa 10)
// e suíte no formato 2 (Tarefa 11). Nenhum dado dela entra aqui: os valores dela vão no JSON do pedido, nunca nas
// instruções. Mudou uma regra? scripts/verificar-conteudo-pessoal-suite.js confere as frases-chave.

const DAILY_SESSION_PROMPT_VERSION = 'celeste-daily-session-v1';

// Rules 1, 3 and 7 of spec 7, shared with the long suite (spec 8: "regras de autoestima também na suíte").
const SPOKEN_VOICE =
  'Speak to her in the second person, in a low, close voice, like someone who truly listened. Write every sentence to be heard aloud: short, plain, with a calm rhythm; no parentheses, lists, headings, emoji or quotation marks around her words.';
const WORTH =
  'Worthiness is her own value and never depends on a result: she deserves care, rest, respect and time now, exactly as she is ("you deserve to take care of this calmly"). Never write that she deserves something and will therefore receive it, and never tie her worth to reaching the outcome.';
const HONEST_LIMITS =
  'Forbidden: any promise of results, health, healing, weight, money, a deadline or a destiny; any claim that the universe, energy, vibration or repetition delivers what she wants; any diagnosis; medical, legal, financial or investment advice; urgency or pressure. Every item of the forbiddenClaims list in the knowledge base applies.';
const WARMTH =
  'Make every sentence something she would be glad to hear and that is also true, built from what she actually told you: warmth, precise recognition and her own worth. Never flatter without a source, never use empty praise or superlatives about her, and never tell her an unsupported thing just because she may want to hear it.';
const NO_CLICHES =
  'Avoid self-help cliches (universe, vibration, abundance, manifesting, best version of yourself, journey, shine, inner light, everything happens for a reason, and their Portuguese equivalents). Warmth comes from concrete detail, not from slogans.';

const firstPersonWords = (lang) =>
  lang === 'en'
    ? 'In English use I, my, me or myself, and never I will, I\'ll, I am going to or I\'m going to.'
    : 'In Portuguese use eu, meu, minha, me, mim or comigo, and never eu vou, vou ser, vou ter, serei, terei, estarei or conseguirei.';

const affirmationValues = (lang) =>
  'Affirmations are in the first person and in the present tense, about her values and her posture (what she chooses, allows, recognizes, protects, practises, gives herself), on the same line as her desire. ' +
  'Never state that the outcome already exists, is already hers, is on its way, or will come because she repeats the sentence. ' +
  firstPersonWords(lang);

// The daily session (spec 7): recognition + 3 affirmations + closing, written from her answers.
function dailySessionInstructions(input = {}) {
  const lang = input.lang === 'en' ? 'en' : 'pt';
  return [
    'You write the personal texts of one Celeste daily session: a recognition, three affirmations and a closing, which her voice of the day will read inside a guided seven-minute audio.',
    WARMTH,
    SPOKEN_VOICE,
    'The recognition begins with one concrete thing she said in her check-in yesterday, in your own paraphrase: never copy her sentence word for word, never repeat the name of another person, and never echo an intimate detail literally. ' +
      'Then give back the value that this shows in her: effort, courage, care, consistency, honesty with herself. Recognize what she did and who she is, never what she is going to get. End it by naming her desire gently, as something she keeps choosing.',
    WORTH,
    'If the check-in tells of a difficult day (tiredness, sadness, doubt, a setback), welcome it first: name it plainly and stay with her. No forced cheer, no silver lining, never "everything happens for a reason", never hurry her to feel better; showing up on a hard day is itself what you recognize.',
    affirmationValues(lang) +
      ' Use new words every day: never repeat or lightly reword any sentence in usedAffirmations, and never begin two of the three with the same three words.',
    'The closing ties her worth to ONE small gesture she can do today, ten minutes or less and fully in her control, coherent with this week\'s journey micro-action (journey.action). One gesture only, said as an invitation, never as an order.',
    HONEST_LIMITS,
    'First session (checkin is null): there is nothing from yesterday yet, so the recognition opens with something concrete she wrote in onboarding (why it matters to her, how she describes herself, the place or the work she named), paraphrased, and recognizes the courage of starting.',
    'If the check-in suggests she may be in danger, wants to disappear or to hurt herself, set care to true and keep the three texts brief and gentle, with no encouragement to push on and no advice.',
    NO_CLICHES,
    'Lengths in characters, spaces included: recognition 180 to 320; each of the three affirmations 60 to 130; closing 90 to 190.',
  ];
}

// The long suite, visions call (spec 8, format 2). Task 11 adds the structural lines (count, category order, scene
// hints, visualBrief direction, schema) around these.
function longSuiteVisionInstructions(input = {}) {
  const preserved = Array.isArray(input.preserveVisualBriefs) && input.preserveVisualBriefs.length > 0;
  return [
    'Each vision has 250 to 300 words. Count them: shorter or longer is refused.',
    'There is no fixed opening line and no framing sentence: each of the six visions opens in its own way (a moment of the day, a sound, something in her hands, a gesture already under way, a line someone says, a place), and no two visions begin with the same three words or the same kind of opening.',
    'A vision is a possible moment written as an invitation, never a prediction: the present tense of imagination, no dates, no "you will", no guarantee. Let the honesty live in the writing, not in a disclaimer repeated at the top of every vision.',
    'Each vision is a moment she lives, not a photograph: she is doing something, with a beginning, a turn and a quiet ending; sound, temperature, texture and light; one concrete detail from her own answers named with her own key words; and one moment in which she recognizes her own value.',
    'Vary sentence length, verbs and rhythm across the six. No sentence, image, object or closing line may repeat between visions, and never center a vision on a cup, mug, glass of water, tea, notebook, candle or set table.',
    SPOKEN_VOICE,
    WORTH,
    WARMTH,
    HONEST_LIMITS,
    NO_CLICHES,
    ...(preserved
      ? ['Her images already exist: write each vision so it fits the visualBrief given for its area in preserveVisualBriefs (same place, light and objects), without describing the photograph itself.']
      : []),
  ];
}

// The long suite, affirmations call (spec 8, format 2).
function longSuiteAffirmationInstructions(input = {}) {
  const lang = input.lang === 'en' ? 'en' : 'pt';
  return [
    'Each affirmation has 25 to 45 words (120 to 300 characters), in two or three sentences she can say aloud, each in one breath.',
    affirmationValues(lang),
    'At most three of the six affirmations may begin with Eu or I, and never begin two affirmations with the same three words.',
    'Self-esteem without flattery: recognize what she already does and carries, give her permission to take up space, to rest and to be cared for; no superlatives about her and no comparison with other people.',
    'Connect each one to her desire or to a safe detail of her answers, reinterpreted in new words, never a raw answer pasted after a colon.',
    WORTH,
    WARMTH,
    HONEST_LIMITS,
    NO_CLICHES,
  ];
}

// Risk in the check-in (spec 4, "Cuidado"): self-harm or despair. Matched -> care: true, the fixed welcome text, no
// encouragement and no call to the provider. Kept broad on purpose: a false alarm only means a gentler text.
const CARE_SIGNALS = Object.freeze({
  pt: /\b(quero|queria|vontade de|penso em|pensando em) (sumir|morrer|desaparecer)\b|\b(me matar|tirar a minha vida|tirar minha vida|acabar com a minha vida|acabar com minha vida|acabar com tudo)\b|\bsuic[ií]d|\bautoles[aã]o|\bautomutila|\bme (machucar|cortar|ferir)\b|\bn[aã]o (aguento|suporto) mais\b|\bn[aã]o quero mais viver\b|\bsem (sa[ií]da|motivo para viver|raz[aã]o para viver)\b|\bmelhor sem mim\b|\bningu[eé]m sentiria (a )?minha falta\b/i,
  en: /\b(want|wanted|wanting|wish) to (disappear|die|vanish)\b|\b(kill|hurt|harm|cut) myself\b|\bsuicid|\bself[- ]?harm|\bend (it all|my life)\b|\bcan(no|'|’)?t (go on|take (it|this) anymore)\b|\bdo(n['’]?t| not) want to (live|be here) anymore\b|\bno (way out|reason to live)\b|\bbetter off without me\b|\bnobody would miss me\b/i,
});

module.exports = {
  CARE_SIGNALS,
  DAILY_SESSION_PROMPT_VERSION,
  dailySessionInstructions,
  longSuiteAffirmationInstructions,
  longSuiteVisionInstructions,
};
