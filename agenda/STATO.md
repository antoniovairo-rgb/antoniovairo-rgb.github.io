# Agenda — stato del lavoro

Ramo `agenda`, **non pubblicato**: GitHub Pages serve solo `main`. Regole e convenzioni in `CLAUDE.md`.

## Fatto
- `index.html`: struttura e stile (mobile, tema scuro, barra rapida in basso, scheda di conferma). Esempi senza nomi personali.
- `manifest.webmanifest`: app installabile, scorciatoie "Nuovo" (`?new=1`) e "Voce" (`?voice=1`).
- `sw.js`: avvio istantaneo dalla cache e aggiornamento in background (stale-while-revalidate), cache `agenda-v6`.
- `config.js`: `clientId` OAuth di Google (vuoto: l'app lo chiede alla prima apertura).
- Icone: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`.
- `app.js`: accesso Google (GIS token client, scope `calendar.events`), lista prossimi 30 giorni con filtri Oggi / 7 giorni / Priorità, inserimento, eliminazione a doppio tocco (singola o intera serie), interpretazione frasi in italiano, dettatura Web Speech `it-IT`, scheda di conferma, promemoria predefiniti, alta priorità `[ALTA]` + colorId 11, invito opzionale configurabile, "Rifai al volo", coda offline + `.ics`, pulsante Installa, registrazione `sw.js`.
- Grafica e usabilità (9/12 sera): icone SVG, anteprima mentre scrivi, scheda corta con Salva sempre visibile e "Altre opzioni" richiudibili, scheda Dettagli con Duplica/Elimina, striscia Installa, avviso nuova versione. Solo Android.
- `tests/parse.test.js`: 12 test (parser, anteprima, corpo evento, .ics, alta priorità), tutti verdi.

## Da fare
- Creare l'ID client OAuth (guida data ad Antonio) e provare l'accesso reale.
- Prova sul telefono: accesso, inserimento, eliminazione, dettatura, installazione.
- Unire in `main` solo dopo l'OK di Antonio.

## Riferimento
Versione funzionante dentro Claude: artifact "Agenda Appuntamenti", https://claude.ai/artifact/GKZxFLezRQ5TSeGkC7sRNY

Non toccare `.well-known/assetlinks.json`: serve alle app Android dei giochi.
