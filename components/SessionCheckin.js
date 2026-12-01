import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import PrimaryButton from './PrimaryButton';
import { useTheme } from '../ui/theme';
import { alpha } from '../utils/colors';
import { useT } from '../utils/useT';
import { DAILY_TEXT_LIMITS } from '../utils/dailySession';
import { cancel, getCapability, recognize, requestPermission, stop } from '../services/practiceSpeech';

// The last card of the daily session: one question, answered by voice or by text.
//
//   <SessionCheckin
//     onSubmit={({ text, via }) => answerSessionCheckin({ day, text, via })}
//                            // may return (or resolve to) false: not counted, the card says so and Send stays
//     sent={answeredToday}   // optional: true shows the "come back tomorrow" state; omitted, the card shows it
//                            // by itself right after the tap on Send
//     nextReady={bool}       // optional: after sending, the next session is already open (instead of "tomorrow")
//     streak={state.streak}  // optional: the number shown after sending
//     style={...}            // optional: outer container
//   />
//
// `text` is already one line, 2+ letters and at most DAILY_TEXT_LIMITS.checkin characters; `via` is 'voice' when a
// dictation went into the answer, 'text' otherwise. The card never records: dictation goes through
// services/practiceSpeech.js (on the device on iPhone and Android, the browser's recognizer on the website), the
// transcript lands in the field and she can fix it before sending.

const CHECKIN_MAX_SECONDS = 60;
const CHECKIN_MAX_CHARS = DAILY_TEXT_LIMITS.checkin;

const COPY = {
  question: { pt: 'Como foi?\nComo está o seu dia?', en: 'How was it?\nHow’s your day going?' },
  speak: { pt: 'Falar', en: 'Speak' },
  listening: { pt: 'Ouvindo… toque para terminar', en: 'Listening… tap to finish' },
  placeholder: { pt: 'Ou escreva aqui', en: 'Or type here' },
  placeholderOnly: { pt: 'Escreva aqui', en: 'Type here' },
  send: { pt: 'Enviar', en: 'Send' },
  info: { pt: 'O que acontece com a sua resposta', en: 'What happens to your answer' },
  infoTitle: { pt: 'A sua resposta', en: 'Your answer' },
  infoDevice: {
    pt: 'Fica só neste aparelho. A Celeste guarda as 30 mais recentes.',
    en: 'It stays on this device only. Celeste keeps the latest 30.',
  },
  infoAi: {
    pt: 'Se você autorizou os textos com IA, a resposta mais recente passa pelo servidor da Celeste até a Anthropic (ou a OpenAI, de reserva) para escrever a sua próxima sessão. O servidor não guarda o conteúdo. Sem essa autorização, nada sai do aparelho.',
    en: 'If you allowed AI texts, your latest answer goes through Celeste’s server to Anthropic (or OpenAI as a backup) to write your next session. The server doesn’t keep the content. Without that permission, nothing leaves the device.',
  },
  infoVoiceDevice: {
    pt: 'Ao falar, o microfone só liga depois do seu toque, por até 60 segundos. A fala vira texto no próprio aparelho e você pode corrigir antes de enviar. O áudio nunca é guardado nem enviado.',
    en: 'When you speak, the microphone starts only after your tap, for up to 60 seconds. Your speech becomes text on the device itself, and you can fix it before sending. The audio is never stored or sent.',
  },
  infoVoiceWeb: {
    pt: 'Ao falar, o microfone só liga depois do seu toque, por até 60 segundos. O reconhecimento da fala é do navegador e pode seguir as regras dele; você pode corrigir o texto antes de enviar. A Celeste nunca guarda nem envia o áudio.',
    en: 'When you speak, the microphone starts only after your tap, for up to 60 seconds. Speech recognition is provided by your browser and may follow its rules; you can fix the text before sending. Celeste never stores or sends the audio.',
  },
  close: { pt: 'Fechar', en: 'Close' },
  denied: {
    pt: 'Microfone sem permissão. Escreva a sua resposta.',
    en: 'Microphone access is off. Type your answer.',
  },
  unavailable: {
    pt: 'Ditado indisponível. Escreva a sua resposta.',
    en: 'Dictation unavailable. Type your answer.',
  },
  unheard: {
    pt: 'Não ouvi. Toque de novo ou escreva.',
    en: 'Didn’t catch that. Tap again or type.',
  },
  dayInARow: { pt: 'dia seguido', en: 'day in a row' },
  daysInARow: { pt: 'dias seguidos', en: 'days in a row' },
  comeBack: { pt: 'Volta amanhã', en: 'Come back tomorrow' },
  nextReady: { pt: 'Sua próxima sessão já está pronta', en: 'Your next session is ready' },
  refused: { pt: 'Não deu para guardar. Tente de novo.', en: 'That didn’t save. Please try again.' },
};

// Why the dictation did not happen: 'denied' and 'unavailable' take the microphone away (the field stays);
// 'unheard' keeps it for another try; a cancelled listening says nothing.
const SILENT = new Set(['cancelled', 'module_destroyed']);
const DENIED = new Set(['permission_denied', 'permission_required']);
const UNHEARD = new Set([
  'audio_error',
  'client_error',
  'no_match',
  'on_device_recognizer_error',
  'rate_limited',
  'recognition_error',
  'recognition_timeout',
  'recognizer_busy',
  'recognizer_unavailable',
  'speech_timeout',
]);
function voiceIssue(code) {
  if (SILENT.has(code)) return null;
  if (DENIED.has(code)) return 'denied';
  return UNHEARD.has(code) ? 'unheard' : 'unavailable';
}

function capabilityIssue(capability) {
  if (!capability?.supported) return 'unavailable';
  return capability.authorization === 'denied' ? 'denied' : null;
}

// What may be sent: one line, at most 600 characters, and only with 2 letters or more. Anything else is ''.
export function checkinAnswer(value) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, CHECKIN_MAX_CHARS) : '';
  return (text.match(/\p{L}/gu) || []).length >= 2 ? text : '';
}

export default function SessionCheckin({ onSubmit, sent, nextReady, streak, style }) {
  const theme = useTheme();
  const { t, lang } = useT();
  const locale = lang === 'en' ? 'en-US' : 'pt-BR';
  const [text, setText] = useState('');
  const [phase, setPhase] = useState('idle'); // idle | busy | listening
  const [issue, setIssue] = useState(null); // null | denied | unavailable | unheard
  const [infoOpen, setInfoOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [refused, setRefused] = useState(false);
  const dictated = useRef(false);
  const mounted = useRef(true);

  // Before any tap: a device that cannot dictate shows only the field and one line saying why.
  useEffect(() => {
    mounted.current = true;
    getCapability({ locale })
      .then((capability) => {
        if (mounted.current) setIssue((current) => current || capabilityIssue(capability));
      })
      .catch(() => {});
    return () => {
      mounted.current = false;
      cancel().catch(() => {});
    };
  }, [locale]);

  const onMic = useCallback(async () => {
    if (phase === 'listening') {
      // Second tap: finish and keep what was heard (the pending recognize() below delivers it).
      setPhase('busy');
      stop().catch(() => {});
      return;
    }
    if (phase !== 'idle') return;
    setIssue(null);
    setPhase('busy');
    try {
      let capability = await getCapability({ locale });
      // On the website the browser asks by itself when the recognizer starts.
      if (Platform.OS !== 'web' && capability.authorization !== 'authorized' && capability.canRequestPermission) {
        capability = await requestPermission({ locale });
      }
      if (!mounted.current) return;
      const blocked =
        capabilityIssue(capability) ||
        (Platform.OS !== 'web' && capability.authorization !== 'authorized' ? 'denied' : null);
      if (blocked) {
        setIssue(blocked);
        return;
      }
      setPhase('listening');
      const result = await recognize({ locale, maxSeconds: CHECKIN_MAX_SECONDS });
      if (!mounted.current) return;
      dictated.current = true;
      setText((current) => `${current} ${result.candidates[0]}`.trim().slice(0, CHECKIN_MAX_CHARS));
    } catch (error) {
      if (mounted.current) setIssue(voiceIssue(error?.code));
    } finally {
      if (mounted.current) setPhase('idle');
    }
  }, [locale, phase]);

  const onChangeText = useCallback((value) => {
    if (!value) dictated.current = false;
    setText(value.slice(0, CHECKIN_MAX_CHARS));
  }, []);

  const answer = checkinAnswer(text);
  const canSend = Boolean(answer) && phase === 'idle' && !submitted;
  const send = useCallback(() => {
    if (!canSend) return;
    setSubmitted(true);
    setRefused(false);
    Promise.resolve(onSubmit?.({ text: answer, via: dictated.current ? 'voice' : 'text' }))
      .then((accepted) => accepted !== false)
      .catch(() => false)
      .then((accepted) => {
        if (accepted || !mounted.current) return;
        setSubmitted(false);
        setRefused(true);
      });
  }, [answer, canSend, onSubmit]);

  const serif = theme.typeFamilies?.serif;

  if (sent ?? submitted) {
    const days = Number.isFinite(streak) && streak > 0 ? Math.floor(streak) : 0;
    return (
      <View testID="session-checkin" style={[styles.root, style]}>
        <View testID="checkin-done" accessibilityLiveRegion="polite" style={styles.done}>
          {days ? (
            <>
              <View style={styles.streakRow}>
                <Ionicons name="flame" size={34} color={theme.warning} />
                <Text testID="checkin-streak" style={[styles.streakNumber, { color: theme.text, fontFamily: serif }]}>
                  {days}
                </Text>
              </View>
              <Text style={[styles.streakLabel, { color: theme.textMuted }]}>
                {t(days === 1 ? COPY.dayInARow : COPY.daysInARow)}
              </Text>
            </>
          ) : (
            <Ionicons name="checkmark-circle" size={56} color={theme.success} />
          )}
          <Text style={[styles.comeBack, { color: theme.text, fontFamily: serif }]}>
            {t(nextReady ? COPY.nextReady : COPY.comeBack)}
          </Text>
        </View>
      </View>
    );
  }

  const micHidden = issue === 'denied' || issue === 'unavailable';
  const listening = phase === 'listening';

  return (
    <View testID="session-checkin" style={[styles.root, style]}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[styles.question, { color: theme.text, fontFamily: serif }]}>
          {t(COPY.question)}
        </Text>
        <Pressable
          testID="checkin-info"
          accessibilityRole="button"
          accessibilityLabel={t(COPY.info)}
          onPress={() => setInfoOpen(true)}
          hitSlop={8}
          style={({ pressed }) => [styles.infoButton, pressed && styles.pressed]}
        >
          <Ionicons name="information-circle-outline" size={24} color={theme.textMuted} />
        </Pressable>
      </View>

      {micHidden ? null : (
        <View style={styles.micArea}>
          <Pressable
            testID="checkin-mic"
            accessibilityRole="button"
            accessibilityLabel={t(listening ? COPY.listening : COPY.speak)}
            accessibilityState={{ busy: phase === 'busy' }}
            disabled={phase === 'busy'}
            onPress={onMic}
            style={({ pressed }) => [
              styles.mic,
              { backgroundColor: listening ? theme.danger : theme.accent },
              pressed && styles.pressed,
            ]}
          >
            {phase === 'busy' ? (
              <ActivityIndicator color={theme.accentInk} />
            ) : (
              <Ionicons name={listening ? 'stop' : 'mic'} size={listening ? 34 : 42} color={theme.accentInk} />
            )}
          </Pressable>
          <Text style={[styles.micLabel, { color: listening ? theme.danger : theme.textMuted }]}>
            {t(listening ? COPY.listening : COPY.speak)}
          </Text>
        </View>
      )}

      {issue ? (
        <View testID="checkin-voice-notice" accessibilityLiveRegion="polite" style={styles.notice}>
          <Ionicons name={micHidden ? 'mic-off-outline' : 'ear-outline'} size={18} color={theme.textMuted} />
          <Text style={[styles.noticeText, { color: theme.textMuted }]}>{t(COPY[issue])}</Text>
        </View>
      ) : null}

      <TextInput
        testID="checkin-text"
        accessibilityLabel={t(COPY.question)}
        value={text}
        onChangeText={onChangeText}
        placeholder={t(micHidden ? COPY.placeholderOnly : COPY.placeholder)}
        placeholderTextColor={theme.textMuted}
        maxLength={CHECKIN_MAX_CHARS}
        multiline
        editable={!listening}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          styles.input,
          { color: theme.text, backgroundColor: theme.surface, borderColor: focused ? theme.accent : theme.border },
        ]}
      />

      {refused ? (
        <Text testID="checkin-refused" accessibilityLiveRegion="polite" style={[styles.refused, { color: theme.danger }]}>
          {t(COPY.refused)}
        </Text>
      ) : null}

      <PrimaryButton
        testID="checkin-send"
        label={COPY.send}
        icon="arrow-up"
        disabled={!canSend}
        onPress={send}
        style={styles.send}
      />

      <Modal visible={infoOpen} transparent animationType="fade" onRequestClose={() => setInfoOpen(false)}>
        <View accessibilityViewIsModal style={[styles.backdrop, { backgroundColor: alpha('#101827', 0.48) }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(COPY.close)}
            onPress={() => setInfoOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View testID="checkin-info-sheet" style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
            <Text accessibilityRole="header" style={[styles.sheetTitle, { color: theme.text }]}>
              {t(COPY.infoTitle)}
            </Text>
            {[
              ['phone-portrait-outline', COPY.infoDevice],
              ['sparkles-outline', COPY.infoAi],
              ['mic-outline', Platform.OS === 'web' ? COPY.infoVoiceWeb : COPY.infoVoiceDevice],
            ].map(([icon, copy]) => (
              <View key={icon} style={styles.sheetLine}>
                <Ionicons name={icon} size={21} color={theme.accent} />
                <Text style={[styles.sheetText, { color: theme.text }]}>{t(copy)}</Text>
              </View>
            ))}
            <PrimaryButton
              testID="checkin-info-close"
              label={COPY.close}
              variant="soft"
              onPress={() => setInfoOpen(false)}
              style={styles.sheetClose}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'flex-start' },
  question: { flex: 1, fontSize: 26, lineHeight: 33, letterSpacing: -0.2 },
  infoButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10, marginTop: -6 },
  pressed: { opacity: 0.7 },
  micArea: { alignItems: 'center', marginTop: 22 },
  mic: {
    width: 108,
    height: 108,
    borderRadius: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micLabel: { marginTop: 10, fontSize: 14, fontWeight: '600' },
  notice: { flexDirection: 'row', alignItems: 'center', marginTop: 16 },
  noticeText: { flex: 1, marginLeft: 8, fontSize: 13.5, lineHeight: 19 },
  input: {
    marginTop: 18,
    minHeight: 104,
    maxHeight: 180,
    borderWidth: 1.5,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    fontSize: 16,
    lineHeight: 23,
    textAlignVertical: 'top',
    // The focus is shown by the border in the accent color, not by the browser's black outline.
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : null),
  },
  refused: { marginTop: 12, fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
  send: { marginTop: 16 },
  done: { alignItems: 'center', paddingVertical: 12 },
  streakRow: { flexDirection: 'row', alignItems: 'center' },
  streakNumber: { marginLeft: 8, fontSize: 58, lineHeight: 64 },
  streakLabel: { marginTop: 2, fontSize: 14, fontWeight: '600' },
  comeBack: { marginTop: 14, fontSize: 26, lineHeight: 33, textAlign: 'center' },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18 },
  sheet: { width: '100%', maxWidth: 440, borderWidth: 1, borderRadius: 26, padding: 22 },
  sheetTitle: { fontSize: 21, lineHeight: 27, fontWeight: '800', letterSpacing: -0.25, marginBottom: 6 },
  sheetLine: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 12 },
  sheetText: { flex: 1, fontSize: 14.5, lineHeight: 21, marginLeft: 12 },
  sheetClose: { marginTop: 20 },
});
