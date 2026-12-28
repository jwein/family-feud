// Room transport. One interface, two adapters:
//
//   init()                          -> Promise<void>
//   createRoom(publicState)         -> Promise<string>  room code
//   roomExists(code)                -> Promise<boolean>
//   writeRoom(code, publicState)    -> Promise<void>    host only
//   subscribeRoom(code, callback)   -> unsubscribe()    callback(state | null)
//   onConnectionChange(callback)    -> unsubscribe()    callback(boolean)
//   now()                           -> number           shared clock for timers
//   mode                            -> 'firebase' | 'local'
//
// The Firebase adapter is used once js/firebase-config.js holds a real config.
// Until then the local adapter lets two tabs of one browser play together,
// which is all that development and a dry run need.

import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';
import { generateRoomCode, normalizePublicState } from './game.js';

const FIREBASE_VERSION = '11.10.0';
const firebaseModule = (name) => `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-${name}.js`;
const CREATE_ATTEMPTS = 8;

/** Connection listeners shared by both adapters; new listeners get the current value at once. */
function createConnectionState(initial) {
  let connected = initial;
  const listeners = new Set();
  return {
    set(value) {
      if (value === connected) return;
      connected = value;
      listeners.forEach((listener) => listener(connected));
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(connected);
      return () => listeners.delete(listener);
    },
  };
}

// ---------------------------------------------------------------------------
// Firebase adapter: Anonymous Auth + Realtime Database
// ---------------------------------------------------------------------------

function describeFirebaseError(error) {
  const code = String(error?.code ?? error?.message ?? '').toLowerCase();
  if (code.includes('permission_denied') || code.includes('permission-denied')) {
    return new Error('The database refused the write. Check that database.rules.json is published, and that this device created the room.');
  }
  if (code.includes('operation-not-allowed') || code.includes('admin-restricted')) {
    return new Error('Anonymous sign-in is disabled. Enable it in Firebase console -> Authentication -> Sign-in method.');
  }
  return error instanceof Error ? error : new Error(String(error));
}

function createFirebaseAdapter(config) {
  const connection = createConnectionState(false);
  let db = null; // the firebase-database module
  let database = null;
  let uid = null;
  let signInError = null;
  let serverOffsetMs = 0;

  const roomRef = (code, child = '') => db.ref(database, `rooms/${code}${child ? `/${child}` : ''}`);

  function requireUid() {
    if (uid) return uid;
    throw describeFirebaseError(signInError ?? new Error('Not signed in to Firebase yet.'));
  }

  return {
    mode: 'firebase',

    async init() {
      const [appModule, authModule, databaseModule] = await Promise.all([
        import(firebaseModule('app')),
        import(firebaseModule('auth')),
        import(firebaseModule('database')),
      ]);
      db = databaseModule;
      const app = appModule.initializeApp(config);
      database = db.getDatabase(app);

      db.onValue(db.ref(database, '.info/connected'), (snapshot) => connection.set(snapshot.val() === true));
      // Phone and laptop clocks can disagree by seconds; both screens time the
      // Fast Money countdown against the server clock instead of their own.
      db.onValue(db.ref(database, '.info/serverTimeOffset'), (snapshot) => {
        serverOffsetMs = Number(snapshot.val()) || 0;
      });

      try {
        // Returns the existing anonymous user after a reload, so the host keeps
        // the uid that owns its room.
        const credential = await authModule.signInAnonymously(authModule.getAuth(app));
        uid = credential.user.uid;
      } catch (error) {
        // Reading a room is public, so the board can carry on without auth.
        // The host surfaces this when it tries to create or write a room.
        signInError = error;
        console.warn('Anonymous sign-in failed', error);
      }
    },

    async createRoom(publicState) {
      const hostUid = requireUid();
      let lastError = null;
      for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt += 1) {
        const code = generateRoomCode();
        try {
          const taken = (await db.get(roomRef(code, 'hostUid'))).exists();
          if (taken) continue;
          await db.set(roomRef(code), { hostUid, createdAt: db.serverTimestamp(), state: publicState });
          return code;
        } catch (error) {
          // Losing a race for the same code looks like a denied write; try another.
          lastError = error;
        }
      }
      throw describeFirebaseError(lastError ?? new Error('Could not find a free room code. Try again.'));
    },

    async roomExists(code) {
      return (await db.get(roomRef(code, 'hostUid'))).exists();
    },

    async writeRoom(code, publicState) {
      requireUid();
      try {
        await db.set(roomRef(code, 'state'), publicState);
      } catch (error) {
        throw describeFirebaseError(error);
      }
    },

    subscribeRoom(code, callback) {
      return db.onValue(
        roomRef(code, 'state'),
        (snapshot) => callback(normalizePublicState(snapshot.val())),
        (error) => {
          console.warn('Room subscription failed', error);
          callback(null);
        },
      );
    },

    onConnectionChange: (callback) => connection.subscribe(callback),
    now: () => Date.now() + serverOffsetMs,
  };
}

// ---------------------------------------------------------------------------
// Local adapter: BroadcastChannel + localStorage (same browser only)
// ---------------------------------------------------------------------------

const LOCAL_ROOM_PREFIX = 'friendsFeud.room.';
const LOCAL_CHANNEL = 'friends-feud-rooms';

function createLocalAdapter() {
  const connection = createConnectionState(true);
  const subscribers = new Map(); // code -> Set<callback>
  let channel = null;

  const storageKey = (code) => `${LOCAL_ROOM_PREFIX}${code}`;

  function readRoom(code) {
    try {
      const raw = localStorage.getItem(storageKey(code));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function notify(code) {
    const state = normalizePublicState(readRoom(code)?.state);
    subscribers.get(code)?.forEach((callback) => callback(state));
  }

  function saveRoom(code, publicState) {
    // The JSON round trip mirrors what a real network hop does to the data.
    localStorage.setItem(storageKey(code), JSON.stringify({ state: publicState, updatedAt: Date.now() }));
    channel?.postMessage({ code });
    notify(code);
  }

  return {
    mode: 'local',

    async init() {
      if (typeof BroadcastChannel === 'function') {
        channel = new BroadcastChannel(LOCAL_CHANNEL);
        channel.addEventListener('message', (event) => notify(event.data?.code));
      }
      // Fallback for browsers without BroadcastChannel: other tabs still get
      // a storage event whenever a room key changes.
      window.addEventListener('storage', (event) => {
        if (event.key?.startsWith(LOCAL_ROOM_PREFIX)) notify(event.key.slice(LOCAL_ROOM_PREFIX.length));
      });
    },

    async createRoom(publicState) {
      for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt += 1) {
        const code = generateRoomCode();
        if (readRoom(code)) continue;
        saveRoom(code, publicState);
        return code;
      }
      throw new Error('Could not find a free room code. Try again.');
    },

    async roomExists(code) {
      return readRoom(code) !== null;
    },

    async writeRoom(code, publicState) {
      saveRoom(code, publicState);
    },

    subscribeRoom(code, callback) {
      if (!subscribers.has(code)) subscribers.set(code, new Set());
      subscribers.get(code).add(callback);
      // Deliver the current value asynchronously, as Firebase does.
      queueMicrotask(() => {
        if (subscribers.get(code)?.has(callback)) callback(normalizePublicState(readRoom(code)?.state));
      });
      return () => subscribers.get(code)?.delete(callback);
    },

    onConnectionChange: (callback) => connection.subscribe(callback),
    now: () => Date.now(),
  };
}

export function createSync() {
  return isFirebaseConfigured(firebaseConfig) ? createFirebaseAdapter(firebaseConfig) : createLocalAdapter();
}
