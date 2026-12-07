# Piano 002 - Ricerca per cartelle dei bookmark

Spec: `specs/002-bookmark-folder-search/spec.md` (R1-R16, I1-I11). Baseline `be8ac1d`.

## Obiettivo

Digitando `/term` o `//term` il pannello (overlay e popup) elenca, raggruppati per cartella,
i bookmark delle cartelle il cui nome contiene il termine, e Alt+Invio apre un gruppo intero
in tab di background. La ricerca normale resta quella di oggi, con in più il percorso della
cartella sotto ogni bookmark.

## Definition of Done

- [x] R1-R16 della spec, ciascuno coperto da almeno un test nominato in un task sotto e visto rosso prima del codice
- [x] I1-I11 verdi: test esistenti invariati e test di caratterizzazione T1 verdi a fine lavoro
- [x] `npm test`, `npm run lint`, `npm run test:coverage` verdi (exit 0 e riga `Errors` assente: vedi memoria progetto sugli unhandled error di Vitest)
- [x] `git diff be8ac1d -- content/launcher.js popup/popup.js` vuoto (I5)
- [x] `src/i18n.js`: tetto `max-lines` alzato solo al valore misurato dopo le stringhe nuove, nessun altro override ESLint nuovo (I8)
- [ ] Misura T4 registrata con verdetto, sotto soglia (vedi § Rischi)
- [ ] Click-through in Firefox (overlay e popup) con esito per ogni controllo, `a11y-gate` a 375 e 1280 px (T20)

SIGNAL: n/a, perché l'estensione non ha telemetria (`data_collection_permissions: none`) e gira solo nel browser dell'utente; l'unico segnale dopo il rilascio sono le issue GitHub e le recensioni AMO, non interrogabili come metrica.

## Assunzioni

Vincoli dell'utente D1-D8 trattati come requisiti (R1-R16). Assunzioni prese da me oltre i vincoli:

- A1 [scelta di approccio, vedi Disambiguazione] L'albero si legge con una chiamata `bookmarks.getTree()` per richiesta e si indicizza con funzioni pure; niente cache finché T4 non misura un problema.
- A2 Il percorso mostrato (header e sottotitolo) omette la radice invisibile e la cartella di sistema di primo livello (Barra dei segnalibri, Menu, Altri, Mobile), riconosciute per profondità (figli della radice) e non per id. Le cartelle di sistema restano trovabili per nome (titolo localizzato da Firefox).
- A3 [da confermare, non bloccante: cambia una funzione pura] Nel ricorsivo ogni sottocartella è un gruppo a sé (R4), quindi "apri tutti" su una riga di `Design › Color` apre solo i bookmark di `Color`. Alternativa: un gruppo per cartella trovata che appiattisce le sottocartelle.
- A4 Basta un carattere dopo il prefisso (non `MIN_QUERY_LENGTH_EXTENDED`): i nomi di cartella sono corti e il limite 50 contiene il volume.
- A5 Segmenti vuoti scartati: `/design/` = `/design`, `///x` = `//x`. `>` vince solo se è il primo carattere dopo `trimStart`.
- A6 Il limite 50 taglia nell'ordine di visualizzazione; "apri tutti" apre ciò che il gruppo mostra (quello che vedi è quello che apri), anche se il gruppo è stato troncato.
- A7 Il sottotitolo di R10 si aggiunge sotto l'URL, l'URL resta. In folder mode le righe non hanno sottotitolo (il percorso è nell'header).
- A8 Cartelle trovate ma vuote non producono un gruppo; se tutte sono vuote vale lo stato dedicato di R8.
- A9 L'apertura è sequenziale (per mantenere l'ordine delle tab), il pannello resta aperto, il toast riporta l'esito. Gli URL `place:` non sono in `PRIVILEGED_URL_PATTERNS`: vengono saltati dal solo handler `open-bookmarks`, la lista dei pattern non cambia (la ricerca normale li tratta come oggi).
- A10 Il click sull'icona dell'header seleziona la prima riga del gruppo (o tiene la riga corrente se è già nel gruppo) e segue il flusso di Alt+Invio; la striscia di conferma compare su quella riga.
- A11 Alt+G in folder mode cambia solo lo stato del toggle (R16).
- A12 `/` e Alt+Invio compaiono nel set `folders` e nella lista completa, non nei set `recent`/`search` (I7): la scoperta passa da `?`.
- A13 `FOLDER_MAX_BOOKMARKS` e `OPEN_ALL_CONFIRM_THRESHOLD` stanno in `QAL_CONFIG_DEFAULTS` (D3, D8) ma non diventano campi della pagina opzioni.
- A14 API usate, tutte <= Firefox 91: `bookmarks.getTree` (45), `BookmarkTreeNode.type` (57), `tabs.create({active:false, windowId})`, `Promise.allSettled` non serve (apertura sequenziale). Da riverificare su MDN in T15: `tabs.create` senza `windowId` chiamato dal background per un messaggio del popup apre nella finestra corrente. UNVERIFIED finché T15 non lo conferma.
- A15 `node_modules` manca: T0 esegue `npm ci` prima di ogni altra cosa.

## Invarianti

- I1 Ricerca normale invariata salvo il campo `folderPath` | fissato da: tests/background-search.test.js + casi nuovi T3
- I2 Command mode `>` invariato | fissato da: tests/panel-controller.test.js, tests/commands.test.js, tests/launcher-features.test.js
- I3 `?` a campo vuoto apre l'aiuto | fissato da: tests/launcher-features.test.js "? on an empty field lists every shortcut instead of typing"
- I4 Alt+Invio fuori dal folder mode = Invio | fissato da: T1 (caratterizzazione)
- I5 7 hook `PanelHooks`, host non toccati | fissato da: `git diff be8ac1d -- content/launcher.js popup/popup.js` vuoto + tests/launcher*.test.js, tests/popup.test.js
- I6 Route esistenti e forme di risposta | fissato da: tests/background-routes.test.js (il caso "logs a failing handler" esclude search, search-folders e open-bookmarks, che sul fallimento rispondono { error }: B3, D3, D4)
- I7 Set di indizi `recent`/`search`/`commands` | fissato da: T1 (caratterizzazione, id esatti in ordine)
- I8 Gate lint e coverage | fissato da: `npm run lint`, `npm run test:coverage`
- I9 Contratto di caricamento | fissato da: tests/load-order.test.js
- I10 Vista per dominio e "chiudi tutte" | fissato da: tests/render-extras.test.js, tests/launcher-features.test.js
- I11 Firefox 91 | fissato da: review del diff contro A14

## Disambiguazione

Approcci per leggere l'albero (titoli prima, valutazione dopo):
- Opzione A: `bookmarks.getTree()` a ogni richiesta + indice puro in memoria.
- Opzione B: `bookmarks.search(term)` per trovare le cartelle + `getChildren`/`getSubTree` + risalita dei genitori con `bookmarks.get`.
- Opzione C: indice tenuto in memoria nel background e invalidato da `bookmarks.onCreated/onRemoved/onChanged/onMoved`.

Valutazione:
- A → una chiamata, tutta la logica (match D4, percorso D6, raggruppamento, path di R10) è pura e testabile senza mock; costo O(albero) a ogni battuta dopo il debounce di 80 ms.
- B → costo proporzionale ai risultati, ma la semantica di `bookmarks.search` (termini separati da spazi, match anche sugli URL) non è il D4 dell'utente, il D6 richiede comunque una risalita per candidato e più round-trip; logica sparsa fra chiamate asincrone.
- C → la più veloce, ma è la cache speculativa che il brief esclude senza misura, con quattro listener e un caso di invalidazione da testare per ciascuno.
- Raccomandata: A. T4 misura `getTree` su un albero grande prima di chiudere la fase 1; se sfora la soglia si torna qui e si sceglie C con la misura in mano.

## Approccio

- **Logica pura** in `src/bookmark-folders.js`: `buildFolderIndex(tree)`, `folderPathOf(index, id)`, `parseFolderQuery(query)`, `isFolderMode(query)`, `matchFolders(index, segments)`, `collectFolderGroups(index, folders, {recursive, limit})`. Classic script con `module.exports`, caricato nel background (fase 1) e poi in content script e `popup.html` (fase 2, serve `isFolderMode` al pannello).
- **Background**: `searchBookmarks` aggiunge `folderPath` (fase 1); `searchBookmarkFolders(query)` in `background/search.js` (fase 2); `openBookmarks(urls, windowId)` in `background/navigation.js` (fase 3); due route nuove in `MESSAGE_ROUTES` (`search-folders`, `open-bookmarks`), con `logRouteFailure`.
- **Contratti dei messaggi** (fissati da T9 e T15, prima di chi li consuma):
  - `{action:"search-folders", query}` → `{recursive, segments:string[], matched:number, groups:[{folderId, path:string[], bookmarks:[{id,title,url}]}], hidden:number}` (matched distingue "nessuna cartella" da "cartelle senza bookmark", R8) oppure `{error:"unavailable"}` se la ricerca fallisce. Termine vuoto → `{recursive, segments:[], matched:0, groups:[], hidden:0}` senza chiamare `getTree`.
  - `{action:"open-bookmarks", urls:string[]}` → `{opened:number, skipped:number}` oppure `{error:"unavailable"}` se fallisce; finestra = `sender.tab.windowId` se c'è, altrimenti quella corrente.
- **Pannello**: ramo `isFolderMode` in `panelHandleInput` dopo `isCommandMode`, footer `folders`, stesso `searchSeq`/debounce/loading della ricerca; stato in `state.folderReply`; `flatResults` di righe `type:"bookmark"` con `folderId`. Alt+Invio intercettato in `panelHandleShortcut` solo in folder mode (il `case "Enter"` non cambia, I4). Conferma: `state.pendingConfirmId = "open-folder:<folderId>"` riusando `clearPendingConfirm` (Esc, selezione, input) e la striscia di `buildConfirmStrip`, con il testo passato dal chiamante (T14). Nessun hook nuovo, host non toccati (I5). Aggiunti in implementazione: `view.selectIndex` (click sull'icona, R13) e `state.isOpeningFolder` (seconda pressione ignorata, R11).
- **Render**: `src/render-folders.js` (render-views.js è a 216 righe di codice, gruppi + stati lo porterebbero al limite). Header con classi proprie `qal-folder-group` e `qal-folder-header` (nessun collasso al click, il testo dell'header è inerte); icona `qal-folder-open-all` aria-hidden come `qal-domain-close-all`. Righe con `createResultItem(bm, "bookmarks", "", index)`. Sottotitolo R10 in `createResultText` (`.qal-result-folder`). CSS solo in `content/launcher.css`, che il popup già carica.

## Complessità introdotta

- `src/bookmark-folders.js` (modulo nuovo) → serve a R1-R7, R10 | più semplice scartata: le funzioni dentro `background/search.js`, perché `isFolderMode` serve anche al pannello (classic script, background non caricato lì) e la logica pura deve essere testabile senza mock di `browser`.
- `src/render-folders.js` (modulo nuovo) → serve a R6-R8, R13 | più semplice scartata: dentro `src/render-views.js`, a 216 righe di codice su 300 prima di gruppi, nota e tre stati (~80 righe stimate).
- Route `search-folders` e `open-bookmarks` → servono a R1-R8 e R11-R14 | più semplice scartata: estendere `search` con un flag, perché cambierebbe la forma di una risposta esistente (I6); per l'apertura nessuna route esistente apre più URL.
- Chiavi `FOLDER_MAX_BOOKMARKS`, `OPEN_ALL_CONFIRM_THRESHOLD` in `QAL_CONFIG_DEFAULTS` → D3, D8 | alternativa (costante locale) scartata perché il vincolo dice "in config".
- Cache dell'indice delle cartelle in `background/search.js` (`loadFolderIndex`, invalidata dagli eventi `bookmarks`, contatore di generazione) → R10, decisione dell'utente Q2 B del 2026-12-07 dopo il benchmark fallito (T4) | più semplice scartata: leggere `getTree` a ogni ricerca, perché il costo su alberi grandi non si è potuto misurare e l'utente ha scelto la cache senza misura.
- Nessun hook `PanelHooks` nuovo, nessuna dipendenza npm nuova (B1 aggiorna solo versioni di devDependencies esistenti).

## Operazioni

- nessuna, perché è codice dell'estensione che arriva con il normale rilascio AMO (bump di versione fuori da questo piano); nessun permesso nuovo nel manifest, nessuna configurazione esterna.

## Sub-task

Fasi indipendentemente mergiabili: F1 (T2-T5) dà il sottotitolo cartella alla ricerca normale; F2 (T6-T13) dà la navigazione per cartelle con Invio sul singolo bookmark; F3 (T14-T18) aggiunge "apri tutti"; F4 chiude. Ogni task finisce con `npm test` + `npm run lint` verdi (verify comune V) oltre al suo verify specifico. Commit atomici sul branch feature/bookmark-folder-search. Rollback di tutti: `git revert` (nessun dato, nessuna migrazione).

T0. Baseline: `npm ci`, poi `npm test`, `npm run lint`, `npm run test:coverage`; annota numero test, coverage e righe di codice ESLint di `src/i18n.js`, `src/render-views.js`, `background/background.js`, `src/panel-actions.js` (10 min) - file: nessuno - rischio: basso
    verify: i tre comandi exit 0 (oggi falliscono: `node_modules` assente) | livello: n/a | dip: - | par: seq | rollback: nessuno
T1. Caratterizzazione: Alt+Invio su un risultato della ricerca normale invia lo stesso `navigate` di Invio (I4); `getFooterHints` di `recent`/`search`/`commands` restituisce gli id esatti in ordine (I7) (20 min) - file: tests/launcher-features.test.js, tests/hints.test.js - rischio: basso
    verify: verdi sul commit di partenza, rossi rompendo apposta (`if (e.altKey) break` nel `case "Enter"`, un id spostato in `HINT_SETS.search`) | livello: integrazione + unit | dip: T0 | par: ok | rollback: revert
T2. `src/bookmark-folders.js`: `buildFolderIndex`, `folderPathOf` (R6, A2), registrato negli script background del manifest prima di `background/search.js`; tests/bookmark-folders.test.js con albero fixture realistico (radice, Barra, Menu, cartelle annidate, separatori) (30 min) - rischio: basso
    verify: `npx vitest run tests/bookmark-folders.test.js` rosso (modulo assente) poi verde; tests/load-order.test.js verde | livello: unit | dip: T0 | par: ok | rollback: revert
T3. `searchBookmarks` aggiunge `folderPath` leggendo `getTree` una volta per richiesta; `getTree` che rifiuta → stessi bookmark senza `folderPath` + `console.warn` (R10, I1) (25 min) - file: background/search.js, tests/background-search.test.js - rischio: medio
    verify: test nuovi "bookmark carries folder path" e "tree failure keeps results" rossi poi verdi; i casi esistenti di `searchBookmarks` invariati | livello: integrazione | dip: T2 | par: seq | rollback: revert
T4. Misura: profilo Firefox con albero sintetico (10.000 bookmark, 500 cartelle, profondità 6, HTML generato in scratchpad e importato), dalla console del background `getTree` x 20 e `handleSearch("des")` x 20 prima e dopo T3; tabella mediana/p95 in § Misure di questo file (30 min) - rischio: medio
    verify: tabella presente con verdetto; soglia: mediana `getTree` <= 20 ms e `handleSearch` dopo T3 non oltre +20 ms sulla mediana prima. Sopra soglia: STOP, si torna alla Disambiguazione (opzione C) | livello: manuale | dip: T3 | par: seq | rollback: revert di T3
T5. Sottotitolo cartella: `createResultText` aggiunge `.qal-result-folder` con `folderPath.join(" › ")` se presente; stile in content/launcher.css (R10, A7) (25 min) - file: src/render-utils.js, content/launcher.css, tests/render-utils.test.js - rischio: basso
    verify: test "bookmark row shows its folder path" e "row without folderPath has no folder line" (coppia positivo/negativo) rossi poi verdi | livello: unit (jsdom) | dip: T2 (contratto `folderPath: string[]` fissato in T2) | par: ok | rollback: revert
T6. `parseFolderQuery` e `isFolderMode` (R1, A4, A5) in src/bookmark-folders.js; modulo registrato anche nei content script e in popup/popup.html prima di `src/panel-view.js` (20 min) - rischio: basso
    verify: casi `/des`, `//des/col`, `  /x`, `/design/`, `///x`, `/`, `>x`, `a/b` rossi poi verdi; load-order verde | livello: unit | dip: T2 | par: ok | rollback: revert
T7. `matchFolders(index, segments)`: D4 (prefisso prima, poi sottostringa, poi ordine albero) e catena D6 con discendenza non diretta (R2, R5) (30 min) - rischio: medio
    verify: esempi di R2 e R5 come test (incluso `/dsg` vuoto e `/color/design` vuoto) rossi poi verdi | livello: unit | dip: T6 | par: seq | rollback: revert
T8. `collectFolderGroups(index, folders, {recursive, limit})` → `{groups, hidden}`: diretto vs ricorsivo, un gruppo per cartella contenitore, dedup per id, separatori e cartelle esclusi, taglio a `FOLDER_MAX_BOOKMARKS` (nuova chiave in config) (R3, R4, R6, R7, A3, A6, A8) (30 min) - file: src/bookmark-folders.js, src/config-storage.js - rischio: medio
    verify: esempi R3, R4, R7 (30+30+30 → 30+20, hidden 40) rossi poi verdi; tests/config-storage.test.js verde | livello: unit | dip: T7 | par: seq | rollback: revert
T9. Contratto `search-folders`: `searchBookmarkFolders(query)` + route con `logRouteFailure`; forma della risposta, termine vuoto senza `getTree`, `{error:"unavailable"}` su rifiuto (R1-R8) (25 min) - file: background/search.js, background/background.js, tests/background-search.test.js, tests/background-routes.test.js - rischio: medio
    verify: test di contratto (forma, vuoto, errore, route registrata) rossi poi verdi; casi esistenti di background-routes invariati (I6) | livello: integrazione | dip: T8 | par: contratto (T10, T11 partono a test verde) | rollback: revert
T10. Pannello in folder mode: ramo `isFolderMode` in `panelHandleInput`, footer `folders`, ricerca con debounce/loading/`searchSeq`, `state.folderReply`, `flatResults` bookmark con `folderId`, render delegato; Alt+G non ri-renderizza in folder mode (R9, R16) (30 min) - file: src/panel-controller.js, src/panel-view.js, tests/panel-controller.test.js - rischio: alto
    verify: test "folder reply superseded by newer input is dropped", "Enter on folder row sends navigate bookmark", "Alt+G keeps folder groups" rossi poi verdi; I2 verde | livello: integrazione | dip: T9, T6 | par: contratto | rollback: revert
T11. `src/render-folders.js`: `renderFolderView` con header percorso + conteggio, righe indicizzate in ordine, nota "altri N" non selezionabile; registrato in manifest e popup.html dopo `src/render-views.js` (R6, R7) (30 min) - file: src/render-folders.js, manifest.json, popup/popup.html, tests/render-folders.test.js - rischio: medio
    verify: test su DOM (header `Design › Color`, count, `data-index` contigui, nota con N, nessun `role=option` sulla nota) rossi poi verdi; load-order verde | livello: unit (jsdom) | dip: T9 | par: contratto (ok con T10 dopo T9) | rollback: revert
T12. Stati del folder mode (guida su `/` e `//`, nessuna cartella, cartelle vuote, errore) e stringhe it/en; tetto di `src/i18n.js` alzato al misurato (R8, R15) (25 min) - file: src/render-folders.js, src/panel-controller.js, src/i18n.js, eslint.config.mjs, tests/render-folders.test.js, tests/launcher-features.test.js - rischio: medio
    verify: un test per stato rosso poi verde; `/` non invia messaggi al background (asserzione sul mock con caso positivo appaiato `/d`); parità i18n verde | livello: integrazione | dip: T10, T11 | par: seq | rollback: revert
T13. Indizi: `HINT_SETS.folders`, `/` nella lista completa, stringhe it/en (R15, A12) (20 min) - file: src/hints.js, src/i18n.js, eslint.config.mjs, tests/hints.test.js - rischio: basso
    verify: test "folders mode footer" e "full list includes /" rossi poi verdi; T1 (I7) verde | livello: unit | dip: T10, T12 (stesso i18n.js) | par: seq | rollback: revert
T14. Preparazione: `panelAppendConfirm(context, affected)` diventa `(context, message)`, il chiamante dei comandi passa `tCount("confirm.closeTabs", affected)`; comportamento invariato (R12) (15 min) - file: src/panel-actions.js, tests/panel-controller.test.js - rischio: basso
    verify: test che la striscia mostra il messaggio ricevuto rosso poi verde; test di conferma dei comandi esistenti invariati (I2) | livello: unit | dip: T1 | par: ok | rollback: revert
T15. Contratto `open-bookmarks`: `openBookmarks(urls, windowId)` sequenziale con `active:false`, salta `isPrivilegedUrl` e `place:`, conta i rifiuti di `tabs.create`, tetto `FOLDER_MAX_BOOKMARKS`; route; chiave `OPEN_ALL_CONFIRM_THRESHOLD` in config; verifica A14 su MDN (R11, R14) (30 min) - file: background/navigation.js, background/background.js, src/config-storage.js, tests/background-navigation.test.js, tests/background-routes.test.js - rischio: medio
    verify: test (ordine delle create, `active:false`, `windowId` del sender, popup senza `windowId`, esempio R14 → `{opened:1, skipped:2}`) rossi poi verdi | livello: integrazione | dip: T0 | par: contratto (T16 parte a test verde) | rollback: revert
T16. Alt+Invio in folder mode: gruppo <= soglia apre subito, > soglia striscia con `pendingConfirmId = "open-folder:<id>"` e seconda pressione apre; Esc/selezione/input annullano; toast con esito; stringhe it/en (R11, R12, R14) (30 min) - file: src/panel-actions.js, src/i18n.js, eslint.config.mjs, tests/launcher-features.test.js - rischio: alto
    verify: test con gruppi da 10 e 11, annullamenti, toast con saltati, e I4 (T1) ancora verde, rossi poi verdi | livello: integrazione | dip: T10, T14, T15, T13 | par: seq | rollback: revert
T17. Icona "apri tutti" nell'header: `.qal-folder-open-all` aria-hidden con `title`, click → seleziona prima riga del gruppo + flusso T16; il click sull'header resta collasso; stile (R13, A10) (25 min) - file: src/render-folders.js, src/panel-actions.js, src/i18n.js, eslint.config.mjs, content/launcher.css, tests/launcher-features.test.js - rischio: medio
    verify: test click icona (gruppo piccolo apre, grande chiede conferma al primo click) e click header collassa senza aprire, rossi poi verdi; I10 verde | livello: integrazione | dip: T16, T11 | par: seq | rollback: revert
T18. Indizio Alt+Invio nel set `folders` e nella lista completa (R15) (15 min) - file: src/hints.js, src/i18n.js, eslint.config.mjs, tests/hints.test.js - rischio: basso
    verify: test sul set rosso poi verde, I7 verde | livello: unit | dip: T16, T13 | par: seq | rollback: revert
T19. Chiusura: CLAUDE.md (Architettura, Feature, Test), coverage e lint finali, soglie non abbassate, diff host vuoto (I5, I8) (15 min) - file: CLAUDE.md - rischio: basso
    verify: DoD punti 2-5 eseguiti; `git diff be8ac1d -- content/launcher.js popup/popup.js` vuoto | livello: n/a | dip: T12, T17, T18 | par: seq | rollback: revert
T20. Verifica runtime in Firefox con web-ext 10.x (Node 24, memoria di progetto): click-through overlay e popup (`/des`, `//des`, `/design/color`, `/`, `/zzz`, Invio, Ctrl+Invio, Alt+Invio su 3 e su 11, Esc, icona header, Alt+G, `?`, `>`), `a11y-gate` a 375 e 1280 px, render osservato (30 min) - rischio: medio
    verify: elenco controlli azionati con esito; gate a11y exit 0 | livello: e2e manuale | dip: T19 | par: seq | rollback: n/a

Stima: 8,5 h di task elencati; con fix e review 11-14 h (+20% imprevisti incluso nella fascia alta). Il primo task di ogni forma nuova (T9 contratto, T10 ramo pannello) è il più probabile a sforare.

## Misure (compilata da T4)

| Misura | Prima di T3 | Dopo T3 | Verdetto |
|---|---|---|---|
| `getTree` mediana / p95 (10k bookmark) | | | |
| `handleSearch("des")` mediana / p95 | | | |

## Fuori scope

- Rispondere sulla issue #2 (già fatto).
- Cache dell'albero o listener `bookmarks.on*` (solo se T4 sfora, con piano nuovo).
- Campi nuovi nella pagina opzioni per i due limiti (A13).
- Fuzzy sui nomi di cartella (D4 lo esclude).
- Cambiare `PRIVILEGED_URL_PATTERNS` o come la ricerca normale tratta `place:`.
- README, welcome page, bump di versione e pubblicazione AMO.
- Scomporre `src/i18n.js` (resta un file, 001 R8).

## File da modificare

| File | Tipo | Scopo |
|---|---|---|
| src/bookmark-folders.js | nuovo | indice, percorso, parsing, match, raggruppamento (puri) |
| src/render-folders.js | nuovo | gruppi-cartella, nota limite, stati del folder mode |
| background/search.js | modifica | `folderPath` su `searchBookmarks`, `searchBookmarkFolders` |
| background/navigation.js | modifica | `openBookmarks` |
| background/background.js | modifica | route `search-folders`, `open-bookmarks` |
| src/config-storage.js | modifica | `FOLDER_MAX_BOOKMARKS`, `OPEN_ALL_CONFIRM_THRESHOLD` |
| src/panel-controller.js | modifica | ramo folder mode, ricerca con `searchSeq`, guardia Alt+G |
| src/panel-view.js | modifica | rebuild/render in folder mode |
| src/panel-actions.js | modifica | messaggio della striscia, Alt+Invio, click icona header |
| src/render-utils.js | modifica | sottotitolo cartella |
| src/hints.js | modifica | set `folders`, `/` e Alt+Invio nella lista completa |
| src/i18n.js | modifica | stringhe it/en |
| eslint.config.mjs | modifica | solo il tetto `max-lines` di i18n.js al misurato |
| content/launcher.css | modifica | sottotitolo, header cartella, icona apri tutti |
| manifest.json | modifica | `bookmark-folders.js` (background, content), `render-folders.js` (content) |
| popup/popup.html | modifica | `bookmark-folders.js`, `render-folders.js` |
| CLAUDE.md | modifica | architettura, feature, test |
| tests/bookmark-folders.test.js, tests/render-folders.test.js | nuovi | test diretti dei moduli nuovi |
| tests/background-search.test.js, background-navigation.test.js, background-routes.test.js, panel-controller.test.js, launcher-features.test.js, render-utils.test.js, hints.test.js, config-storage.test.js | modifica | casi nuovi e caratterizzazione |

## Rischi e mitigazioni

- Poiché `getTree` gira a ogni battuta dopo il debounce anche nella ricerca normale (R10), su profili con molti bookmark la ricerca potrebbe rallentare, ritardando la fase 2 di un giorno se serve la cache → T4 misura prima di chiudere F1 con soglia scritta; sopra soglia si torna alla Disambiguazione con i numeri.
- Poiché `src/i18n.js` è a 522 righe su tetto 522, ogni stringa nuova fa fallire `npm run lint` → ogni task con stringhe alza il tetto al valore misurato nello stesso commit (crescita visibile nel diff, come vuole il commento del config); nessuno sposta il dizionario.
- Poiché i classic script condividono lo scope globale, un nome top-level di `bookmark-folders.js` o `render-folders.js` uguale a uno esistente rompe il browser ma non i `require` dei test → load-order test (I9) a ogni task che registra un modulo; prefissi `folder`/`Folder` nei nomi.
- Poiché `panelToggleGroupedView`, `panelRemoveResultItem` e `renderCurrentView` assumono oggi la ricerca normale, un ramo dimenticato mostrerebbe la vista sbagliata in folder mode → R16 con test dedicato in T10, click-through di Alt+G in T20.
- Poiché `tabs.create` senza `windowId` dal popup dipende da cosa Firefox considera "finestra corrente" per il background (A14 non verificata), le tab potrebbero aprirsi in un'altra finestra → verifica MDN in T15 e caso manuale nel popup in T20.

## Criteri di successo

- DoD completa, con `npm test`, `npm run lint`, `npm run test:coverage` exit 0 e numero di test non inferiore a T0.
- Ogni R1-R16 ha almeno un test nominato in un task, visto rosso prima del codice.
- Tabella § Misure compilata con verdetto sotto soglia.
- Click-through T20 con esito per ogni controllo elencato, overlay e popup.
