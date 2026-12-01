import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Speech from 'expo-speech';

import AiContentReportAction from '../components/AiContentReportAction';
import GradientCover from '../components/GradientCover';
import SessionCheckin from '../components/SessionCheckin';
import { MAX_DAILY_SESSION_ATTEMPTS } from '../services/generateDailySession';
import { SERIF } from '../constants/brand';
import { CLOUD_CONSENT_VERSION } from '../constants/cloudConsent';
import { SESSION_CLIP_SECONDS } from '../constants/sessionAudio';
import { sessionTrackFor } from '../constants/sessionMusic';
import { useApp } from '../context/AppContext';
import { useNarration } from '../context/NarrationContext';
import { useTheme } from '../ui/theme';
import { rollover, sessionCardState } from '../utils/dailySession';
import { hasGuidedSession } from '../utils/guidedSession';
import { todayISO } from '../utils/date';
import { anchorManifestationForState } from '../utils/personalJourney';
import { createEngine, sessionEngineStep } from '../utils/sessionEngine';
import { buildSessionTimeline, timelineSeconds } from '../utils/sessionTimeline';
import { hasUnifiedCloudMediaConsent } from '../utils/useCloudMediaConsent';
import { usePersonalNarration } from '../utils/usePersonalNarration';
import { useT } from '../utils/useT';
import { journeyForDay } from '../utils/weeklyJourney';

// The daily session (spec 4, 5 and 6): one tap and it plays to the end by itself. The pure engine
// (utils/sessionEngine.js) decides what comes next; this screen only turns audio events into engine events and engine
// commands into audio. The clock is the music bed (useNarration().sessionBed): no timer here, so a locked phone or a
// hidden tab that slows JavaScript down cannot stall or skip the session.

const RING = 216;
const KEEP_AWAKE_TAG = 'celeste-session';
const DEVICE_RATE = 0.9; // the device voice's pace, as in the wake-up
// A voice that never says it ended (a dropped device utterance, a request that hangs): past this much of the bed's
// clock the session moves on. Generous: the personal passages' time is an estimate at 14 letters/s.
const OVERDUE_FACTOR = 1.5;
const OVERDUE_MARGIN_SECONDS = 15;

const S = {
  title: { pt: 'Sessão {n}', en: 'Session {n}' },
  minutes: { pt: '{n} min', en: '{n} min' },
  start: { pt: 'Começar a sessão', en: 'Start the session' },
  pause: { pt: 'Pausar', en: 'Pause' },
  play: { pt: 'Tocar', en: 'Play' },
  stop: { pt: 'Parar', en: 'Stop' },
  close: { pt: 'Fechar', en: 'Close' },
  deviceVoice: { pt: 'Quem lê é a voz do aparelho.', en: 'Your device voice is reading.' },
  noScene: { pt: 'Crie sua Cena-Âncora para ouvir a sessão.', en: 'Create your Anchor Scene to hear the session.' },
};
// One short label per segment (her eyes are closed; this is for a glance).
const LABEL = {
  abertura: { pt: 'Respire', en: 'Breathe' },
  respiro: { pt: 'Respire', en: 'Breathe' },
  reconhecimento: { pt: 'Para você', en: 'For you' },
  ponte_cena: { pt: 'Sua cena', en: 'Your scene' },
  anchor: { pt: 'Sua cena', en: 'Your scene' },
  viagem: { pt: 'Visualize', en: 'Visualize' },
  ponte_afirmacoes: { pt: 'Afirmações', en: 'Affirmations' },
  affirmation: { pt: 'Ouça', en: 'Listen' },
  repita: { pt: 'Repita baixinho', en: 'Say it softly' },
  affirmation_repeat: { pt: 'Repita baixinho', en: 'Say it softly' },
  journey: { pt: 'Sua semana', en: 'Your week' },
  fechamento: { pt: 'Seu passo de hoje', en: 'Your step today' },
  encerramento: { pt: 'Abra os olhos', en: 'Open your eyes' },
};

// expo-speech speaks asynchronously on the web: a missing engine would be an unseen rejection, so check first.
const deviceSpeechAvailable = () =>
  Platform.OS !== 'web' || (typeof globalThis.SpeechSynthesisUtterance === 'function' && !!globalThis.speechSynthesis);

// The whole session as one ring: two half discs sweep under a clip each (no drawing library).
function ProgressRing({ progress, color, track, children }) {
  const turn = Math.max(0, Math.min(1, progress)) * 360;
  const half = { position: 'absolute', top: 0, width: RING / 2, height: RING, backgroundColor: color };
  const clip = { position: 'absolute', top: 0, width: RING / 2, height: RING, overflow: 'hidden' };
  return (
    <View testID="session-ring" style={[styles.ring, { backgroundColor: track }]}>
      <View style={[clip, { left: RING / 2 }]}>
        <View
          style={[half, { left: -RING / 2, transformOrigin: 'right center', transform: [{ rotate: `${Math.min(turn, 180)}deg` }] }]}
        />
      </View>
      <View style={[clip, { left: 0 }]}>
        <View
          style={[half, { left: RING / 2, transformOrigin: 'left center', transform: [{ rotate: `${Math.max(turn - 180, 0)}deg` }] }]}
        />
      </View>
      <View style={styles.ringCore}>{children}</View>
    </View>
  );
}

export default function SessionScreen() {
  const theme = useTheme();
  const navigation = useNavigation();
  const { t, lang } = useT();
  const { state, derived, markSessionHeard, answerSessionCheckin } = useApp();
  const narration = useNarration();
  const { narratorId, personalNarrationAvailable, spokenText } = usePersonalNarration();
  // The session's day, frozen when the screen opens: a session that crosses midnight marks the day it began.
  const [day] = useState(todayISO);
  // The Celeste voice for her own passages only where she allowed it; otherwise the device voice reads them. The
  // recorded library always plays: it ships with the app and sends nothing out.
  const cloudVoice = personalNarrationAvailable && hasUnifiedCloudMediaConsent(state?.profile);
  const bed = narration.sessionBed;

  // What this opening plays, frozen at the start: texts that arrive later (the AI answering) never change a session
  // that is already playing.
  const freeze = () => {
    const ds = rollover(state?.dailySession, day);
    const number = ds ? ds.number : 1;
    const texts = ds ? ds.texts : null; // the texts heard are the ones saved with "heard" (and the ones reportable)
    return {
      number,
      texts,
      items: buildSessionTimeline({
        state,
        lang,
        dailyTexts: texts,
        number,
        dayISO: day,
        clipSeconds: SESSION_CLIP_SECONDS[narratorId]?.[lang === 'en' ? 'en' : 'pt'],
      }),
    };
  };
  const [opening] = useState(() => {
    const ds = rollover(state?.dailySession, day);
    // Heard and not answered yet: the card leads straight to the check-in, nothing plays.
    const answerOnly = sessionCardState(ds, day) === 'answer';
    return { answerOnly, number: ds ? ds.number : 1, bedReady: !answerOnly && bed.active };
  });
  const [run, setRun] = useState(null); // { number, items } once it starts
  const [view, setView] = useState(opening.answerOnly ? 'checkin' : 'ready'); // ready | playing | checkin
  const [index, setIndex] = useState(-1);
  const [phase, setPhase] = useState('idle'); // the engine's
  const [paused, setPaused] = useState(false); // she paused
  const [textShown, setTextShown] = useState(false); // the voice of this item failed: its text is on screen
  const [deviceVoice, setDeviceVoice] = useState(false); // the device voice reads this item

  const live = useRef(null);
  live.current = { narration, cloudVoice, narratorId, spokenText, markSessionHeard };
  const engineRef = useRef(null);
  const runRef = useRef(null);
  const runId = useRef(Date.now().toString(36));
  const voiceRef = useRef({ id: null, index: -1, device: false, held: false, startedAt: 0 });
  const pausedRef = useRef(false);
  const bedWasPlaying = useRef(bed.playing);
  const resumeTried = useRef(false);
  const holds = useRef(0);

  // ----- voice -----
  function silenceVoice() {
    const voice = voiceRef.current;
    voiceRef.current = { ...voice, id: null, device: false, held: false };
    if (voice.device) Speech.stop().catch(() => {});
    else if (voice.id) live.current.narration.stop(voice.id);
  }

  function voiceEnded(id) {
    if (voiceRef.current.id !== id) return;
    const at = voiceRef.current.index;
    voiceRef.current = { ...voiceRef.current, id: null, device: false };
    dispatch({ type: 'voice_ended', index: at });
  }

  // Any failure (a clip that did not play, her audio not there, the server refusing): the engine keeps the text on
  // screen for the item's time and the music goes on. Never a stop, never a button.
  function voiceFailed(id) {
    if (voiceRef.current.id !== id) return;
    const at = voiceRef.current.index;
    silenceVoice();
    dispatch({ type: 'voice_failed', index: at });
  }

  function speakWithDevice(item, id) {
    voiceRef.current = { ...voiceRef.current, device: true, held: false };
    setDeviceVoice(true);
    if (!deviceSpeechAvailable()) {
      voiceFailed(id);
      return;
    }
    try {
      Speech.speak(item.text, {
        language: item.lang === 'en' ? 'en-US' : 'pt-BR',
        rate: DEVICE_RATE * item.rate,
        onDone: () => voiceEnded(id),
        onError: () => voiceFailed(id),
      });
    } catch (_error) {
      voiceFailed(id);
    }
  }

  function playItem(at) {
    const item = runRef.current.items[at];
    const id = `session:${runId.current}:${at}`;
    silenceVoice();
    voiceRef.current = { id, index: at, device: false, held: false, startedAt: engineRef.current.bed };
    setIndex(at);
    setTextShown(false);
    setDeviceVoice(false);
    const { narration: voice, narratorId: narrator } = live.current;
    let playing;
    if (item.clipId) {
      // the recorded library and the week's line: a clip shipped with the app, in the voice she chose
      playing = voice.playBundled({ clipId: item.clipId, narratorId: narrator, lang: item.lang, playbackId: id, rate: item.rate });
    } else if (live.current.cloudVoice) {
      // her own passages (already cached during the opening); `rate` is the slow repeat of an affirmation
      playing = voice.playPersonal({
        text: live.current.spokenText(item.text, item.lang),
        narratorId: narrator,
        lang: item.lang,
        cloudConsent: true,
        cloudConsentVersion: CLOUD_CONSENT_VERSION,
        adultConfirmed: true,
        playbackId: id,
        rate: item.rate,
      });
    } else {
      speakWithDevice(item, id);
      return;
    }
    playing.then(
      (result) => {
        if (voiceRef.current.id !== id) return;
        // Playing (the end arrives as lastCompletedPlaybackId, below). Anything else is a failure: an error, or an
        // audio left "ready" waiting for a tap the session will never ask for.
        if (!(result && result.ok && !result.ready)) {
          voiceFailed(id);
          return;
        }
        // the app's narration read it with the device voice (the server refused): said on screen
        if (result.voice === 'device') setDeviceVoice(true);
        // she paused while it was loading
        if (engineRef.current.paused) live.current.narration.pause();
      },
      () => voiceFailed(id)
    );
  }

  // The device voice cannot pause everywhere: holding stops it and the passage is said again from its start. A new id
  // first: the browser answers Speech.stop() with the end (Safari, Firefox) or an 'interrupted' error (Chrome) of the
  // stopped utterance, and that must not end or fail the held passage; the passage said again goes under the new id.
  function holdVoice() {
    const voice = voiceRef.current;
    if (!voice.id) return;
    if (voice.device) {
      holds.current += 1;
      voiceRef.current = { ...voice, id: `${voice.id.split('~')[0]}~${holds.current}`, held: true };
      Speech.stop().catch(() => {});
    } else live.current.narration.pause();
  }

  function releaseVoice() {
    const voice = voiceRef.current;
    if (!voice.id) return;
    if (voice.device && voice.held) speakWithDevice(runRef.current.items[voice.index], voice.id);
    else if (!voice.device) Promise.resolve(live.current.narration.resume()).catch(() => {});
  }

  // ----- engine -----
  function dispatch(event) {
    if (!engineRef.current) return;
    const out = sessionEngineStep(engineRef.current, event);
    engineRef.current = out.engine;
    setPhase(out.engine.phase);
    for (const command of out.commands) {
      if (command.type === 'play') playItem(command.index);
      else if (command.type === 'show_text') setTextShown(true);
      else if (command.type === 'pause_voice') holdVoice();
      else if (command.type === 'resume_voice') releaseVoice();
      else {
        // fade_out (she left before the end: nothing is marked) or done (the natural end)
        silenceVoice();
        live.current.narration.stopSessionBed();
        if (command.type === 'done') {
          live.current.markSessionHeard(day, runRef.current.number, runRef.current.texts);
          setView('checkin');
        }
      }
    }
  }

  // Starts the engine. The bed is already playing: it was started inside the tap (the Home card, or ▶ here).
  function begin(frozen) {
    if (engineRef.current || !frozen.items.length) return;
    runRef.current = frozen;
    engineRef.current = createEngine(frozen.items);
    pausedRef.current = false;
    setRun(frozen);
    setView('playing');
    dispatch({ type: 'start' });
    // While the opening plays: her passages of the day and her Anchor Scene go into the voice cache, in the order
    // they play (already there on most days: the next session is cached right after the check-in).
    if (live.current.cloudVoice) cachePersonal(frozen.items.filter((item) => item.source === 'personal' || item.source === 'cached'));
  }

  function cachePersonal(passages) {
    const seen = new Set();
    const list = [];
    for (const { text, lang: passageLang } of passages) {
      const spoken = live.current.spokenText(text, passageLang);
      if (!spoken || seen.has(spoken)) continue;
      seen.add(spoken);
      list.push({
        text: spoken,
        lang: passageLang,
        narratorId: live.current.narratorId,
        cloudConsent: true,
        cloudConsentVersion: CLOUD_CONSENT_VERSION,
        adultConfirmed: true,
      });
    }
    if (list.length) live.current.narration.ensurePersonalCached(list).catch(() => {});
  }

  // Opened by the tap on the card: the bed already plays, so the session starts with the screen.
  useEffect(() => {
    if (!opening.bedReady) return;
    const frozen = freeze();
    if (frozen.items.length) begin(frozen);
    else narration.stopSessionBed({ fadeMs: 0 }); // no Anchor Scene (a stale link): nothing to play
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The end of a Celeste-voice item, or its failure midway.
  useEffect(() => {
    const { id } = voiceRef.current;
    if (!id) return;
    if (narration.lastCompletedPlaybackId === id) voiceEnded(id);
    else if (narration.phase === 'error' && !narration.activePlaybackId) voiceFailed(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [narration.lastCompletedPlaybackId, narration.phase, narration.activePlaybackId]);

  // The bed's position is the session's clock.
  useEffect(() => {
    if (view !== 'playing' || !bed.active || !bed.playing) return;
    dispatch({ type: 'bed_time', seconds: bed.seconds });
    const engine = engineRef.current;
    const voice = voiceRef.current;
    const item = runRef.current.items[voice.index];
    if (
      engine.phase === 'voice' &&
      voice.id &&
      item &&
      bed.seconds - voice.startedAt > item.seconds * OVERDUE_FACTOR + OVERDUE_MARGIN_SECONDS
    ) {
      const at = voice.index;
      silenceVoice();
      dispatch({ type: 'voice_ended', index: at });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bed.seconds, bed.active, bed.playing, view]);

  // The bed stopping or coming back. Only changes count (right after the start the app may say "not playing" for a
  // moment while the file loads).
  useEffect(() => {
    const was = bedWasPlaying.current;
    bedWasPlaying.current = bed.playing;
    const engine = engineRef.current;
    if (view !== 'playing' || was === bed.playing || !engine || engine.phase === 'done' || engine.phase === 'stopped') return;
    if (bed.playing) {
      resumeTried.current = false;
      // Playing again after a pause (hers here, or from the lock screen, the headphones, Control Center): the voice
      // and the session go on with it.
      if (pausedRef.current) {
        pausedRef.current = false;
        setPaused(false);
      }
      dispatch({ type: 'bed_resumed' });
      return;
    }
    if (pausedRef.current) return; // she paused here: the engine already knows
    if (Platform.OS !== 'web') {
      // iPhone and Android: the bed stops by itself only when she pauses outside the screen (lock screen, headphone
      // button, Control Center, headphones unplugged) or a call takes the sound. expo-audio pauses only the bed, so it
      // is her pause: the voice pauses with it, and comes back when the bed does.
      pausedRef.current = true;
      setPaused(true);
      dispatch({ type: 'bed_paused' });
      return;
    }
    // Website: Safari on the iPhone may stop the bed when the voice starts. One try to bring it back. It is not a
    // pause: with the bed gone the end (or failure) of each voice calls the next item, and in the music between two
    // items the session moves on at once, instead of waiting for a clock that stopped.
    if (!resumeTried.current) {
      resumeTried.current = true;
      narration.resumeSessionBed();
    }
    dispatch({ type: 'bed_lost' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bed.playing, view]);

  // After her answer the next session is written (context/AppContext.js): its passages go into the voice cache now,
  // so tomorrow's session starts ready.
  const ds = state?.dailySession;
  const nextTexts = ds && ds.next ? ds.next.texts : null;
  const cachedNext = useRef(null);
  useEffect(() => {
    if (view !== 'checkin' || !cloudVoice || !nextTexts || cachedNext.current === nextTexts) return;
    // Only the final texts get a voice: the AI's, or the device's when no AI attempt is coming (no consent: 0 attempts;
    // or the cap reached). The device's placeholder saved while the AI writes (attempts 1-2) is skipped: voicing it
    // paid the passages twice on every answered day (seen in production, 01/12). Tomorrow's opening caches whatever
    // is final then.
    const attempts = Number.isInteger(nextTexts.aiAttempts) ? nextTexts.aiAttempts : 0;
    if (nextTexts.source !== 'ai' && attempts > 0 && attempts < MAX_DAILY_SESSION_ATTEMPTS) return;
    cachedNext.current = nextTexts;
    const passageLang = nextTexts.lang === 'en' ? 'en' : 'pt';
    cachePersonal(
      [nextTexts.recognition, ...(nextTexts.affirmations || []), nextTexts.closing].map((text) => ({ text, lang: passageLang }))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, cloudVoice, nextTexts]);

  // Website: the screen stays on while the session plays (a browser stops the sound of a sleeping page). The apps
  // play in the background, so there the phone may lock.
  const keepAwake = Platform.OS === 'web' && view === 'playing' && !paused;
  useEffect(() => {
    if (!keepAwake) return undefined;
    const kept = activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      kept.then(() => deactivateKeepAwake(KEEP_AWAKE_TAG)).catch(() => {});
    };
  }, [keepAwake]);

  // Leaving the screen in the middle: voice and music stop, nothing is marked.
  useEffect(
    () => () => {
      silenceVoice();
      live.current.narration.stopSessionBed();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // ----- her taps -----
  // ▶ of a session opened without a tap (link, reminder, reload): this tap unlocks the two players, like the card.
  function startHere() {
    const frozen = freeze();
    if (!frozen.items.length) return;
    if (narration.activePlaybackId) narration.stop();
    narration.prime();
    narration.startSessionBed({ trackId: sessionTrackFor(frozen.number) });
    begin(frozen);
  }

  // Nothing sounding: she paused, or the bed went quiet during the music between two items.
  const quiet = paused || (phase === 'rest' && !bed.playing);
  function togglePause() {
    if (!quiet) {
      pausedRef.current = true;
      setPaused(true);
      narration.pauseSessionBed();
      dispatch({ type: 'bed_paused' });
      return;
    }
    const sheHadPaused = pausedRef.current;
    pausedRef.current = false;
    setPaused(false);
    resumeTried.current = false;
    narration.resumeSessionBed(); // inside the tap: here even Safari lets the bed play again
    dispatch({ type: 'bed_resumed' });
    // The bed had gone quiet by itself between two items: this tap moves on rather than wait for it.
    if (!sheHadPaused && engineRef.current.phase === 'rest') dispatch({ type: 'bed_time', seconds: engineRef.current.until });
  }

  function leave() {
    // Opened cold (reminder, link, reload) there is nothing under this screen: Home takes its place.
    if (navigation.canGoBack?.()) navigation.goBack();
    else navigation.replace('Main');
  }

  function stop() {
    dispatch({ type: 'stop' });
    leave();
  }

  // ----- what she sees -----
  const scene = anchorManifestationForState(state);
  const cover = scene ? (
    <>
      <GradientCover
        visualKey={scene.visual?.cacheKey}
        sceneCategory={scene.category}
        accent={typeof scene.accent === 'number' ? scene.accent : 0}
        radius={0}
        decorative
        style={StyleSheet.absoluteFill}
      />
      <View style={[StyleSheet.absoluteFill, styles.scrim]} />
    </>
  ) : null;
  const closeButton = (label, onPress, testID, color) => (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.close, pressed && styles.pressed]}
    >
      <Ionicons name="close" size={26} color={color} />
    </Pressable>
  );

  if (view === 'checkin') {
    const number = run ? run.number : opening.number;
    // Already answered (she is listening again): the card shows "come back tomorrow" at once.
    const answered = !!ds && (ds.number > number || (ds.number === number && !!ds.answeredOn));
    // Listened at night and answered the next morning: the next session is already open.
    const nextReady = answered && sessionCardState(ds, todayISO()) === 'listen';
    // What the voice said that the AI wrote for her today: reportable here, after the session, never in the middle of
    // it (texts written by the device are not AI content).
    const heard = ds && ds.number === number && ds.texts && ds.texts.source === 'ai' ? ds.texts : null;
    const written = heard ? [heard.recognition, ...(heard.affirmations || []), heard.closing].filter(Boolean).join('\n') : '';
    return (
      <SafeAreaView testID="session-screen" style={[styles.root, { backgroundColor: theme.bg }]}>
        <View style={styles.top}>{closeButton(t(S.close), leave, 'session-close', theme.text)}</View>
        <ScrollView contentContainerStyle={styles.checkinScroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <SessionCheckin
            sent={answered}
            nextReady={nextReady}
            streak={derived.streak}
            style={styles.checkin}
            // false when the answer was not counted: the card says so and Send stays
            onSubmit={({ text, via }) =>
              Promise.resolve(answerSessionCheckin({ day: todayISO(), text, via })).then((result) => !(result && result.counted === false))
            }
          />
          {written ? (
            <AiContentReportAction
              contentType="affirmation"
              contentRef={`daily-session:${number}:${heard.lang === 'en' ? 'en' : 'pt'}`}
              content={written}
              generation={{ source: 'daily-session' }}
              lang={heard.lang === 'en' ? 'en' : 'pt'}
              style={styles.report}
            />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (view === 'ready') {
    const possible = hasGuidedSession(state, lang);
    return (
      <SafeAreaView testID="session-screen" style={[styles.root, styles.dark]}>
        {cover}
        <View style={styles.top}>{closeButton(t(S.close), leave, 'session-close', '#FFFFFF')}</View>
        <View style={styles.center}>
          {possible ? (
            <>
              <Pressable
                testID="session-start"
                accessibilityRole="button"
                accessibilityLabel={t(S.start)}
                onPress={startHere}
                style={({ pressed }) => [styles.startButton, pressed && styles.pressed]}
              >
                <Ionicons name="play" size={56} color="#1B1B2A" style={styles.playNudge} />
              </Pressable>
              <Text style={styles.label}>{t(S.title, { n: opening.number })}</Text>
              <View style={styles.facts}>
                <Ionicons name="headset" size={16} color="#FFFFFF" />
                <Text style={styles.factText}>{t(S.minutes, { n: 7 })}</Text>
              </View>
            </>
          ) : (
            <Text testID="session-empty" style={styles.notice}>
              {t(S.noScene)}
            </Text>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const items = run.items;
  const item = items[index] || null;
  const total = timelineSeconds(items) || 1;
  const before = timelineSeconds(items.slice(0, Math.max(0, index)));
  const inItem = item ? Math.min(item.seconds + item.gapMs / 1000, Math.max(0, bed.seconds - voiceRef.current.startedAt)) : 0;
  const elapsed = Math.min(total, before + inItem);
  const journey = item && item.kind === 'journey' ? journeyForDay(day) : null;
  const L = lang === 'en' ? 'en' : 'pt';
  // On screen only when it helps: the text of an item whose voice failed, and the week's small step.
  const words = textShown && item ? item.text : journey ? journey.day.action[L] : '';

  return (
    <SafeAreaView testID="session-screen" style={[styles.root, styles.dark]}>
      {cover}
      <View style={styles.top}>{closeButton(t(S.stop), stop, 'session-stop', '#FFFFFF')}</View>
      <View testID={`session-item-${index}`} dataSet={{ itemIndex: String(index) }} style={styles.center}>
        <ProgressRing progress={elapsed / total} color="#FFFFFF" track="rgba(255,255,255,0.22)">
          <Pressable
            testID="session-pause"
            accessibilityRole="button"
            accessibilityLabel={t(quiet ? S.play : S.pause)}
            onPress={togglePause}
            style={({ pressed }) => [styles.pauseButton, pressed && styles.pressed]}
          >
            <Ionicons name={quiet ? 'play' : 'pause'} size={52} color="#FFFFFF" style={quiet ? styles.playNudge : null} />
          </Pressable>
        </ProgressRing>
        <Text testID="session-label" accessibilityLiveRegion="polite" style={styles.label}>
          {item ? t(LABEL[item.kind] || LABEL.respiro) : ''}
        </Text>
        <View style={styles.facts}>
          <Ionicons name="headset" size={16} color="#FFFFFF" />
          <Text testID="session-minutes" style={styles.factText}>
            {t(S.minutes, { n: Math.max(1, Math.ceil((total - elapsed) / 60)) })}
          </Text>
        </View>
        {words ? (
          <Text testID="session-words" style={styles.words}>
            {words}
          </Text>
        ) : null}
      </View>
      {deviceVoice ? (
        <Text testID="session-device-voice-notice" numberOfLines={1} adjustsFontSizeToFit style={styles.notice}>
          {t(S.deviceVoice)}
        </Text>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  dark: { backgroundColor: '#10101C' },
  scrim: { backgroundColor: 'rgba(8,8,20,0.5)' },
  top: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 12, paddingTop: 6 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 48 },
  ring: { width: RING, height: RING, borderRadius: RING / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  ringCore: {
    width: RING - 16,
    height: RING - 16,
    borderRadius: RING / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1A2030', // opaque: the sweeping halves must not show through
  },
  pauseButton: { width: RING - 16, height: RING - 16, borderRadius: RING / 2, alignItems: 'center', justifyContent: 'center' },
  startButton: {
    width: 132,
    height: 132,
    borderRadius: 66,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.94)',
  },
  playNudge: { marginLeft: 6 },
  label: { color: '#FFFFFF', fontFamily: SERIF, fontSize: 30, lineHeight: 38, textAlign: 'center', marginTop: 28 },
  facts: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  factText: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '700', marginLeft: 6 },
  words: { color: '#FFFFFF', fontSize: 18, lineHeight: 27, textAlign: 'center', marginTop: 22, maxWidth: 420 },
  notice: {
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    paddingHorizontal: 24,
    paddingBottom: 20,
    opacity: 0.9,
  },
  checkinScroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 32 },
  checkin: { width: '100%', maxWidth: 480, alignSelf: 'center' },
  report: { alignSelf: 'center', marginTop: 20 },
});
