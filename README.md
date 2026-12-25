# Banchetto

Cassa e conti per i mercatini: catalogo con foto, cassa veloce con sconti rapidi, pagamento PayPal con QR, mercatini come eventi con scorte e chiusura di cassa.
Funziona anche senza rete, si installa su iPad e telefono da Safari con "Condividi > Aggiungi alla schermata Home".

## Collegare Firebase (una volta sola)

1. Su https://console.firebase.google.com crea un progetto, per esempio `banchetto` (Google Analytics non serve).
2. **Authentication** > Inizia > Metodo di accesso > **Google** > Attiva (scegli la tua email come email di assistenza).
3. **Authentication** > Impostazioni > **Domini autorizzati** > aggiungi `balzowits.github.io`.
4. **Firestore Database** > Crea database > posizione `europe-west` (per esempio eur3) > modalità produzione.
5. **Firestore** > **Regole**: incolla il contenuto di `firestore.rules`, sostituisci `TUA-EMAIL@gmail.com` con la tua email Google (in minuscolo), metti nella lista le email delle altre persone abilitate (ognuna con i suoi dati) e pubblica.
   Per far usare la cassa a un'altra persona aggiungi la sua email alla lista.
6. Impostazioni progetto (rotella) > Le tue app > icona `</>` (app web) > registra l'app > copia i valori di `firebaseConfig` in `js/firebase-config.js`.
   Quei valori non sono segreti: i dati sono protetti dalle regole del punto 5.

Finché `js/firebase-config.js` non è compilato l'app parte in **prova locale**: i dati restano solo sul dispositivo.

## Dati (Firestore)

Ogni account ha i suoi dati sotto `utenti/{uid}/` (le collezioni qui sotto). I dati della prima versione, nelle collezioni in radice, al primo accesso vengono copiati nello spazio del proprietario (`config/spostamento` segna che è fatto) e restano dove sono come copia di sicurezza.

- `articoli`: nome, prezzo e costo in centesimi, categoria, foto (JPEG 400 px dentro il documento), attivo, `giacenza` = pezzi a casa (assente = non conteggiati; "± Pezzi" aggiunge, toglie rotti/persi o scrive il conteggio esatto).
- `mercatini`: nome, data, luogo, fondo cassa, costo del banco, stato `aperto|chiuso`, scorte `{idArticolo: pezzi portati}` (escono dalla giacenza), chiusura con `rientri` (pezzi non venduti tornati in giacenza, stornati se si riapre).
- `vendite`: mercatino, ora, righe (con prezzo e costo al momento della vendita), subtotale, sconto, totale, metodo, annullata.
- `config/generale`: nome PayPal.Me, sconti rapidi.

## Pubblicare

`powershell -File publish.ps1 "messaggio"`: carica i file su BalzoWits/banchetto tramite `gh api` (il push git dalla rete aziendale non passa).
`firestore.rules` non viene pubblicato perché contiene la tua email.
