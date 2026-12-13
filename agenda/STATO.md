# Agenda — stato del lavoro

Ramo `agenda`; GitHub Pages serve solo `main` (si pubblica dopo l'OK di Antonio). Regole e convenzioni in `CLAUDE.md`.

## Fatto
- `index.html`: struttura e stile (mobile, tema scuro, barra rapida in basso, scheda di conferma). Esempi senza nomi personali.
- `manifest.webmanifest`: app installabile, scorciatoie "Nuovo" (`?new=1`) e "Voce" (`?voice=1`).
- `sw.js`: avvio istantaneo dalla cache e aggiornamento in background (stale-while-revalidate), cache `agenda-v19` (stesso numero mostrato nell'app: "v19").
- `config.js`: `clientId` OAuth di Google (vuoto: l'app lo chiede alla prima apertura).
- Icone: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`.
- `app.js`: accesso Google (GIS token client, scope `calendar.events`), lista prossimi 30 giorni con filtri Oggi / 7 giorni / Priorità, inserimento, eliminazione a doppio tocco (singola o intera serie), interpretazione frasi in italiano, dettatura Web Speech `it-IT`, scheda di conferma, promemoria predefiniti, alta priorità `[ALTA]` + colorId 11, invito opzionale configurabile, "Rifai al volo", coda offline + `.ics`, pulsante Installa, registrazione `sw.js`.
- Grafica e usabilità (9/12 sera): icone SVG, anteprima mentre scrivi, scheda corta con Salva sempre visibile e "Altre opzioni" richiudibili, scheda Dettagli con Duplica/Elimina, striscia Installa, avviso nuova versione. Solo Android.
- "Da email" (9/12 notte): busta in alto, elenco delle email di conferma degli ultimi 60 giorni o ricerca libera, tocco = scheda precompilata (data, ora, durata, luogo). Permesso `gmail.readonly` chiesto solo lì.
- 10/12 notte, dopo la prima prova di Antonio: impegni senza orario come "Giornata" con promemoria alle 9, interfaccia bianca (tema in ⚙︎), tasto ✓ che salva subito con "Annulla", lettura email corretta su conferme vere, "Modifica" nei Dettagli.
- 10/12 mattina: ripetizione ogni 2/3 giorni e ogni 2 settimane; cerchio "Fatto" su ogni attività (la elimina, con Annulla; per le ripetizioni annulla solo quella volta e la serie continua); sezione "In ritardo" (ultimi 3 giorni, solo eventi creati da Antonio); numero di versione in fondo alla lista e in ⚙︎.
- 10/12 pomeriggio (v13): ricerca veloce (lente in alto) nella lista caricata e in tutto il calendario, da un anno fa a un anno avanti.
- 10/12 (v14), dopo la prova di Antonio: ricerca a tutto schermo sopra la tastiera, basta l'inizio della parola, ricerche recenti, tasto Indietro di Android chiude le schede.
- 10/12 (v15): corretta la lista vuota (sul PC di Antonio) quando in "Da sincronizzare" c'è un evento Giornata; barra in basso allineata alla colonna su schermi larghi.
- 10/12 (v16), decisione di Antonio: con accesso Google scaduto e rete attiva niente coda silenziosa; ogni scrittura apre subito l'accesso e poi si completa. "Da sincronizzare" solo senza rete.
- 10/12 (v17): Modifica su un evento ricorrente chiede "Solo questa volta" o "Tutta la serie".
- 13/12 (v18), richieste di Antonio: compleanni e ricorrenze mai in "In ritardo"; doppia conferma su ogni eliminazione (cerchio Fatto → "Sì, elimina"; Dettagli → Elimina → conferma, tutta la serie con una domanda in più) e "Annulla" per qualche secondo anche dai Dettagli. "Da email": il titolo non diventa più la data abbreviata ("Dom 13 dic"), si usa il mittente.
- 13/12 (v19), richiesta di Antonio: compleanni e ricorrenze con un colore loro (viola + torta), mai il rosso delle urgenze; "Compleanno di X Compleanno" dei Contatti mostrato come "Compleanno di X".
- Test: `tests/parse.test.js` (15), `tests/email.test.js` (10), `tests/search.test.js` (2), `tests/occasion.test.js` (3) e `tests/version.test.js` (1), tutti verdi.

## Da fare
- Gmail: abilitare la Gmail API nel progetto Google Cloud e provare "Da email" con la posta vera.
- Prova sul telefono: accesso, inserimento, eliminazione, dettatura, installazione.
- Unire in `main` solo dopo l'OK di Antonio.

## Riferimento
Versione funzionante dentro Claude: artifact "Agenda Appuntamenti", https://claude.ai/artifact/GKZxFLezRQ5TSeGkC7sRNY

Non toccare `.well-known/assetlinks.json`: serve alle app Android dei giochi.
