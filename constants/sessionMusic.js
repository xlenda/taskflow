export const SESSION_TRACKS = { aurora: require('../assets/audio/trilha/aurora.mp3'), mare: require('../assets/audio/trilha/mare.mp3') };
export const SESSION_TRACK_SECONDS = 540;
export const sessionTrackFor = (number) => (number % 2 ? 'aurora' : 'mare');
