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

  // Ogni account ha i suoi dati sotto utenti/{uid}/<collezione>.
  // Prima della separazione per account i dati stavano nelle collezioni in radice: copiaVecchiDati li copia.
  const COLL = ["articoli", "mercatini", "vendite", "config"];
  let uid = null;
  const col = (coll) => F.collection(db, "utenti", uid, coll);
  const ref = (coll, id) => F.doc(db, "utenti", uid, coll, id);

  return {
    modo: "firebase",
    onAuth: (cb) =>
      A.onAuthStateChanged(auth, (u) => {
        uid = u?.uid || null;
        cb(u ? { uid: u.uid, email: u.email, nome: u.displayName, foto: u.photoURL } : null);
      }),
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
      F.onSnapshot(col(coll), { includeMetadataChanges: true },
        (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })), snap.metadata.hasPendingWrites),
        onErr),
    newId: (coll) => F.doc(col(coll)).id,
    set: (coll, id, data) => F.setDoc(ref(coll, id), data),
    update: (coll, id, patch) => F.updateDoc(ref(coll, id), patch),
    remove: (coll, id) => F.deleteDoc(ref(coll, id)),
    // somma atomica: giusta anche con due dispositivi che vendono insieme o offline
    incrementa: (coll, id, campo, n) => F.updateDoc(ref(coll, id), { [campo]: F.increment(n) }),

    // Una volta sola per account: copia i dati delle vecchie collezioni in radice nel suo spazio.
    // Le regole lasciano leggere i vecchi dati solo al proprietario; agli altri dà permission-denied.
    // Non sovrascrive niente (salta i documenti già presenti) e lascia i vecchi dati dove sono.
    // Ritorna quanti documenti ha copiato; offline o in caso di errore riprova al prossimo avvio.
    async copiaVecchiDati(inizio) {
      const io = uid;
      if (!io) return 0;
      const segno = F.doc(db, "utenti", io, "config", "spostamento");
      const fatto = await F.getDocFromServer(segno).catch(() => null);
      if (!fatto || fatto.exists()) return 0;
      const vecchi = [];
      try {
        for (const c of COLL) {
          const snap = await F.getDocsFromServer(F.collection(db, c));
          snap.docs.forEach((d) => vecchi.push([c, d]));
        }
      } catch (e) {
        if (e.code === "permission-denied") await F.setDoc(segno, { copiati: 0, il: Date.now() });
        return 0;
      }
      const presenti = new Set();
      for (const c of COLL) {
        (await F.getDocsFromServer(F.collection(db, "utenti", io, c))).docs.forEach((d) => presenti.add(c + "/" + d.id));
      }
      const daCopiare = vecchi.filter(([c, d]) => !presenti.has(c + "/" + d.id));
      if (daCopiare.length) inizio?.(daCopiare.length);
      // a gruppi: le foto stanno dentro i documenti e un'operazione può portare al massimo 10 MB
      for (let i = 0; i < daCopiare.length; i += 25) {
        const b = F.writeBatch(db);
        for (const [c, d] of daCopiare.slice(i, i + 25)) b.set(F.doc(db, "utenti", io, c, d.id), d.data());
        await b.commit();
      }
      await F.setDoc(segno, { copiati: daCopiare.length, il: Date.now() });
      return daCopiare.length;
    },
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
