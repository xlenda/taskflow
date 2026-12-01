import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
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
import * as Haptics from 'expo-haptics';

import { useApp } from '../context/AppContext';
import { useTheme, useSetTheme } from '../ui/theme';
import { useT } from '../utils/useT';
import { accentAt, alpha } from '../utils/colors';
import { confirmAsync } from '../utils/confirm';
import { APP_NAME, APP_URL } from '../constants/brand';
import {
  CLOUD_CONSENT_VERSION,
  hasCurrentAdultCloudConsent,
} from '../constants/cloudConsent';
import { RELEASE_FEATURES } from '../constants/releaseFeatures';
import {
  LEGAL_UPDATED,
  PRIVACY_SECTIONS,
  SUPPORT_EMAIL,
  TERMS_SECTIONS,
} from '../constants/legal';
import { deleteAllAiContentReports } from '../services/aiContentReports';
import NarratorSelector from '../components/NarratorSelector';
import { useCloudMediaConsent } from '../utils/useCloudMediaConsent';
import { isUnder18Age } from './onboarding/flow';

const S = {
  title: { en: 'Profile', pt: 'Perfil' },
  subtitle: { en: 'Your space, your choices', pt: 'Seu espaço, suas escolhas' },
  back: { en: 'Go back', pt: 'Voltar' },
  identity: { en: 'How Celeste calls you', pt: 'Como o Celeste chama você' },
  nameLabel: { en: 'Your name', pt: 'Seu nome' },
  nameHint: { en: 'Used inside your personal stories', pt: 'Usado dentro das suas histórias pessoais' },
  namePlaceholder: { en: 'Name', pt: 'Nome' },
  saveName: { en: 'Save name', pt: 'Salvar nome' },
  saved: { en: 'Saved', pt: 'Salvo' },
  preferences: { en: 'Experience', pt: 'Experiência' },
  language: { en: 'App language', pt: 'Idioma do app' },
  languageHint: { en: 'Changes menus and your saved scenes', pt: 'Altera menus e suas cenas salvas' },
  portuguese: { en: 'Portuguese', pt: 'Português' },
  english: { en: 'English', pt: 'Inglês' },
  narrator: { en: 'Narration voice', pt: 'Voz da narração' },
  narratorHint: {
    en: 'Choose how your personal scenes should sound',
    pt: 'Escolha como suas cenas pessoais devem soar',
  },
  mood: { en: 'Visual mood', pt: 'Clima visual' },
  moodHint: { en: 'Choose the atmosphere that feels like you', pt: 'Escolha a atmosfera que combina com você' },
  themeBlossom: { en: 'Blossom', pt: 'Florada' },
  themePaper: { en: 'Paper', pt: 'Papel' },
  themeCloud: { en: 'Cloud', pt: 'Nuvem' },
  themeViolet: { en: 'Midnight rose', pt: 'Rosa de meia-noite' },
  geminiTitle: { en: 'Optional cloud processing', pt: 'Processamento opcional em nuvem' },
  geminiOn: {
    en: 'One control covers all optional cloud features. Scene text uses Anthropic, with OpenAI as failover; if neither text provider is configured and approved Gemini processing is available, Gemini may generate the scene. Gemini also handles translations, images and dream interpretations. ElevenLabs handles on-demand narration. With this on, your daily session is also written with AI from what you answer after each session (the check-in), and its personal passages go to ElevenLabs right after you answer. Only data needed for the requested feature is sent.',
    pt: 'Um único controle abrange todos os recursos opcionais em nuvem. Textos de cenas usam Anthropic, com OpenAI como alternativa; se nenhum desses provedores de texto estiver configurado e o processamento aprovado do Gemini estiver disponível, o Gemini poderá gerar a cena. O Gemini também faz traduções, imagens e interpretações de sonhos. A ElevenLabs faz a narração sob demanda. Com isso ligado, a sua sessão diária também é escrita com IA a partir do que você responde depois de cada sessão (o check-in), e os trechos pessoais dela vão à ElevenLabs logo depois da resposta. Só os dados necessários ao recurso solicitado são enviados.',
  },
  geminiOff: {
    en: 'New content uses Celeste\'s on-device options. No new cloud request is sent.',
    pt: 'Novos conteúdos usam as opções no aparelho do Celeste. Nenhuma nova solicitação é enviada à nuvem.',
  },
  geminiPartial: {
    en: 'Earlier cloud settings are incomplete. Use this single control to allow every optional cloud feature, or leave it off to prevent new cloud requests.',
    pt: 'As configurações anteriores de nuvem estão incompletas. Use este controle único para permitir todos os recursos opcionais em nuvem ou deixe-o desligado para impedir novas solicitações.',
  },
  geminiConfirmTitle: { en: 'Allow cloud processing?', pt: 'Permitir processamento em nuvem?' },
  geminiConfirmBody: {
    en: 'Confirm that you are 18 or older and use this single control to allow Celeste to send only the data needed for optional features you request. Anthropic generates personalized scene text, with OpenAI used as failover. If neither text provider is configured and approved Gemini processing is available, Gemini may generate the scene; Gemini also translates text, creates images and interprets dreams you choose to send. ElevenLabs narrates selected text on demand. With this on, your daily session is also written with AI from what you answer after each session (the check-in), and its personal passages go to ElevenLabs right after you answer. Requests pass through Celeste\'s backend. Saved names of children, important people or a specific person stay on this device. Avoid names and confidential data in free text. You can turn all new cloud processing off at any time.',
    pt: 'Confirme que você tem 18 anos ou mais e use este controle único para permitir que o Celeste envie somente os dados necessários aos recursos opcionais que você solicitar. A Anthropic gera textos de cenas personalizadas, com a OpenAI como alternativa. Se nenhum desses provedores de texto estiver configurado e o processamento aprovado do Gemini estiver disponível, o Gemini poderá gerar a cena; o Gemini também traduz textos, cria imagens e interpreta sonhos que você escolher enviar. A ElevenLabs narra o texto selecionado sob demanda. Com isso ligado, a sua sessão diária também é escrita com IA a partir do que você responde depois de cada sessão (o check-in), e os trechos pessoais dela vão à ElevenLabs logo depois da resposta. As solicitações passam pelo backend do Celeste. Nomes cadastrados de filhos, pessoas importantes ou de uma pessoa específica ficam neste aparelho. Evite nomes e dados confidenciais em textos livres. Você pode desligar todo novo processamento em nuvem quando quiser.',
  },
  geminiConfirmAllow: { en: 'I am 18+ · Allow', pt: 'Tenho 18+ · Permitir' },
  // Android: the app's cloud features are the voice and the AI texts, so the control speaks only of them.
  voiceCloudTitle: { en: "Celeste's voice and texts in the cloud", pt: 'Voz e textos da Celeste na nuvem' },
  voiceCloudOn: {
    en: 'AI writes your Anchor Scene, visions and affirmations from your answers (Anthropic; OpenAI as the failover and, without both, Google Gemini, which also translates the scene if you change the language). ElevenLabs creates the voice you chose, when you ask to listen. With this on, your daily session is also written with AI from what you answer after each session (the check-in), and its personal passages go to ElevenLabs right after you answer. No images are created in the app.',
    pt: 'A IA escreve sua Cena-Âncora, visões e afirmações a partir das suas respostas (Anthropic; a OpenAI como alternativa e, sem as duas, o Google Gemini, que também traduz a cena se você trocar o idioma). A ElevenLabs cria a voz que você escolheu, quando você pede para ouvir. Com isso ligado, a sua sessão diária também é escrita com IA a partir do que você responde depois de cada sessão (o check-in), e os trechos pessoais dela vão à ElevenLabs logo depois da resposta. Nenhuma imagem é criada no app.',
  },
  voiceCloudOff: {
    en: 'Off: nothing goes to the cloud and new texts are put together on this device; the ones AI already wrote stay with you. When you tap Listen, Celeste asks first.',
    pt: 'Desligada: nada vai para a nuvem e os novos textos são montados no aparelho; os que a IA já escreveu continuam com você. Ao tocar em Ouvir, a Celeste pergunta antes.',
  },
  geminiUnder18: {
    en: 'Cloud processing is unavailable for profiles marked Under 18. New content is created on this device.',
    pt: 'O processamento em nuvem não está disponível para perfis marcados como Menos de 18. Novos conteúdos são criados neste aparelho.',
  },
  notNow: { en: 'Not now', pt: 'Agora não' },
  privacyAndData: { en: 'Privacy and data', pt: 'Privacidade e dados' },
  localData: { en: 'Saved on this device', pt: 'Salvo neste aparelho' },
  localDataHint: {
    en: 'No account or active subscription in this version',
    pt: 'Sem conta ou assinatura ativa nesta versão',
  },
  // iPhone: a assinatura existe e é da Apple; o app continua sem conta própria.
  localDataHintApple: {
    en: 'No account: your subscription is through your Apple account.',
    pt: 'Sem conta: a assinatura é pela sua conta da Apple.',
  },
  reportDataTitle: { en: 'Submitted AI-content reports', pt: 'Denúncias de conteúdo de IA enviadas' },
  reportDataHint: {
    en: 'A report contains only the generated output you choose, your reason and optional note, minimum technical details, and a pseudonymous identifier used for authorization and abuse prevention. Report records are kept for no more than 180 days.',
    pt: 'Uma denúncia contém somente a saída gerada que você escolher, o motivo e a nota opcional, dados técnicos mínimos e um identificador pseudônimo usado para autorização e prevenção de abuso. Os registros de denúncia ficam guardados por no máximo 180 dias.',
  },
  deleteReports: {
    en: 'Delete submitted AI-content reports',
    pt: 'Excluir denúncias de conteúdo de IA enviadas',
  },
  deleteReportsConfirmTitle: {
    en: 'Delete submitted reports?',
    pt: 'Excluir as denúncias enviadas?',
  },
  deleteReportsConfirmBody: {
    en: 'This permanently deletes all AI-content report records linked to this installation\'s pseudonymous reporting identifier. Your local practice stays on this device. The anonymous technical session may remain for abuse prevention. This cannot be undone.',
    pt: 'Isso exclui permanentemente todos os registros de denúncia de conteúdo de IA vinculados ao identificador pseudônimo desta instalação. Sua prática local continua neste aparelho. A sessão técnica anônima pode permanecer para prevenção de abuso. Não é possível desfazer.',
  },
  deleteReportsConfirm: { en: 'Delete reports', pt: 'Excluir denúncias' },
  deletingReports: { en: 'Deleting reports…', pt: 'Excluindo denúncias…' },
  deletedReports: {
    en: 'Submitted reports were deleted.',
    pt: 'As denúncias enviadas foram excluídas.',
  },
  noReportsToDelete: {
    en: 'There were no submitted reports linked to this installation.',
    pt: 'Não havia denúncias enviadas vinculadas a esta instalação.',
  },
  deleteReportsFailed: {
    en: `Reports could not be deleted. Try again or contact ${SUPPORT_EMAIL} for help while this installation still has its reporting session.`,
    pt: `Não foi possível excluir as denúncias. Tente novamente ou peça ajuda em ${SUPPORT_EMAIL} enquanto esta instalação ainda tiver a sessão de denúncia.`,
  },
  support: { en: 'Support and privacy contact', pt: 'Contato de suporte e privacidade' },
  supportHint: { en: SUPPORT_EMAIL, pt: SUPPORT_EMAIL },
  manageSubscription: { en: 'Manage subscription', pt: 'Gerenciar assinatura' },
  privacy: { en: 'Privacy policy', pt: 'Política de privacidade' },
  privacyHint: { en: 'What is stored and when data leaves the device', pt: 'O que é guardado e quando dados saem do aparelho' },
  publicPrivacy: { en: 'Public version of this policy', pt: 'Versão pública desta política' },
  publicPrivacyUrl: { en: `${APP_URL}/privacy`, pt: `${APP_URL}/privacidade` },
  terms: { en: 'Terms of use', pt: 'Termos de uso' },
  termsHint: { en: 'Rules and limits of the current experience', pt: 'Regras e limites da experiência atual' },
  adCookies: { en: 'Ad cookies on this website', pt: 'Cookies de anúncio neste site' },
  adCookiesHint: { en: 'Review or withdraw your choice', pt: 'Rever ou retirar a sua escolha' },
  privacyIntro: {
    en: 'A plain-language explanation of how the current version handles your information.',
    pt: 'Uma explicação direta sobre como a versão atual trata suas informações.',
  },
  termsIntro: {
    en: 'The agreement for using the current version of Celeste.',
    pt: 'O acordo para usar a versão atual do Celeste.',
  },
  bullet: { en: 'Item', pt: 'Item' },
};

const THEMES = [
  { key: 'blossom', color: '#D9548C', label: S.themeBlossom },
  { key: 'paper', color: '#C56A3F', label: S.themePaper },
  { key: 'cloud', color: '#4A80C9', label: S.themeCloud },
  { key: 'violet', color: '#8B6CFF', label: S.themeViolet },
];

const tap = () => Haptics.selectionAsync().catch(() => {});
const success = () =>
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

const surfaceShadow = (theme) => ({
  shadowColor: theme.dark ? '#000000' : '#17213A',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: theme.dark ? 0.24 : 0.07,
  shadowRadius: theme.dark ? 10 : 14,
  elevation: 2,
});

function BackButton({ label, onPress, theme }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        styles.backButton,
        {
          backgroundColor: theme.surface,
          borderColor: theme.border,
          ...surfaceShadow(theme),
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name="chevron-back" size={22} color={theme.text} />
    </Pressable>
  );
}

function ScreenHeading({ title, subtitle, onBack, theme, backLabel }) {
  return (
    <View style={styles.headingRow}>
      <BackButton label={backLabel} onPress={onBack} theme={theme} />
      <View style={styles.headingCopy}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          {title}
        </Text>
        {subtitle ? <Text style={[styles.subtitle, { color: theme.textMuted }]}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

function SectionTitle({ children, theme }) {
  return (
    <View style={styles.sectionHeading}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.sectionMarker, { backgroundColor: theme.warning }]}
      />
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: theme.textMuted }]}>
        {children}
      </Text>
    </View>
  );
}

function SettingRow({ icon, iconColor, title, note, children, theme, divider = false }) {
  return (
    <View style={[styles.settingRow, divider && [styles.rowDivider, { borderTopColor: theme.border }]]}>
      <View
        style={[
          styles.rowIcon,
          { backgroundColor: alpha(iconColor, 0.11), borderColor: alpha(iconColor, 0.18) },
        ]}
      >
        <Ionicons name={icon} size={19} color={iconColor} />
      </View>
      <View style={styles.settingCopy}>
        <Text style={[styles.settingTitle, { color: theme.text }]}>{title}</Text>
        {note ? <Text style={[styles.settingNote, { color: theme.textMuted }]}>{note}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function LegalLink({ testID, icon, iconColor, title, note, onPress, theme, divider }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={note}
      onPress={onPress}
      style={({ pressed }) => [pressed && styles.linkPressed]}
    >
      <SettingRow
        divider={divider}
        icon={icon}
        iconColor={iconColor}
        title={title}
        note={note}
        theme={theme}
      >
        <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
      </SettingRow>
    </Pressable>
  );
}

function LegalDocument({ type, onBack }) {
  const theme = useTheme();
  const { t } = useT();
  const isPrivacy = type === 'privacy';
  const title = t(isPrivacy ? S.privacy : S.terms);
  const intro = t(isPrivacy ? S.privacyIntro : S.termsIntro);
  const sections = isPrivacy ? PRIVACY_SECTIONS : TERMS_SECTIONS;

  return (
    <SafeAreaView
      testID={`legal-${type}`}
      style={[styles.safe, Platform.OS === 'web' && styles.webViewport, { backgroundColor: theme.bg }]}
      edges={['top', 'bottom']}
    >
      <ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.column}>
          <ScreenHeading
            title={title}
            subtitle={t(LEGAL_UPDATED)}
            onBack={onBack}
            theme={theme}
            backLabel={t(S.back)}
          />
          <View style={[styles.legalIntro, { backgroundColor: alpha(accentAt(theme, isPrivacy ? 2 : 3), 0.12) }]}>
            <Ionicons
              name={isPrivacy ? 'shield-checkmark-outline' : 'document-text-outline'}
              size={22}
              color={accentAt(theme, isPrivacy ? 2 : 3)}
            />
            <Text style={[styles.legalIntroText, { color: theme.text }]}>{intro}</Text>
          </View>

          {isPrivacy ? (
            <View
              style={[
                styles.group,
                { backgroundColor: theme.surface, borderColor: theme.border, ...surfaceShadow(theme) },
              ]}
            >
              <LegalLink
                testID="legal-public-privacy-link"
                icon="open-outline"
                iconColor={accentAt(theme, 2)}
                title={t(S.publicPrivacy)}
                note={t(S.publicPrivacyUrl)}
                onPress={() => {
                  Linking.openURL(t(S.publicPrivacyUrl)).catch(() => {});
                  tap();
                }}
                theme={theme}
              />
            </View>
          ) : null}

          {sections.map((section, sectionIndex) => (
            <View
              key={`${type}-${sectionIndex}`}
              style={[styles.legalSection, { borderBottomColor: theme.border }]}
            >
              <Text accessibilityRole="header" style={[styles.legalHeading, { color: theme.text }]}>
                {t(section.title)}
              </Text>
              {(section.paragraphs || []).map((paragraph, index) => (
                <Text key={`p-${index}`} style={[styles.legalBody, { color: theme.textMuted }]}>
                  {t(paragraph)}
                </Text>
              ))}
              {(section.bullets || []).map((bullet, index) => (
                <View
                  key={`b-${index}`}
                  accessible
                  accessibilityLabel={`${t(S.bullet)} ${index + 1}: ${t(bullet)}`}
                  style={styles.bulletRow}
                >
                  <View style={[styles.bulletDot, { backgroundColor: accentAt(theme, sectionIndex) }]} />
                  <Text style={[styles.bulletText, { color: theme.textMuted }]}>{t(bullet)}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export default function ProfileScreen({ navigation }) {
  const theme = useTheme();
  const setTheme = useSetTheme();
  const { t, lang } = useT();
  const { state, loading, setName, setLang, setMood, setNarrator, saveProfile } = useApp();
  const { ensureCloudMediaConsent } = useCloudMediaConsent();
  const [nameDraft, setNameDraft] = useState('');
  const [savedName, setSavedName] = useState(false);
  const [document, setDocument] = useState(null);
  const [reportDeleteStatus, setReportDeleteStatus] = useState('idle');

  useEffect(() => {
    if (state) setNameDraft(state.name || '');
  }, [state && state.name]);

  useEffect(() => {
    if (state && state.mood && state.mood !== theme.name) setTheme(state.mood);
    // The selected mood is the persisted source of truth when this screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const profile = state && state.profile;
    if (
      profile &&
      (profile.cloudPersonalization === true ||
        profile.cloudNarrationConsent === true ||
        profile.cloudDreamConsent === true) &&
      (!RELEASE_FEATURES.cloudNarration ||
        !hasCurrentAdultCloudConsent(profile) ||
        isUnder18Age(profile.age))
    ) {
      saveProfile({
        cloudPersonalization: false,
        cloudAdultConfirmed: false,
        cloudNarrationConsent: false,
        cloudDreamConsent: false,
      });
    }
  }, [
    saveProfile,
    state?.profile?.age,
    state?.profile?.cloudAdultConfirmed,
    state?.profile?.cloudConsentVersion,
    state?.profile?.cloudPersonalization,
    state?.profile?.cloudNarrationConsent,
    state?.profile?.cloudDreamConsent,
  ]);

  useEffect(() => {
    if (!document || !navigation || !navigation.addListener) return undefined;
    return navigation.addListener('beforeRemove', (event) => {
      const type = event && event.data && event.data.action && event.data.action.type;
      if (type !== 'GO_BACK' && type !== 'POP' && type !== 'POP_TO_TOP') return;
      event.preventDefault();
      setDocument(null);
    });
  }, [document, navigation]);

  const initials = useMemo(() => {
    const parts = String((state && state.name) || APP_NAME)
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    return parts
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase();
  }, [state && state.name]);

  if (document) return <LegalDocument type={document} onBack={() => setDocument(null)} />;

  if (loading || !state) {
    return (
      <SafeAreaView style={[styles.safe, styles.loading, { backgroundColor: theme.bg }]}>
        <ActivityIndicator color={theme.accent} size="large" />
      </SafeAreaView>
    );
  }

  const goBack = () => {
    if (!navigation) return;
    if (navigation.canGoBack && navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    if (navigation.navigate) navigation.navigate('Main');
  };
  const cleanName = nameDraft.trim();
  const canSaveName = !!cleanName && cleanName !== state.name;
  const under18 = isUnder18Age(state.profile && state.profile.age);
  const cloudPartiallyEnabled =
    RELEASE_FEATURES.cloudNarration &&
    !under18 &&
    hasCurrentAdultCloudConsent(state.profile) &&
    (state.profile?.cloudPersonalization === true ||
      state.profile?.cloudNarrationConsent === true ||
      state.profile?.cloudDreamConsent === true);
  const cloudEnabled =
    RELEASE_FEATURES.cloudNarration &&
    !under18 &&
    state.profile &&
    state.profile.cloudPersonalization === true &&
    hasCurrentAdultCloudConsent(state.profile) &&
    state.profile.cloudNarrationConsent === true &&
    state.profile.cloudDreamConsent === true;
  const voiceAndTextsCloud = !RELEASE_FEATURES.paidCloudProcessing;
  const cloudNote = under18
    ? S.geminiUnder18
    : voiceAndTextsCloud
      ? cloudEnabled
        ? S.voiceCloudOn
        : S.voiceCloudOff
      : cloudEnabled
        ? S.geminiOn
        : cloudPartiallyEnabled
          ? S.geminiPartial
          : S.geminiOff;

  const saveDisplayName = () => {
    if (!canSaveName) return;
    setName(cleanName);
    setNameDraft(cleanName);
    setSavedName(true);
    success();
    setTimeout(() => setSavedName(false), 1600);
  };

  const changeCloudPersonalization = async (nextValue) => {
    if (nextValue && !RELEASE_FEATURES.cloudNarration) return;
    if (!nextValue) {
      saveProfile({
        cloudConsentVersion: CLOUD_CONSENT_VERSION,
        cloudPersonalization: false,
        cloudAdultConfirmed: false,
        cloudNarrationConsent: false,
        cloudDreamConsent: false,
      });
      tap();
      return;
    }
    if (under18) {
      saveProfile({
        cloudConsentVersion: null,
        cloudPersonalization: false,
        cloudAdultConfirmed: false,
        cloudNarrationConsent: false,
        cloudDreamConsent: false,
      });
      tap();
      return;
    }
    if (voiceAndTextsCloud) {
      // Android: the same request (voice and texts) as "Listen".
      if ((await ensureCloudMediaConsent()).ok) success();
      return;
    }
    const allowed = await confirmAsync({
      title: t(S.geminiConfirmTitle),
      message: t(S.geminiConfirmBody),
      confirmLabel: t(S.geminiConfirmAllow),
      cancelLabel: t(S.notNow),
      destructive: false,
      lang,
    });
    if (!allowed) return;
    saveProfile({
      cloudConsentVersion: CLOUD_CONSENT_VERSION,
      cloudPersonalization: true,
      cloudAdultConfirmed: true,
      cloudNarrationConsent: true,
      cloudDreamConsent: true,
    });
    success();
  };

  const deleteSubmittedAiReports = async () => {
    if (reportDeleteStatus === 'busy') return;
    const allowed = await confirmAsync({
      title: t(S.deleteReportsConfirmTitle),
      message: t(S.deleteReportsConfirmBody),
      confirmLabel: t(S.deleteReportsConfirm),
      cancelLabel: t(S.notNow),
      destructive: true,
      lang,
    });
    if (!allowed) return;
    setReportDeleteStatus('busy');
    try {
      const result = await deleteAllAiContentReports();
      if (!result || result.ok !== true) throw new Error('ai_report_delete_failed');
      setReportDeleteStatus(result.nothingToDelete === true ? 'empty' : 'success');
      success();
    } catch (_error) {
      setReportDeleteStatus('error');
    }
  };

  return (
    <SafeAreaView
      testID="profile-screen"
      style={[styles.safe, Platform.OS === 'web' && styles.webViewport, { backgroundColor: theme.bg }]}
      edges={['top', 'bottom']}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          testID="profile-scroll"
          style={styles.scrollView}
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.scrollContent}
        >
          <View style={styles.column}>
            <ScreenHeading
              title={t(S.title)}
              subtitle={t(S.subtitle)}
              onBack={goBack}
              theme={theme}
              backLabel={t(S.back)}
            />

            <SectionTitle theme={theme}>{t(S.identity)}</SectionTitle>
            <View
              style={[
                styles.identityCard,
                {
                  backgroundColor: theme.surface,
                  borderColor: alpha(theme.accent, theme.dark ? 0.26 : 0.16),
                  ...surfaceShadow(theme),
                },
              ]}
            >
              <View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[
                  styles.identityGlow,
                  { backgroundColor: alpha(accentAt(theme, 1), theme.dark ? 0.13 : 0.09) },
                ]}
              />
              <View style={styles.identityHeader}>
                <View
                  style={[
                    styles.avatar,
                    {
                      backgroundColor: alpha(accentAt(theme, 1), 0.15),
                      borderColor: alpha(accentAt(theme, 1), 0.24),
                    },
                  ]}
                >
                  <Text style={[styles.avatarText, { color: accentAt(theme, 1) }]}>{initials}</Text>
                </View>
                <View style={styles.nameArea}>
                  <Text style={[styles.inputLabel, { color: theme.text }]}>{t(S.nameLabel)}</Text>
                  <Text style={[styles.inputHint, { color: theme.textMuted }]}>{t(S.nameHint)}</Text>
                </View>
              </View>
              <View style={styles.nameControls}>
                <TextInput
                  testID="profile-name-input"
                  accessibilityLabel={t(S.nameLabel)}
                  autoCapitalize="words"
                  autoComplete="name"
                  maxLength={60}
                  onChangeText={(value) => {
                    setSavedName(false);
                    setNameDraft(value);
                  }}
                  onSubmitEditing={saveDisplayName}
                  placeholder={t(S.namePlaceholder)}
                  placeholderTextColor={alpha(theme.textMuted, 0.75)}
                  returnKeyType="done"
                  style={[
                    styles.nameInput,
                    { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg },
                  ]}
                  value={nameDraft}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(S.saveName)}
                  accessibilityState={{ disabled: !canSaveName }}
                  disabled={!canSaveName}
                  onPress={saveDisplayName}
                  style={({ pressed }) => [
                    styles.saveButton,
                    { backgroundColor: canSaveName ? theme.accent : theme.surfaceAlt },
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons
                    name={savedName ? 'checkmark' : 'save-outline'}
                    size={19}
                    color={canSaveName ? '#FFFFFF' : theme.textMuted}
                  />
                </Pressable>
              </View>
              {savedName ? (
                <Text accessibilityLiveRegion="polite" style={[styles.savedText, { color: theme.success }]}>
                  {t(S.saved)}
                </Text>
              ) : null}
            </View>

            <SectionTitle theme={theme}>{t(S.preferences)}</SectionTitle>
            <View
              style={[
                styles.group,
                { backgroundColor: theme.surface, borderColor: theme.border, ...surfaceShadow(theme) },
              ]}
            >
              <SettingRow
                icon="language-outline"
                iconColor={accentAt(theme, 0)}
                title={t(S.language)}
                note={t(S.languageHint)}
                theme={theme}
              />
              <View
                accessibilityRole="radiogroup"
                style={[styles.segmented, { backgroundColor: theme.surfaceAlt }]}
              >
                {[
                  { key: 'pt', label: S.portuguese, short: 'PT' },
                  { key: 'en', label: S.english, short: 'EN' },
                ].map((option) => {
                  const selected = lang === option.key;
                  return (
                    <Pressable
                      key={option.key}
                      testID={`profile-language-${option.key}`}
                      accessibilityRole="radio"
                      accessibilityLabel={t(option.label)}
                      accessibilityState={{ checked: selected }}
                      onPress={() => {
                        setLang(option.key);
                        tap();
                      }}
                      style={({ pressed }) => [
                        styles.segment,
                        { backgroundColor: selected ? theme.accent : theme.surfaceAlt },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.segmentText, { color: selected ? '#FFFFFF' : theme.text }]}>
                        {option.short}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {RELEASE_FEATURES.cloudNarration ? (
                <View style={[styles.preferenceBlock, { borderTopColor: theme.border }]}>
                  <Text style={[styles.preferenceLabel, { color: theme.text }]}>{t(S.narrator)}</Text>
                  <Text style={[styles.preferenceNote, { color: theme.textMuted }]}>
                    {t(S.narratorHint)}
                  </Text>
                  <View style={styles.narratorSelector}>
                    <NarratorSelector
                      value={state.narration?.narratorId}
                      onChange={(narratorId) => {
                        setNarrator(narratorId);
                        tap();
                      }}
                      lang={lang}
                      theme={theme}
                      variant="compact"
                    />
                  </View>
                </View>
              ) : null}

              <View style={[styles.preferenceBlock, { borderTopColor: theme.border }]}>
                <Text style={[styles.preferenceLabel, { color: theme.text }]}>{t(S.mood)}</Text>
                <Text style={[styles.preferenceNote, { color: theme.textMuted }]}>{t(S.moodHint)}</Text>
                <View style={styles.themeGrid}>
                  {THEMES.map((option) => {
                    const selected = (state.mood || theme.name) === option.key;
                    return (
                      <Pressable
                        key={option.key}
                        accessibilityRole="radio"
                        accessibilityLabel={t(option.label)}
                        accessibilityState={{ checked: selected }}
                        onPress={() => {
                          setMood(option.key);
                          setTheme(option.key);
                          tap();
                        }}
                        style={({ pressed }) => [
                          styles.themeChoice,
                          {
                            backgroundColor: selected ? alpha(option.color, 0.13) : theme.bg,
                            borderColor: selected ? option.color : theme.border,
                          },
                          pressed && styles.pressed,
                        ]}
                      >
                        <View style={[styles.swatch, { backgroundColor: option.color }]}>
                          {selected ? <Ionicons name="checkmark" color="#FFFFFF" size={13} /> : null}
                        </View>
                        <Text style={[styles.themeLabel, { color: theme.text }]}>
                          {t(option.label)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {RELEASE_FEATURES.cloudNarration ? (
                <Pressable
                  testID="profile-gemini-switch"
                  accessibilityRole="switch"
                  accessibilityLabel={t(voiceAndTextsCloud ? S.voiceCloudTitle : S.geminiTitle)}
                  accessibilityHint={t(cloudNote)}
                  accessibilityState={{ checked: cloudEnabled, disabled: under18 }}
                  disabled={under18}
                  onPress={() => changeCloudPersonalization(!cloudEnabled)}
                  style={({ pressed }) => [
                    styles.geminiRow,
                    { borderTopColor: theme.border },
                    under18 && styles.geminiDisabled,
                    pressed && styles.linkPressed,
                  ]}
                >
                  <View style={styles.geminiCopy}>
                    <Text style={[styles.settingTitle, { color: theme.text }]}>
                      {t(voiceAndTextsCloud ? S.voiceCloudTitle : S.geminiTitle)}
                    </Text>
                    <Text style={[styles.settingNote, { color: theme.textMuted }]}>{t(cloudNote)}</Text>
                  </View>
                  <Switch
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    disabled={under18}
                    ios_backgroundColor={alpha(theme.textMuted, 0.24)}
                    pointerEvents="none"
                    thumbColor={cloudEnabled ? theme.accent : '#FFFFFF'}
                    trackColor={{ false: alpha(theme.textMuted, 0.24), true: alpha(theme.accent, 0.58) }}
                    value={cloudEnabled}
                  />
                </Pressable>
              ) : null}
            </View>

            <SectionTitle theme={theme}>{t(S.privacyAndData)}</SectionTitle>
            <View
              style={[
                styles.group,
                { backgroundColor: theme.surface, borderColor: theme.border, ...surfaceShadow(theme) },
              ]}
            >
              <SettingRow
                icon="phone-portrait-outline"
                iconColor={accentAt(theme, 2)}
                title={t(S.localData)}
                note={t(RELEASE_FEATURES.subscription ? S.localDataHintApple : S.localDataHint)}
                theme={theme}
              >
                <Ionicons name="checkmark-circle" size={20} color={theme.success} />
              </SettingRow>
              <Pressable
                testID="profile-delete-ai-content-reports"
                accessibilityRole="button"
                accessibilityLabel={t(S.deleteReports)}
                accessibilityHint={t(S.reportDataHint)}
                accessibilityState={{ disabled: reportDeleteStatus === 'busy', busy: reportDeleteStatus === 'busy' }}
                disabled={reportDeleteStatus === 'busy'}
                onPress={deleteSubmittedAiReports}
                style={({ pressed }) => [
                  styles.reportAction,
                  { borderTopColor: theme.border },
                  pressed && styles.linkPressed,
                ]}
              >
                <SettingRow
                  icon="flag-outline"
                  iconColor={theme.danger}
                  title={t(reportDeleteStatus === 'busy' ? S.deletingReports : S.deleteReports)}
                  note={t(S.reportDataHint)}
                  theme={theme}
                >
                  {reportDeleteStatus === 'busy' ? (
                    <ActivityIndicator size="small" color={theme.danger} />
                  ) : (
                    <Ionicons name="trash-outline" size={19} color={theme.danger} />
                  )}
                </SettingRow>
              </Pressable>
              {reportDeleteStatus === 'success' || reportDeleteStatus === 'empty' || reportDeleteStatus === 'error' ? (
                <Text
                  accessibilityLiveRegion="polite"
                  accessibilityRole={reportDeleteStatus === 'error' ? 'alert' : undefined}
                  style={[
                    styles.reportStatus,
                    { color: reportDeleteStatus === 'error' ? theme.danger : theme.success },
                  ]}
                >
                  {t(
                    reportDeleteStatus === 'success'
                      ? S.deletedReports
                      : reportDeleteStatus === 'empty'
                        ? S.noReportsToDelete
                        : S.deleteReportsFailed
                  )}
                </Text>
              ) : null}
              <LegalLink
                testID="profile-privacy-link"
                divider
                icon="shield-checkmark-outline"
                iconColor={accentAt(theme, 2)}
                title={t(S.privacy)}
                note={t(S.privacyHint)}
                onPress={() => {
                  setDocument('privacy');
                  tap();
                }}
                theme={theme}
              />
              <LegalLink
                testID="profile-terms-link"
                divider
                icon="document-text-outline"
                iconColor={accentAt(theme, 3)}
                title={t(S.terms)}
                note={t(S.termsHint)}
                onPress={() => {
                  setDocument('terms');
                  tap();
                }}
                theme={theme}
              />
              {/* Só o site usa cookies de anúncio: retirar o aceite tem que ser tão fácil quanto dar (LGPD).
                  /?cookies=rever reabre o aviso (utils/adTracking.web.js) sem carregar nada até a nova escolha. */}
              {Platform.OS === 'web' ? (
                <LegalLink
                  testID="profile-ad-cookies-link"
                  divider
                  icon="options-outline"
                  iconColor={accentAt(theme, 4)}
                  title={t(S.adCookies)}
                  note={t(S.adCookiesHint)}
                  onPress={() => {
                    tap();
                    try {
                      window.location.assign('/?cookies=rever');
                    } catch (_error) {}
                  }}
                  theme={theme}
                />
              ) : null}
              {RELEASE_FEATURES.subscription ? (
                <LegalLink
                  testID="manage-subscription"
                  divider
                  icon="card-outline"
                  iconColor={accentAt(theme, 1)}
                  title={t(S.manageSubscription)}
                  onPress={() => {
                    Linking.openURL('https://apps.apple.com/account/subscriptions').catch(() => {});
                    tap();
                  }}
                  theme={theme}
                />
              ) : null}
              <LegalLink
                testID="profile-support-link"
                divider
                icon="mail-outline"
                iconColor={accentAt(theme, 0)}
                title={t(S.support)}
                note={t(S.supportHint)}
                onPress={() => {
                  Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {});
                  tap();
                }}
                theme={theme}
              />
            </View>

            <Text testID="profile-footer" style={[styles.footer, { color: theme.textMuted }]}>
              {APP_NAME} · 1.0.0
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, minHeight: 0 },
  webViewport: { height: '100dvh', maxHeight: '100dvh', overflow: 'hidden' },
  flex: { flex: 1, minHeight: 0 },
  scrollView: { flex: 1, minHeight: 0 },
  loading: { alignItems: 'center', justifyContent: 'center' },
  scrollContent: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 64, alignItems: 'center' },
  column: { width: '100%', maxWidth: 720 },
  headingRow: { flexDirection: 'row', alignItems: 'center', paddingTop: 16, paddingBottom: 28 },
  backButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headingCopy: { flex: 1, minWidth: 0, marginLeft: 16 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  sectionHeading: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionMarker: { width: 3, height: 18, borderRadius: 2, marginRight: 9 },
  sectionTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  identityCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 24,
    padding: 20,
    marginBottom: 22,
    overflow: 'hidden',
  },
  identityGlow: {
    position: 'absolute',
    width: 176,
    height: 176,
    borderRadius: 88,
    top: -100,
    right: -54,
  },
  identityHeader: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: { fontSize: 19, fontWeight: '800', letterSpacing: 0.4 },
  nameArea: { flex: 1, minWidth: 0, marginLeft: 14 },
  inputLabel: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  inputHint: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  nameControls: { flexDirection: 'row', alignItems: 'center', marginTop: 16 },
  nameInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    lineHeight: 22,
  },
  saveButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  savedText: { fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 8 },
  group: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    paddingHorizontal: 16,
    marginBottom: 22,
    overflow: 'hidden',
  },
  settingRow: { minHeight: 76, flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  settingCopy: { flex: 1, minWidth: 0, paddingHorizontal: 13 },
  settingTitle: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  settingNote: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  reportAction: { borderTopWidth: StyleSheet.hairlineWidth },
  reportStatus: { fontSize: 12.5, lineHeight: 18, fontWeight: '700', paddingBottom: 14, paddingLeft: 53 },
  segmented: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    marginBottom: 16,
    backgroundColor: 'transparent',
  },
  segment: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 2,
  },
  segmentText: { fontSize: 13.5, lineHeight: 19, fontWeight: '800' },
  preferenceBlock: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 18 },
  preferenceLabel: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  preferenceNote: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  narratorSelector: { marginTop: 12 },
  themeGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginTop: 12 },
  themeChoice: {
    flexBasis: '46%',
    flexGrow: 1,
    minWidth: 122,
    minHeight: 56,
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    margin: 4,
  },
  swatch: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  themeLabel: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 18, fontWeight: '700', marginLeft: 9 },
  geminiRow: {
    minHeight: 88,
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 16,
  },
  geminiCopy: { flex: 1, minWidth: 0, paddingRight: 14 },
  geminiDisabled: { opacity: 0.62 },
  linkPressed: { opacity: 0.7 },
  pressed: { opacity: 0.76 },
  footer: { fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 6 },
  legalIntro: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 18,
    padding: 18,
    marginBottom: 12,
  },
  legalIntroText: { flex: 1, minWidth: 0, fontSize: 15, lineHeight: 22, marginLeft: 12 },
  legalSection: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 22 },
  legalHeading: { fontSize: 19, lineHeight: 25, fontWeight: '800', marginBottom: 10 },
  legalBody: { fontSize: 15, lineHeight: 23, marginBottom: 9 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 8 },
  bulletDot: { width: 6, height: 6, borderRadius: 3, marginTop: 8, marginRight: 11, flexShrink: 0 },
  bulletText: { flex: 1, minWidth: 0, fontSize: 15, lineHeight: 23 },
});
