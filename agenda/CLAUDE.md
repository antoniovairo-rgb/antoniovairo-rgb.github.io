# Agenda — istruzioni per chi lavora su questa cartella

## Obiettivo
PWA installabile dal telefono, pubblicata su https://antoniovairo-rgb.github.io/agenda/,
che legge e scrive direttamente su Google Calendar (calendario `primary` dell'utente che accede)
dal browser, con Google Identity Services + Calendar API REST. Nessun server.
Interfaccia semplicissima e veloce: inserimento rapido scritto o vocale in italiano
(con anteprima mentre scrivi), scheda di conferma modificabile, lista dei prossimi 30 giorni.
**Piattaforma: solo Android con Chrome.** iPhone/Safari non interessano: non spenderci lavoro.

## File
| File | Ruolo |
|---|---|
| `index.html` | Struttura, stile (variabili CSS chiaro/scuro) e icone SVG (`<symbol id="i-…">`, usate con `icon('nome')`). Carica `config.js` e `app.js` con `defer`. |
| `app.js` | Tutta la logica. In alto le funzioni pure (`parsePhrase`, `buildEvent`, `buildIcs`, `parseEmail`), esportate per Node; sotto, dentro `if (typeof document !== 'undefined')`, la parte browser: accesso, Calendar API, lista, dettaglio evento, scheda, "Da email", impostazioni, voce, coda offline, installazione, registrazione di `sw.js`. La libreria Google (GIS) si carica da `app.js` solo quando serve. |
| `config.js` | `clientId` OAuth (non è un segreto). Se vuoto, l'app lo chiede e lo salva nel `localStorage`. |
| `sw.js` | Service worker "stale-while-revalidate": apre subito dalla cache e aggiorna in background, solo per i file di `/agenda/`. Le API Google non passano mai dalla cache. **Aumentare `CACHE` (`agenda-vN`) a ogni rilascio**: la pagina mostra "Nuova versione pronta · Aggiorna". |
| `manifest.webmanifest` | Installazione e scorciatoie `?new=1` (scheda vuota) e `?voice=1` (dettatura). |
| `tests/parse.test.js` | Test del parser e della costruzione degli eventi. |
| `tests/email.test.js` | Test della lettura delle email di conferma (esempi inventati). |
| `STATO.md` | Cosa è fatto e cosa manca. |

## Convenzioni (non cambiarle senza OK)
- **Alta priorità** = titolo con prefisso `[ALTA] ` **e** `colorId` `"11"` (rosso). In lettura un evento è "alta" **solo** se il titolo inizia con `[ALTA]`: il colore rosso da solo non basta (decisione di Antonio, 9/12/2026). In scrittura si mettono entrambi, così il recap email delle 7:30 li trova comunque (la sua logica non è stata verificata).
- **Promemoria predefiniti**: popup a 60, 120, 1440, 2880, 10080 minuti (1 h, 2 h, 1 g, 2 g, 1 sett.). **Massimo 5** (limite di Google Calendar). `reminders.useDefault = false`.
- Fuso orario fisso `Europe/Rome`; date/ore inviate come ora locale + `timeZone`.
- **Senza orario: evento "Giornata"** (`start.date`/`end.date`), mai alle 9:00 (decisione di Antonio, 10/12/2026). Promemoria (minuti prima della mezzanotte d'inizio): `240` = la sera prima alle 20:00, `900` = il giorno prima alle 9:00, `2340` = 2 giorni prima, `9540` = 1 settimana prima. **Mai minuti negativi**: Google Calendar via API trasforma `-540` ("il giorno stesso alle 9") in `0`, cioè un avviso a mezzanotte (verificato il 10/12/2026).
- **Barra rapida**: scrivendo, il tasto diventa ✓ e salva subito; l'anteprima ha "Modifica" per aprire la scheda. La voce apre sempre la scheda. Dopo ogni salvataggio c'è "Annulla" per qualche secondo (cancella l'evento appena creato). Si può tornare alla scheda da ⚙︎ ("Apri la scheda").
- **Aspetto**: chiaro (bianco) di base per scelta di Antonio; in ⚙︎ anche Scuro o Come il telefono (`data-theme` su `<html>`).
- Ricorrenza: `RRULE:FREQ=DAILY|WEEKLY|MONTHLY|YEARLY`, con `;INTERVAL=N` per "ogni 2/3 giorni", "ogni 2 settimane", "a giorni alterni" (a voce anche "ogni tre giorni", "ogni 6 mesi"). In Modifica un intervallo fuori dai chip compare come chip in più.
- Invito: con invitati `sendUpdates=all`, altrimenti `none`. "con mia moglie" o "con <nome impostato>" attiva l'invito.
- Tocco su un evento = scheda Dettagli (Modifica, Apri in Google Calendar, Duplica, Elimina). **Modifica** legge l'evento intero e lo riscrive con `events.update` (PUT), tenendo gli invitati esistenti; per gli eventi ricorrenti cambia solo quella volta; dopo il salvataggio "Annulla" rimette l'evento com'era. Eliminazione sempre a doppia conferma (richiesta di Antonio, 13/12): Elimina → "Sì, elimina"; per gli eventi ricorrenti "Solo questa volta" (DELETE dell'istanza) o "Tutta la serie" con una domanda in più (DELETE dell'evento principale, spariscono tutte le volte). `sendUpdates=all`. Poi, come per Fatto, l'eliminazione aspetta 6 s con "Annulla" (`delLater`, voce `{id, su: 'all', ser}` in `ag.done`).
- **Da email**: busta in alto → elenco delle conferme recenti (Gmail, sola lettura) → tocco = scheda precompilata con titolo, data, ora, luogo e nota "Da email: …". Le email si leggono al momento e non si salvano (né `localStorage` né cache).
- **Fatto** (scelta di Antonio: elimina): cerchio a sinistra di ogni riga. Doppia conferma (13/12): il cerchio mostra nella riga "Fatto?" con "Sì, elimina" / "No" (lontano dal cerchio, così un doppio tocco per sbaglio non elimina; secondo tocco sul cerchio = No; si chiude da sola dopo 8 s). L'eliminazione parte dopo 6 s o quando l'app va in background; fino ad allora "Annulla" la rimette senza chiamate. Evento singolo: `DELETE` con `sendUpdates=none`. Istanza di una ripetizione: GET dell'istanza e PUT con `status: "cancelled"` (guida Google "Recurring events"), così la serie continua. In attesa in `ag.done`, riprovate all'avvio, al ritorno della rete e al cambio di visibilità.
- **In ritardo**: in cima, eventi finiti nei 3 giorni precedenti (`LATE_DAYS`, scelta di Antonio: "massimo 2 o 3 giorni") e organizzati da lui (`organizer.self`, Google lo manda solo se true). Mai compleanni e ricorrenze (scelta di Antonio, 13/12): `isOccasion` = `eventType` "birthday" (compleanni dei Contatti, verificato sul suo calendario il 13/12) oppure titolo con compleanno/anniversario/onomastico/mesiversario. Nella lista hanno striscia viola (`--occ`) e torta con "compleanno"/"ricorrenza" (richiesta di Antonio, 13/12: niente rosso, che è delle urgenze); se hanno [ALTA] resta il rosso. Oltre 4 si vedono le prime 3 + "Mostra tutte".
- **Cerca** (lente in alto): schermo intero (`shell(..., {full: true})`), campo in alto e risultati sopra la tastiera grazie a `interactive-widget=resizes-content` nel meta viewport (Chrome Android 108+). Tre fonti: lista caricata (subito, anche offline); indice `events.list` con `singleEvents=false` da -1 a +1 anno (serie = una riga, confronto su titolo e luogo anche con l'inizio della parola, poi `instances` per la prossima volta); `q` di Google (solo parole intere, verificato il 10/12) per note e invitati. Indice in memoria 10 minuti, azzerato da ogni scrittura in `gapi`. Ricerche recenti in `ag.findRecent`. "Torna alla ricerca" dai Dettagli.
- **Indietro di Android**: aprire una scheda aggiunge una voce alla cronologia; il tasto Indietro la chiude invece di uscire dall'app.
- **Accesso scaduto** (scelta di Antonio, 10/12): con la rete attiva nessuna scrittura va in coda. `needAuth(after)` apre subito l'accesso Google (dal tocco, per il popup) e poi ripete l'azione; se Google risponde 401 a metà, `authToast` mostra "Accedi" e ripete. La coda "Da sincronizzare" solo senza connessione (navigator.onLine falso o fetch fallita).
- **Modifica di una serie**: Dettagli → Modifica chiede "Solo questa volta" (PUT dell'istanza) o "Tutta la serie" (GET/PUT dell'evento principale `recurringEventId`). Nella serie la data mostrata è questa volta: se la cambi, la partenza della serie si sposta degli stessi giorni (`shiftKey`); regole semplici (FREQ/INTERVAL) modificabili con i chip senza "Una volta"; regole di Google (es. BYDAY) restano, con un solo BYDAY che segue il nuovo giorno (`moveRule`).
- **Versione**: `VER` in `app.js` = numero della cache di `sw.js` (`agenda-v` + VER); `tests/version.test.js` controlla che coincidano. Si alzano insieme a ogni rilascio.
- Chiavi `localStorage`: `ag.settings`, `ag.token`, `ag.gtoken`, `ag.gmailOk`, `ag.queue`, `ag.tpl`, `ag.cache`, `ag.instHide`, `ag.done`, `ag.findRecent`.
- Accessibilità: pulsanti con `aria-pressed` per le scelte, pannello con fuoco gestito ed Esc, `inert` sul resto. Controllo con axe-core: zero violazioni WCAG 2 AA in chiaro e scuro (9/12/2026).

## Regole
- **Niente dati personali nel codice, nei test o nei commit**: il repo è pubblico. Nome ed email della persona da invitare e l'ID client si impostano dall'app (⚙︎). Nei test usare nomi ed email di esempio (`example.com`).
- **Non toccare `.well-known/assetlinks.json`** (serve alle app Android dei giochi).
- Lavorare sul ramo `agenda`. **Unire in `main` solo dopo l'OK esplicito di Antonio**, dopo che ha provato l'app.
- Scope OAuth: `https://www.googleapis.com/auth/calendar.events` (all'accesso) e `https://www.googleapis.com/auth/gmail.readonly` (solo al primo tocco su "Da email", decisione di Antonio del 9/12/2026). Non chiedere altri permessi. Per Gmail serve la Gmail API abilitata nel progetto Google Cloud.
- Niente librerie esterne o build: file statici serviti da GitHub Pages.

## Come provare
1. Test automatici (Node 18+): `TZ=Europe/Rome node --test agenda/tests/*.test.js`
2. Sintassi: `node --check agenda/app.js && node --check agenda/sw.js`
3. In locale: dalla radice del repo `python3 -m http.server 8000` e apri `http://localhost:8000/agenda/`.
   L'accesso Google funziona in locale solo se `http://localhost:8000` è tra le origini autorizzate dell'ID client.
4. Sul telefono (dopo l'unione in `main`): apri https://antoniovairo-rgb.github.io/agenda/, inserisci l'ID client in ⚙︎, "Accedi con Google", prova una frase, poi "Installa".
5. Limite noto: il token di Google dura circa un'ora; scaduto, l'app mostra "Accedi con Google" (un tocco). Quello che salvi nel frattempo va in "Da sincronizzare".
