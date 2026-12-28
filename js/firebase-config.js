// =============================================================================
// PASTE YOUR FIREBASE WEB CONFIG HERE
//
// Firebase console -> Project settings -> General -> Your apps -> Web app ->
// "SDK setup and configuration" -> Config. Replace the whole object below.
// Make sure `databaseURL` is included (it appears once a Realtime Database
// exists in the project).
//
// This config is safe to commit to a public repo: it only identifies the
// project. Access is controlled by database.rules.json, not by these values.
//
// While the placeholders remain, the app runs in LOCAL TEST MODE: host and
// board only sync between tabs of the same browser on the same device.
// =============================================================================

export const firebaseConfig = {
  apiKey: 'AIzaSyB5DdTYn-h8cQ8kpmSbuPZuUUc5Uqkg-_E',
  authDomain: 'parkfued.firebaseapp.com',
  databaseURL: 'https://parkfued-default-rtdb.firebaseio.com',
  projectId: 'parkfued',
  storageBucket: 'parkfued.firebasestorage.app',
  messagingSenderId: '544718227537',
  appId: '1:544718227537:web:4b08ee3674da73b30e9070',
};

/** True once the placeholders above have been replaced with a real config. */
export function isFirebaseConfigured(config = firebaseConfig) {
  const required = ['apiKey', 'databaseURL', 'projectId', 'appId'];
  return required.every((key) => {
    const value = config?.[key];
    return typeof value === 'string' && value.length > 0 && !value.includes('PASTE_');
  });
}
