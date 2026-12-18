/* Kitchen-Cute cloud: Google sign-in + Firebase (Firestore) storage, and an in-page store for sample data.
 *
 * Firestore layout (rules in firestore.rules):
 *   users/{uid}/data/settings | list | prices | orders | carts     one document each
 *
 * - Firestore's offline cache is off (memory only): your list is not copied into the browser.
 * - The sign-in is remembered on this device, so Claude can use the page in the
 *   Claude desktop app's browser without you signing in every time. Sign out to forget it.
 *
 * Both stores look the same to js/app.js:
 *   store.doc(name).onSnapshot(next, error) -> unsubscribe     next({exists, data(), metadata:{fromCache}})
 *   store.doc(name).set(data) -> Promise
 *
 * Setup: put your Firebase web config in js/firebase-config.js and publish firestore.rules (see README).
 */
(function () {
  "use strict";

  const FB_VERSION = "13.4.0";
  const FB_URL = (m) => "https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-" + m + ".js";
  const config = () => window.KC_FIREBASE_CONFIG || {};
  const configured = () => !!(config().apiKey && config().projectId);
  let fbPromise = null;

  function load() {
    if (fbPromise) return fbPromise;
    if (!configured()) return Promise.reject(Object.assign(new Error("Firebase isn't set up yet"), { code: "kc/not-configured" }));
    fbPromise = (async () => {
      const [appM, authM, fsM] = await Promise.all([import(FB_URL("app")), import(FB_URL("auth")), import(FB_URL("firestore"))]);
      const app = appM.initializeApp(config());
      const auth = authM.initializeAuth(app, {
        persistence: [authM.indexedDBLocalPersistence, authM.browserLocalPersistence],
        popupRedirectResolver: authM.browserPopupRedirectResolver
      });
      const db = fsM.initializeFirestore(app, { localCache: fsM.memoryLocalCache() });
      return { authM, fsM, auth, db };
    })();
    fbPromise.catch(() => { fbPromise = null; });
    return fbPromise;
  }

  function friendly(e) {
    const code = String((e && e.code) || (e && e.message) || e || "");
    if (/not-configured/.test(code)) return "Sign-in isn't set up yet. Add your Firebase settings to js/firebase-config.js (see the README).";
    if (/unauthorized-domain/.test(code)) return "This web address isn't allowed to sign in yet. In Firebase → Authentication → Settings → Authorized domains, add " + location.hostname + ".";
    if (/operation-not-supported|web-storage-unsupported/.test(code) || location.protocol === "file:") return "Sign-in needs Kitchen-Cute to be opened from a web address, e.g. http://localhost:8000 or your GitHub Pages address, not from a file.";
    if (/popup-blocked/.test(code)) return "Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.";
    if (/popup-closed|cancelled-popup/.test(code)) return "Sign-in was cancelled.";
    if (/permission-denied|insufficient permissions/i.test(code)) return "Firebase refused access to your data. Make sure the rules in firestore.rules are published in the Firebase console.";
    if (/unavailable|network|failed to fetch|offline/i.test(code)) return "Couldn't reach Firebase. Check your internet connection and try again.";
    if (/dynamically imported module|importing a module script failed/i.test(code)) return "Couldn't load the sign-in library. Check your internet connection and try again.";
    return "Something went wrong (" + code + "). Please try again.";
  }

  async function signIn() {
    const fb = await load();
    const provider = new fb.authM.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    return fb.authM.signInWithPopup(fb.auth, provider);
  }
  async function signOut() {
    const fb = await load();
    await fb.authM.signOut(fb.auth);
  }
  async function onUser(cb) {
    const fb = await load();
    return fb.authM.onAuthStateChanged(fb.auth, (u) => cb(u ? { uid: u.uid, email: u.email || "", name: u.displayName || "" } : null));
  }

  async function cloudStore(uid) {
    const { fsM, db } = await load();
    return {
      kind: "cloud",
      doc(name) {
        const ref = fsM.doc(db, "users", uid, "data", name);
        return {
          onSnapshot(next, error) {
            return fsM.onSnapshot(ref,
              (s) => next({ exists: s.exists(), data: () => s.data(), metadata: s.metadata }),
              (e) => { if (error) error(e); });
          },
          set(data) { return fsM.setDoc(ref, data); }
        };
      }
    };
  }

  function memoryStore(seed) {
    const mem = JSON.parse(JSON.stringify(seed || {}));
    const subs = {};
    const snap = (name) => ({ exists: mem[name] != null, data: () => mem[name] ?? undefined, metadata: { fromCache: false, hasPendingWrites: false } });
    return {
      kind: "demo",
      doc(name) {
        return {
          onSnapshot(next) {
            const list = (subs[name] = subs[name] || []);
            list.push(next);
            setTimeout(() => next(snap(name)), 0);
            return () => { const i = list.indexOf(next); if (i >= 0) list.splice(i, 1); };
          },
          async set(data) {
            mem[name] = JSON.parse(JSON.stringify(data));
            (subs[name] || []).slice().forEach((f) => f(snap(name)));
          }
        };
      }
    };
  }

  window.KCCloud = { configured, load, friendly, signIn, signOut, onUser, cloudStore, memoryStore };
})();
