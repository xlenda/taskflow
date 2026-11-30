import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import PrimaryButton from './PrimaryButton';
import { RELEASE_FEATURES } from '../constants/releaseFeatures';
import { useApp } from '../context/AppContext';
import { isUnder18Age } from '../screens/onboarding/flow';
import { useTheme } from '../ui/theme';
import { anchorManifestationForState } from '../utils/personalJourney';
import { useCloudMediaConsent } from '../utils/useCloudMediaConsent';
import { useT } from '../utils/useT';

const S = {
  write: { pt: 'Deixar a Celeste escrever', en: 'Let Celeste write them' },
  writing: { pt: 'A Celeste está escrevendo seus textos.', en: 'Celeste is writing your texts.' },
};

// Visions and affirmations still written by the device (no AI consent yet): one tap opens the consent that already
// exists; once accepted, the provider asks for the personal texts by itself. Nothing to show in any other case.
export default function CelesteWritesButton({ accent = 0, style }) {
  const theme = useTheme();
  const { t, lang } = useT();
  const { state } = useApp();
  const { cloudMediaEnabled, ensureCloudMediaConsent } = useCloudMediaConsent();
  const [accepted, setAccepted] = useState(false);

  const anchor = anchorManifestationForState(state);
  const suite = (anchor && anchor.journeySuiteByLang && anchor.journeySuiteByLang[lang]) || {};
  if (!RELEASE_FEATURES.cloudText || suite.source !== 'local' || isUnder18Age(state.profile && state.profile.age)) {
    return null;
  }
  if (cloudMediaEnabled) {
    return accepted ? (
      <Text accessibilityLiveRegion="polite" style={[styles.note, style, { color: theme.textMuted }]}>
        {t(S.writing)}
      </Text>
    ) : null;
  }
  return (
    <View style={style}>
      <PrimaryButton
        testID="let-celeste-write"
        label={S.write}
        icon="sparkles-outline"
        accent={accent}
        variant="ghost"
        onPress={() => {
          void ensureCloudMediaConsent().then((consent) => setAccepted(!!(consent && consent.ok)));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  note: { fontSize: 12.5, lineHeight: 18, textAlign: 'center', letterSpacing: 0 },
});
