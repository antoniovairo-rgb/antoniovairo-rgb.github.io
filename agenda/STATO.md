# Agenda — stato del lavoro (bozza)

Ramo `agenda`, **non pubblicato**: GitHub Pages serve solo `main`.

## Fatto
- `index.html`: struttura e stile (mobile, tema scuro, barra rapida in basso, scheda di conferma).
- `manifest.webmanifest`: app installabile, scorciatoie "Nuovo" (`?new=1`) e "Voce" (`?voice=1`).
- `sw.js`: avvio veloce e funzionamento offline dell'interfaccia (rete prima, poi cache).
- `config.js`: `clientId` OAuth di Google (vuoto: l'app lo chiederà alla prima apertura).
- Icone: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`.

## Da fare
- `app.js` (manca: senza questo file la pagina non funziona):
  - Accesso Google con Google Identity Services (token client, scope `https://www.googleapis.com/auth/calendar.events`), token salvato fino alla scadenza; se scaduto, pulsante "Accedi" (il popup deve partire da un tocco).
  - Calendar API REST su `primary`: elenco prossimi 30 giorni (`singleEvents=true`, `orderBy=startTime`), inserimento (`sendUpdates=all` se ci sono invitati), eliminazione.
  - Interpretazione locale delle frasi in italiano (data, ora, "dalle X alle Y", ricorrenza, "urgente", "con Delia", luogo). Riprendere quella dell'artifact.
  - Dettatura con Web Speech API (`it-IT`); analisi automatica a fine dettatura.
  - Promemoria predefiniti 60, 120, 1440, 2880, 10080 minuti (massimo 5).
  - Alta priorità = titolo con prefisso `[ALTA]` + `colorId` `11` (lo legge il recap email delle 7:30).
  - Impostazioni: nome/email della persona da invitare, ID client, disconnessione. Nessun dato personale nel codice (repo pubblico).
  - Coda offline + esportazione `.ics`, pulsante "Installa" (`beforeinstallprompt`), registrazione di `sw.js`.
- Guida passo passo per creare l'ID client OAuth (tipo "Applicazione web", origine `https://antoniovairo-rgb.github.io`, Google Calendar API abilitata, proprio Gmail come utente di test).
- Unire in `main` solo quando l'app è provata.

## Riferimento
Versione funzionante dentro Claude (usa i connettori di Claude): artifact "Agenda Appuntamenti", https://claude.ai/artifact/GKZxFLezRQ5TSeGkC7sRNY

Non toccare `.well-known/assetlinks.json`: serve alle app Android dei giochi.
