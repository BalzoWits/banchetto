// Accesso ai dati: Firebase (Firestore + login Google) oppure "prova locale" se Firebase non è configurato.
// Le scritture non vanno mai attese dall'interfaccia: con Firestore offline la promessa si risolve solo
// quando il server conferma, ma il dato è già nella cache locale e onSnapshot lo mostra subito.
import { firebaseConfig } from "./firebase-config.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
const configurato = !!firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith("INSERISCI");

export async function initStore() {
  return configurato ? firebaseStore() : localStore();
}

async function firebaseStore() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(FB + "firebase-app.js"),
    import(FB + "firebase-auth.js"),
    import(FB + "firebase-firestore.js"),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  let db;
  try {
    db = F.initializeFirestore(app, {
      localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
    });
  } catch {
    db = F.getFirestore(app);
  }
  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  A.getRedirectResult(auth).catch(() => {});

  return {
    modo: "firebase",
    onAuth: (cb) =>
      A.onAuthStateChanged(auth, (u) =>
        cb(u ? { uid: u.uid, email: u.email, nome: u.displayName, foto: u.photoURL } : null)),
    async login() {
      try {
        await A.signInWithPopup(auth, provider);
      } catch (e) {
        const redirect = ["auth/popup-blocked", "auth/operation-not-supported-in-this-environment",
          "auth/cancelled-popup-request"];
        if (redirect.includes(e.code)) await A.signInWithRedirect(auth, provider);
        else if (e.code !== "auth/popup-closed-by-user") throw e;
      }
    },
    logout: () => A.signOut(auth),
    watch: (coll, cb, onErr) =>
      F.onSnapshot(F.collection(db, coll), { includeMetadataChanges: true },
        (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })), snap.metadata.hasPendingWrites),
        onErr),
    newId: (coll) => F.doc(F.collection(db, coll)).id,
    set: (coll, id, data) => F.setDoc(F.doc(db, coll, id), data),
    update: (coll, id, patch) => F.updateDoc(F.doc(db, coll, id), patch),
    remove: (coll, id) => F.deleteDoc(F.doc(db, coll, id)),
    // somma atomica: giusta anche con due dispositivi che vendono insieme o offline
    incrementa: (coll, id, campo, n) => F.updateDoc(F.doc(db, coll, id), { [campo]: F.increment(n) }),
  };
}

function localStore() {
  const KEY = "banchetto-prova";
  const data = JSON.parse(localStorage.getItem(KEY) || "{}");
  const ascolti = {};
  let user = JSON.parse(localStorage.getItem(KEY + "-utente") || "null");
  let authCb = () => {};
  const lista = (c) => Object.entries(data[c] || {}).map(([id, v]) => ({ id, ...v }));
  const salva = (c) => {
    localStorage.setItem(KEY, JSON.stringify(data));
    (ascolti[c] || []).forEach((f) => f(lista(c), false));
  };
  return {
    modo: "locale",
    onAuth(cb) { authCb = cb; cb(user); },
    async login() {
      user = { uid: "prova", email: "prova locale", nome: "Prova" };
      localStorage.setItem(KEY + "-utente", JSON.stringify(user));
      authCb(user);
    },
    async logout() {
      user = null;
      localStorage.removeItem(KEY + "-utente");
      authCb(null);
    },
    watch(c, cb) {
      (ascolti[c] ??= []).push(cb);
      setTimeout(() => cb(lista(c), false));
      return () => { ascolti[c] = ascolti[c].filter((f) => f !== cb); };
    },
    newId: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    async set(c, id, d) { (data[c] ??= {})[id] = structuredClone(d); salva(c); },
    async update(c, id, p) { data[c][id] = { ...data[c][id], ...structuredClone(p) }; salva(c); },
    async remove(c, id) { delete data[c]?.[id]; salva(c); },
    async incrementa(c, id, k, n) { data[c][id][k] = (data[c][id][k] || 0) + n; salva(c); },
  };
}
