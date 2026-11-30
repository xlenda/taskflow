import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';

import PrimaryButton from '../components/PrimaryButton';
import { RELEASE_FEATURES } from '../constants/releaseFeatures';
import { useApp } from '../context/AppContext';
import {
  alarmVoiceOrDeviceSpeech,
  cancelAffirmationAlarm,
  getAffirmationAlarmCapability,
  requestAffirmationAlarmAuthorization,
  scheduleAffirmationAlarm,
  testAffirmationAlarm,
  wakeModeForPlatform,
} from '../services/affirmationAlarm';
import {
  cancelWakeReminders,
  getWakeReminderCapability,
  scheduleWakeReminders,
} from '../services/wakeReminders';
import { useTheme } from '../ui/theme';
import { alarmWeekdaysOrDefault } from '../utils/alarmSchedule';
import { wavBytesToBase64 } from '../utils/audioBase64';
import { alpha, accentAt } from '../utils/colors';
import { confirmAsync } from '../utils/confirm';
import { usePersonalNarration } from '../utils/usePersonalNarration';
import { useT } from '../utils/useT';
import {
  WAKE_SEQUENCE_MAX,
  alarmPhraseForState,
  estimateListeningSeconds,
  pendingAlarmSound,
  wakeSequenceItemsForState,
  wakeSequenceOptionsForState,
} from '../utils/wakeSequence';

const COPY = {
  saveChoice: { pt: 'Salvar minha escolha', en: 'Save my choice' },
  confirmTitle: { pt: 'Confirmar este despertador?', en: 'Confirm this alarm?' },
  confirmBody: {
    pt: 'Acordar às {time} com “{phrase}” nos dias escolhidos? O aparelho pedirá permissão em seguida.',
    en: 'Wake at {time} with “{phrase}” on the selected days? Your device will ask for permission next.',
  },
  confirmAction: { pt: 'Confirmar e ativar', en: 'Confirm and turn on' },
  savedDraft: {
    pt: 'Escolha salva neste aparelho. O alarme ainda não está ativo; ative-o no aplicativo instalado.',
    en: 'Choice saved on this device. The alarm is not active yet; turn it on in the installed app.',
  },
  title: { pt: 'Meu despertar', en: 'My wake-up' },
  subtitle: {
    pt: 'Monte o que você quer ouvir ao acordar.',
    en: 'Build what you want to hear when you wake up.',
  },
  sequenceTitle: { pt: 'Sua sequência', en: 'Your sequence' },
  sequenceBody: {
    pt: 'Escolha até 6 itens entre sua Cena-Âncora, visões e afirmações, na ordem que quiser. Ao despertar, basta ouvir: não há leitura nem microfone.',
    en: 'Choose up to 6 items from your Anchor Scene, visions, and affirmations, in any order. When you wake, just listen: there is no reading or microphone task.',
  },
  emptySequence: {
    pt: 'Sua sequência ainda está vazia. Adicione o primeiro item.',
    en: 'Your sequence is still empty. Add the first item.',
  },
  add: { pt: 'Adicionar', en: 'Add' },
  listenNow: { pt: 'Ouvir agora', en: 'Listen now' },
  moveUp: { pt: 'Subir “{title}”', en: 'Move “{title}” up' },
  moveDown: { pt: 'Descer “{title}”', en: 'Move “{title}” down' },
  remove: { pt: 'Tirar “{title}” da sequência', en: 'Remove “{title}” from the sequence' },
  count: { pt: '{n} de {max} itens', en: '{n} of {max} items' },
  estimateSeconds: { pt: 'cerca de {n} s para ouvir', en: 'about {n} s of listening' },
  estimateMinutes: { pt: 'cerca de {n} min para ouvir', en: 'about {n} min of listening' },
  full: {
    pt: 'Sequência completa: tire um item para incluir outro.',
    en: 'Sequence full: remove an item to add another.',
  },
  soundUpdate: {
    pt: 'O som do alarme será atualizado para: “{phrase}”',
    en: 'The alarm sound will update to: “{phrase}”',
  },
  noPhrase: {
    pt: 'Sem uma frase, o alarme fica desligado. Adicione um item à sua sequência.',
    en: 'Without a phrase, the alarm stays off. Add an item to your sequence.',
  },
  time: { pt: 'Horário', en: 'Time' },
  timeHint: { pt: 'Use o formato 07:30.', en: 'Use the 07:30 format.' },
  days: { pt: 'Dias da semana', en: 'Days of the week' },
  daysHint: { pt: 'Escolha pelo menos um dia.', en: 'Choose at least one day.' },
  activate: { pt: 'Ativar despertador', en: 'Turn alarm on' },
  update: { pt: 'Salvar alterações', en: 'Save changes' },
  saveAgain: { pt: 'Salvar de novo', en: 'Save again' },
  test: { pt: 'Testar despertador', en: 'Test alarm' },
  testWaiting: { pt: 'Toca em 10 s', en: 'Rings in 10 s' },
  testAsked: { pt: 'Tocou?', en: 'Did it ring?' },
  testFailed: {
    pt: 'O aparelho não confirmou o teste. Tente de novo.',
    en: 'Your device did not confirm the test. Try again.',
  },
  deactivate: { pt: 'Desativar despertador', en: 'Turn alarm off' },
  deactivateTitle: { pt: 'Desativar o despertador?', en: 'Turn the alarm off?' },
  deactivateBody: {
    pt: 'O conteúdo não tocará mais no horário programado.',
    en: 'The content will no longer play at the scheduled time.',
  },
  deactivateConfirm: { pt: 'Desativar', en: 'Turn off' },
  cancel: { pt: 'Cancelar', en: 'Cancel' },
  checking: { pt: 'Verificando este aparelho…', en: 'Checking this device…' },
  scheduling: { pt: 'Confirmando com o aparelho…', en: 'Confirming with your device…' },
  active: { pt: 'Ativo às {time}.', en: 'Active at {time}.' },
  activeDeviceVoice: {
    pt: 'Ativo às {time}, com a voz do aparelho.',
    en: 'Active at {time}, with your phone’s voice.',
  },
  ready: {
    pt: 'A permissão será solicitada somente quando você tocar em Ativar despertador.',
    en: 'Permission is requested only after you tap Turn alarm on.',
  },
  changed: {
    pt: 'Há alterações ainda não salvas. O despertador atual continua como estava.',
    en: 'There are unsaved changes. Your current alarm remains unchanged.',
  },
  denied: {
    pt: 'A permissão de Alarmes está desligada. Ative nos Ajustes para o despertador tocar.',
    en: 'Alarms permission is off. Turn it on in Settings so your alarm can ring.',
  },
  permissionRequired: {
    pt: 'Conclua a permissão de Alarmes e Notificações que o aparelho abriu. Ao voltar, toque em Ativar novamente.',
    en: 'Complete the Alarm and Notification permission opened by your device. When you return, tap Turn on again.',
  },
  permissionFailed: {
    pt: 'Não foi possível verificar a permissão do aparelho. O despertador não foi alterado; tente novamente.',
    en: 'Your device permission could not be checked. Your alarm was not changed; try again.',
  },
  openSettings: { pt: 'Abrir Ajustes', en: 'Open Settings' },
  failed: {
    pt: 'O aparelho não confirmou o agendamento. Nada foi salvo; tente novamente.',
    en: 'Your device did not confirm the schedule. Nothing was saved; try again.',
  },
  cancelled: { pt: 'Despertador desativado.', en: 'Alarm turned off.' },
  cancelFailed: {
    pt: 'O aparelho não confirmou a desativação. O despertador continua marcado como ativo.',
    en: 'Your device did not confirm cancellation. The alarm remains marked as active.',
  },
  webUnsupported: {
    pt: 'No site você pode preparar e ouvir sua sequência. Para acordar com um alarme real, use o app instalado em um iPhone compatível.',
    en: 'On the website you can prepare and hear your sequence. For a real wake-up alarm, use the installed app on a compatible iPhone.',
  },
  // Why the alarm cannot exist here, in words (REASON_COPY); the technical code stays behind ⓘ.
  needsIos26: {
    pt: 'O despertador que toca sozinho precisa do iOS 26.',
    en: 'The alarm that rings on its own needs iOS 26.',
  },
  nativeMissing: {
    pt: 'Esta versão do app ainda não traz o despertador. Atualize o Celeste.',
    en: 'This version of the app doesn’t include the alarm yet. Update Celeste.',
  },
  nativeIncomplete: {
    pt: 'O despertador desta versão está incompleto. Atualize o Celeste.',
    en: 'The alarm in this version is incomplete. Update Celeste.',
  },
  unsupported: {
    pt: 'O despertador não está disponível neste aparelho.',
    en: 'The alarm is unavailable on this device.',
  },
  pickerTitle: { pt: 'Adicionar ao despertar', en: 'Add to your wake-up' },
  pickerBody: {
    pt: 'As opções abaixo vieram apenas do que você criou no Celeste.',
    en: 'The options below come only from what you created in Celeste.',
  },
  visionsTab: { pt: 'Visões', en: 'Visions' },
  affirmationsTab: { pt: 'Afirmações', en: 'Affirmations' },
  inSequence: { pt: 'Na sequência', en: 'In the sequence' },
  custom: { pt: 'Minha própria afirmação', en: 'My own affirmation' },
  customPlaceholder: {
    pt: 'Eu acordo presente e pronta para o meu dia.',
    en: 'I wake up present and ready for my day.',
  },
  useCustom: { pt: 'Usar esta frase', en: 'Use this affirmation' },
  noOptions: {
    pt: 'Crie uma manifestação ou transforme um sonho para receber seu primeiro conteúdo pessoal.',
    en: 'Create a manifestation or transform a dream to receive your first personal content.',
  },
  affirmation: { pt: 'Afirmação', en: 'Affirmation' },
  vision: { pt: 'Visão', en: 'Vision' },
  anchor: { pt: 'Cena-Âncora', en: 'Anchor Scene' },
  manifestation: { pt: 'Manifestação', en: 'Manifestation' },
  dream: { pt: 'Sonho', en: 'Dream' },
  yours: { pt: 'Sua frase', en: 'Your phrase' },
  close: { pt: 'Fechar', en: 'Close' },
  back: { pt: 'Voltar', en: 'Back' },
  // The mode label beside ⓘ, and what ⓘ explains (infoLines).
  alarmLabel: { pt: 'Despertador', en: 'Alarm' },
  info: { pt: 'Como funciona', en: 'How it works' },
  infoAlarm: {
    pt: 'Toca no horário com o primeiro item da sua sequência. Ao abrir, você ouve a sequência inteira.',
    en: 'Rings at your time with the first item of your sequence. When you open it, you hear the whole sequence.',
  },
  infoTest: {
    pt: 'Testar despertador toca em 10 segundos com o mesmo som. Se não tocar, confira o volume e a permissão de Alarmes nos Ajustes.',
    en: 'Test alarm rings in 10 seconds with the same sound. If it stays quiet, check the volume and the Alarms permission in Settings.',
  },
  infoDeviceVoice: {
    pt: 'A voz da Celeste não ficou pronta, então o aparelho lê a frase. Toque em Salvar de novo para tentar outra vez.',
    en: 'Celeste’s voice wasn’t ready, so your phone reads the phrase. Tap Save again to try once more.',
  },
  infoReminder: {
    pt: 'Avisa no horário e abre sua sequência. A voz toca quando você abre.',
    en: 'It notifies you at your time and opens your sequence. The voice plays when you open it.',
  },
  infoSilentIos: {
    pt: 'Não toca no modo silencioso nem em Foco.',
    en: 'It doesn’t ring in silent mode or Focus.',
  },
  infoSilentAndroid: {
    pt: 'Não toca no modo silencioso nem em Não Perturbe.',
    en: 'It doesn’t ring in silent mode or Do Not Disturb.',
  },
  infoLate: { pt: 'Pode atrasar alguns minutos.', en: 'It may arrive a few minutes late.' },
  infoCode: { pt: 'Código: {code}', en: 'Code: {code}' },
  // Older iPhones and Android: an ordinary reminder, not an alarm (see wakeModeForPlatform).
  reminderLabel: { pt: 'Lembrete com som', en: 'Reminder with sound' },
  wakeOpensSession: { pt: 'Abrir com a sessão de 7 minutos', en: 'Open with the 7-minute session' },
  reminderActivate: { pt: 'Ativar lembrete', en: 'Turn reminder on' },
  reminderDeactivate: { pt: 'Desativar lembrete', en: 'Turn reminder off' },
  reminderConfirmTitle: { pt: 'Ativar este lembrete?', en: 'Turn on this reminder?' },
  reminderConfirmBody: {
    pt: 'Receber um lembrete com som às {time} nos dias escolhidos para ouvir sua sequência?',
    en: 'Get a reminder with sound at {time} on the selected days to hear your sequence?',
  },
  reminderPermissionNote: {
    pt: 'O aparelho pedirá permissão para notificações.',
    en: 'Your device will ask for notification permission.',
  },
  reminderNoPhrase: {
    pt: 'Adicione um item à sua sequência para ativar o lembrete.',
    en: 'Add an item to your sequence to turn the reminder on.',
  },
  reminderUnsupported: {
    pt: 'O lembrete do despertar não está disponível neste aparelho.',
    en: 'The wake-up reminder is unavailable on this device.',
  },
  reminderDeactivateTitle: { pt: 'Desativar o lembrete?', en: 'Turn the reminder off?' },
  reminderDeactivateBody: {
    pt: 'O lembrete não aparecerá mais no horário escolhido.',
    en: 'The reminder will no longer appear at the chosen time.',
  },
  reminderActive: { pt: 'Lembrete ativo às {time}.', en: 'Reminder on at {time}.' },
  reminderReady: {
    pt: 'A permissão de notificações será pedida somente quando você tocar em Ativar lembrete.',
    en: 'Notification permission is requested only after you tap Turn reminder on.',
  },
  reminderDenied: {
    pt: 'As notificações do Celeste estão desligadas. Ative-as nos Ajustes para receber o lembrete.',
    en: 'Celeste notifications are off. Turn them on in Settings to get the reminder.',
  },
  reminderCancelled: { pt: 'Lembrete desativado.', en: 'Reminder turned off.' },
  reminderChanged: {
    pt: 'Há alterações ainda não salvas. O lembrete atual continua como estava.',
    en: 'There are unsaved changes. Your current reminder remains unchanged.',
  },
  reminderCancelFailed: {
    pt: 'O aparelho não confirmou a desativação. O lembrete continua marcado como ativo.',
    en: 'Your device did not confirm cancellation. The reminder remains marked as active.',
  },
};

const REASON_COPY = {
  ios_version_unsupported: COPY.needsIos26,
  native_module_missing: COPY.nativeMissing,
  alarmkit_sdk_unavailable: COPY.nativeMissing,
  native_module_incomplete: COPY.nativeIncomplete,
};

// The rules of this screen, pure and exported so scripts/verificar-tela-despertador.js runs them.
// `mode` is wakeModeForPlatform: 'alarm' (AlarmKit, iOS 26+), 'reminder' (an ordinary reminder with
// sound that opens the sequence: older iPhones and Android) or 'none' (the website).

export const modeLabel = (mode) => (mode === 'reminder' ? COPY.reminderLabel : COPY.alarmLabel);

// "Testar despertador" exists only for a real alarm the device already lets ring.
export const showsAlarmTest = (mode, capability) => mode === 'alarm' && capability?.canTest === true;

export const activeStatus = (mode, soundSource) =>
  mode === 'reminder' ? COPY.reminderActive : soundSource === 'local_speech' ? COPY.activeDeviceVoice : COPY.active;

// What the device says about itself: the sentence for the status line and the technical code for ⓘ.
// Null when it is ready (or on the website, which has its own sentence).
export function deviceStatus(mode, capability) {
  if (!capability || mode === 'none') return null;
  const code = capability.reason || null;
  if (capability.authorization === 'denied') {
    return { copy: mode === 'reminder' ? COPY.reminderDenied : COPY.denied, code: code || 'authorization_denied' };
  }
  if (capability.supported === true) return null;
  if (mode === 'reminder') return { copy: COPY.reminderUnsupported, code };
  return { copy: REASON_COPY[code] || COPY.unsupported, code };
}

// The main button. Loud to turn it on or when time or days changed; quiet when only saving again helps
// (a failed sync, or the device voice in use: the Celeste voice is tried again only then); gone when an
// active wake-up has nothing to save.
export function saveAction({ web, mode, enabled, dirty, needsResave }) {
  if (web) return { label: COPY.saveChoice, variant: 'solid' };
  if (!enabled) return { label: mode === 'reminder' ? COPY.reminderActivate : COPY.activate, variant: 'solid' };
  if (dirty) return { label: COPY.update, variant: 'solid' };
  return needsResave ? { label: COPY.saveAgain, variant: 'soft' } : null;
}

// What ⓘ explains, one fact per line: how this mode wakes her, its limits and, last, the technical code.
export function infoLines({ mode, os, canTest, soundSource, code }) {
  const lines =
    mode === 'reminder'
      ? [
          { icon: 'notifications-outline', copy: COPY.infoReminder },
          { icon: 'volume-mute-outline', copy: os === 'ios' ? COPY.infoSilentIos : COPY.infoSilentAndroid },
          os === 'ios' ? { icon: 'alarm-outline', copy: COPY.needsIos26 } : { icon: 'time-outline', copy: COPY.infoLate },
        ]
      : [
          { icon: 'alarm-outline', copy: COPY.infoAlarm },
          ...(canTest ? [{ icon: 'play-circle-outline', copy: COPY.infoTest }] : []),
          ...(soundSource === 'local_speech' ? [{ icon: 'phone-portrait-outline', copy: COPY.infoDeviceVoice }] : []),
        ];
  return code ? [...lines, { icon: 'code-slash-outline', copy: COPY.infoCode, params: { code } }] : lines;
}

const WEEKDAYS = [
  { value: 1, label: { pt: 'Seg', en: 'Mon' }, full: { pt: 'segunda-feira', en: 'Monday' } },
  { value: 2, label: { pt: 'Ter', en: 'Tue' }, full: { pt: 'terça-feira', en: 'Tuesday' } },
  { value: 3, label: { pt: 'Qua', en: 'Wed' }, full: { pt: 'quarta-feira', en: 'Wednesday' } },
  { value: 4, label: { pt: 'Qui', en: 'Thu' }, full: { pt: 'quinta-feira', en: 'Thursday' } },
  { value: 5, label: { pt: 'Sex', en: 'Fri' }, full: { pt: 'sexta-feira', en: 'Friday' } },
  { value: 6, label: { pt: 'Sáb', en: 'Sat' }, full: { pt: 'sábado', en: 'Saturday' } },
  { value: 7, label: { pt: 'Dom', en: 'Sun' }, full: { pt: 'domingo', en: 'Sunday' } },
];

const PICKER_TABS = [
  { kind: 'anchor', label: COPY.anchor },
  { kind: 'vision', label: COPY.visionsTab },
  { kind: 'affirmation', label: COPY.affirmationsTab },
];

const clean = (value, max = 800) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

const isValidTime = (value) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
  return !!match;
};

const editTime = (value) => {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
};

const sameDays = (left, right) => JSON.stringify(left) === JSON.stringify(right);

// A vision can be the alarm phrase (up to 280 characters): labels and notices quote only its start.
const brief = (text) => (text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text);

export default function AffirmationAlarmScreen() {
  const theme = useTheme();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const { t, lang } = useT();
  const { state, saveMorningRitualPreferences, addToWakeSequence } = useApp();
  const narration = usePersonalNarration();
  const ritual = state.morningRitual || {};
  // How this device wakes her; the same answer App.js uses to mount the alarm sync or the reminder sync.
  const wakeMode = wakeModeForPlatform(Platform);
  const reminderMode = wakeMode === 'reminder';
  // The sequence is saved as it is edited; time and days stay a draft until the
  // main button. The AlarmKit sound is the saved phrase, re-derived on each edit.
  const items = useMemo(() => wakeSequenceItemsForState(state, lang), [state, lang]);
  const options = useMemo(() => wakeSequenceOptionsForState(state, lang), [state, lang]);
  const selected = useMemo(() => alarmPhraseForState(state, items), [items, state]);
  // An active alarm switching to a new first phrase: the provider already saved
  // it and the native sync replaces the sound, so this is a notice, not a draft.
  // A reminder has no sound of its own to replace.
  const soundUpdate = reminderMode ? null : pendingAlarmSound(state, selected);
  const sequenceIds = useMemo(() => new Set(items.map((item) => item.id)), [items]);
  const full = items.length >= WAKE_SEQUENCE_MAX;
  // The reminder promises "sua sequência": with nothing in it, it stays off.
  const reminderEmpty = reminderMode && items.length === 0;
  const listeningSeconds = estimateListeningSeconds(items);

  const [time, setTime] = useState(() => isValidTime(ritual.reminderTime) ? ritual.reminderTime : '07:00');
  const [weekdays, setWeekdays] = useState(() => alarmWeekdaysOrDefault(ritual.weekdays));
  const [customText, setCustomText] = useState(() => clean(ritual.wakeCustomText, 280));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState('anchor');
  const [capability, setCapability] = useState(null);
  const [feedback, setFeedback] = useState(null);
  // The reason the device gave for the last failure: shown only behind ⓘ.
  const [failureCode, setFailureCode] = useState(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const operationRef = useRef(false);
  const mountedRef = useRef(true);
  const testTimerRef = useRef(null);

  const persistedDays = alarmWeekdaysOrDefault(ritual.weekdays);
  const dirty =
    time !== (isValidTime(ritual.reminderTime) ? ritual.reminderTime : '07:00') ||
    !sameDays(weekdays, persistedDays) ||
    (!reminderMode && ritual.reminderEnabled && ritual.wakeNarratorId !== narration.narratorId);
  // Notifications refused for good, or (Android 13+) turned off in Settings after being granted: that case comes
  // back as "can ask again", so an enabled reminder without permission counts as off whatever the label says.
  const permissionOff =
    feedback === 'denied' ||
    capability?.authorization === 'denied' ||
    (reminderMode && ritual.reminderEnabled && capability?.supported === true && capability.canSchedule === false);
  const alarmSettled = ritual.reminderEnabled && !dirty && !soundUpdate && !permissionOff;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(testTimerRef.current);
      narration.stop();
    };
  }, [narration.stop]);

  const refreshCapability = useCallback(async () => {
    try {
      const result = await (reminderMode ? getWakeReminderCapability() : getAffirmationAlarmCapability());
      if (mountedRef.current) setCapability(result);
    } catch (_error) {
      if (mountedRef.current) setCapability({ supported: false, reason: 'capability_error' });
    }
  }, [reminderMode]);

  useEffect(() => {
    if (!focused) {
      narration.stop();
      return undefined;
    }
    refreshCapability();
    return undefined;
  }, [focused, narration.stop, refreshCapability]);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && focused) refreshCapability();
    });
    return () => subscription.remove();
  }, [focused, refreshCapability]);

  const haptic = useCallback((success = false) => {
    if (Platform.OS === 'web') return;
    const action = success
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : Haptics.selectionAsync();
    action.catch(() => {});
  }, []);

  // Editing the sequence never asks for permission nor touches the native
  // alarm: the provider keeps the device-confirmed phrase until it is replaced.
  const saveSequence = useCallback((patch) => {
    if (operationRef.current) return;
    saveMorningRitualPreferences(patch);
    setFeedback(null);
    haptic();
  }, [haptic, saveMorningRitualPreferences]);

  // Only saves the choice: App's WakeReminderSync tells the service and re-creates an active reminder with the
  // new address, behind its own guards (reminder on, sequence not empty).
  const opensSession = ritual.wakeOpensSession === true;
  // The session needs an Anchor Scene (the same rule as its script): without one the switch is not shown.
  const hasSession = options.some((option) => option.kind === 'anchor');
  const toggleOpensSession = useCallback((value) => {
    if (operationRef.current) return;
    saveMorningRitualPreferences({ wakeOpensSession: value });
    haptic();
  }, [haptic, saveMorningRitualPreferences]);

  const addItem = useCallback((item) => {
    if (operationRef.current) return;
    if (addToWakeSequence({ kind: item.kind, id: item.id }).ok) {
      setFeedback(null);
      haptic();
    }
  }, [addToWakeSequence, haptic]);

  const moveItem = useCallback((index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = items.slice();
    [next[index], next[target]] = [next[target], next[index]];
    saveSequence({ wakeSequence: next });
  }, [items, saveSequence]);

  const removeItem = useCallback((index) => {
    saveSequence({ wakeSequence: items.filter((_, position) => position !== index) });
  }, [items, saveSequence]);

  const customInSequence = sequenceIds.has('custom');
  const canSaveCustom = clean(customText).length >= 4 && (customInSequence || !full);
  const saveCustom = useCallback(() => {
    if (!canSaveCustom) return;
    saveSequence({
      wakeCustomText: clean(customText, 280),
      wakeCustomLang: lang,
      wakeSequence: customInSequence ? items : [...items, { kind: 'affirmation', id: 'custom' }],
    });
  }, [canSaveCustom, customInSequence, customText, items, lang, saveSequence]);

  const toggleDay = useCallback((day) => {
    if (operationRef.current) return;
    setWeekdays((current) => {
      if (!current.includes(day)) return [...current, day].sort((left, right) => left - right);
      if (current.length === 1) {
        setFeedback('invalid_days');
        return current;
      }
      return current.filter((value) => value !== day);
    });
    haptic();
  }, [haptic]);

  // The Celeste voice for the phrase, or undefined: then the device speaks it (soundSource 'local_speech').
  // Activating and testing share it, so the test rings with the sound the alarm will use.
  const prepareAlarmVoice = useCallback(
    () =>
      alarmVoiceOrDeviceSpeech(async () => {
        const prepared = await narration.preparePersonal({
          text: selected.text,
          lang: selected.lang || lang,
        });
        return prepared.ok ? wavBytesToBase64(prepared.bytes) : null;
      }),
    [lang, narration, selected]
  );

  const activate = useCallback(async () => {
    if (operationRef.current || !selected || !isValidTime(time) || weekdays.length === 0) return;
    const confirmed = await confirmAsync({
      title: t(COPY.confirmTitle),
      message: t(COPY.confirmBody, { time, phrase: brief(selected.text) }),
      confirmLabel: t(COPY.confirmAction),
      cancelLabel: t(COPY.cancel),
      destructive: false,
      lang,
    });
    if (!confirmed || operationRef.current) return;
    operationRef.current = true;
    setBusy(true);
    setFeedback(null);
    setFailureCode(null);
    let activationStage = 'permission';
    try {
      narration.stop();
      const authorization = await requestAffirmationAlarmAuthorization();
      if (authorization.capability && mountedRef.current) {
        setCapability(authorization.capability);
      }
      if (authorization.ok !== true) {
        if (mountedRef.current) {
          setFailureCode(authorization.reason || null);
          setFeedback(
            authorization.reason === 'authorization_denied'
              ? 'denied'
              : authorization.reason === 'exact_alarm_permission_required' ||
                authorization.reason === 'notification_permission_required' ||
                authorization.reason === 'authorization_required'
              ? 'permission_required'
              : 'failed'
          );
        }
        return;
      }
      activationStage = 'schedule';
      const audioBase64Wav = await prepareAlarmVoice();
      const response = await scheduleAffirmationAlarm({
        time,
        weekdays,
        affirmation: selected.text,
        locale: selected.lang === 'en' ? 'en-US' : 'pt-BR',
        requestAuthorization: false,
        audioBase64Wav,
      });
      if (response.ok === true) {
        saveMorningRitualPreferences({
          reminderEnabled: true,
          alarmSyncError: false,
          reminderTime: time,
          weekdays,
          wakeAffirmationId: selected.id,
          wakeAffirmationText: selected.text,
          wakeAffirmationLang: selected.lang,
          wakeNarratorId: narration.narratorId,
          wakeSoundSource: response.soundSource,
        });
        if (mountedRef.current) {
          if (response.capability) setCapability(response.capability);
          setFeedback('scheduled');
          haptic(true);
        }
        return;
      }
      if (mountedRef.current) {
        if (response.capability) setCapability(response.capability);
        setFailureCode(response.reason || null);
        setFeedback(
          response.reason === 'authorization_denied'
            ? 'denied'
            : response.reason === 'exact_alarm_permission_required' ||
              response.reason === 'notification_permission_required' ||
              response.reason === 'authorization_required'
            ? 'permission_required'
            : 'failed'
        );
      }
    } catch (_error) {
      if (mountedRef.current) {
        setFeedback(activationStage === 'permission' ? 'permission_failed' : 'failed');
      }
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, [haptic, lang, narration, prepareAlarmVoice, saveMorningRitualPreferences, selected, t, time, weekdays]);

  // "Testar despertador": rings once in 10 s with the exact sound the alarm uses (the device voice when
  // that is what is scheduled; otherwise the same voice preparation as activating). It saves nothing.
  const testAlarm = useCallback(async () => {
    if (operationRef.current || !selected) return;
    operationRef.current = true;
    setBusy(true);
    setFeedback(null);
    setFailureCode(null);
    clearTimeout(testTimerRef.current);
    try {
      narration.stop();
      const audioBase64Wav =
        ritual.reminderEnabled && ritual.wakeSoundSource === 'local_speech'
          ? undefined
          : await prepareAlarmVoice();
      const response = await testAffirmationAlarm({
        affirmation: selected.text,
        locale: selected.lang === 'en' ? 'en-US' : 'pt-BR',
        requestAuthorization: false,
        audioBase64Wav,
      });
      if (!mountedRef.current) return;
      if (response.ok !== true) {
        setFailureCode(response.reason || null);
        setFeedback('test_failed');
        return;
      }
      setFeedback('test_waiting');
      testTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setFeedback((current) => (current === 'test_waiting' ? 'test_asked' : current));
      }, 10000);
    } catch (_error) {
      if (mountedRef.current) setFeedback('test_failed');
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, [narration, prepareAlarmVoice, ritual.reminderEnabled, ritual.wakeSoundSource, selected]);

  // Reminder mode: the reminder opens the sequence, so no voice is generated here and
  // notification permission is asked only after this explicit confirmation.
  const activateReminder = useCallback(async () => {
    if (operationRef.current || items.length === 0 || !selected || !isValidTime(time) || weekdays.length === 0) {
      return;
    }
    const confirmed = await confirmAsync({
      title: t(COPY.reminderConfirmTitle),
      message: [
        t(COPY.reminderConfirmBody, { time }),
        capability?.authorization === 'authorized' ? null : t(COPY.reminderPermissionNote),
      ]
        .filter(Boolean)
        .join(' '),
      confirmLabel: t(COPY.reminderActivate),
      cancelLabel: t(COPY.cancel),
      destructive: false,
      lang,
    });
    if (!confirmed || operationRef.current) return;
    operationRef.current = true;
    setBusy(true);
    setFeedback(null);
    setFailureCode(null);
    try {
      const response = await scheduleWakeReminders({ time, weekdays, lang });
      if (response.ok === true) {
        // The phrase pointer keeps the load-time rules satisfied; the reminder itself plays nothing.
        saveMorningRitualPreferences({
          reminderEnabled: true,
          alarmSyncError: false,
          reminderTime: time,
          weekdays,
          wakeAffirmationId: selected.id,
          wakeAffirmationText: selected.text,
          wakeAffirmationLang: selected.lang,
        });
        if (mountedRef.current) {
          setFeedback('scheduled');
          haptic(true);
        }
      } else if (mountedRef.current) {
        setFailureCode(response.error || null);
        setFeedback(response.error === 'permission_denied' ? 'denied' : 'failed');
      }
    } catch (_error) {
      if (mountedRef.current) setFeedback('failed');
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setBusy(false);
      refreshCapability();
    }
  }, [capability, haptic, items.length, lang, refreshCapability, saveMorningRitualPreferences, selected, t, time, weekdays]);

  const saveWebChoice = useCallback(() => {
    if (operationRef.current || !selected || !isValidTime(time) || weekdays.length === 0) return;
    saveMorningRitualPreferences({
      reminderTime: time,
      weekdays,
      wakeAffirmationId: selected.id,
      wakeAffirmationText: selected.text,
      wakeAffirmationLang: selected.lang || lang,
      wakeNarratorId: narration.narratorId,
    });
    setFeedback('saved_draft');
    haptic(true);
  }, [haptic, lang, narration.narratorId, saveMorningRitualPreferences, selected, time, weekdays]);

  const deactivate = useCallback(async () => {
    if (operationRef.current) return;
    const confirmed = await confirmAsync({
      title: t(reminderMode ? COPY.reminderDeactivateTitle : COPY.deactivateTitle),
      message: t(reminderMode ? COPY.reminderDeactivateBody : COPY.deactivateBody),
      confirmLabel: t(COPY.deactivateConfirm),
      cancelLabel: t(COPY.cancel),
      destructive: true,
      lang,
    });
    if (!confirmed || operationRef.current) return;
    operationRef.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const response = reminderMode ? await cancelWakeReminders() : await cancelAffirmationAlarm();
      if (response.ok === true) {
        saveMorningRitualPreferences({ reminderEnabled: false, alarmSyncError: false });
        if (mountedRef.current) {
          if (response.capability) setCapability(response.capability);
          setFeedback('cancelled');
          haptic(true);
        }
      } else if (mountedRef.current) {
        setFeedback('cancel_failed');
      }
    } catch (_error) {
      if (mountedRef.current) setFeedback('cancel_failed');
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, [haptic, lang, reminderMode, saveMorningRitualPreferences, t]);

  const goBack = useCallback(() => {
    if (operationRef.current) return;
    if (navigation.canGoBack?.()) navigation.goBack();
    else navigation.navigate('Main');
  }, [navigation]);

  const canSchedule = !!(
    selected &&
    isValidTime(time) &&
    weekdays.length > 0 &&
    capability &&
    capability.supported === true &&
    (capability.canSchedule || capability.canRequestAuthorization)
  );
  const canSaveChoice = !!(selected && isValidTime(time) && weekdays.length > 0);

  const device = deviceStatus(wakeMode, capability);
  // The green check means it will wake her: never while the device says it cannot or a test just failed.
  const settledOk = feedback === 'saved_draft' || (alarmSettled && !device && feedback !== 'test_failed');
  const save = saveAction({
    web: Platform.OS === 'web',
    mode: wakeMode,
    enabled: !!ritual.reminderEnabled,
    dirty,
    needsResave: !reminderMode && (!!ritual.alarmSyncError || ritual.wakeSoundSource === 'local_speech'),
  });

  const status = busy
    ? t(COPY.scheduling)
    : feedback === 'test_waiting'
    ? t(COPY.testWaiting)
    : feedback === 'test_asked'
    ? t(COPY.testAsked)
    : feedback === 'test_failed'
    ? t(COPY.testFailed)
    : feedback === 'saved_draft'
    ? t(COPY.savedDraft)
    : permissionOff
    ? t(reminderMode ? COPY.reminderDenied : COPY.denied)
    : feedback === 'permission_required'
    ? t(COPY.permissionRequired)
    : feedback === 'permission_failed'
    ? t(COPY.permissionFailed)
    : feedback === 'failed'
    ? t(COPY.failed)
    : feedback === 'cancel_failed'
    ? t(reminderMode ? COPY.reminderCancelFailed : COPY.cancelFailed)
    : feedback === 'cancelled'
    ? t(reminderMode ? COPY.reminderCancelled : COPY.cancelled)
    : feedback === 'invalid_days'
    ? t(COPY.daysHint)
    : device
    ? t(device.copy)
    : ritual.alarmSyncError && !reminderMode
    ? t(COPY.failed)
    : ritual.reminderEnabled && dirty
    ? t(reminderMode ? COPY.reminderChanged : COPY.changed)
    : soundUpdate
    ? t(COPY.soundUpdate, { phrase: brief(soundUpdate.text) })
    : ritual.reminderEnabled
    ? t(activeStatus(wakeMode, ritual.wakeSoundSource), { time: ritual.reminderTime || '07:00' })
    : reminderEmpty
    ? t(COPY.emptySequence)
    : !selected
    ? t(reminderMode ? COPY.reminderNoPhrase : COPY.noPhrase)
    : !capability
    ? t(COPY.checking)
    : Platform.OS === 'web'
    ? t(COPY.webUnsupported)
    : t(reminderMode ? COPY.reminderReady : COPY.ready);

  const sourceLabel = (source) =>
    source === 'dream'
      ? t(COPY.dream)
      : source === 'custom'
      ? t(COPY.yours)
      : source === 'vision'
      ? t(COPY.vision)
      : source === 'anchor'
      ? t(COPY.anchor)
      : source === 'affirmation'
      ? t(COPY.affirmation)
      : t(COPY.manifestation);
  const sourceAccent = (source) =>
    source === 'dream' ? 1 : source === 'vision' ? 2 : source === 'anchor' ? 0 : 3;

  const renderOption = useCallback(({ item }) => {
    const added = sequenceIds.has(item.id);
    const disabled = added || full || busy;
    return (
      <Pressable
        testID={`wake-picker-item-${item.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${sourceLabel(item.source)}: ${item.title}`}
        accessibilityState={{ selected: added, disabled }}
        disabled={disabled}
        onPress={() => addItem(item)}
        style={({ pressed }) => [
          styles.option,
          {
            backgroundColor: added ? alpha(theme.accent, 0.09) : theme.surface,
            borderColor: added ? theme.accent : theme.border,
          },
          disabled && !added && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        <View style={[styles.sourceTag, { backgroundColor: alpha(accentAt(theme, sourceAccent(item.source)), 0.13) }]}>
          <Text style={[styles.sourceText, { color: accentAt(theme, sourceAccent(item.source)) }]}>
            {sourceLabel(item.source)}
          </Text>
        </View>
        <View style={styles.optionCopy}>
          <Text numberOfLines={3} style={[styles.optionText, { color: theme.text }]}>{item.title}</Text>
          {item.kind !== 'affirmation' ? (
            <Text numberOfLines={2} style={[styles.optionPreview, { color: theme.textMuted }]}>{item.text}</Text>
          ) : null}
          {added ? <Text style={[styles.optionAdded, { color: theme.accent }]}>{t(COPY.inSequence)}</Text> : null}
        </View>
        <Ionicons
          name={added ? 'checkmark-circle' : 'add-circle-outline'}
          size={22}
          color={added ? theme.accent : theme.textMuted}
        />
      </Pressable>
    );
  }, [addItem, busy, full, sequenceIds, sourceLabel, t, theme]);

  return (
    <SafeAreaView
      testID="affirmation-alarm-screen"
      edges={['top']}
      style={[styles.safe, Platform.OS === 'web' && styles.webViewport, { backgroundColor: theme.bg }]}
    >
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <Pressable
            testID="affirmation-alarm-back"
            accessibilityRole="button"
            accessibilityLabel={t(COPY.back)}
            disabled={busy}
            onPress={goBack}
            style={({ pressed }) => [styles.iconButton, busy && styles.disabled, pressed && styles.pressed]}
          >
            <Ionicons name="arrow-back" size={23} color={theme.text} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{t(COPY.title)}</Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]}>{t(COPY.subtitle)}</Text>
          </View>
        </View>

        <ScrollView
          testID="affirmation-alarm-scroll"
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          <View style={styles.content}>
            <View style={styles.intro}>
              <View style={[styles.featureIcon, { backgroundColor: alpha(accentAt(theme, 3), 0.14) }]}>
                <Ionicons name="alarm-outline" size={23} color={accentAt(theme, 3)} />
              </View>
              <View style={styles.flex}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>{t(COPY.sequenceTitle)}</Text>
                <Text style={[styles.body, { color: theme.textMuted }]}>{t(COPY.sequenceBody)}</Text>
              </View>
            </View>

            <View
              testID="wake-sequence-list"
              style={[styles.phraseCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              {items.length === 0 ? (
                <View style={styles.emptyPhrase}>
                  <Ionicons name="moon-outline" size={24} color={theme.textMuted} />
                  <Text style={[styles.emptyText, { color: theme.textMuted }]}>{t(COPY.emptySequence)}</Text>
                </View>
              ) : (
                items.map((item, index) => {
                  const position = index + 1;
                  const shortTitle = brief(item.title);
                  // An active native alarm keeps at least one item; turning it off stays explicit.
                  const lockedLast = ritual.reminderEnabled && items.length === 1;
                  const controls = [
                    {
                      testID: `wake-sequence-up-${index}`,
                      icon: 'arrow-up',
                      label: COPY.moveUp,
                      disabled: index === 0,
                      onPress: () => moveItem(index, -1),
                    },
                    {
                      testID: `wake-sequence-down-${index}`,
                      icon: 'arrow-down',
                      label: COPY.moveDown,
                      disabled: index === items.length - 1,
                      onPress: () => moveItem(index, 1),
                    },
                    {
                      testID: `wake-sequence-remove-${index}`,
                      icon: 'close',
                      label: COPY.remove,
                      disabled: lockedLast,
                      onPress: () => removeItem(index),
                    },
                  ];
                  return (
                    <View
                      key={item.id}
                      testID={`wake-sequence-item-${index}`}
                      style={[styles.sequenceRow, index > 0 && { borderTopColor: theme.border }, index > 0 && styles.sequenceDivider]}
                    >
                      <View style={styles.sequenceTop}>
                        <View style={[styles.position, { backgroundColor: alpha(accentAt(theme, sourceAccent(item.source)), 0.14) }]}>
                          <Text style={[styles.positionText, { color: accentAt(theme, sourceAccent(item.source)) }]}>{position}</Text>
                        </View>
                        <Text numberOfLines={3} style={[styles.sequenceTitle, { color: theme.text }]}>{item.title}</Text>
                      </View>
                      <View style={styles.sequenceBottom}>
                        <Text style={[styles.sourceLine, styles.flex, { color: accentAt(theme, sourceAccent(item.source)) }]}>
                          {sourceLabel(item.source)}
                        </Text>
                        {controls.map((control) => (
                          <Pressable
                            key={control.testID}
                            testID={control.testID}
                            accessibilityRole="button"
                            accessibilityLabel={t(control.label, { title: shortTitle })}
                            accessibilityState={{ disabled: busy || control.disabled }}
                            disabled={busy || control.disabled}
                            onPress={control.onPress}
                            style={({ pressed }) => [
                              styles.rowButton,
                              { backgroundColor: theme.surfaceAlt },
                              (busy || control.disabled) && styles.disabled,
                              pressed && styles.pressed,
                            ]}
                          >
                            <Ionicons name={control.icon} size={18} color={theme.text} />
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  );
                })
              )}
              {items.length > 0 ? (
                <Text style={[styles.sequenceMeta, { color: theme.textMuted }]}>
                  {t(COPY.count, { n: items.length, max: WAKE_SEQUENCE_MAX })} ·{' '}
                  {listeningSeconds < 60
                    ? t(COPY.estimateSeconds, { n: listeningSeconds })
                    : t(COPY.estimateMinutes, { n: Math.round(listeningSeconds / 60) })}
                </Text>
              ) : null}
              <View style={styles.actionRow}>
                <Pressable
                  testID="wake-sequence-add"
                  accessibilityRole="button"
                  accessibilityLabel={t(COPY.add)}
                  accessibilityState={{ disabled: busy || full }}
                  disabled={busy || full}
                  onPress={() => setPickerOpen(true)}
                  style={({ pressed }) => [
                    styles.smallButton,
                    { backgroundColor: theme.surfaceAlt },
                    (busy || full) && styles.disabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons name="add" size={18} color={theme.accent} />
                  <Text style={[styles.smallButtonText, { color: theme.accent }]}>{t(COPY.add)}</Text>
                </Pressable>
                {/* Opens the listening screen (Traço Celeste, then the sequence). */}
                {RELEASE_FEATURES.wakeSequence ? (
                  <Pressable
                    testID="wake-listen-now"
                    accessibilityRole="button"
                    accessibilityLabel={t(COPY.listenNow)}
                    accessibilityState={{ disabled: items.length === 0 }}
                    disabled={items.length === 0}
                    onPress={() => navigation.navigate('WakeSequence')}
                    style={({ pressed }) => [
                      styles.smallButton,
                      { backgroundColor: alpha(theme.accent, 0.1) },
                      items.length === 0 && styles.disabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons name="play" size={17} color={theme.accent} />
                    <Text style={[styles.smallButtonText, { color: theme.accent }]}>{t(COPY.listenNow)}</Text>
                  </Pressable>
                ) : null}
              </View>
              {full ? <Text style={[styles.warning, { color: theme.textMuted }]}>{t(COPY.full)}</Text> : null}
            </View>

            <View style={styles.scheduleRow}>
              <View style={styles.timeColumn}>
                <Text style={[styles.label, { color: theme.text }]}>{t(COPY.time)}</Text>
                <TextInput
                  testID="alarm-time-input"
                  accessibilityLabel={t(COPY.time)}
                  accessibilityHint={t(COPY.timeHint)}
                  value={time}
                  maxLength={5}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  editable={!busy}
                  onChangeText={(value) => {
                    setTime(editTime(value));
                    setFeedback(null);
                  }}
                  onBlur={() => {
                    if (!isValidTime(time)) setFeedback('invalid_time');
                  }}
                  placeholder="07:00"
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.timeInput,
                    {
                      color: theme.text,
                      backgroundColor: theme.surface,
                      borderColor: isValidTime(time) ? theme.border : theme.danger,
                    },
                  ]}
                />
              </View>
              <View style={[styles.clockIcon, { backgroundColor: alpha(accentAt(theme, 2), 0.12) }]}>
                <Ionicons name="time-outline" size={27} color={accentAt(theme, 2)} />
              </View>
            </View>
            {!isValidTime(time) ? <Text style={[styles.warning, { color: theme.danger }]}>{t(COPY.timeHint)}</Text> : null}

            <Text style={[styles.label, styles.daysLabel, { color: theme.text }]}>{t(COPY.days)}</Text>
            <View style={styles.daysRow}>
              {WEEKDAYS.map((day) => {
                const checked = weekdays.includes(day.value);
                return (
                  <Pressable
                    key={day.value}
                    testID={`alarm-weekday-${day.value}`}
                    accessibilityRole="checkbox"
                    accessibilityLabel={t(day.full)}
                    accessibilityState={{ checked, disabled: busy }}
                    disabled={busy}
                    onPress={() => toggleDay(day.value)}
                    style={({ pressed }) => [
                      styles.dayChip,
                      {
                        backgroundColor: checked ? theme.accent : theme.surface,
                        borderColor: checked ? theme.accent : theme.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.dayText, { color: checked ? '#FFFFFF' : theme.textMuted }]}>{t(day.label)}</Text>
                  </Pressable>
                );
              })}
            </View>

            {/* How this device wakes her, in one label; the explanation and its limits stay behind ⓘ. */}
            {wakeMode !== 'none' ? (
              <View style={[styles.sessionRow, styles.modeRow, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                <Ionicons name={reminderMode ? 'notifications-outline' : 'alarm-outline'} size={22} color={theme.accent} />
                <Text testID="wake-mode-label" style={[styles.sessionRowText, { color: theme.text }]}>
                  {t(modeLabel(wakeMode))}
                </Text>
                <Pressable
                  testID="wake-info"
                  accessibilityRole="button"
                  accessibilityLabel={t(COPY.info)}
                  onPress={() => setInfoOpen(true)}
                  style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                >
                  <Ionicons name="information-circle-outline" size={24} color={theme.textMuted} />
                </Pressable>
              </View>
            ) : null}
            {/* Only where a tap on the reminder opens the app: the AlarmKit alarm opens no address. And
                only with an Anchor Scene: without it there is no session to open. */}
            {reminderMode && hasSession ? (
              <View style={[styles.sessionRow, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                <Ionicons name="headset" size={22} color={theme.accent} />
                <Text style={[styles.sessionRowText, { color: theme.text }]}>{t(COPY.wakeOpensSession)}</Text>
                <Switch
                  testID="wake-opens-session"
                  accessibilityLabel={t(COPY.wakeOpensSession)}
                  value={opensSession}
                  disabled={busy}
                  onValueChange={toggleOpensSession}
                />
              </View>
            ) : null}

            <View style={styles.actions}>
              {save ? (
                <PrimaryButton
                  testID="activate-affirmation-alarm"
                  label={save.label}
                  variant={save.variant}
                  icon={
                    Platform.OS === 'web' || ritual.reminderEnabled
                      ? 'checkmark-circle-outline'
                      : reminderMode
                      ? 'notifications-outline'
                      : 'alarm-outline'
                  }
                  disabled={busy || reminderEmpty || (Platform.OS === 'web' ? !canSaveChoice : !canSchedule)}
                  onPress={Platform.OS === 'web' ? saveWebChoice : reminderMode ? activateReminder : activate}
                />
              ) : null}
              {showsAlarmTest(wakeMode, capability) ? (
                <PrimaryButton
                  testID="test-affirmation-alarm"
                  label={COPY.test}
                  icon="play-circle-outline"
                  variant="soft"
                  disabled={busy || !selected || feedback === 'test_waiting'}
                  onPress={testAlarm}
                />
              ) : null}
              {ritual.reminderEnabled ? (
                <PrimaryButton
                  testID="deactivate-affirmation-alarm"
                  label={reminderMode ? COPY.reminderDeactivate : COPY.deactivate}
                  icon="stop-circle-outline"
                  variant="ghost"
                  disabled={busy}
                  onPress={deactivate}
                />
              ) : null}
            </View>

            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.status,
                {
                  backgroundColor: alpha(
                    feedback === 'failed' || feedback === 'test_failed' || permissionOff || device
                      ? theme.danger
                      : settledOk
                      ? theme.success
                      : theme.warning,
                    0.1
                  ),
                },
              ]}
            >
              <Ionicons
                name={
                  settledOk
                    ? 'checkmark-circle-outline'
                    : 'information-circle-outline'
                }
                size={19}
                color={settledOk ? theme.success : theme.warning}
              />
              <Text style={[styles.statusText, { color: theme.textMuted }]}>{status}</Text>
            </View>
            {permissionOff && Platform.OS !== 'web' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => Linking.openSettings().catch(() => {})}
                style={({ pressed }) => [styles.settingsButton, pressed && styles.pressed]}
              >
                <Ionicons name="settings-outline" size={17} color={theme.accent} />
                <Text style={[styles.settingsText, { color: theme.accent }]}>{t(COPY.openSettings)}</Text>
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ⓘ: how this mode wakes her and its limits; the technical code lives only here. */}
      <Modal visible={infoOpen} transparent animationType="fade" onRequestClose={() => setInfoOpen(false)}>
        <View accessibilityViewIsModal style={[styles.modalBackdrop, { backgroundColor: alpha('#101827', 0.48) }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(COPY.close)}
            onPress={() => setInfoOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View testID="wake-info-sheet" style={[styles.infoSheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
            <Text accessibilityRole="header" style={[styles.infoTitle, { color: theme.text }]}>
              {t(modeLabel(wakeMode))}
            </Text>
            {infoLines({
              mode: wakeMode,
              os: Platform.OS,
              canTest: showsAlarmTest(wakeMode, capability),
              soundSource: ritual.reminderEnabled ? ritual.wakeSoundSource : null,
              code: device?.code || failureCode,
            }).map((line) => (
              <View key={line.icon} style={styles.infoLine}>
                <Ionicons name={line.icon} size={21} color={line.params ? theme.textMuted : theme.accent} />
                <Text
                  selectable={!!line.params}
                  style={[styles.infoText, { color: line.params ? theme.textMuted : theme.text }]}
                >
                  {t(line.copy, line.params)}
                </Text>
              </View>
            ))}
            <PrimaryButton
              testID="wake-info-close"
              label={COPY.close}
              variant="soft"
              onPress={() => setInfoOpen(false)}
              style={styles.infoClose}
            />
          </View>
        </View>
      </Modal>

      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.modalBackdrop, { backgroundColor: alpha('#101827', 0.48) }]}
        >
          <View style={[styles.modalSheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
            <View style={styles.modalHeader}>
              <View style={styles.flex}>
                <Text style={[styles.modalTitle, { color: theme.text }]}>{t(COPY.pickerTitle)}</Text>
                <Text style={[styles.modalBody, { color: theme.textMuted }]}>{t(COPY.pickerBody)}</Text>
              </View>
              <Pressable
                testID="wake-picker-close"
                accessibilityRole="button"
                accessibilityLabel={t(COPY.close)}
                onPress={() => setPickerOpen(false)}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
              >
                <Ionicons name="close" size={24} color={theme.text} />
              </Pressable>
            </View>
            <View accessibilityRole="tablist" style={styles.tabs}>
              {PICKER_TABS.map((tab) => {
                const active = tab.kind === pickerTab;
                return (
                  <Pressable
                    key={tab.kind}
                    testID={`wake-picker-tab-${tab.kind}`}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => setPickerTab(tab.kind)}
                    style={({ pressed }) => [
                      styles.tab,
                      {
                        backgroundColor: active ? theme.accent : theme.surface,
                        borderColor: active ? theme.accent : theme.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text numberOfLines={1} style={[styles.tabText, { color: active ? '#FFFFFF' : theme.text }]}>
                      {t(tab.label)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {full ? <Text style={[styles.pickerNote, { color: theme.textMuted }]}>{t(COPY.full)}</Text> : null}
            <FlatList
              data={options.filter((item) => item.kind === pickerTab && item.source !== 'custom')}
              extraData={sequenceIds}
              renderItem={renderOption}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.optionList}
              ListHeaderComponent={pickerTab === 'affirmation' ? (
                <View style={[styles.customCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                  <Text style={[styles.customLabel, { color: theme.text }]}>{t(COPY.custom)}</Text>
                  <View style={styles.customRow}>
                    <TextInput
                      testID="custom-alarm-affirmation"
                      accessibilityLabel={t(COPY.custom)}
                      value={customText}
                      onChangeText={(value) => setCustomText(value.slice(0, 280))}
                      onSubmitEditing={saveCustom}
                      placeholder={t(COPY.customPlaceholder)}
                      placeholderTextColor={theme.textMuted}
                      maxLength={280}
                      returnKeyType="done"
                      style={[
                        styles.customInput,
                        { color: theme.text, backgroundColor: theme.bg, borderColor: theme.border },
                      ]}
                    />
                    <Pressable
                      testID="save-custom-alarm-affirmation"
                      accessibilityRole="button"
                      accessibilityLabel={t(COPY.useCustom)}
                      accessibilityState={{ disabled: !canSaveCustom }}
                      disabled={!canSaveCustom}
                      onPress={saveCustom}
                      style={({ pressed }) => [
                        styles.customButton,
                        { backgroundColor: theme.accent, opacity: canSaveCustom ? 1 : 0.4 },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                    </Pressable>
                  </View>
                  {customInSequence ? (
                    <Text style={[styles.optionAdded, { color: theme.accent }]}>{t(COPY.inSequence)}</Text>
                  ) : null}
                </View>
              ) : null}
              ListEmptyComponent={(
                <Text style={[styles.emptyOptions, { color: theme.textMuted }]}>{t(COPY.noOptions)}</Text>
              )}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, minHeight: 0 },
  webViewport: { height: '100dvh', maxHeight: '100dvh', overflow: 'hidden' },
  flex: { flex: 1, minHeight: 0 },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
  header: {
    minHeight: 76,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  iconButton: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1, paddingRight: 48 },
  title: { fontSize: 21, lineHeight: 27, fontWeight: '800', textAlign: 'center', letterSpacing: -0.25 },
  subtitle: { fontSize: 12.5, lineHeight: 18, textAlign: 'center', marginTop: 2, letterSpacing: 0.1 },
  scrollContent: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 128 },
  content: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  intro: { flexDirection: 'row', alignItems: 'flex-start' },
  featureIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  sectionTitle: { fontSize: 24, lineHeight: 31, fontWeight: '800', letterSpacing: -0.35 },
  body: { fontSize: 15, lineHeight: 23, marginTop: 5, letterSpacing: 0 },
  phraseCard: { borderWidth: 1, borderRadius: 22, padding: 20, marginTop: 22 },
  sourceLine: { fontSize: 10, lineHeight: 15, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.1 },
  sequenceRow: { paddingVertical: 12 },
  sequenceDivider: { borderTopWidth: StyleSheet.hairlineWidth },
  sequenceTop: { flexDirection: 'row', alignItems: 'flex-start' },
  position: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  positionText: { fontSize: 13, fontWeight: '800', letterSpacing: 0 },
  sequenceTitle: { flex: 1, fontSize: 15.5, lineHeight: 22, fontWeight: '700', letterSpacing: -0.1 },
  sequenceBottom: { flexDirection: 'row', alignItems: 'center', marginTop: 8, paddingLeft: 38 },
  rowButton: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  sequenceMeta: { fontSize: 12.5, lineHeight: 18, marginTop: 10, letterSpacing: 0 },
  emptyPhrase: { minHeight: 88, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center', marginTop: 7, letterSpacing: 0 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, marginTop: 15 },
  smallButton: { minHeight: 48, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, margin: 5 },
  smallButtonText: { fontSize: 13, fontWeight: '800', marginLeft: 6, letterSpacing: 0 },
  warning: { fontSize: 12, lineHeight: 18, marginTop: 8, letterSpacing: 0 },
  scheduleRow: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 28 },
  timeColumn: { flex: 1 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '800', marginBottom: 10, letterSpacing: 0.1 },
  daysLabel: { marginTop: 26 },
  timeInput: { width: 144, height: 60, borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, fontSize: 27, lineHeight: 32, fontWeight: '700', letterSpacing: 0.3 },
  clockIcon: { width: 60, height: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  daysRow: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  sessionRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 14,
  },
  sessionRowText: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '700', marginHorizontal: 12 },
  modeRow: { marginTop: 24, paddingRight: 4 },
  dayChip: { minWidth: 48, minHeight: 48, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center', margin: 4 },
  dayText: { fontSize: 12, fontWeight: '800', letterSpacing: 0 },
  actions: { marginTop: 24, gap: 12 },
  status: { borderRadius: 16, padding: 15, flexDirection: 'row', alignItems: 'flex-start', marginTop: 14 },
  statusText: { flex: 1, fontSize: 12.5, lineHeight: 19, marginLeft: 9, letterSpacing: 0 },
  settingsButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  settingsText: { fontSize: 13, fontWeight: '800', marginLeft: 7, letterSpacing: 0 },
  modalBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18 },
  infoSheet: { width: '100%', maxWidth: 440, borderWidth: 1, borderRadius: 26, padding: 22 },
  infoTitle: { fontSize: 21, lineHeight: 27, fontWeight: '800', letterSpacing: -0.25, marginBottom: 6 },
  infoLine: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 12 },
  infoText: { flex: 1, fontSize: 14.5, lineHeight: 21, marginLeft: 12, letterSpacing: 0 },
  infoClose: { marginTop: 20 },
  modalSheet: { width: '100%', maxWidth: 720, height: '82%', borderWidth: 1, borderRadius: 26, overflow: 'hidden' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 14 },
  modalTitle: { fontSize: 23, lineHeight: 29, fontWeight: '800', letterSpacing: -0.25 },
  modalBody: { fontSize: 13, lineHeight: 19, marginTop: 2, letterSpacing: 0 },
  tabs: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 12 },
  tab: { flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, marginHorizontal: 3 },
  tabText: { fontSize: 13, fontWeight: '800', letterSpacing: 0 },
  pickerNote: { fontSize: 12.5, lineHeight: 18, paddingHorizontal: 20, paddingBottom: 10, letterSpacing: 0 },
  optionList: { paddingHorizontal: 16, paddingBottom: 28 },
  customCard: { borderWidth: 1, borderRadius: 18, padding: 15, marginBottom: 14 },
  customLabel: { fontSize: 13, lineHeight: 18, fontWeight: '800', letterSpacing: 0 },
  customRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  customInput: { flex: 1, minWidth: 0, height: 50, borderWidth: 1, borderRadius: 15, paddingHorizontal: 13, fontSize: 14, letterSpacing: 0 },
  customButton: { width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  emptyOptions: { fontSize: 14, lineHeight: 21, textAlign: 'center', padding: 24, letterSpacing: 0 },
  option: { minHeight: 92, borderWidth: 1, borderRadius: 18, padding: 14, marginBottom: 10, flexDirection: 'row', alignItems: 'center' },
  sourceTag: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 5, marginRight: 11 },
  sourceText: { fontSize: 9, lineHeight: 13, fontWeight: '800', letterSpacing: 0 },
  optionCopy: { flex: 1, minWidth: 0, paddingRight: 10 },
  optionText: { fontSize: 14, lineHeight: 21, fontWeight: '600', letterSpacing: 0 },
  optionPreview: { fontSize: 12.5, lineHeight: 18, marginTop: 3, letterSpacing: 0 },
  optionAdded: { fontSize: 11.5, lineHeight: 16, fontWeight: '800', marginTop: 5, letterSpacing: 0 },
});
