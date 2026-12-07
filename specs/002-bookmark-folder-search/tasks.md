# Tasks 002 - Ricerca per cartelle dei bookmark

Verify specifico di ogni task in plan.md § Sub-task. Verify comune V: `npm test` + `npm run lint` verdi a fine task.

- [x] T0 Baseline: npm ci, npm test, lint, coverage, righe di codice ESLint dei file a ridosso del limite (Sera: S2 si, autorizzato npm ci) | req: I8 | livello: n/a | par: seq | rollback: nessuno
- [x] T1 Test di caratterizzazione: Alt+Invio fuori dal folder mode = Invio, set di indizi recent/search/commands esatti | req: I4 I7 | livello: integrazione | dip: T0 | par: ok | rollback: revert
- [x] T2 src/bookmark-folders.js buildFolderIndex + folderPathOf, registrato nel background | req: R6 R10 | livello: unit | dip: T0 | par: ok | rollback: revert
- [x] T3 searchBookmarks aggiunge folderPath da getTree, fallback senza percorso su errore | req: R10 I1 | livello: integrazione | dip: T2 | par: seq | rollback: revert
- [x] T4 Cache dell'indice delle cartelle invalidata dagli eventi bookmarks, senza misura (risposta Q2: B) (Sera: S3 si, se sfora cache dell'albero invalidata dagli eventi bookmarks, con numeri prima/dopo) | req: R10 | livello: manuale | dip: T3 | par: seq | rollback: revert di T3
- [x] T5 Sottotitolo cartella nelle righe bookmark della ricerca normale + CSS | req: R10 | livello: unit | dip: T2 | par: ok | rollback: revert
- [x] T6 parseFolderQuery + isFolderMode, modulo registrato in content script e popup.html | req: R1 | livello: unit | dip: T2 | par: ok | rollback: revert
- [x] T7 matchFolders: prefisso prima, sottostringa, ordine albero, catena di percorso D6 | req: R2 R5 | livello: unit | dip: T6 | par: seq | rollback: revert
- [x] T8 collectFolderGroups diretto/ricorsivo, dedup, limite FOLDER_MAX_BOOKMARKS | req: R3 R4 R6 R7 | livello: unit | dip: T7 | par: seq | rollback: revert
- [x] T9 Contratto route search-folders: forma, termine vuoto, errore | req: R1 R2 R3 R4 R5 R6 R7 R8 | livello: integrazione | dip: T8 | par: contratto | rollback: revert
- [x] T10 Pannello in folder mode: ramo input, ricerca con searchSeq, flatResults, guardia Alt+G | req: R9 R16 | livello: integrazione | dip: T9 T6 | par: contratto | rollback: revert
- [x] T11 src/render-folders.js: header percorso, conteggio, nota limite, registrazione | req: R6 R7 | livello: unit | dip: T9 | par: contratto | rollback: revert
- [x] T12 Stati del folder mode e stringhe it/en, tetto i18n al misurato | req: R8 R15 | livello: integrazione | dip: T10 T11 | par: seq | rollback: revert
- [x] T13 Indizi: set folders e / nella lista completa | req: R15 | livello: unit | dip: T10 T12 | par: seq | rollback: revert
- [x] T14 Striscia di conferma con messaggio passato dal chiamante, comportamento comandi invariato | req: R12 I2 | livello: unit | dip: T1 | par: ok | rollback: revert
- [x] T15 Contratto route open-bookmarks: ordine, background, finestra, saltati, tetto | req: R11 R14 | livello: integrazione | dip: T0 | par: contratto | rollback: revert
- [x] T16 Alt+Invio apre il gruppo, conferma sopra soglia 10, annullamenti, toast (Sera: S4 si, nel ricorsivo apri tutti apre solo il gruppo-sottocartella mostrato) | req: R11 R12 R14 | livello: integrazione | dip: T10 T13 T14 T15 | par: seq | rollback: revert
- [x] T17 Icona apri tutti nell'header del gruppo, click sul testo dell'header inerte (Sera: S4 si, apre solo il gruppo mostrato) | req: R13 | livello: integrazione | dip: T16 T11 | par: seq | rollback: revert
- [x] T18 Indizio Alt+Invio nel set folders e nella lista completa | req: R15 | livello: unit | dip: T16 T13 | par: seq | rollback: revert
- [x] T19 CLAUDE.md, gate finali, diff degli host vuoto | req: I5 I8 | livello: n/a | dip: T12 T17 T18 | par: seq | rollback: revert
- [x] T20 Click-through in Firefox (overlay e popup) e a11y-gate a 375/1280 px (Sera: S5 si, web-ext run 10.x + Playwright; se l'ambiente non carica l'estensione la voce resta all'utente) (risposta Q3: B, accettato il click-through su harness Playwright, prova in Firefox reale non eseguita) | req: R1 R9 R11 R12 R13 | livello: e2e | dip: T19 | par: seq | rollback: n/a
- [x] B1 Aggiornare le devDependencies con vulnerabilità note (npm audit) con /aggiorna-dipendenze su questo branch, un gruppo per commit (risposta Q1: A su questo branch)
- [x] B2 Placeholder del campo più corto in it/en che entri nel popup a 400px e citi / cartelle (risposta Q4: A, testo scelto da Claude)
- [?] B4 Passare a vitest 5 e @vitest/coverage-v8 5 su questo branch, dopo aver letto le breaking change di vitest 4 e 5 (risposta Q1: B) (Q: vitest 5 abbassa la coverage misurata sotto le soglie, vedi domande B4)
