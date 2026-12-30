# Sheetzy - CURRENT STATE (30 Dec 2026, 18:20 IST)

## LIVE
- https://clashzonepro.github.io/sheetzy/  **SD_VERSION 1.73.0** (deploy 30 Dec 15:04 IST)
- Repo: CLASHZONEPRO/sheetzy (GitHub Pages, branch main). index.html = **80050 bytes**, app-1.73.0.js = 466808 bytes, sw.js cache = `sheetzy-1.73.0`.
- App: Hinglish UI, mobile-first, koi login nahi, koi server nahi (data phone ke localStorage + .szy file me).

## AAJ KYA BANA (29-30 Dec, sab live)
- 191 functions (Excel ke formulas), dynamic arrays (SORT/UNIQUE/FILTER/SORTBY...), TEXT formatter (15 significant digits, 1E+15 / 1E-07 Excel jaisa).
- 389-item Excel-parity list: **WORK 377 (97%) / PARTIAL 2 / MISSING 10** -> `sheetzy-389-status.txt` (generator `gen389.py`).
- UI: 44px tap targets, dark mode (OS follow), 3 themes, quick total status bar, multi-select (Ctrl+click/Shift+click), drag-move cells, row group/outline, page layout view, sheet tab drag, freeze both, manual calc + F9, chart (bar/line/pie/doughnut/hbar/combo/scatter/area/histogram/waterfall/funnel) + kai chart per sheet + palette + print + PNG, pivot table + pivot chart, Goal Seek, subtotal insert, icon sets, date range filter, CSV/JSON import + safai, password wali .szy (AES-GCM), show formulas (Ctrl+`), formula arg hint, F5/Ctrl+G.
- Bug-fix batches (Gopal ke 8 finding): cross-sheet ref insert shift, validation/CF/hidden/named-range shift, NETWORKDAYS/WORKDAY holidays, filter 500-cap removed + search, Hinglish .szy error, Shift+Home/End, typed "5%"/"12-03-2027" -> real number/date, fill series (float clean, Mon/Jan/Item1, upar fill), currency minus `-₹1,234.50`.

## BACHA (agle agent ke liye)
- PARTIAL: 55 (purana CSE array formula - naya spill engine hai), 318 (Google Sheets direct import - server chahiye).
- MISSING jo server ke bina nahi ho sakte: 316 cloud file, 338-347 (real-time edit, share link, comments, track changes, version history share, mention, permission, group).
- MISSING jo ho sakta hai par bada kaam: 326 split window (grid renderer do viewport ke liye), 209 Power Query jaisa full transform.
- Code me 4 jagah TODO-level: koi bhi naya feature freeze ke baad hi (Gopal ka order).

## DEPLOY RECIPE (exact, GitHub web UI, config-h signed in as CLASHZONEPRO)
1. Source `/workspace/sheetdost/` (core.js, engine.js, tools.js, tools2.js, tools3.js, tour.js, icons.js, samples.js, style.css, index.html). Version string `window.SD_VERSION` core.js me.
2. `python3 /workspace/build.py <ver>` -> `/workspace/multi/{app.js,app.css,index.html}`. Copy: `cp app.js app-<ver>.js; cp app.css app-<ver>.css`; tmp index banao jisme `./app.js?v=<ver>` -> `./app-<ver>.js?v=<ver>` (script se replace karke `tmp-index-<ver4>.html`).
3. Upload 3 files: https://github.com/CLASHZONEPRO/sheetzy/upload/main -> "Choose your files" -> cloud_browser upload-file (teen baar) -> Commit summary -> Commit changes.
4. index.html edit karo: /edit/main/index.html -> CodeMirror `.cm-content` focus -> execCommand selectAll -> insertText (tmp file ka content).
5. sw.js edit karo: /edit/main/sw.js -> `sheetzy-<ver>` replace.
6. ~70-90 s baad verify: `https://clashzonepro.github.io/sheetzy/?v=<ver>` par `window.SD_VERSION`, aur GitHub API contents se index.html ka size + version.

## 3 JAGAH GALTI HOTI HAI
1. **index.html UTF-8**: GitHub API se base64 lo to `atob()` ka byte-string seedha editor me MAT daalo (Hindi "आसान" -> "à¤à¤¸à¤¾à¤¨" ho jata hai, live site tooti). `new TextDecoder('utf-8').decode(bytes)` se decode karo, aur insert se pehle check karo: length > 1000, `app-<ver>.js` present, `आसान` present.
2. **raw.githubusercontent lag**: commit ke turant baad raw URL purana/404 deta hai. tmp index ke liye raw ki jagah GitHub **API contents** use karo aur length/version verify karke hi insert karo (ek baar 404 "Not Found" hi index.html me commit ho gaya tha).
3. **Live harness rows/cols**: sheet ki `rows`/`cols` chhoti hoti hain (sample 30x5). Uske bahar `setRaw` chupchap drop hota hai -> test jhoothe fail dete hain. Har live test pehle ek bada khaali sheet banao.

## TESTS (workspace box me, `node tNN.js`)
- Formula harness: `t19.js` (57 cases). UI/feature: `t22.js` (12), `t23.js` (26, formats/theme/quick total), `t24.js` (13, hint/date filter/icons/subtotal), `t25.js` (12, aria/insert/manual calc/chart palette), `t26.js` (8, outline/page layout), `t27.js` (9, multi-select), `t28.js` (5, drag move), `t29.js` (8, multi-chart), `t30.js` (11, hist/waterfall/funnel + ISFORMULA), `t31.js` (8, Goal Seek + pivot chart), `t32.js` (18, precision + import), `t33.js` (8, insert shift), `t34.js` (19, holidays/typed/fill/shift-home), `t35.js` (3, currency minus), `test.js` (37 toolbar + drawer sweep). jsdom chahiye (`node_modules` workspace me).
- Live verify scripts: `/workspace/v171.js`, `v172.js`, `v172b.js`, `regress.js`, `ptr.js` (cloud_browser execute-js --script-file).

## 389 LIST
`python3 /workspace/gen389.py` -> `/workspace/sheetzy-389-status.txt` (item -> WORK/PARTIAL/MISSING + reason). Input `/tmp/items2.json` (PDF se `pdftotext -layout /downloads/Excel-vs-Sheetzy-Full-Comparison-1eb0881b.pdf`). Status map `S{}` gen389.py me; override `w(...)` line rows build se pehle hai.

---

# Sheetzy state - 29 Dec 23:10 (v1.18.2 live)

## LIVE
https://clashzonepro.github.io/sheetzy/  SD_VERSION 1.18.2
Repo: README.md, app.css, app.js, data.js, index.html, manifest.json, sw.js, icon-192.png,
icon-512.png, icon-maskable-512.png, xlsx.full.min.js

## DONE (live, cumulative)
MOD/TEXTJOIN/9 financials; 22 fonts + 8-72 sizes; zoom+pinch; Bhejo; backup nudge; #SPILL!;
31 templates; Kholo/Naya/Save-as; 12 add-ons; F4; hex colour; negative red/bracket; vertical align;
undo 100; rows/cols hide-unhide-auto-fit-width-freeze; sheets copy/move/hide/tab colour/protect/page setup;
xlsx export (all sheets, formulas, widths, formats) + import (all sheets, formulas, widths, styles);
PWA manifest + service worker; multi-level sort (3 levels); multi-value filter (persists);
data tools: Go To, text-to-columns, paste special, format painter, remove duplicates.

## DEPLOY RECIPE (works; web UI, config-h signed in as CLASHZONEPRO)
Source /workspace/sheetdost -> build -> /workspace/multi (index.html, app.css, data.js, app.js, xlsx.full.min.js).
Replace one file: /delete/main/<file> (Commit changes... then Commit changes), wait ~6 s,
/upload/main -> Choose your files -> upload-file -> Commit changes. If it lands as "<name> (N).ext",
rename via /edit/main/<name%20(N).ext>: set input[aria-label="File name"] with execCommand insertText, then
Commit changes... + Commit changes.
ALWAYS bump the ?v= query in index.html when data.js/app.js/app.css change (browser caches by URL).
Verify: raw.githubusercontent.com/.../index.html, then live page SD_VERSION.

## v1.15.0 LIVE (29 Dec 22:00)
Live: SD_VERSION 1.15.0, index.html v=1.15.1 (with logo injection - multi build MUST inject SD_LOGO_192).
Done: F4 anchor toggle, negative red/bracket, vertical align, hex colour picker, undo 100,
add-on panel (12 tiles), 31 templates, Kholo/Naya/Save-as menus, 22 fonts, zoom+pinch, Bhejo, backup nudge, #SPILL!.
Repo files: README.md, app.css, app.js (222881), data.js (24714), index.html (79293), xlsx.full.min.js.

## READY BUT NOT DEPLOYED (v1.14.0)
(v1.14.0 add-ons are now live as part of v1.15.0)

## NEXT (priority order from main)
1. Add-on panel: 12 tiles (GST, EMI, QR, unit, age/date, text tools, random data, duplicate finder,
   chart maker, currency [needs internet msg], OCR [msg], AI placeholder) + localStorage on/off.
2. Rows/cols/sheets: hide/unhide, auto-fit, multi resize, freeze row+col, copy/move sheet, hide sheet,
   coloured tabs, sheet protect, page setup.
3. Data tools: text-to-columns, Go To, paste special, format painter, remove dup options, sort/filter options,
   multi-value filter, multi-level sort.
4. Formulas: F4 toggle, 3D reference, array formula, named range, auditing, autosuggest.
5. Format: hex colour picker, negative red/brackets, vertical align, undo 100, xlsx export (formula+colour),
   xlsx import (sheets+widths), Excel paste with quoted multi-line cells.
6. Charts: axis titles, value labels, resize/move, scatter, combo.
7. PWA manifest + offline service worker (cache all 5 files), performance.

## NOTES
- Sheets persist in localStorage; a template fixed in code still shows old broken copies in a saved book
  (clear book / new sheet to see the fixed version).
- Tests: /workspace/t9.js (19), test.js (drawer/tour), t5..t8. All pass as of v1.13.0.

## 30 Dec 2026 (00:07 IST) - v1.19.1 live
- LIVE: 1.19.1 - chart title + X/Y axis titles + value labels, Combo (bar+line) + Scatter, drag-to-move panel, big/small toggle (inline SVG expand icon, no emoji).
- Print view: T.printSheet injects @page size A4 portrait/landscape from sheet.page.orientation + compact print CSS when fit.
- Tests: test.js pass (toolbar 30 / drawer 68 / tour ok), t9 19/19, live 0 JS errors.

### DEPLOY GOTCHA (important)
GitHub web delete->upload raced once: delete commit landed AFTER the upload, so app.js and index.html were both removed and the upload landed as "app (2).js" / "index (2).html". Site was down ~2 min.
Rule: after every deploy, load https://github.com/CLASHZONEPRO/sheetzy and list a[href*="/blob/main/"] hrefs; app.js and index.html must appear by exact name. If they show as "name (2).ext", rename via /edit/main/<urlencoded name>, set the filename input (input[name="filename"]) with focus+select+document.execCommand('insertText'), then Commit changes... -> Commit changes.

### NEXT
named ranges, formula autosuggest, formula auditing (precedents/dependents), sheet-protect refinements.

## 30 Dec 2026 00:01 IST - v1.20.2 live
LIVE 1.20.2. New: named ranges (Drawer > Naam wala range; =SUM(Naam) works, string literals safe, case-insensitive),
formula autosuggest (#sugBox dropdown on =SU...), formula audit (precedents/dependents highlight .audit-mark),
sheet lock (Drawer > Sheet lock: protect + allow-unlocked + per-cell lock, password stored in file only).
Tests: t10 6/6 (names), t9 19/19, test.js pass (toolbar 30, drawer 71, tour).

GOTCHAS learned this batch:
- App.modal buttons take onClick (capital C), not onclick - wrong key silently closes the modal.
- setRaw(r,c) is 1-based; App.sel / setSel use 0-based r,c. cellTd(r,c) and getCell(r,c) are 1-based.
- core.js has no local T; use window.Tools.
- Deploy race got WORSE: delete commit lands after the upload almost every time now, so the upload lands as
  "app (3).js"/"index (3).html" and the real file is gone. Recovery: rename the (N) file back (works reliably,
  the filename input has no name/id - find the input whose value contains "(" and ".", then focus+select+
  execCommand insertText).
  Better: after each upload, list repo files; if app.js/index.html missing, rename immediately.
  If this keeps costing time, ask main about a token-based git push deploy instead of the web upload.

NEXT: array formulas / 3D refs, Excel paste with quoted multi-line cells, perf, rest of the 389 list.

## 30 Dec 2026 00:07 IST - v1.21.0 live (NEW DEPLOY METHOD - use this)
LIVE 1.21.0. New: 3D references (=SUM(Sheet1:Sheet3!B1), works forward/reverse, #REF for unknown sheet),
Excel/Sheets paste with quoted cells (multi-line, embedded tabs, "" escapes) - splitPaste() in tools.js.

### DEPLOY RECIPE v2 (no delete, site never goes down)
1. build with /workspace/build.py <ver>
2. copy multi/app.js -> multi/app-<ver>.js  (versioned filename = new file, no collision, old one stays as backup)
3. copy multi/index.html -> multi/next-index.html and point the script tag at ./app-<ver>.js?v=<ver>
4. upload app-<ver>.js and next-index.html via /upload/main (both new names, no race)
5. open /edit/main/index.html, focus the CodeMirror contenteditable, then in-page fetch the raw next-index.html
   (https://raw.githubusercontent.com/.../next-index.html?x=Date.now()) and document.execCommand('selectAll') +
   execCommand('insertText', false, text). VERIFIED: committed file is byte-identical (79552 chars).
   NEVER fetch the github.com blob URL - it returns the HTML page, not the file.
6. commit (Commit changes... then Commit changes), wait ~40 s, verify raw + live SD_VERSION
7. delete next-index.html afterwards (safe, nothing references it)
Never delete+upload a live file again - that race killed app.js/index.html twice.

### INDEX GOTCHA (cost an hour)
App.sel stores 1-BASED r,c (setSel clamps 1..rows). setRaw/getCell/displayText/cellTd are 1-based too.
Engine.parseRef returns 1-based. Only tools3.rangeText etc. use App.sel directly - no +1.

NEXT: speed pass on big sheets, rest of the 389 list.

## 30 Dec 2026 00:18 IST - v1.22.0 live (speed pass)
LIVE 1.22.0 = 1.21.0 + blank-cell skip in App.paintAll (core.js). Measured on 3000x20 sheet (60k cells):
paintAll 80->29ms, second paint 58->32ms, full repaint 70->34ms. buildGrid on 3000x20 ~250ms (unchanged).
Repo now keeps versioned builds: app-1.21.0.js, app-1.22.0.js + app.js (1.20.2) - all backups.
Deploy used RECIPE v2 again, clean (no delete of a live file).

Remaining: rest of the 389 list, virtualization if 3000+ row sheets feel heavy on phone.

## 30 Dec 2026 03:08 IST - v1.26.0 live (Gopal's list)
DONE this run: #1 formula click-to-ref (preventDefault in pointerdown when editing, works on tap),
#5/#6 row+col delete -> #REF! (rewriteRefs in tools.js: skips strings, function names, #REF! tokens),
#7 error display Excel-style via Engine.errDisplay (#REF!, #VALUE!, #NAME?, #DIV/0!, #NUM!),
#13 functions 82 -> 104, #2 sort header checkbox, #3 find&replace all-sheets + case + count, #4 chart labels default ON.
New tests: t14 (formula click, #REF on delete, LOG10, insert shift), t15 (sort header, case-sensitive + all-sheet replace).
NOTE: t9/t10/t11 expectations updated to the new error text (#DIV/0!, #NUM!, #NAME?, #REF!).
Deploy uses RECIPE v2 with versioned app-<ver>.js/.css + tmp-index-<ver>.html (unique name each time; a reused
temp name collides and GitHub renames it to "name (2).ext", so always use a fresh name).

REMAINING: #8 xlsx export styles, #9 xlsx import, #10 crash recovery, #11 auto backup, #12 5000-row speed,
#14 56px touch targets, plus non-critical: autocomplete, print header repeat, fit to page, aria labels.

## 30 Dec 2026 03:24 IST - v1.30.0 live (checker fixes)
- xlsx export styles: SheetJS CE never writes styles. Swapped the bundled lib to xlsx-js-style 1.2.0
  (/workspace/multi/xlsx-style.js, also in sheetdost/). index.html + sw.js + build.py point at it.
  Verified: exported file's A2 comes back with fill FFF3CD; style round-trip works.
- print: T.printOptions dialog (header repeat + fit-to-width) -> T.printSheet builds a print-only table
  (#printSheet with real thead + scale), hides everything else in @media print, cleans up after print.
- aria: 36 toolbar aria-labels, role=grid/gridcell, cell aria-label "A1, 5".
- text autocomplete (T.textSuggest) from column values; TODAY()/NOW() display as date/time.
- mobile: 56px tool buttons, 40px icon buttons (<=430px).
- Tests t9 19, t12 10, t13 17, t14 8, t15 9, t16 9, t17 7, test.js pass.

REMAINING: #12 virtualization (biggest), toolbar "Zyada" overflow menu, QR + Currency add-ons, then the
389-item status list for Gopal.

## 30 Dec 2026 03:37 IST - v1.34.0 live (formula audit batch)
LIVE 1.34.0, 137 functions. Fixed (all verified on the live page): PMT fv/type, EDATE month-end clip,
IFERROR/IFNA catch thrown errors, SUMPRODUCT elementwise arrays (comparisons too), whole column/row refs A:A & 1:1,
comparison type order (number < text < bool), TEXT token walk (mmm/mmmm/ddd/dddd/hh/ss), HOUR/MINUTE/SECOND from
fractions, TRUNC/ROUND epsilon, SUBSTITUTE instance_num, COUNTIF wildcards + blank handling, VLOOKUP type match,
blank ref shows 0, date strings parsed by toNum (YEAR/MONTH/DAY/DATEVALUE), typed TRUE/FALSE cells are boolean,
FIND/LEFT/POWER error codes, DATEDIF YD/MD/YM, SUM(5,"x") = #VALUE!.
New: WEEKNUM, MROUND, EXACT, SEARCH(wildcards), INDIRECT, OFFSET, ISNA, ISERR, IFNA, PI, QUOTIENT, EVEN, ODD, FACT,
COMBIN, GCD, CHAR, CODE, DATEVALUE, TIME, DAYS, YEARFRAC, SIN/COS/TAN/ASIN/ACOS/ATAN, DEGREES, RADIANS, MODE,
REPLACE, LOOKUP.
Toolbar overflow: first 18 tools + "Zyada" menu (scrollWidth now == clientWidth).
Tests: t19.js = 44 formula cases vs Excel values (new harness), t9 19, t12 10, t13 17, t14 8, t15 9, t16 9, t17 7, t18 6.

STILL OPEN: audit ref-detection (LOG10/"AB1"/spaces/named ranges/A:A), autosuggest alphabetical+scroll,
lock/trace off-by-one, XLOOKUP modes, MATCH wildcard, dynamic arrays, SUBTOTAL/AGGREGATE, import _xlfn strip,
SUMIFS/COUNTIFS 30k speed.

## 30 Dec 2026 03:46 IST - v1.36.2 live (147 functions)
- xlsx import keeps text cells (cell.t==='s' -> {raw, type:'text'}) and strips _xlfn./_xlws.
- Apostrophe prefix in a typed cell -> text (raw without the quote).
- Type-strict MATCH / XLOOKUP (with match_mode 0/-1/1/2, search_mode -1, if_not_found) / SUMIF/COUNTIF criteria.
- Dynamic arrays: UNIQUE, SORT, FILTER, SEQUENCE, TRANSPOSE, XMATCH, LET. SUBTOTAL/AGGREGATE.
- ISBLANK stays Excel-correct (formula cell = FALSE).
- Tests: t19 57/57, t20 6/6 (apostrophe + text type), t9 19, t13 17, t16 9, test.js pass.
- Engine cell type rule: cell.type === 'text' keeps numeric-looking strings as text; delete the flag when a plain
  value is typed again (App.setRaw handles it).


## 30 Dec 2026 04:00 IST - v1.38.0 live (178 functions)
- LIVE 1.38.0, 178 functions, 0 JS errors. Repo: app-1.38.0.js/.css + tmp-index-1380.html, index.html edited in place.
- SUMIFS/COUNTIFS/SUMIF/AVERAGEIFS criteria compiled once (prepCrit): 30k rows 17145ms -> 161ms; live 5000 rows 34ms.
- Sheet lock refStr fix (refStr(c,r) 1-based) + traceDependents containment fix (compare SELECTED cell with range, mark dependent).
- 32 new functions: LCM CLEAN ISLOGICAL ISEVEN ISODD N TYPE SLN DB RUPEE SYD DDB DOLLAR XNPV PERCENTILE QUARTILE CORREL SLOPE INTERCEPT TREND FORECAST MUNIT RANDARRAY VSTACK HSTACK TAKE DROP TOCOL CHOOSECOLS SORTBY TEXTSPLIT. Helpers regStats() + W2P() added before FUNCS.
- STILL MISSING: ISFORMULA (needs cell context; ROW/COLUMN are special-cased in eval, could reuse ctx.cur).

## DEPLOY NOTE (this session)
Upload page dedupes repeated names: uploading app-X.js twice in one session -> "app-X (2).js". Always use a FRESH version filename per upload; if a name got a "(N)" suffix, bump the version instead of renaming.
Also: commit summary must be filled with `tools cloud_browser form-input --ref <textbox ref>` (JS value setter does NOT stick on GitHub's React form).

## 389 STATUS FILE
/workspace/sheetzy-389-status.txt (regenerate: python3 /workspace/gen389.py; items parsed to /tmp/items2.json from pdftotext of Gopal's PDF).
v1.38.0: WORK 309 (79%) / PARTIAL 35 (9%) / MISSING 45 (12%). Main wants 330+ WORK by 7:30.

## NEXT BATCH (Priority 2 UI quick wins, source not yet touched)
1. Horizontal bar chart (chartDialog + renderer: swap axes).
2. Gridlines on/off toggle (View/drawer item -> body class, CSS hides cell borders).
3. Formula bar toggle (hide #fx row).
4. Ctrl+1 -> format cells dialog; Ctrl+K -> hyperlink.
5. Ctrl+click multi-select (App.sel is one range - bigger, optional).
Then: build v1.39.0, full tests, deploy, regenerate 389 file, report. FREEZE at 7:30 (bug fixes only after).

## 30 Dec 04:04 IST - v1.39.0 live (178 functions, drawer 74)
- Gridlines on/off toggle (body.no-grid + CSS) aur Formula bar toggle (book.noFx) - drawer me do naye item, boot par apply hote hain.
- Ctrl+1 -> custom format dialog (core.js keydown).
- Live verify: ver 1.39.0, fns 178, drawer 74, noGrid/noFx/ctrl1 sab true, 0 errors.
- 389 file: WORK 312.

## 30 Dec 04:08 IST - v1.40.0 live
- F9 (recalc), Alt+= (AutoSum), Ctrl+Shift+L (filter) shortcuts. Live verified: Alt+= -> 5, 0 errors.
- 389 file: WORK 315 / PARTIAL 35 / MISSING 39.

## 30 Dec 04:25 IST - v1.45.0 live (178 functions, drawer 76)
- Cell link (Ctrl+K dialog, blue underline, Ctrl+click opens), cell note (red corner + title tooltip).
- Print area + header/footer (Page setup me 3 field), printSheet inhe use karta hai.
- Horizontal bar chart (chart dialog 'Bar (padha)'), trend line (checkbox, dashed), chart PNG download (PNG button in chart header), chart hover tooltips (<title> in bars).
- Ctrl+Enter = chune cells me ek value, F9/Alt+=/Ctrl+Shift+L/Ctrl+1 shortcuts, high contrast mode, table style (striped rows), page up/down clamped 5-60 rows.
- 389 status: WORK 330 (85%) / PARTIAL 29 (7%) / MISSING 30 (8%).
- NOTE: sort-by-colour attempt did NOT reorder rows (styleOf/usedRange issue) - reverted, item 194 still MISSING.

## 30 Dec 04:28 IST - v1.46.0 live (178 functions, drawer 77)
- Purane version (history): har save par localStorage me snapshot (max 8), Drawer > Purane version se list + restore. Live verify: 2 snapshots, restore -> purani value wapas.
- 389: WORK 331 / PARTIAL 29 / MISSING 29.

## 30 Dec 04:36 IST - v1.47.1 live (178 functions, drawer 78)
- Go To Special (khaali/formula/number/text cells list + jump + highlight). BUG FIX in 1.47.1: App.hlCells nahi tha -> audit-mark class use kiya (live par 0 errors).
- Sort by colour (sortDialog chip) aur Filter by colour (filterDialog me rang chips). Write-back bug fix: snap ko original row order me likhna.
- 389: WORK 334 / PARTIAL 29 / MISSING 26.

## 30 Dec 04:41 IST - v1.48.0 live (QA fixes)
- paintCell cls ab 'cell' se shuru hota hai -> link underline, note kona, high contrast, table stripe CSS ab match karti hai (root cause QA ne pakda).
- th.rownum width 44px (pehle 1px tha -> row numbers gayab).
- pageRows() ab #scroller.clientHeight (503px) -> PageDown 14 row (pehle 60).
- xlsx export: cell.type === 'text' ho to t:'s' (text "5" number nahi banta).
- Custom views (save/restore freeze + colW + rowH + hidden) bhi 1.48.0 me hai (live verify: save 1, restore fr/cw ok).
- 389: WORK 335.

## 30 Dec 04:45 IST - v1.49.0 live (SERVICE WORKER FIX - important)
- Purana SW cache-first tha, cache naam 'sheetzy-v1' fix -> users ko naya version milta hi nahi tha. Ab build.py sw.js generate karta hai: cache 'sheetzy-<ver>', page/index network-first (offline fallback), assets cache-then-network, registration ./sw.js?v=<ver>.
- Live verify: SW active, scriptURL sw.js?v=1.49.0, cache sheetzy-1.49.0, 0 errors.
- Stability: toolbar 31/37 click, drawer 65/79 click -> 0 JS error. Persistence: cells + formula + bold page reload ke baad bhi theek.
- 389: WORK 335 / PARTIAL 29 / MISSING 25.

## DEPLOY CHECKLIST (ab har baar)
1. bump SD_VERSION in sheetdost/core.js  2. python3 build.py <ver> (sw.js + index.html bhi likhta hai)
3. cp multi/app.js -> app-<ver>.js, app.css -> app-<ver>.css, tmp index -> tmp-index-<ver>.html (fresh names!)
4. upload 4 files (js, css, tmp-index, sw.js) -> commit summary via form-input -> commit
5. edit index.html in place (raw tmp-index fetch + selectAll + insertText) -> commit twice
6. wait ~75s -> live page: SD_VERSION, 0 errors, sw.js?v=<ver>

## 30 Dec 04:54 IST - v1.50.0 live
- Print preview / page break (Drawer > Print preview): table + dashed page break lines + "X x Y = N page", Print button.
- Guards: cell 32,767 char limit (kaat kar toast), bada selection message, storage 3.5MB warning.
- sw.js repo me "sw (2).js" duplicate bana (upload dedupe) - sw.js ko editor se in-place 1.50.0 kiya. Aage sw.js ko EDIT se hi badalna, upload se nahi.
- 389: WORK 339 / PARTIAL 28 / MISSING 22.

## 30 Dec 04:59 IST - v1.51.0 live (drawer 81)
- Data bar (Drawer > Data bar): chune hue numbers par value ke hisaab se rang ki patti (4 rang), "saari hatao" bhi. paintCell me sh.databars se background-image.
- .xls aur .ods import LIVE test kiya (DataTransfer se file input me daal kar): teeno .xls/.ods/.xlsx theek khulte hain, formula bhi chalta hai (SUM=360). Item 306 -> WORK.
- 389: WORK 340 / PARTIAL 27 / MISSING 23.

## 30 Dec 05:02 IST - v1.52.0 live (drawer 82)
- Colour scale (paintCell me dbr.type==='scale' -> background rgb blend) + Quick analysis (8 chip: sum, chart, rang rule, filter, data bar, colour scale, duplicate, pivot).
- 389: WORK 341 / PARTIAL 26 / MISSING 22.
- Bacha hua MISSING: share/collab 8 (cloud backend), Power Query, Goal Seek, pivot chart/slicer, icon set, split window, table Ctrl+T, page layout view (PARTIAL), chart colours (PARTIAL), .ods test done.

## 30 Dec 05:08 IST - v1.52.1 live (TEXT time bug fix)
- TEXT(0.75,"hh:mm") 18:12 -> 18:00; "h:mm AM/PM" -> 6:00 PM; mm ab minute (time context), AM/PM token, 12-hour h; token compare lowercased both sides.
- Live verify: 6/6 TEXT cases + VLOOKUP/XLOOKUP/SUMIF/COUNTIFS/INDEX-MATCH/IFERROR sab sahi, 0 errors.
- 389: WORK 341 / PARTIAL 26 / MISSING 22.

## 30 Dec 05:12 IST - v1.53.0 live (179 functions) - TEXT rewrite + DAYS360
- excelText poora rewrite: pehle format ko token list me todta hai, phir 'm' ko minute tabhi maanta hai jab h/hh pehle ya s/ss baad me ho (Excel rule). Isse "dd/mm/yyyy hh:mm" me mahina sahi rehta hai.
- Zero pad: TEXT(5,"000") = "005". mmmmm = mahine ka pehla akshar. [$-409] jaise locale token strip ho jaate hain.
- DAYS360(start,end,[european]) naya function.
- Live verify: 9/9 cases OK (dd/mm/yyyy hh:mm, 000, mmmmm, locale token, AM/PM, DAYS360, hh:mm:ss), 0 errors.
- 389: WORK 341 / PARTIAL 26 / MISSING 22.

## STATE (05:14 IST) - sab kuch deployed hai
LIVE v1.53.0, 179 functions, drawer 82, 0 errors, SW cache sheetzy-1.50.0 (functionally fine; agar chaho to sw.js ko editor se 1.53.0 karke commit kar dena - upload se mat karna, "sw (2).js" ban jata hai).
Koi pending build nahi. Repo me cleanup baaki: "sw (2).js", tmp-index-*.html (purane), app-1.2x/1.3x backups (jaan-boojh kar rakhe hain).
Next: 6:30 regression wake, 6:55 final freeze wake, 7:30 final report to main.

## 30 Dec 05:16 IST - v1.53.1 live (REGRESSION FIX)
- "#,##0" (bina decimal) par grouping chhoot gayi thi: mera zero-pad branch /^[0#,]+$/ tha jo "#,##0" ko bhi pakad leta tha. Ab sirf /^0+$/ (pure zeros).
- Live verify: 10/10 TEXT cases OK (1,234,567 / 1,234 / 1,235 / 1,234,567.00 / -1,234.50 / 005 / dd-mm hh:mm / mmmmm / AM-PM / DAYS360), 0 errors.
- Lesson: TEXT me koi bhi naya branch jodne se pehle "#,##0" aur "000" dono test karo.

## v1.58.0 - 30 Dec 2026 06:07 IST
- 13 naye functions: MATCH wildcard (* ?), GEOMEAN, HARMEAN, AVEDEV, DEVSQ, SERIESSUM, ISOWEEKNUM, STDEV.S, STDEV.P, VAR.S, VAR.P, RANK.EQ, MODE.SNGL. Total 191.
- Live verified on deployed build (displayText harness), 0 JS errors.

## v1.59.0 - 30 Dec 2026 06:09 IST
- Mobile 44px: `#menuBtn.icon-btn` aur `.zoom-grp button` 44x44 in @media (max-width:700px) at end of style.css.
- Two-tab warning: `window.addEventListener('storage')` in core.js -> toast 6s "Doosre tab me isi file me badlaav hua hai - reload karo...".
- Chart title in SVG: pie/doughnut branch of showChart ab `chartTexts(...)` call karta hai (bar/line pehle se karta tha).
- Chart options persist: `sheet.chart = {type, r, opts:{title,xTitle,yTitle,labels,trend}}`; `T.restoreChart` opts pass karta hai.
- Chart restore on sheet switch: `App.setSheet` ke end me `if (sheet.chart) setTimeout(Tools.restoreChart, 60)`.
- sw.js CACHE was stuck at sheetzy-1.50.0 (9 versions stale, purane cache kabhi clear nahi hue) -> ab sheetzy-1.59.0. sw.js GitHub editor me hi edit kiya (upload nahi).
- Tests: t19 57/57, t9 19/19, t13 17/17, t22 12/12, toolbar 37. index.html on main 79604 bytes (complete).
- Known limitation (pehle se): array constant `{1,3,5}` formula me #FORMULA! deta hai; range ref theek chalta hai.
- 389 file: WORK 341 / PARTIAL 26 / MISSING 22 (v1.59.0 header).

## v1.60.0 - 30 Dec 2026 06:16 IST
- SERIESSUM scalar coefficient fix: `flat(a[3])` scalar par khaali array deta tha -> ab `flat(Array.isArray(cRaw)?cRaw:[cRaw])`. SERIESSUM(2,1,1,1)=2, (2,0,1,1)=1, (2,2,2,3)=12, range (2,1,1,A1:A3)=14.
- Live verified v1.60.0, index.html 79614 bytes, sw.js cache sheetzy-1.60.0.
- Note: `{1,2}` array constant abhi bhi #FORMULA! (parser limitation, alag item).

## FINAL REGRESSION 30 Dec 06:38 IST - v1.60.0 (live)
- Live SD_VERSION 1.60.0, 0 JS errors, sw.js cache sheetzy-1.60.0, index.html 79614 bytes.
- Toolbar: 31 buttons clicked (6 skipped: download/print/share/open/save/import/export), 0 errors. Drawer: 69 clicked (12 skipped), 0 errors.
- Formulas live: VLOOKUP 20, XLOOKUP 10, SUMIF 40, COUNTIFS 1, INDEX/MATCH 20, TEXT "#,##0.00" 1,234.50, IFERROR "x", SUMPRODUCT 1400, UNIQUE/COUNT 2, FILTER/COUNTA 2, SERIESSUM(2,1,1,1)=2, SERIESSUM(2,0,1,{10,20,30})=170.
- Import: CSV + XLSX (SheetJS-generated blob) via DataTransfer on #fileInput -> no errors. Export: Excel button clicked, no errors.
- Reload persistence: A25 "PERSIST-TEST", =1+2 -> 3, =SUM(B20:B22) -> 60 sab bache.
- Gotcha for future live harnesses: sample sheet "Kaam ki list" has rows=30 cols=5. setRaw beyond rows/cols silently drops (getCell null) -> formulas read ''. Test rows <= 30.
- Gotcha 2: #SPILL! milta hai jab spill target me pehle se data ho (sahi behaviour). Test se pehle poora target range clear karo, sirf top-left cell nahi.
- Verdict: koi breakage nahi. Freeze tak koi code change nahi.

## PARTIAL->WORK batches (Gopal ka naya order, 30 Dec ~8:52 AM)
Freeze khol diya. Batch-wise deploy. 389 file abhi purane status par hai - batches ke baad gen389.py ke S{} map me update karna hai.

### v1.61.0 - 08:57 IST
4 (header drag select), 12 (border sides: top/bottom/left/right/outline/topbottom/leftright via st.bdS), 28+30 (dec picker 0-4 -> st.dec), 29 (percent default 0 decimals), 32 (date formats st.dateFmt: dmy/dmmmy/dmmmyy/day), 38 (accounting), 59 (Ctrl+` showFormulas), 212 (quickTotal in sheetbar), 251 (sheet tab drag), 258 (F5/Ctrl+G), 374 (dark mode OS follow: html[data-dark], szy_dark auto/on/off), 378 (label 12px easy mode bhi), 380 (themes teal/blue/violet: html[data-theme], szy_theme), 4.
Gotcha: App.sel keys are r,c,r2,c2 (NOT c1) - quick total bug isi se tha.
Theme apply call tools.js ke IIFE ke andar hona chahiye (bahar rakha to "T is not defined").

### v1.62.0 - 09:02 IST
61 (formula arg hint: T.ARG_HINTS + T.updateFnHint + #fnHint div, formulaInput aur cellEditor ke input par), 197 (date range filter: filter.dateFrom/dateTo serials, applyFilter me), 207 (icon sets: databars type 'icons', shape tri/circle/arrow, background-image SVG data URI + padding-left 17px), 205 (T.subtotalInsert: group by first column, SUM rows, bold "Jod: <key>").
Gotcha: tools3.js me do IIFE hain - naya code aakhri `})();` se pehle daalna.
Gotcha: subtotal me numeric detect raw se karo, App.valueOf se nahi (cache stale hota hai).

### v1.63.0 - 09:05 IST
233 (chart palettes teal/bright/muted/warm, opts.pal, chartDialog chips), 235 (chartPrint: iframe me SVG print), 362 (srLive aria-live + announceSel + colhead aria-label), 247 (+R / +C buttons sheetbar), 352 (calcMode auto/manual + F9 force recalc).

### Abhi bacha (agle batch ke liye)
229 (ek sheet me kai chart - sheet.chart single object hai, charts[] array chahiye), 204 (row group/outline), 269 (drag karke cell move), 326 (split window), 327 (page layout view), 3 (Ctrl+click multi-select), 325 (freeze dono - code me hai, live test karke WORK mark karna).
NAHI hoga: 318 (Google Sheets direct import - server chahiye), 55 (purana CSE array formula).
Tests: t23 26/26 (v1.61 features), t24 13/13 (v1.62), t25 12/13 (1 fail = meri galat expectation), t19 57/57, t22 12/12.

### v1.64.0 - 09:10 IST
204 (rows group/outline: sh.groups[{r1,r2,collapsed}], row header me .grp-btn +/-, T.groupRows/T.toggleGroup, hiddenRows se collapse), 327 (page layout view: body.pagelayout + CSS repeating-linear-gradient page seema, T.pageLayoutToggle, szy_pagelayout save).
Test t26 8/8. Live verified: grpBtn, collapsed, pageLayout sab true.
Ab bacha: 3 (Ctrl+click multi-select), 229 (kai chart), 269 (drag move), 326 (split window), 40/55/318 (nahi hoga).

### v1.65.0 - 11:04 IST
3 (Ctrl+click multi-select: App.sels[] extra ranges, App.ranges(), eachSelected sab ranges par, Shift+click extend via setSel(...,true), Escape clears), 269 (T.moveSelection(from,dr,dc): data+style shift, live drag handler selection border se; fill-handle corner chhod diya).

### v1.66.0 - 11:08 IST
229 (multi-chart: sheet.charts[] array, App.chartIdx, chartData(rgIn), renderChartTabs panel me chips + "+ Naya chart", T.restoreChart(idx), purana sheet.chart migrate).
Test t29 7/8 (1 fail = JSON key order).
NAHI hua: 326 split window - grid ek hi scroller + ek hi App.tds par bana hai; do azaad scroll wale viewport ke liye renderer refactor chahiye. Aadha nahi chhoda.

### v1.67.0 - 11:13 IST
177 (ISFORMULA: engine call-special-case, ctx.getRaw se raw '=' check; FUNCS me fallback false), 222 (hist/waterfall/funnel chart branches showChart me, chartDialog chips).

### v1.68.0 - 11:17 IST
203 (T.goalSeek dialog + T.runGoalSeek secant solver 80 iter, tol 1e-4, fail par purana value restore), 211 (pivot chart: T._chartData/_showChart wrappers tools2 me, makePivot(...,withChart) + dialog checkbox, T.makeChartFromRange, T.pivotChartCurrent).
Test t31 8/8, t30 11/11, t19 57/57.
Ab bacha: 40, 55, 318 (PARTIAL) + 12 MISSING (sab server/cloud ya bada refactor).

### v1.69.0 - 11:23 IST
317 (password .szy: Web Crypto PBKDF2 150k + AES-GCM 256; T._encryptJson/T._decryptJson helpers, T.saveSZYEnc modal, open me "format":"szy-enc" detect -> T.openEncrypted -> T._applyBookPayload; book-load logic tools2 me _applyBookPayload me extract kiya), 209 (T.dataImportDialog: CSV/JSON paste/file, trim/dropEmpty/dedupe/case/find-replace, cursor se insert), 40 (fmtGeneral: 15 significant digits via toPrecision(15), bade integer >=1e15 scientific 1.1259E+15; 0.1+0.2 -> 0.3, 1/3 -> 0.333333333333333).
Test t32 14/14, t19 57/57, t23 26/26, t30 11/11, t31 8/8. Live: encrypt roundtrip ok, wrong password rejected.
Bacha: 55 (CSE array), 318 (Google Sheets import) PARTIAL; MISSING 316 cloud file, 326 split, 338-347 server wale.

### v1.70.0 - 11:28 IST
Main ke 2 formatting nits: fmtGeneral ab mantissa ke trailing zero hataata hai aur exponent 2 digit pad karta hai.
- 1e15 -> "1E+15", 1e-7 -> "1E-07", 1e-10 -> "1E-10", 2^50 -> "1.1259E+15", 999999999999999*10 -> "1E+16", 0.1+0.2 -> "0.3", 1/3 -> "0.333333333333333".
- Rule: integer <1e15 -> plain; integer >=1e15 -> toExponential(4); chhota/bada non-integer -> toExponential(14); warna toPrecision(15). Exponent format mantissa trim + 'E' + sign + 2-digit.
Test t32 18/18, t19 57/57, t23 26/26. Live verified.

### v1.71.0 - 14:54 IST (Gopal ke 8 bug, item 1+2)
1: rewriteRefs ab sheet-aware (Sheet2!A3 sirf tab shift jab usi sheet me insert ho), insert/delete row+col chaaron me.
2: shiftSheetRanges (hiddenRows/Cols, validations, cf ranges) + shiftNamedRanges (book.names) insert/delete par.
GADBAD: index.html edit me GitHub API base64 ko atob() se seedha daala -> poora Hindi Latin-1 ban gaya (~1 min site tooti). FIX: TextDecoder('utf-8').decode(bytes) se decode karo. Aage se fetch ki length + version + 'आसान' check ke baad hi insert.

### v1.72.0 - 14:59 IST (items 3-8)
3: NETWORKDAYS/WORKDAY holidays (holidaySerials helper, range/array/scalar). DATE(2027,1,4)=46391.
4: filter me 500 cap hataya + search box (#filterSearch).
5: .szy error Hinglish (JSON parse fail -> "ye file .szy jaisi nahi lagti...").
6: Shift+Home / Shift+End range extend.
7: App.setTyped - "5%" -> 0.05 + percent format, "12-03-2027" -> serial + date format (commitEdit aur formula bar dono).
8: fillSeries rewrite - numeric float rounding, Mon/Jan/Item1 text series, upar/baayein fill (pointerup target min/max).

### v1.73.0 - 15:04 IST
Currency minus: '-₹1,234.50' (pehle '₹-1,234.50').
Re-tests pass on live: Hindi (LEN 13), currency minus, accounting, big numbers, undo (53->3), CSV roundtrip (comma+Hindi+number), template, zoom buttons (100->110->100), pinch (200%), Ctrl+click add/remove + Shift+click extend with PointerEvent on real td.
GOTCHA: live harness me pehle bada sheet banao (rows/cols chhote hote hain) warna setRaw chupchap drop hota hai aur test jhoothe fail dete hain.
