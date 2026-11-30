import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';

import { Screen, Header, Card, EmptyState } from '../ui/kit';
import { useTheme } from '../ui/theme';
import { useApp } from '../context/AppContext';
import { CATEGORIES, categoryMeta, localized } from '../constants/content';
import { accentAt, alpha } from '../utils/colors';
import { todayISO } from '../utils/date';
import { useT } from '../utils/useT';
import { usePersonalNarration } from '../utils/usePersonalNarration';
import { useCloudMediaConsent } from '../utils/useCloudMediaConsent';
import { personalJourneyItemsForState } from '../utils/personalJourney';
import { captionProgressFromNarration } from '../utils/captionProgress';

import AddToWakeButton from '../components/AddToWakeButton';
import CelesteWritesButton from '../components/CelesteWritesButton';
import AffirmationCard from '../components/AffirmationCard';
import SectionHeading from '../components/SectionHeading';
import PrimaryButton from '../components/PrimaryButton';
import AiContentReportAction from '../components/AiContentReportAction';
import { useShareSheet } from '../components/ShareSheet';

const S = {
  title: { en: 'Affirmations', pt: 'Afirmações' },
  subtitle: { en: 'Come back once daily', pt: 'Volte aqui uma vez por dia' },
  all: { en: 'All', pt: 'Todas' },
  fromDreams: { en: 'From your dreams', pt: 'Dos seus sonhos' },
  fromDream: { en: 'From your dream', pt: 'Do seu sonho' },
  fromIntention: { en: 'From your intention', pt: 'Da sua intenção' },
  listen: { en: 'Listen to this affirmation', pt: 'Ouvir esta afirmação' },
  preparingAudio: { en: 'Preparing audio', pt: 'Preparando áudio' },
  playReadyAudio: { en: 'Play the audio', pt: 'Tocar o áudio' },
  resumeAudio: { en: 'Resume the audio', pt: 'Continuar o áudio' },
  stopListen: { en: 'Stop the audio', pt: 'Parar o áudio' },
  share: { en: 'Share this affirmation', pt: 'Compartilhar esta afirmação' },
  emptyTitle: { en: 'No affirmations here', pt: 'Nenhuma afirmação por aqui' },
  emptyBody: {
    en: 'Create a manifestation or share a dream to receive an affirmation made for you.',
    pt: 'Crie uma manifestação ou conte um sonho para receber uma afirmação feita para você.',
  },
  readTitle: { en: 'Today’s affirmation received', pt: 'Afirmação de hoje recebida' },
  readPrompt: { en: 'Read one to keep your streak', pt: 'Leia uma para manter sua sequência' },
  markToday: { en: 'I received this affirmation', pt: 'Recebi esta afirmação' },
  removeFav: { en: 'Remove from favourites', pt: 'Tirar das favoritas' },
  logged: { en: '{n} days of affirmations logged', pt: '{n} dias de afirmações registrados' },
  loggedOne: { en: '1 day of affirmations logged', pt: '1 dia de afirmações registrado' },
  favTitle: { en: 'Favourites ({n})', pt: 'Favoritas ({n})' },
  favEmptyTitle: { en: 'No favourites yet', pt: 'Nenhuma favorita ainda' },
  favEmptyBody: {
    en: 'Tap the heart on an affirmation to keep it in your pocket.',
    pt: 'Toque no coração de uma afirmação para guardá-la com você.',
  },
  privateAudioUnavailable: {
    en: 'Private audio is unavailable on this device. Your affirmation remains here in text.',
    pt: 'A voz privada não está disponível neste aparelho. Sua afirmação continua aqui em texto.',
  },
};

const DREAMS_FILTER = 'Dreams';
const PLAYBACK_PREFIX = 'affirmations:';

// O conteúdo (afirmações e categorias) guarda os campos como { en, pt } e
// `localized` devolve o item já resolvido no idioma da pessoa. O guard mantém a
// tela de pé caso um ambiente ainda esteja com o conteúdo antigo em string.
const loc = (item, lang) => (typeof localized === 'function' ? localized(item, lang) : item);

// "Afirmação do dia" de verdade: o índice inicial nasce da DATA, não de zero.
// Todo dia abre numa afirmação diferente, a mesma o dia inteiro e em qualquer
// sessão — as setas seguem livres para navegar a partir dali.
const dayHash = (iso) => {
  let h = 0;
  for (let i = 0; i < iso.length; i++) h = (h * 31 + iso.charCodeAt(i)) % 100003;
  return h;
};

const seedIndex = (len) => (len > 0 ? dayHash(todayISO()) % len : 0);

export default function AffirmationsScreen() {
  const theme = useTheme();
  const { t, lang } = useT();
  const share = useShareSheet();
  const {
    state,
    loading,
    personalVisualStatus,
    ensureJourneyVisual,
    ensureDreamVisual,
    toggleFavoriteAffirmation,
    markAffirmationRead,
  } = useApp();
  const {
    activePlaybackId,
    lastCompletedPlaybackId,
    phase: narrationPhase,
    progress: narrationProgress,
    personalNarrationAvailable,
    playPersonal,
    resume: resumeNarration,
    spokenText,
    stop: stopNarration,
  } = usePersonalNarration();
  const { withCloudMediaConsent } = useCloudMediaConsent();
  // `null` significa "a pessoa ainda não escolheu um filtro". Todo deck desta
  // tela nasce das manifestações e dos sonhos salvos pela própria pessoa.
  const [filter, setFilter] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [audioFailed, setAudioFailed] = useState(false);
  const isFocused = useIsFocused();

  const audioRunRef = useRef(0);
  const activePlaybackIdRef = useRef(activePlaybackId);
  const handledCompletionRef = useRef(null);
  const attemptedPlaybackRef = useRef(null);

  useEffect(() => {
    activePlaybackIdRef.current = activePlaybackId;
  }, [activePlaybackId]);

  // Só o término natural conta como uma escuta concluída. O provider distingue
  // esse caso de pausa, troca de card, saída da aba e toque em "parar".
  useEffect(() => {
    if (
      !lastCompletedPlaybackId ||
      !lastCompletedPlaybackId.startsWith(PLAYBACK_PREFIX) ||
      attemptedPlaybackRef.current !== lastCompletedPlaybackId ||
      handledCompletionRef.current === lastCompletedPlaybackId
    ) {
      return;
    }
    handledCompletionRef.current = lastCompletedPlaybackId;
    attemptedPlaybackRef.current = null;
    markAffirmationRead();
  }, [lastCompletedPlaybackId, markAffirmationRead]);

  useEffect(() => {
    if (narrationPhase !== 'error' || !attemptedPlaybackRef.current) return;
    setAudioFailed(true);
    attemptedPlaybackRef.current = null;
  }, [narrationPhase]);

  const stopSpeech = useCallback(() => {
    audioRunRef.current += 1;
    attemptedPlaybackRef.current = null;
    if (String(activePlaybackIdRef.current || '').startsWith(PLAYBACK_PREFIX)) {
      stopNarration();
    }
  }, [stopNarration]);

  // A narração desta tela nunca sobrevive à troca de aba ou ao desmonte.
  useEffect(() => {
    if (!isFocused) {
      stopSpeech();
    }
  }, [isFocused, stopSpeech]);

  useEffect(() => () => stopSpeech(), [stopSpeech]);

  // A afirmação da intenção nasce no onboarding ou na criação de uma nova
  // manifestação; os relatos do ritual entram logo abaixo no mesmo deck.
  const manifestationAffirmations = useMemo(
    () => personalJourneyItemsForState(state, 'affirmation', lang),
    [state, lang]
  );

  const dreamAffirmations = useMemo(
    () =>
      (((state && state.morningRitual) || {}).entries || [])
        .filter((entry) => typeof entry.affirmation === 'string' && entry.affirmation.trim())
        .map((entry) => ({
          id: `ritual:${entry.id}`,
          ritualEntryId: entry.id,
          sourceTitle: lang === 'en' ? 'Dream reflection' : 'Reflexão do sonho',
          accent: 1,
          text: entry.affirmation.trim(),
          speechLang: entry.lang,
          visualKey: entry.visual && entry.visual.cacheKey,
          visualStatusKey: `dream-visual:${entry.id}`,
          personalized: true,
          source: 'dream',
        })),
    [state && state.morningRitual, lang]
  );

  const allAffirmations = useMemo(
    () => [...manifestationAffirmations, ...dreamAffirmations],
    [manifestationAffirmations, dreamAffirmations]
  );

  const filterStillExists =
    filter === 'All' ||
    (filter === DREAMS_FILTER && dreamAffirmations.length > 0) ||
    CATEGORIES.some((category) => category.key === filter);
  const activeFilter = filter && filterStillExists ? filter : 'All';

  const listFor = useCallback(
    (key) => {
      if (key === DREAMS_FILTER) return dreamAffirmations;
      if (key === 'All') return allAffirmations;
      return allAffirmations.filter((a) => a.category === key);
    },
    [allAffirmations, dreamAffirmations]
  );

  const list = useMemo(() => listFor(activeFilter), [activeFilter, listFor]);

  const chips = useMemo(
    () => [
      ...(dreamAffirmations.length > 0
        ? [{ key: DREAMS_FILTER, label: t(S.fromDreams), accent: 3 }]
        : []),
      { key: 'All', label: t(S.all), accent: 0 },
      ...CATEGORIES.map((c) => ({
        key: c.key,
        label: loc(c, lang).label || c.key,
        accent: c.accent,
      })),
    ],
    [dreamAffirmations.length, t, lang]
  );

  const seededIndex = list.length > 0 ? seedIndex(list.length) : 0;
  const selectedIndex = selectedId ? list.findIndex((item) => item.id === selectedId) : -1;
  const safeIndex = selectedIndex >= 0 ? selectedIndex : seededIndex;
  const current = list[safeIndex];
  const currentId = current && current.id;
  const currentVisualStatus = current?.visualStatusKey
    ? personalVisualStatus[current.visualStatusKey]
    : null;
  // Como em Visões: a cena viva entra quando a troca de afirmação assenta — no app cada cena é uma WebView, e
  // abrir uma por toque rápido nas setas pesa. Enquanto isso o card já é capa (cover), sem piscar card claro.
  const [liveCardId, setLiveCardId] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => setLiveCardId(currentId || null), 300);
    return () => clearTimeout(timer);
  }, [currentId]);

  useEffect(() => {
    if (!isFocused || !current) return;
    if (current.source === 'dream' && current.ritualEntryId) {
      void ensureDreamVisual(current.ritualEntryId);
      return;
    }
    if (current.manifestationId && current.key) {
      void ensureJourneyVisual(current.manifestationId, current.key, { lang: current.lang });
    }
  }, [
    current?.id,
    current?.lang,
    current?.visualBrief,
    ensureDreamVisual,
    ensureJourneyVisual,
    isFocused,
  ]);

  // Se uma manifestação for criada, removida ou reordenada enquanto a aba
  // continua montada, a frase visível não pode trocar por baixo de um áudio
  // antigo. A identidade estável também evita índices fora da lista.
  useEffect(() => {
    stopSpeech();
    setAudioFailed(false);
  }, [currentId, stopSpeech]);

  if (loading || !state) {
    return (
      <Screen scroll={false}>
        <Header title={t(S.title)} />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.accent} />
        </View>
      </Screen>
    );
  }

  const currentLoc = current ? loc(current, lang) : null;
  const category = current && current.source !== 'dream'
    ? categoryMeta(current.category)
    : { accent: current && typeof current.accent === 'number' ? current.accent : 1 };
  const meta = {
    ...category,
    accent:
      current && typeof current.accent === 'number' ? current.accent : category.accent,
  };
  const favorites = allAffirmations.filter((a) => state.favoriteAffirmations.includes(a.id));
  const readToday = state.affirmationDates.includes(todayISO());
  const daysLogged = state.affirmationDates.length;
  const catLabel = (key) => loc(categoryMeta(key), lang).label || key;
  const currentPersonal = !!current;
  const currentCategoryLabel = current
    ? current.source === 'dream'
      ? t(S.fromDream)
      : `${t(S.fromIntention)} · ${catLabel(current.category)}`
    : '';
  const playbackId = current ? `${PLAYBACK_PREFIX}${current.id}` : null;
  const ownsPlayback = playbackId === activePlaybackId;
  const loadingAudio = ownsPlayback && narrationPhase === 'loading';
  const playingAudio = ownsPlayback && narrationPhase === 'playing';
  const pausedAudio = ownsPlayback && narrationPhase === 'paused';
  const readyAudio = ownsPlayback && narrationPhase === 'ready';
  const canHear = personalNarrationAvailable && !!current;

  // Compartilhar é o laço de aquisição orgânica do app: a folha mostra a prévia
  // do cartão 9:16 e oferece imagem, vídeo e o link (texto com utm, sem dado
  // pessoal) — o card e o botão abrem a mesma folha.
  const openShare = () => {
    if (!currentLoc) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    share.open({
      campaign: 'afirmacao',
      phrase: currentLoc.text,
      kindLabel: currentCategoryLabel,
      visualKey: current.visualKey,
      category: current.category,
    });
  };

  const toggleSpeak = async () => {
    if (loadingAudio || playingAudio) {
      stopSpeech();
      return;
    }
    if (pausedAudio || readyAudio) {
      setAudioFailed(false);
      await resumeNarration();
      return;
    }
    const body = currentLoc && currentLoc.text;
    if (!body) return;
    setAudioFailed(false);
    const run = audioRunRef.current + 1;
    audioRunRef.current = run;
    handledCompletionRef.current = null;
    attemptedPlaybackRef.current = playbackId;
    const result = await playPersonal({
      text: body,
      lang: current.speechLang || lang,
      playbackId,
    });

    if (run !== audioRunRef.current) {
      if (result?.ok && activePlaybackIdRef.current === playbackId) stopNarration();
      return;
    }
    if (!result?.ok && result?.error !== 'audio_cancelled') {
      attemptedPlaybackRef.current = null;
      setAudioFailed(true);
    }
  };

  const next = (step) => {
    if (list.length === 0) return;
    stopSpeech();
    Haptics.selectionAsync().catch(() => {});
    setAudioFailed(false);
    const nextIndex = (safeIndex + step + list.length * 10) % list.length;
    setSelectedId(list[nextIndex].id);
  };

  return (
    <Screen>
      <Header title={t(S.title)} subtitle={t(S.subtitle)} />
      <View style={styles.content}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipScroller}
          contentContainerStyle={styles.chips}
        >
          {chips.map((chip) => {
            const active = chip.key === activeFilter;
            const c = accentAt(theme, chip.accent);
            return (
              <TouchableOpacity
                key={chip.key}
                testID={`affirmation-filter-${chip.key}`}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={chip.label}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  stopSpeech();
                  setAudioFailed(false);
                  setFilter(chip.key);
                  const nextList = listFor(chip.key);
                  setSelectedId(nextList[seedIndex(nextList.length)]?.id || null);
                  Haptics.selectionAsync().catch(() => {});
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? c : alpha(c, 0.12),
                    borderColor: alpha(c, 0.3),
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? '#FFFFFF' : c }]}>
                  {chip.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {current ? (
          <>
            <AffirmationCard
              affirmation={currentLoc}
              // só o card da vez existe: ele leva a cena viva enquanto a aba está aberta
              live={isFocused && current.id === liveCardId && !share.isOpen}
              cover={isFocused}
              sceneCategory={current.category}
              // "Ouvir": a cena com a frase (o texto que a voz fala) surgindo palavra por palavra no ritmo dela
              narration={
                ownsPlayback
                  ? {
                      text: spokenText(currentLoc.text, current.speechLang || lang),
                      progress: captionProgressFromNarration({ progress: narrationProgress }),
                      active: playingAudio && !share.isOpen,
                    }
                  : null
              }
              categoryLabel={currentCategoryLabel}
              accent={meta.accent}
              visualKey={current.visualKey}
              visualStatus={currentVisualStatus}
              onRetryVisual={
                current.source === 'dream' && current.ritualEntryId
                  ? () => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                      void withCloudMediaConsent((profile) =>
                        ensureDreamVisual(current.ritualEntryId, { force: true, profile })
                      );
                    }
                  : current.manifestationId && current.key
                  ? () => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                      void withCloudMediaConsent((profile) =>
                        ensureJourneyVisual(current.manifestationId, current.key, {
                          force: true,
                          lang: current.lang,
                          profile,
                        })
                      );
                    }
                  : undefined
              }
              favorite={state.favoriteAffirmations.includes(current.id)}
              onToggleFavorite={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                const guardando = !state.favoriteAffirmations.includes(current.id);
                toggleFavoriteAffirmation(current.id);
                // Guardar uma afirmação é ação real: conta o dia. Tirar não.
                if (guardando) markAffirmationRead();
              }}
              // Sem onToggleSpeak: o ícone cinza de 20px saiu do card — ouvir
              // agora é o botão grande logo abaixo.
              onShare={openShare}
            />

            <View style={styles.navRow}>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => next(-1)}
                style={[
                  styles.navBtn,
                  { backgroundColor: alpha(accentAt(theme, meta.accent), 0.12) },
                ]}
              >
                <Ionicons name="chevron-back" size={20} color={accentAt(theme, meta.accent)} />
              </TouchableOpacity>
              <Text style={[styles.counter, { color: theme.textMuted }]}>
                {safeIndex + 1} / {list.length}
              </Text>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => next(1)}
                style={[
                  styles.navBtn,
                  { backgroundColor: alpha(accentAt(theme, meta.accent), 0.12) },
                ]}
              >
                <Ionicons name="chevron-forward" size={20} color={accentAt(theme, meta.accent)} />
              </TouchableOpacity>
            </View>

            {/* Invertido: OUVIR é a ação principal, grande e com rótulo — era
                um ícone cinza de 20px enquanto o botão dourado compartilhava. */}
            {canHear ? (
              <PrimaryButton
                label={
                  loadingAudio
                    ? t(S.preparingAudio)
                    : playingAudio
                    ? t(S.stopListen)
                    : readyAudio
                    ? t(S.playReadyAudio)
                    : pausedAudio
                    ? t(S.resumeAudio)
                    : t(S.listen)
                }
                icon={loadingAudio ? 'hourglass-outline' : playingAudio ? 'stop' : 'volume-high'}
                accent={meta.accent}
                onPress={toggleSpeak}
                style={{ marginTop: 16 }}
              />
            ) : null}
            {currentPersonal && audioFailed ? (
              <Text style={[styles.privateAudioNote, { color: theme.textMuted }]}>
                {t(S.privateAudioUnavailable)}
              </Text>
            ) : null}
            {/* ⏰ logo abaixo de Ouvir: um toque põe esta afirmação no topo do despertar (é o som do alarme) */}
            <AddToWakeButton
              testID="affirmation-add-to-wake"
              kind="affirmation"
              id={current.id}
              campaign="afirmacao"
              top
              accent={meta.accent}
              style={{ marginTop: 12 }}
            />
          </>
        ) : (
          <EmptyState
            icon="sparkles-outline"
            title={t(S.emptyTitle)}
            body={t(S.emptyBody)}
          />
        )}

        {/* O status do dia mora logo abaixo do card da afirmação — antes
            ficava em y=616, fora da tela. */}
        {current ? (
          <Card style={[styles.todayCard, { backgroundColor: theme.surfaceAlt }]}>
            <View style={[styles.todayIcon, { backgroundColor: alpha(accentAt(theme, 3), 0.15) }]}>
              <Ionicons
                name={readToday ? 'checkmark-circle' : 'notifications-outline'}
                size={20}
                color={accentAt(theme, 3)}
              />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={[styles.todayTitle, { color: theme.text }]}>
                {readToday ? t(S.readTitle) : t(S.readPrompt)}
              </Text>
              {daysLogged > 0 ? (
                <Text style={[styles.todaySub, { color: theme.textMutedOnAlt || theme.textMuted }]}>
                  {daysLogged === 1 ? t(S.loggedOne) : t(S.logged, { n: daysLogged })}
                </Text>
              ) : null}
            </View>
          </Card>
        ) : null}

        {/* O botão explícito é o caminho mais curto para registrar o dia sem
            precisar ouvir tudo nem favoritar — e só aparece enquanto o dia de
            hoje ainda não foi registrado. */}
        {current && !readToday ? (
          <PrimaryButton
            label={t(S.markToday)}
            icon="checkmark-circle-outline"
            accent={3}
            variant="soft"
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              markAffirmationRead();
            }}
            style={{ marginTop: 12 }}
          />
        ) : null}

        {current ? (
          <>
            {/* Compartilhar agora é o secundário: abre a folha (prévia, imagem, vídeo e link). */}
            <PrimaryButton
              testID="share-open-afirmacao"
              label={t(S.share)}
              icon="share-outline"
              accent={meta.accent}
              variant="ghost"
              onPress={openShare}
              style={{ marginTop: 12 }}
            />
            <CelesteWritesButton accent={meta.accent} style={{ marginTop: 4 }} />
          </>
        ) : null}

        {current ? (
          <AiContentReportAction
            contentType="affirmation"
            contentRef={`affirmation:${current.id}:${current.speechLang || lang}`}
            content={currentLoc.text}
            visualRef={current.visualKey}
            generation={{ source: current.source === 'dream' ? 'dream-result' : 'journey-suite' }}
            lang={current.speechLang || lang}
            style={styles.reportAction}
          />
        ) : null}

        <SectionHeading
          title={t(S.favTitle, { n: favorites.length })}
          style={styles.favouritesHeading}
        />
        {favorites.length === 0 ? (
          <EmptyState
            icon="heart-outline"
            title={t(S.favEmptyTitle)}
            body={t(S.favEmptyBody)}
          />
        ) : (
          favorites.map((a) => {
            const c = accentAt(
              theme,
              a.source === 'dream' ? a.accent : categoryMeta(a.category).accent
            );
            return (
              <Card key={a.id} style={[styles.favRow, { backgroundColor: theme.surfaceAlt }]}>
                <View style={[styles.favBar, { backgroundColor: c }]} />
                <View style={{ flex: 1, paddingLeft: 12 }}>
                  <Text style={[styles.favText, { color: theme.text }]}>{loc(a, lang).text}</Text>
                  <Text style={[styles.favCat, { color: c }]}>
                    {(a.source === 'dream'
                      ? t(S.fromDream)
                      : `${t(S.fromIntention)} · ${catLabel(a.category)}`
                    ).toUpperCase()}
                  </Text>
                </View>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => toggleFavoriteAffirmation(a.id)}
                  accessibilityRole="button"
                  accessibilityLabel={t(S.removeFav)}
                  style={styles.favBtn}
                >
                  <Ionicons name="heart" size={19} color={c} />
                </TouchableOpacity>
              </Card>
            );
          })
        )}
        <View style={styles.bottomSpacer} />
      </View>
      {share.sheet}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingBottom: 20,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  chipScroller: { width: '100%' },
  chips: { paddingRight: 12, paddingBottom: 20, paddingTop: 4 },
  chip: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    marginRight: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    marginBottom: 2,
  },
  navBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  counter: {
    minWidth: 54,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginHorizontal: 16,
  },
  privateAudioNote: {
    maxWidth: 560,
    alignSelf: 'center',
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 10,
  },
  todayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    borderRadius: 20,
    marginTop: 20,
  },
  todayIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  todayTitle: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  todaySub: { fontSize: 13, lineHeight: 19, marginTop: 3 },
  reportAction: { marginTop: 20 },
  favouritesHeading: { marginTop: 32 },
  favRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 20,
    marginBottom: 12,
  },
  favBar: { width: 4, height: 48, borderRadius: 2 },
  // 48px de alvo real: hitSlop não aumenta área nenhuma no react-native-web.
  // A margem negativa devolve o ícone ao alinhamento antigo da borda do card.
  favBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
  },
  bottomSpacer: { height: 28 },
  favText: { fontSize: 15, lineHeight: 22, fontWeight: '500' },
  favCat: { fontSize: 11, lineHeight: 16, fontWeight: '800', letterSpacing: 1.2, marginTop: 6 },
});
