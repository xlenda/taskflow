import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import PrimaryButton from './PrimaryButton';
import { RELEASE_FEATURES } from '../constants/releaseFeatures';
import { useApp } from '../context/AppContext';
import { useTheme } from '../ui/theme';
import { useT } from '../utils/useT';
import { appendToWakeSequence } from '../utils/wakeSequence';

const S = {
  add: { pt: 'Pôr no meu despertar', en: 'Add to my wake-up' },
  inSequence: { pt: 'No seu despertar', en: 'In your wake-up' },
  added: { pt: 'Adicionado ao seu despertar.', en: 'Added to your wake-up.' },
  addedOnTop: { pt: 'Vai tocar no seu despertar.', en: 'This will play when you wake up.' },
  addedOnTopAlarmOff: {
    pt: 'Primeiro do seu despertar. Falta ligar o alarme.',
    en: 'First in your wake-up. The alarm is still off.',
  },
  full: {
    pt: 'Seu despertar já tem 6 itens. Tire um em Meu despertar para incluir este.',
    en: 'Your wake-up already has 6 items. Remove one in My wake-up to include this.',
  },
};

// Adds this content to the wake-up sequence and confirms it in one line: at the end, or with `top` in the first
// place, where it is also the alarm sound. Hidden when the content cannot play in the wake-up.
export default function AddToWakeButton({ kind, id, campaign, top = false, testID, accent = 0, style }) {
  const theme = useTheme();
  const { t } = useT();
  const { state, addToWakeSequence } = useApp();
  const [addedId, setAddedId] = useState(null);
  const entry = useMemo(() => ({ kind, id, top }), [kind, id, top]);
  const status = useMemo(() => appendToWakeSequence(state, entry), [state, entry]);

  if (!RELEASE_FEATURES.wakeSequence || status.reason === 'unknown') return null;
  const inSequence = status.reason === 'duplicate';
  const full = status.reason === 'full';
  const alarmOn = !!(state && state.morningRitual && state.morningRitual.reminderEnabled);
  const added = !top ? S.added : alarmOn ? S.addedOnTop : S.addedOnTopAlarmOff;
  const note = full ? t(S.full) : inSequence && addedId === id ? t(added) : '';

  return (
    <View style={style}>
      <PrimaryButton
        testID={testID || `add-to-wake-${campaign}`}
        label={inSequence ? S.inSequence : S.add}
        icon={inSequence ? 'checkmark-circle' : 'alarm-outline'}
        accent={accent}
        variant="soft"
        disabled={inSequence || full}
        onPress={() => {
          if (addToWakeSequence(entry).ok) setAddedId(id);
        }}
      />
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.note, !note && styles.hidden, { color: theme.textMuted }]}
      >
        {note}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { fontSize: 12.5, lineHeight: 18, textAlign: 'center', marginTop: 8, letterSpacing: 0 },
  hidden: { marginTop: 0 },
});
