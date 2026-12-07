# Spec 002 - Ricerca per cartelle dei bookmark

Stato: approvata dall'utente il 2026-12-07 (D1-D8, S1-S5), implementata sul branch feature/bookmark-folder-search. Data: 2026-12-07. Origine: GitHub issue #2.
Baseline: commit `be8ac1d` (v2.1.0). Spec madre: nessuna per la ricerca bookmark
(`specs/001-decompose-god-classes` è un refactor, i suoi requisiti R3 load-order e R2 limiti
dimensionali restano vincoli: vedi I8, I9).

## Contesto misurato

- `background/search.js` `searchBookmarks` usa `browser.bookmarks.search(query)` e scarta le
  cartelle (`.filter(bm => bm.url)`): oggi una cartella non è mai un risultato e un bookmark
  non dice dove sta.
- Il permesso `bookmarks` è già nel manifest: `bookmarks.getTree()` non chiede permessi nuovi.
- Precedente da replicare: il command mode `>` (`isCommandMode` in `src/panel-view.js`, ramo in
  `panelHandleInput` di `src/panel-controller.js`, `view.setFooterMode`, `HINT_SETS` in
  `src/hints.js`). Conferma a doppia pressione: `state.pendingConfirmId` +
  `panelAppendConfirm`/`buildConfirmStrip` in `src/panel-actions.js` e `src/panel-extras.js`.
- Righe di codice (blank e commenti esclusi, conteggio approssimato con awk, da riconfermare
  con ESLint in T0): `src/i18n.js` 522 su tetto 522 (margine zero), `src/render-views.js` 216,
  `src/render-utils.js` 219, `background/background.js` 228, `src/panel-actions.js` 170,
  `src/panel-controller.js` 156, `content/launcher.js` 270.
- `node_modules` assente nel working tree: `npm test` e `npm run lint` oggi non girano.

## Glossario

- **folder mode**: l'input, dopo `trimStart`, inizia con `/`. `/term` = contenuti diretti,
  `//term` = ricorsivo. Il resto dell'input (dopo il prefisso) è il **percorso**, diviso su `/`
  in **segmenti** (trim, vuoti scartati).
- **gruppo-cartella**: un header con il percorso della cartella e, sotto, i bookmark che quella
  cartella contiene direttamente.

## Requisiti

R1 Prefisso: un input che dopo `trimStart` inizia con `/` attiva il folder mode; con `//` la ricerca è ricorsiva; `>` resta command mode e ha la precedenza solo se è il primo carattere. Esempio: `/des` → diretto, segmenti `["des"]`; `//des/col` → ricorsivo, `["des","col"]`; `  /x` → folder mode; `/design/` = `/design`.
R2 Match del nome cartella (D4): sottostringa case-insensitive, prima le cartelle il cui nome inizia col segmento, poi le altre; a parità, ordine dell'albero (visita in profondità, come nella sidebar). Esempio: cartelle `Codes`, `Design` → `/des` elenca prima `Design`, poi `Codes`. Niente fuzzy: `/dsg` non trova `Design`.
R3 Contenuti diretti (`/term`): per ogni cartella trovata si elencano solo i bookmark figli diretti, nell'ordine dell'albero; sottocartelle e separatori non compaiono. Esempio: `Design` con `figma.com` e sottocartella `Color` con `coolors.co` → `/design` mostra solo `figma.com`.
R4 Ricorsivo (`//term`): si elencano anche i bookmark di tutte le sottocartelle, un gruppo per cartella che li contiene davvero, ogni bookmark una volta sola anche se raggiungibile da più cartelle trovate. Esempio: `//design` → gruppo `Design` con `figma.com`, gruppo `Design › Color` con `coolors.co`.
R5 Percorso esplicito (D6): ogni segmento deve matchare (regola R2) una cartella discendente, anche non diretta, di quella matchata dal segmento precedente; si elencano le cartelle matchate dall'ultimo segmento. Esempio: `Design › UI › Color` → `/design/color` elenca `Color`; `/color/design` non trova nulla; `//design/color` aggiunge le sottocartelle di `Color`.
R6 Header del gruppo (D3): percorso della cartella unito da ` › `, senza la radice invisibile e senza la cartella di sistema di primo livello (Barra dei segnalibri, Menu, Altri segnalibri, Mobile), salvo che la cartella elencata sia proprio quella; accanto, il numero di bookmark mostrati. Esempio: `Barra dei segnalibri/Design/Color` → header `Design › Color  2`.
R7 Limite (D3): al massimo `FOLDER_MAX_BOOKMARKS` = 50 bookmark in folder mode, nell'ordine di visualizzazione dei gruppi; se ne restano fuori, una nota non selezionabile in fondo dice quanti. Esempio: 3 gruppi da 30 → 30 + 20 mostrati, nota "altri 40 non mostrati". Il limite della ricerca normale (`MAX_BOOKMARK_RESULTS` = 5) non cambia.
R8 Stati del folder mode: `/` o `//` senza termine → guida (cosa scrivere, cosa fa `//`), nessuna chiamata al background; nessuna cartella trovata → messaggio che riporta il termine; cartelle trovate ma senza bookmark → messaggio dedicato; background in errore → stato di errore esistente (`renderError`). Esempio: `/zzz` → "Nessuna cartella contiene «zzz»".
R9 Navigazione in folder mode: frecce, Invio e Ctrl+Invio su una riga bookmark fanno ciò che fanno su un bookmark della ricerca normale (stesso messaggio `navigate`). Esempio: Invio su `figma.com` apre nella tab corrente e chiude il pannello.
R10 Sottotitolo cartella nella ricerca normale (D2): ogni riga bookmark mostra sotto l'URL il percorso della cartella che la contiene (formato R6). La ricerca normale non elenca contenuti di cartelle. Se la lettura dell'albero fallisce, le righe compaiono senza percorso, con gli stessi risultati, e il background logga un `console.warn`.
R11 Apri tutti (D7, D8): in folder mode Alt+Invio sul bookmark selezionato apre tutti i bookmark del suo gruppo-cartella mostrati, in nuove tab in background della finestra corrente, nell'ordine della lista; il pannello resta aperto e un toast dice quante tab sono state aperte. Esempio: gruppo da 3 → 3 tab nuove non attive in coda alla finestra, toast "Aperti 3 segnalibri". Una seconda pressione mentre l'apertura è in corso viene ignorata (le tab non si aprono due volte).
R12 Conferma (D8): se il gruppo ha più di `OPEN_ALL_CONFIRM_THRESHOLD` = 10 bookmark, il primo Alt+Invio mostra la striscia di conferma esistente con il numero, il secondo apre; Esc, cambio di selezione o modifica dell'input annullano. Esempio: gruppo da 11 → prima pressione nessuna tab e striscia "Aprirà 11 segnalibri…", seconda pressione 11 tab; gruppo da 10 → si apre subito.
R13 Icona "apri tutti" nell'header del gruppo (D7): cliccata, seleziona la prima riga del gruppo, oppure tiene la riga corrente se è già in quel gruppo, e segue R11/R12 (secondo click per confermare); come il "chiudi tutte" per dominio è solo mouse (`aria-hidden`), con `title` descrittivo; la via da tastiera è Alt+Invio. Il click sul testo dell'header non fa nulla (i gruppi-cartella non si chiudono).
R14 Esito parziale: gli URL non apribili (`isPrivilegedUrl`, `place:`) vengono saltati e i fallimenti di `tabs.create` contati; il toast dice aperti e saltati. Esempio: gruppo con `https://a`, `javascript:x`, `place:sort=8` → 1 tab, toast "Segnalibri aperti: 1, non aperti: 2" (forma etichetta: numero, che si accorda anche con 1). Il tetto `FOLDER_MAX_BOOKMARKS` vale anche qui come difesa sul messaggio: gli URL oltre il tetto contano fra i non aperti.
R15 Indizi e lingua: nel folder mode il footer mostra il proprio set (aprire, apri tutti, navigare, aiuto); la lista completa (`?`) include `/` e Alt+Invio; ogni stringa nuova esiste in it ed en (test di parità esistente).
R16 Stato del pannello coerente: Alt+G in folder mode cambia solo lo stato del toggle e non sostituisce i gruppi-cartella con la vista di ricerca normale; una risposta di folder search superata da un input più recente viene scartata (stesso `searchSeq` della ricerca).

## Invarianti

I1 Ricerca normale: stessi tab, bookmark e cronologia nello stesso ordine e con gli stessi limiti; l'unico cambiamento nella risposta di `search` è il campo opzionale `folderPath` sui bookmark | fissato da: tests/background-search.test.js (esistente) + casi aggiunti in T3.
I2 Command mode `>`: filtro, raggruppamento, conferma a doppia pressione e footer invariati | fissato da: tests/panel-controller.test.js, tests/commands.test.js, tests/launcher-features.test.js (esistenti).
I3 `?` a campo vuoto apre l'aiuto, con testo non vuoto si digita | fissato da: tests/launcher-features.test.js "? on an empty field lists every shortcut instead of typing" e il caso successivo.
I4 Fuori dal folder mode Alt+Invio fa ciò che fa oggi (come Invio sulla riga selezionata), Invio e Ctrl+Invio invariati | fissato da: test di caratterizzazione nuovo, T1.
I5 Contratto host: 7 hook `PanelHooks`, nessun `if` sul tipo di host; `content/launcher.js` e `popup/popup.js` non vengono modificati | fissato da: `git diff be8ac1d -- content/launcher.js popup/popup.js` vuoto (criterio di successo) + tests/launcher*.test.js, tests/popup.test.js.
I6 Messaggi esistenti del background: nomi e forma delle risposte invariati, azione sconosciuta → `false`; unica eccezione, `search` che fallisce risponde `{error:"unavailable"}` invece di non rispondere (difetto B3, il pannello resta sullo spinner) | fissato da: tests/background-routes.test.js (esistente, con le route di ricerca escluse dal caso "nessuna risposta sul fallimento" e coperte da "search routes answer even when the handler fails").
I7 Set di indizi `recent`, `search`, `commands` invariati (stessi id, stesso ordine) | fissato da: test di caratterizzazione nuovo, T1.
I8 Gate: `npm run lint` senza override nuovi (unica modifica ammessa: il tetto `max-lines` di `src/i18n.js` alzato al valore misurato dopo le stringhe nuove); soglie di coverage in `vitest.config.mjs` non abbassate | fissato da: `npm run lint`, `npm run test:coverage`.
I9 Contratto di caricamento: ogni modulo nuovo è registrato in `manifest.json` e negli `.html` che lo usano, nessuna `const` top-level duplicata | fissato da: tests/load-order.test.js (esistente).
I10 Vista raggruppata per dominio (Alt+G) e "chiudi tutte" per dominio invariati nella ricerca normale | fissato da: tests/render-extras.test.js, tests/launcher-features.test.js (esistenti).
I11 Compatibilità Firefox 91 (`strict_min_version`): nessuna API introdotta dopo la 91 | fissato da: review del diff su elenco API ammesse (plan.md § Assunzioni A14) + tests/background-routes.test.js per `Object.hasOwn`.
