import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  useWindowDimensions,
  ActivityIndicator,
  Animated,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, useIsFocused } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';

import { Screen, Header, EmptyState, pct } from '../ui/kit';
import { useTheme } from '../ui/theme';
import { useApp } from '../context/AppContext';
import { categoryMeta } from '../constants/content';
import { useT } from '../utils/useT';
import { usePersonalNarration } from '../utils/usePersonalNarration';
import { useCloudMediaConsent } from '../utils/useCloudMediaConsent';
import { accentAt, alpha } from '../utils/colors';
import { personalJourneyItemsForState, stripFutureFrame } from '../utils/personalJourney';
import { captionProgressFromNarration } from '../utils/captionProgress';

import AddToWakeButton from '../components/AddToWakeButton';
import CoverScene from '../components/CoverScene';
import GradientCover from '../components/GradientCover';
import PrimaryButton from '../components/PrimaryButton';
import AiContentReportAction from '../components/AiContentReportAction';
import { useShareSheet } from '../components/ShareSheet';

const S = {
  pageTitle: { en: 'Visions', pt: 'Visões' },
  subtitle: { en: '{category} visualization', pt: 'Visualização de {category}' },
  back: { en: 'Back', pt: 'Voltar' },
  save: { en: 'Save this vision', pt: 'Salvar esta visão' },
  unsave: { en: 'Remove from saved', pt: 'Tirar dos salvos' },
  ready: { en: 'Press play to begin', pt: 'Toque para começar a ouvir' },
  lineOf: { en: 'Sentence {n} of {total}', pt: 'Frase {n} de {total}' },
  endLabel: { en: 'Complete', pt: 'Completa' },
  play: { en: 'Play narration', pt: 'Ouvir a narração' },
  resume: { en: 'Resume narration', pt: 'Continuar a narração' },
  stop: { en: 'Pause narration', pt: 'Pausar a narração' },
  soundTip: {
    en: 'This personal story is narrated with the voice you chose.',
    pt: 'Esta história pessoal é narrada com a voz que você escolheu.',
  },
  prev: { en: 'Previous sentence', pt: 'Frase anterior' },
  next: { en: 'Next sentence', pt: 'Próxima frase' },
  finish: { en: "I've finished this vision", pt: 'Terminei esta visão' },
  done: {
    en: 'Saved to your journey. You have stepped into it.',
    pt: 'Guardado na sua jornada. Você entrou nessa cena.',
  },
  noSpeech: {
    en: 'Personal narration is not available here. Your story remains ready to read below.',
    pt: 'A narração pessoal não está disponível aqui. Sua história continua pronta para ler abaixo.',
  },
  audioFail: {
    en: 'The narration did not play here. Read your personal story below at your own pace.',
    pt: 'A narração não tocou aqui. Leia sua história pessoal abaixo no seu ritmo.',
  },
  visualPreparing: { en: 'Preparing your image', pt: 'Preparando sua imagem' },
  visualRetry: { en: 'Try the image again', pt: 'Tentar a imagem novamente' },
  visualActivate: { en: 'Enable my personal image', pt: 'Ativar minha imagem pessoal' },
  editStory: { en: 'Edit story', pt: 'Editar história' },
  editStoryHint: {
    en: 'Adjust the story so it sounds like you. Your personal image will stay the same.',
    pt: 'Ajuste a história para ficar com a sua voz. Sua imagem pessoal continuará a mesma.',
  },
  cancel: { en: 'Cancel', pt: 'Cancelar' },
  saveChanges: { en: 'Save', pt: 'Salvar' },
  nextUp: { en: 'Next up', pt: 'Próximo' },
  share: { en: 'Share this vision', pt: 'Compartilhar esta visão' },
  shareKind: { en: '{category} vision', pt: 'Visão de {category}' },
  openNext: { en: 'Open next vision', pt: 'Abrir próxima visão' },
  missingTitle: { en: 'This vision is no longer here', pt: 'Esta visão não está mais aqui' },
  missingBody: {
    en: 'It may have been removed. Return to your personal visions to choose another one.',
    pt: 'Ela pode ter sido removida. Volte às suas visões pessoais para escolher outra.',
  },
  backToVisions: { en: 'Back to my visions', pt: 'Voltar às minhas visões' },
};

const CAT = {
  Love: { en: 'Love', pt: 'Amor' },
  Wealth: { en: 'Wealth', pt: 'Prosperidade' },
  Career: { en: 'Career', pt: 'Carreira' },
  Health: { en: 'Health', pt: 'Saúde' },
  Confidence: { en: 'Confidence', pt: 'Confiança' },
  Peace: { en: 'Peace', pt: 'Paz' },
};

const splitNarration = (text) =>
  String(text || '')
    .split(/(?<=[.!?\u2026])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

const narrationWeight = (sentence) => {
  const words = String(sentence || '').trim().split(/\s+/).filter(Boolean).length;
  const pauses = (String(sentence || '').match(/[,;:—–]/g) || []).length * 0.35;
  return Math.max(1, words + pauses + 0.8);
};

const buildNarrationTimeline = (lines) => {
  const weights = lines.map(narrationWeight);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  let consumed = 0;
  const starts = weights.map((weight) => {
    const start = consumed / totalWeight;
    consumed += weight;
    return start;
  });
  const ends = weights.map((_, index) =>
    index + 1 < starts.length ? starts[index + 1] : 1
  );
  return { starts, ends };
};

export default function VisionPlayerScreen() {
  const th = useTheme();
  const { t, lang } = useT();
  const navigation = useNavigation();
  const route = useRoute();
  const {
    state,
    loading,
    toggleSavedVision,
    logVisionPlay,
    personalVisualStatus,
    ensureJourneyVisual,
    updateJourneyVisionStory,
  } = useApp();
  const { withCloudMediaConsent } = useCloudMediaConsent();

  const routeId =
    typeof route.params?.visionId === 'string' && route.params.visionId.trim()
      ? route.params.visionId
      : null;
  const visions = useMemo(
    () => personalJourneyItemsForState(state, 'vision', lang),
    [lang, state]
  );
  const vision = useMemo(
    () => visions.find((item) => item.id === routeId) || null,
    [routeId, visions]
  );
  const nextVision = useMemo(() => {
    if (!vision || visions.length < 2) return null;
    const index = visions.findIndex((item) => item.id === vision.id);
    return index >= 0 ? visions[(index + 1) % visions.length] : null;
  }, [vision, visions]);

  useEffect(() => {
    if (!vision) return;
    let active = true;
    void (async () => {
      const primary = await ensureJourneyVisual(vision.manifestationId, vision.key, {
        lang: vision.lang,
      });
      if (!active || !primary?.ok || splitNarration(vision.story).length < 2) return;
      await ensureJourneyVisual(vision.manifestationId, `${vision.key}:secondary`, {
        lang: vision.lang,
      });
    })();
    return () => {
      active = false;
    };
  }, [ensureJourneyVisual, vision?.id, vision?.lang, vision?.story, vision?.visualBrief]);

  const backToVisions = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('VisionsMain');
  };

  if (loading || !state) {
    return (
      <Screen>
        <Header title={t(S.pageTitle)} />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={th.accent} />
        </View>
      </Screen>
    );
  }

  if (!vision) {
    return (
      <Screen>
        <Header title={t(S.pageTitle)} />
        <ScrollView contentContainerStyle={styles.missingScroll}>
          <EmptyState
            icon="sparkles-outline"
            title={t(S.missingTitle)}
            body={t(S.missingBody)}
          />
          <PrimaryButton
            label={t(S.backToVisions)}
            icon="arrow-back"
            onPress={backToVisions}
          />
        </ScrollView>
      </Screen>
    );
  }

  return (
    <PersonalVisionPlayer
      key={vision.id}
      vision={vision}
      state={state}
      navigation={navigation}
      toggleSavedVision={toggleSavedVision}
      logVisionPlay={logVisionPlay}
      updateJourneyVisionStory={updateJourneyVisionStory}
      nextVision={nextVision}
      visualStatus={personalVisualStatus[vision.visualStatusKey]}
      secondaryVisualStatus={personalVisualStatus[vision.secondaryVisualStatusKey]}
      onRetryVisual={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        void withCloudMediaConsent((profile) =>
          ensureJourneyVisual(vision.manifestationId, vision.key, {
            force: true,
            lang: vision.lang,
            profile,
          })
        );
      }}
      onRetrySecondaryVisual={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        void withCloudMediaConsent((profile) =>
          ensureJourneyVisual(vision.manifestationId, `${vision.key}:secondary`, {
            force: true,
            lang: vision.lang,
            profile,
          })
        );
      }}
    />
  );
}

function PersonalVisionPlayer({
  vision,
  state,
  navigation,
  toggleSavedVision,
  logVisionPlay,
  updateJourneyVisionStory,
  nextVision,
  visualStatus,
  secondaryVisualStatus,
  onRetryVisual,
  onRetrySecondaryVisual,
}) {
  const th = useTheme();
  const { t } = useT();
  const {
    activePlaybackId,
    lastCompletedPlaybackId,
    phase: narrationPhase,
    isLoading: narrationLoading,
    isPlaying: narrationPlaying,
    isPaused: narrationPaused,
    isReady: narrationReady,
    progress: narrationProgress,
    personalNarrationAvailable,
    playPersonal,
    pause,
    resume,
    spokenText,
    stop,
  } = usePersonalNarration();
  const { height: winH, width: winW } = useWindowDimensions();
  const compact = winH > 0 && winH < 760;
  const stageHeight = compact
    ? 280
    : Math.min(440, Math.max(400, Math.round(Math.min(winW || 390, 720) * 0.64)));
  const isFocused = useIsFocused();
  const share = useShareSheet();
  const color = accentAt(th, vision.accent);
  const isSaved = state.savedVisions.includes(vision.id);
  const catLabel = CAT[vision.category] ? t(CAT[vision.category]) : String(vision.category || '');
  // old texts open with a fixed frame: the player shows and narrates the story without it (the edit box keeps it)
  const story = useMemo(() => stripFutureFrame(vision.story, vision.lang), [vision.story, vision.lang]);
  const lines = useMemo(() => splitNarration(story), [story]);
  const total = lines.length;
  const timeline = useMemo(() => buildNarrationTimeline(lines), [lines]);
  const secondaryStartIndex = useMemo(() => {
    if (timeline.starts.length < 2) return Number.POSITIVE_INFINITY;
    let closestIndex = 1;
    for (let index = 2; index < timeline.starts.length; index += 1) {
      if (
        Math.abs(timeline.starts[index] - 0.5) <
        Math.abs(timeline.starts[closestIndex] - 0.5)
      ) {
        closestIndex = index;
      }
    }
    return closestIndex;
  }, [timeline]);
  const canNarrate = personalNarrationAvailable && total > 0;
  const playbackId = `vision:${vision.id}`;
  const ownsPlayback = activePlaybackId === playbackId;
  const playing = ownsPlayback && (narrationLoading || narrationPlaying);
  // a voz desta visão (carregando, tocando, pausada ou pronta): o palco vira a cena viva com as palavras
  const narrating = ownsPlayback;

  const [idx, setIdx] = useState(0);
  // de qual frase a narração atual começou: a legenda é o texto que a voz está dizendo
  const [spokenFrom, setSpokenFrom] = useState(0);
  const [started, setStarted] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftStory, setDraftStory] = useState(vision.story);

  const safeIdx = Math.min(Math.max(idx, 0), Math.max(0, total - 1));
  const caption = lines[safeIdx] || vision.title;
  // 1.0.3: long stories bring long sentences; a smaller size keeps the whole sentence on the stage
  const longCaption = caption.length > 130;
  const captionOpacity = useRef(new Animated.Value(1)).current;
  const captionTranslateY = useRef(new Animated.Value(0)).current;
  const animatedCaptionIndexRef = useRef(safeIdx);
  const secondaryOpacity = useRef(new Animated.Value(0)).current;
  const [secondaryReady, setSecondaryReady] = useState(false);
  const primaryVisualKey = vision.visualKey || vision.secondaryVisualKey;
  const secondaryLayerKey = vision.visualKey ? vision.secondaryVisualKey : null;
  const reachedSecondaryVisual = safeIdx >= secondaryStartIndex;
  const secondaryStatusRelevant =
    reachedSecondaryVisual && !!(secondaryVisualStatus || secondaryLayerKey);
  const wantsSecondaryVisual = !!secondaryLayerKey && reachedSecondaryVisual;
  const showsSecondaryVisual = wantsSecondaryVisual && secondaryReady;
  const activeVisualKey = showsSecondaryVisual ? secondaryLayerKey : primaryVisualKey;
  const activeVisualStatus = secondaryStatusRelevant ? secondaryVisualStatus : visualStatus;

  const requestEpochRef = useRef(0);
  const playbackStartedRef = useRef(false);
  const manualStopRef = useRef(false);
  const ownsAttemptRef = useRef(false);
  const activePlaybackIdRef = useRef(activePlaybackId);
  const ownedPlaybackIdRef = useRef(playbackId);
  const playbackOffsetRatioRef = useRef(0);
  const logged = useRef(false);

  useEffect(() => {
    if (animatedCaptionIndexRef.current === safeIdx) return undefined;
    animatedCaptionIndexRef.current = safeIdx;
    captionOpacity.stopAnimation();
    captionTranslateY.stopAnimation();
    captionOpacity.setValue(0);
    captionTranslateY.setValue(8);
    const animation = Animated.parallel([
      Animated.timing(captionOpacity, {
        toValue: 1,
        duration: 260,
        useNativeDriver: true,
      }),
      Animated.timing(captionTranslateY, {
        toValue: 0,
        duration: 260,
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [captionOpacity, captionTranslateY, safeIdx]);

  useEffect(() => {
    if (!editing) setDraftStory(vision.story);
  }, [editing, vision.id, vision.story]);

  useEffect(() => {
    setSecondaryReady(false);
    secondaryOpacity.setValue(0);
  }, [secondaryOpacity, secondaryLayerKey]);

  useEffect(() => {
    const animation = Animated.timing(secondaryOpacity, {
      toValue: showsSecondaryVisual ? 1 : 0,
      duration: 420,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [secondaryOpacity, showsSecondaryVisual]);

  useEffect(() => {
    activePlaybackIdRef.current = activePlaybackId;
  }, [activePlaybackId]);

  const stopVoice = useCallback(() => {
    requestEpochRef.current += 1;
    manualStopRef.current = true;
    ownsAttemptRef.current = false;
    playbackStartedRef.current = false;
    if (activePlaybackIdRef.current === ownedPlaybackIdRef.current) {
      stop();
    }
  }, [stop]);

  const recordFinish = useCallback(() => {
    playbackStartedRef.current = false;
    ownsAttemptRef.current = false;
    manualStopRef.current = false;
    playbackOffsetRatioRef.current = 0;
    setIdx(Math.max(0, total - 1));
    setStarted(true);
    setCompleted(true);
    setFailed(false);
    if (!logged.current) {
      logged.current = true;
      logVisionPlay(vision.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  }, [logVisionPlay, total, vision.id]);

  const finish = useCallback(() => {
    stopVoice();
    recordFinish();
  }, [recordFinish, stopVoice]);

  useEffect(() => {
    requestEpochRef.current += 1;
    if (activePlaybackIdRef.current === ownedPlaybackIdRef.current) {
      manualStopRef.current = true;
      stop();
    }
    ownedPlaybackIdRef.current = playbackId;
    playbackStartedRef.current = false;
    ownsAttemptRef.current = false;
    playbackOffsetRatioRef.current = 0;
    setIdx(0);
    setStarted(false);
    setCompleted(false);
    setFailed(false);
    setEditing(false);
    setDraftStory(vision.story);
    logged.current = false;
  }, [playbackId, stop, vision.lang, vision.story]);

  useEffect(() => {
    if (!ownsPlayback) return;
    if (narrationPlaying) {
      playbackStartedRef.current = true;
      setStarted(true);
    }
    const remainingProgress = Math.min(1, Math.max(0, Number(narrationProgress) || 0));
    const offset = playbackOffsetRatioRef.current;
    const overallProgress = offset + remainingProgress * (1 - offset);
    if (total > 0) {
      const nextIndex = timeline.ends.findIndex((end) => overallProgress < end);
      setIdx(nextIndex < 0 ? total - 1 : nextIndex);
    }
  }, [
    narrationPlaying,
    narrationProgress,
    ownsPlayback,
    timeline,
    total,
  ]);

  useEffect(() => {
    if (!ownsAttemptRef.current) return;
    if (activePlaybackId && activePlaybackId !== playbackId) {
      ownsAttemptRef.current = false;
      playbackStartedRef.current = false;
      manualStopRef.current = false;
      return;
    }
    if (narrationPhase === 'error') {
      ownsAttemptRef.current = false;
      playbackStartedRef.current = false;
      manualStopRef.current = false;
      setFailed(true);
      return;
    }
    if (
      narrationPhase === 'idle' &&
      !ownsPlayback &&
      lastCompletedPlaybackId === playbackId &&
      playbackStartedRef.current
    ) {
      if (manualStopRef.current) {
        ownsAttemptRef.current = false;
        playbackStartedRef.current = false;
        manualStopRef.current = false;
      } else {
        recordFinish();
      }
    }
  }, [
    activePlaybackId,
    lastCompletedPlaybackId,
    narrationPhase,
    ownsPlayback,
    playbackId,
    recordFinish,
  ]);

  useEffect(() => {
    if (!isFocused) stopVoice();
  }, [isFocused, stopVoice]);

  useEffect(
    () => () => {
      requestEpochRef.current += 1;
      if (activePlaybackIdRef.current === ownedPlaybackIdRef.current) {
        manualStopRef.current = true;
        stop();
      }
    },
    [stop]
  );

  const finishedLines = completed ? total : started ? idx : 0;
  const remainingProgress = Math.min(1, Math.max(0, Number(narrationProgress) || 0));
  const overallProgress = ownsPlayback
    ? playbackOffsetRatioRef.current + remainingProgress * (1 - playbackOffsetRatioRef.current)
    : total > 0
    ? finishedLines / total
    : 0;
  const progress = completed ? 100 : pct(overallProgress, 1);
  const leftLabel = !started
    ? t(S.ready)
    : t(S.lineOf, { n: Math.min(idx + 1, total), total });
  const rightLabel = completed ? t(S.endLabel) : '';
  const mainLabel = playing
    ? t(S.stop)
    : started && !completed
    ? t(S.resume)
    : t(S.play);

  const goBack = () => {
    stopVoice();
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('VisionsMain');
  };

  const startNarration = async (lineIndex) => {
    if (!canNarrate) return;
    const at = Math.min(total - 1, Math.max(0, lineIndex));
    const requestEpoch = requestEpochRef.current + 1;
    requestEpochRef.current = requestEpoch;
    playbackOffsetRatioRef.current = timeline.starts[at] || 0;
    manualStopRef.current = false;
    playbackStartedRef.current = false;
    ownsAttemptRef.current = true;
    setSpokenFrom(at);
    setIdx(at);
    setStarted(true);
    setCompleted(false);
    setFailed(false);

    const result = await playPersonal({
      text: lines.slice(at).join(' '),
      lang: vision.lang,
      playbackId,
    });
    if (requestEpoch !== requestEpochRef.current) {
      if (
        ownedPlaybackIdRef.current !== playbackId &&
        activePlaybackIdRef.current === playbackId
      ) {
        stop();
      }
      return;
    }
    if (!result?.ok) {
      ownsAttemptRef.current = false;
      playbackStartedRef.current = false;
      if (result?.error !== 'audio_cancelled') setFailed(true);
    }
  };

  const moveToLine = (lineIndex) => {
    const at = Math.min(total - 1, Math.max(0, lineIndex));
    setIdx(at);
    setStarted(true);
    setCompleted(false);
    setFailed(false);
    if (ownsPlayback) {
      startNarration(at);
      return;
    }
    startNarration(at);
  };

  const onPlayPause = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    if (ownsPlayback && narrationLoading) {
      stopVoice();
      return;
    }
    if (ownsPlayback && narrationPlaying) {
      pause();
      return;
    }
    if (ownsPlayback && narrationPaused) {
      resume();
      return;
    }
    if (ownsPlayback && narrationReady) {
      resume();
      return;
    }
    if (completed) {
      logged.current = false;
      setIdx(0);
      startNarration(0);
      return;
    }
    startNarration(idx);
  };

  const onPrev = () => {
    Haptics.selectionAsync().catch(() => {});
    moveToLine(Math.max(0, idx - 1));
  };

  const onNext = () => {
    Haptics.selectionAsync().catch(() => {});
    if (idx + 1 >= total) {
      finish();
      return;
    }
    moveToLine(idx + 1);
  };

  const beginStoryEdit = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    stopVoice();
    setDraftStory(vision.story);
    setEditing(true);
  };

  const saveStoryEdit = () => {
    const story = draftStory.trim();
    if (!story) return;
    const saved = updateJourneyVisionStory(
      vision.manifestationId,
      vision.key,
      vision.lang,
      story
    );
    if (!saved) return;
    stopVoice();
    setIdx(0);
    setStarted(false);
    setCompleted(false);
    setFailed(false);
    logged.current = false;
    setEditing(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  const goToNextVision = () => {
    if (!nextVision) return;
    stopVoice();
    navigation.replace('VisionPlayer', { visionId: nextVision.id });
  };

  return (
    <Screen>
      <View style={styles.navRow}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel={t(S.back)}
          style={[styles.navBtn, { backgroundColor: alpha(color, 0.14) }]}
        >
          <Ionicons name="chevron-back" size={20} color={color} />
        </TouchableOpacity>
        <View style={styles.navActions}>
          <TouchableOpacity
            testID="vision-player-edit-story"
            activeOpacity={0.7}
            onPress={beginStoryEdit}
            accessibilityRole="button"
            accessibilityLabel={t(S.editStory)}
            style={[styles.navBtn, { backgroundColor: alpha(color, 0.14) }]}
          >
            <Ionicons name="pencil-outline" size={18} color={color} />
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              toggleSavedVision(vision.id);
            }}
            accessibilityRole="button"
            accessibilityLabel={isSaved ? t(S.unsave) : t(S.save)}
            style={[styles.navBtn, { backgroundColor: alpha(color, 0.14) }]}
          >
            <Ionicons name={isSaved ? 'bookmark' : 'bookmark-outline'} size={18} color={color} />
          </TouchableOpacity>
        </View>
      </View>

      <Header
        eyebrow={t(S.pageTitle)}
        title={vision.title}
        subtitle={t(S.subtitle, { category: catLabel })}
      />

      <ScrollView
        style={styles.pageScroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        {editing ? (
          <View
            accessibilityRole="summary"
            style={[
              styles.editCard,
              { backgroundColor: th.surface, borderColor: alpha(color, 0.24) },
            ]}
          >
            <Text style={[styles.editTitle, { color: th.text }]}>{t(S.editStory)}</Text>
            <Text style={[styles.editHint, { color: th.textMuted }]}>{t(S.editStoryHint)}</Text>
            <TextInput
              testID="vision-player-story-input"
              value={draftStory}
              onChangeText={setDraftStory}
              multiline
              maxLength={2400}
              autoFocus
              textAlignVertical="top"
              accessibilityLabel={t(S.editStory)}
              style={[
                styles.storyInput,
                { color: th.text, borderColor: th.border, backgroundColor: th.bg },
              ]}
            />
            <View style={styles.editButtons}>
              <PrimaryButton
                testID="vision-player-story-cancel"
                label={t(S.cancel)}
                variant="ghost"
                accent={vision.accent}
                onPress={() => {
                  setDraftStory(vision.story);
                  setEditing(false);
                }}
                style={styles.editButton}
              />
              <PrimaryButton
                testID="vision-player-story-save"
                label={t(S.saveChanges)}
                icon="checkmark"
                accent={vision.accent}
                disabled={!draftStory.trim()}
                onPress={saveStoryEdit}
                style={styles.editButton}
              />
            </View>
          </View>
        ) : null}

        <View
          testID="vision-player-stage"
          style={[
            styles.stage,
            compact && styles.stageCompact,
            { height: stageHeight, borderColor: alpha('#FFFFFF', 0.18) },
            th.elevation?.e2,
          ]}
        >
          {/* a visão aberta anima parada (sem a 2ª imagem por cima); tocando, a cena com as palavras assume */}
          <GradientCover
            accent={vision.accent}
            visualKey={primaryVisualKey}
            live={isFocused && !narrating && !showsSecondaryVisual && !share.isOpen}
            sceneCategory={vision.category}
            radius={0}
            style={StyleSheet.absoluteFill}
          />
          {secondaryLayerKey ? (
            <Animated.View
              testID="vision-player-secondary-visual"
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { opacity: secondaryOpacity }]}
            >
              <GradientCover
                accent={vision.accent}
                visualKey={secondaryLayerKey}
                radius={0}
                onVisualReady={() => setSecondaryReady(true)}
                onVisualError={() => setSecondaryReady(false)}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          ) : null}
          {/* voz tocando: a cena viva com as palavras (as que a voz diz) surgindo no ritmo dela, por cima da 2ª
              imagem — e ela mesma troca para a 2ª no ponto do cruzamento; sem cena, as palavras em texto */}
          {narrating ? (
            <CoverScene
              visualKey={activeVisualKey}
              sceneCategory={vision.category}
              narration={{
                text: spokenText(lines.slice(spokenFrom).join(' '), vision.lang),
                progress: captionProgressFromNarration({ progress: narrationProgress }),
                active: narrationPlaying && !share.isOpen,
              }}
            />
          ) : null}
          {/* narrando, o selo sai como a legenda e o roteiro: o texto inteiro da reserva (sem cena) não fica com a
              1ª linha coberta, e o palco vazio deixa o toque e a rolagem chegarem nele (box-none no estilo) */}
          <View style={[styles.stageContent, compact && styles.stageContentCompact]}>
            {narrating ? null : (
              <View style={[styles.pill, { backgroundColor: alpha('#FFFFFF', 0.28) }]}>
                <Ionicons name={categoryMeta(vision.category).icon} size={12} color="#FFFFFF" />
                <Text style={styles.pillText}>{catLabel}</Text>
              </View>
            )}
            {narrating ? null : (
              <Animated.Text
                testID="vision-player-caption"
                accessibilityLiveRegion="polite"
                numberOfLines={longCaption ? (compact ? 7 : 9) : compact ? 5 : 7}
                style={[
                  styles.caption,
                  compact && styles.captionCompact,
                  longCaption && (compact ? styles.captionCompactLong : styles.captionCompact),
                  {
                    fontFamily: th.typeFamilies?.serif,
                    opacity: captionOpacity,
                    transform: [{ translateY: captionTranslateY }],
                  },
                ]}
              >
                {caption}
              </Animated.Text>
            )}
            {canNarrate && !narrating ? (
              <View style={styles.waveRow}>
                {Array.from({ length: 22 }).map((_, barIndex) => {
                  const active = (barIndex / 22) * 100 <= progress;
                  const height = 8 + ((barIndex * 13) % 26);
                  return (
                    <View
                      key={barIndex}
                      style={[
                        styles.wave,
                        {
                          height,
                          backgroundColor: active ? '#FFFFFF' : alpha('#FFFFFF', 0.35),
                        },
                      ]}
                    />
                  );
                })}
              </View>
            ) : null}
          </View>
        </View>

        {activeVisualStatus?.phase === 'pending' ? (
          <View
            testID="vision-player-personal-visual-pending"
            accessibilityLiveRegion="polite"
            style={styles.visualStatusRow}
          >
            <ActivityIndicator size="small" color={color} />
            <Text style={[styles.visualStatusText, { color: th.textMuted }]}>
              {t(S.visualPreparing)}
            </Text>
          </View>
        ) : activeVisualStatus?.phase === 'error' ||
          activeVisualStatus?.phase === 'consent_required' ? (
          <TouchableOpacity
            testID="vision-player-personal-visual-retry"
            activeOpacity={0.76}
            onPress={secondaryStatusRelevant ? onRetrySecondaryVisual : onRetryVisual}
            accessibilityRole="button"
            accessibilityLabel={t(
              activeVisualStatus?.phase === 'consent_required' ? S.visualActivate : S.visualRetry
            )}
            style={[
              styles.visualRetry,
              { backgroundColor: alpha(color, 0.1), borderColor: alpha(color, 0.28) },
            ]}
          >
            <Ionicons name="refresh" size={16} color={color} />
            <Text style={[styles.visualRetryText, { color }]}>
              {t(
                activeVisualStatus?.phase === 'consent_required'
                  ? S.visualActivate
                  : S.visualRetry
              )}
            </Text>
          </TouchableOpacity>
        ) : null}

        {canNarrate ? (
          <>
            <View style={[styles.trackWrap, { backgroundColor: alpha(color, 0.16) }]}>
              <View style={[styles.trackFill, { width: `${progress}%`, backgroundColor: color }]} />
            </View>
            <View style={styles.timeRow}>
              <Text style={[styles.time, { color: th.textMuted }]}>{leftLabel}</Text>
              <Text style={[styles.time, { color: th.textMuted }]}>{rightLabel}</Text>
            </View>

            <View style={styles.controls}>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={onPrev}
                accessibilityRole="button"
                accessibilityLabel={t(S.prev)}
                style={[styles.smallBtn, { backgroundColor: alpha(color, 0.12) }]}
              >
                <Ionicons name="play-back" size={20} color={color} />
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={onPlayPause}
                accessibilityRole="button"
                accessibilityLabel={mainLabel}
                style={[styles.playBtn, { backgroundColor: color }]}
              >
                <Ionicons name={playing ? 'pause' : 'play'} size={30} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={onNext}
                accessibilityRole="button"
                accessibilityLabel={t(S.next)}
                style={[styles.smallBtn, { backgroundColor: alpha(color, 0.12) }]}
              >
                <Ionicons name="play-forward" size={20} color={color} />
              </TouchableOpacity>
            </View>

            {!started ? (
              <Text style={[styles.tip, { color: th.textMuted }]}>{t(S.soundTip)}</Text>
            ) : null}
          </>
        ) : null}

        {/* um toque põe esta visão no topo do despertar: ela passa a ser o som do alarme */}
        <AddToWakeButton
          testID="vision-add-to-wake"
          kind="vision"
          id={vision.id}
          campaign="visao"
          top
          accent={vision.accent}
          style={styles.wakeButton}
        />

        {failed ? (
          <View style={[styles.noteBox, { backgroundColor: alpha(color, 0.1) }]}>
            <Ionicons name="alert-circle-outline" size={18} color={color} />
            <Text style={[styles.noteText, { color: th.textMuted }]}>{t(S.audioFail)}</Text>
          </View>
        ) : null}

        {!canNarrate ? (
          <View style={[styles.noteBox, { backgroundColor: alpha(color, 0.1) }]}>
            <Ionicons name="book-outline" size={18} color={color} />
            <Text style={[styles.noteText, { color: th.textMuted }]}>{t(S.noSpeech)}</Text>
          </View>
        ) : null}

        {/* enquanto a voz conta a história, as palavras dela estão na cena (ou nela em texto): o roteiro volta depois */}
        {narrating ? null : (
          <View
            style={[
              styles.scriptWrap,
              { backgroundColor: th.surface, borderColor: th.border },
              th.elevation?.e1,
            ]}
          >
            {lines.map((line, lineIndex) => {
              const active = started && lineIndex === idx && !completed;
              return (
                <Text
                  key={`${vision.id}-${lineIndex}`}
                  style={[
                    styles.scriptLine,
                    {
                      color: active ? th.text : th.textMuted,
                      fontWeight: active ? '600' : '400',
                    },
                  ]}
                >
                  {line}
                </Text>
              );
            })}
          </View>
        )}

        <AiContentReportAction
          contentType="vision"
          contentRef={`vision:${vision.id}:${vision.lang}`}
          content={vision.generatedStory}
          visualRef={activeVisualKey}
          generation={{ source: 'journey-suite' }}
          lang={vision.lang}
        />

        <PrimaryButton
          testID="share-open-visao"
          label={t(S.share)}
          icon="share-social-outline"
          accent={vision.accent}
          variant="ghost"
          onPress={() =>
            share.open({
              campaign: 'visao',
              phrase: vision.title,
              kindLabel: t(S.shareKind, { category: catLabel }),
              visualKey: primaryVisualKey,
              category: vision.category,
            })
          }
          style={styles.shareButton}
        />

        {completed ? (
          <>
            <View style={[styles.doneBox, { backgroundColor: alpha(color, 0.12) }]}>
              <Ionicons name="checkmark-circle" size={20} color={color} />
              <Text style={[styles.doneText, { color }]}>{t(S.done)}</Text>
            </View>
            {nextVision ? (
              <TouchableOpacity
                testID="vision-player-next-up"
                activeOpacity={0.78}
                onPress={goToNextVision}
                accessibilityRole="button"
                accessibilityLabel={`${t(S.openNext)}: ${nextVision.title}`}
                style={[
                  styles.nextCard,
                  { backgroundColor: th.surface, borderColor: alpha(color, 0.22) },
                ]}
              >
                <View style={[styles.nextIcon, { backgroundColor: alpha(color, 0.12) }]}>
                  <Ionicons name="play-forward" size={18} color={color} />
                </View>
                <View style={styles.nextCopy}>
                  <Text style={[styles.nextEyebrow, { color }]}>{t(S.nextUp)}</Text>
                  <Text numberOfLines={2} style={[styles.nextTitle, { color: th.text }]}>
                    {nextVision.title}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={19} color={th.textMuted} />
              </TouchableOpacity>
            ) : null}
          </>
        ) : (
          <PrimaryButton
            label={t(S.finish)}
            icon="checkmark-done"
            accent={vision.accent}
            variant="soft"
            onPress={finish}
            style={styles.finishButton}
          />
        )}
        <View style={styles.bottomSpace} />
      </ScrollView>
      {share.sheet}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  missingScroll: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingBottom: 36,
  },
  pageScroll: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  scroll: { paddingHorizontal: 16, paddingBottom: 32 },
  navRow: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  navBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  navActions: { flexDirection: 'row', gap: 8 },
  editCard: { borderWidth: 1, borderRadius: 24, padding: 20, marginBottom: 20 },
  editTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800' },
  editHint: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  storyInput: {
    minHeight: 184,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    lineHeight: 23,
    marginTop: 14,
  },
  editButtons: { flexDirection: 'row', marginTop: 14, gap: 10 },
  editButton: { flex: 1 },
  stage: { borderWidth: 1, borderRadius: 28, overflow: 'hidden' },
  stageCompact: { borderRadius: 24 },
  // por cima da cena: só o selo, a frase e as barras pegam toque; o resto passa para a narração por baixo
  stageContent: { flex: 1, padding: 22, justifyContent: 'space-between', pointerEvents: 'box-none' },
  stageContentCompact: { padding: 18 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  pillText: { color: '#FFFFFF', fontSize: 11.5, lineHeight: 16, fontWeight: '800', marginLeft: 6 },
  caption: {
    color: '#FFFFFF',
    fontSize: 28,
    lineHeight: 38,
    fontWeight: '500',
    fontStyle: 'italic',
    letterSpacing: -0.25,
    textShadowColor: 'rgba(3,9,18,0.62)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 12,
  },
  captionCompact: { fontSize: 21, lineHeight: 29 },
  captionCompactLong: { fontSize: 16, lineHeight: 22 },
  visualStatusRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  visualStatusText: { fontSize: 12.5, lineHeight: 18, marginLeft: 8, textAlign: 'center' },
  visualRetry: {
    minHeight: 48,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 24,
    paddingHorizontal: 16,
    marginTop: 12,
  },
  visualRetryText: { fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginLeft: 7 },
  tip: { fontSize: 12.5, lineHeight: 18, textAlign: 'center', marginTop: 16 },
  waveRow: { flexDirection: 'row', alignItems: 'flex-end', height: 38 },
  wave: { width: 4, borderRadius: 2, marginRight: 5 },
  trackWrap: { height: 8, borderRadius: 4, overflow: 'hidden', marginTop: 24 },
  trackFill: { height: 8, borderRadius: 4 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  time: { fontSize: 12, lineHeight: 17, fontWeight: '600' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  smallBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 20,
  },
  playBtn: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 20,
    marginTop: 24,
  },
  noteText: { fontSize: 13.5, marginLeft: 10, flex: 1, lineHeight: 20 },
  scriptWrap: { borderWidth: 1, borderRadius: 24, padding: 20, marginTop: 28 },
  scriptLine: { fontSize: 15.5, lineHeight: 26, marginBottom: 8 },
  doneBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 20,
    marginTop: 22,
  },
  doneText: { fontSize: 14, lineHeight: 20, fontWeight: '700', marginLeft: 10, flex: 1 },
  nextCard: {
    minHeight: 88,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 22,
    padding: 16,
    marginTop: 14,
  },
  nextIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  nextCopy: { flex: 1, marginHorizontal: 14 },
  nextEyebrow: { fontSize: 11, lineHeight: 15, fontWeight: '800', textTransform: 'uppercase' },
  nextTitle: { fontSize: 15, lineHeight: 21, fontWeight: '700', marginTop: 3 },
  finishButton: { marginTop: 22 },
  shareButton: { marginTop: 16 },
  wakeButton: { marginTop: 20 },
  bottomSpace: { height: 40 },
});
