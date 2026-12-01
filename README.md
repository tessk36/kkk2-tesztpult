# KKK2 eVÁM TesztPult

Webes felület vámos XML-ek beküldésére **kizárólag a NAV KKK2 ügyfél-tesztkörnyezetébe**. Kezeli a teszteseteket, a regressziós futásokat, a válaszok letöltését és kiértékelését, a jegyzőkönyvet, a Teendőket és a terheléses tesztet. Netlify-on fut: a felület statikus oldal, a NAV-hoz és a Geminihez a Netlify-függvények kapcsolódnak.

A felület két módban működik:

- **Élő mód.** Ha a függvények elérhetők és be vagy lépve, a felület a NAV tesztkörnyezetével dolgozik.
- **Demó mód.** Ha a felületet szerver nélkül nyitod meg, szimulációval fut. A bal oldali sávban látszik, melyik mód aktív.

## Biztonság

- **Tesztzár.** Az egyetlen engedélyezett végpont a `https://kkk.nav.gov.hu/teszt/2/ws/users/messagehandler.asmx`. Más címet a szerver nem fogad el, akkor sem, ha a `KKK2_ENDPOINT` változóban más szerepel. Ha a NAV 507-es hibát ad (éles felhasználó a teszten), a futás leáll.
- **Titkok.** A KKK2-jelszavak és a Gemini-kulcs csak a Netlify környezeti változóiban vannak. A böngészőbe, a naplóba és a válaszokba nem kerülnek ki. A naplóíró a jelszó- és kulcsmintákat kitakarja.
- **Belépés.** Minden `/api` hívás belépést kér: `APP_PASSWORD` és egy aláírt, HttpOnly, Secure süti, 12 óra érvényességgel.
- **XSD-kapu.** Csak sémahelyes XML megy ki. Kivétel a szándékosan sémahibás negatív eset (NEG-08).
- **Tanúsítvány nem kell.** A vámos beküldés felhasználónévvel és jelszóval megy (Basic). A robot ZIP-jében lévő `.pfx` fájlokat ne töltsd fel ide.

## Telepítés

1. Tedd fel a mappát egy GitHub-tárolóba, és a Netlify-on válaszd az *Add new site → Import an existing project* lehetőséget. Vagy a Netlify CLI-vel: `npm i -g netlify-cli`, majd `netlify deploy --build --prod`.
2. A build parancs (`node scripts/build.mjs`) és a `public` mappa a `netlify.toml`-ban be van állítva.
3. Állítsd be a környezeti változókat (*Site configuration → Environment variables*). A titkokat jelöld *Secret*-nek.

| Változó | Kötelező | Leírás |
|---|---|---|
| `APP_PASSWORD` | igen | A felület belépési jelszava. |
| `SESSION_SECRET` | igen | Legalább 32 karakteres véletlen szöveg a süti aláírásához (pl. `openssl rand -hex 32`). |
| `KKK2_PASS_<felhasználó>` | igen | Profilonként a KKK2-jelszó, pl. `KKK2_PASS_106064`. |
| `KKK2_PROFILES` | nem | Profilok JSON-ban. Alapból minden csatorna (AES, AIS, EVAM) a robot `106064`-es felhasználójával, `HU0001087662` megbízói EORI-val. |
| `KKK2_ENDPOINT` | nem | Csak a tesztcím lehet; elhagyható. |
| `GEMINI_API_KEY` | nem | Kell az AI-értékeléshez és az AI-s számlakezeléshez. |
| `POLL_MODE` | nem | `always`: a percenkénti letöltés mindig fut. Alapból csak a tesztpult saját beküldése után fut (`POLL_WINDOW_H` óráig, alap 6), mert a letöltött üzenet a NAV-nál törlődik, és a közös felhasználó (pl. a robot) elől is eltűnne. |
| `MCP_TOKEN` | nem | Bekapcsolja az MCP-szervert (`/mcp`) AI-kliensekhez; legalább 32 véletlen karakter. Kliens: `Authorization: Bearer <token>`, vagy claude.ai egyéni connectorhoz a `/mcp/<token>` cím. |
| `GEMINI_MODELS` | nem | Saját modellsorrend vesszővel elválasztva. Alapból költség szerint, a legolcsóbb elöl: `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.8-flash`, `gemini-3.6-flash`. Drágább modell (pl. `gemini-4-hydrogen`) csak akkor kerül sorra, ha itt megadod. Ha egy modell nem érhető el vagy nem válaszol, a következő jön. |
| `GEMINI_MODEL` | nem | Ha megadod, ez a modell kerül a sorrend elejére. Elavult (1.x, 2.x) modellt figyelmen kívül hagy. |
| `GEMINI_TIMEOUT_MS` | nem | Egy modellre várt idő ezredmásodpercben (alap: 180000). Az AI-hívás háttérfüggvényben fut, így a 10 mp-es korlát nem vonatkozik rá. |
| `OPENINF_MCP_URL` | nem | Az AI-segéd által használt NAV-tudásbázis MCP-címe (alap: `https://openinfnav.netlify.app/mcp`, token nélkül). |
| `SEND_GAP_MS` | nem | Szünet két beküldés között ezredmásodpercben (alap: 400). |

4. Az első lépések telepítés után:
   1. Lépj be a felületre.
   2. A Beállításokban futtasd a *Kapcsolatteszt*-et. Minden profilnál „rendben” kell legyen.
   3. Küldj be egy esetet a *Számlából XML* oldalon a *Küldés most* gombbal, és nézd meg a Naplóban a nyugtákat.
   4. Indíts egy 10 esetes regressziós futást.

Az ütemezett függvények (percenkénti letöltés, ötpercenkénti ütemező) csak a publikált élesítésen futnak, előnézeti deployon nem.

## Felépítés

```
public/index.html              a kész felület (a build állítja elő)
src/index.html                 a felület forrása (tesztesetek, elvárások, XML-generálás, jegyzőkönyv)
src/live.js                    élő mód: bekötés az /api-ra
src/templates.js               AES- és H7-sablon a robot minta-XML-jeiből (anonimizált tesztügyfelek)
netlify/functions/
  api-login.mjs                belépés, kilépés
  api-status.mjs               állapot: tesztzár, profilok (jelszó nélkül), Gemini
  api-connection.mjs           KKK2 ConnectionTest profilonként
  api-validate.mjs             XSD-ellenőrzés (AES 1.10, AIS 1.7, eKER 1.10, VPEnvelope)
  api-send.mjs                 egy XML azonnali beküldése
  api-runs.mjs                 futás létrehozása, listája, állapota
  run-worker-background.mjs    háttér-beküldő (15 perces korlát, folytatja magát)
  poll.mjs                     percenkénti Download → hozzárendelés → Delete (60 mp-es szabály)
  scheduler.mjs                ötpercenként: ütemezett regresszió, terheléses kötegek
  api-schedules.mjs            ütemezés és terheléses teszt beállítása (max. 500 000 db)
  api-misc.mjs                 napló, Teendők, ellenőri döntések
  api-ai.mjs                   Gemini: kulcsellenőrzés, jegyzőkönyvi értékelés, számla-kiolvasás/-generálás
  lib/                         KKK2 SOAP-kliens, válaszfeldolgozás, tár, napló, sablonok
  schemas/                     a NAV által közzétett XSD-k
test/                          helyi tesztek (a NAV-végpontot a tesztfolyamaton belül utánozzák)
```

Az adatok tárolása Netlify Blobs-ban történik. Ezek a futások, a beküldött XML-ek, a nyers és a feldolgozott válaszok, a napló, a Teendők és az ellenőri döntések.

**A válaszok hozzárendelése.** A letöltött üzenetet a tesztpult a boríték `RelatesTo` mezője alapján köti a beküldéshez. Ha ez hiányzik, LRN, majd MRN alapján. A kiértékelés a felületen fut, az esetek elvárt láncával összevetve. A CCH10-nél a `dutyAmount` mezőt (vám összesen, 100 Ft-ra kerekítve) és a `taxAmount` mezőt (áfa) veti össze az elvárttal, tűréssel.

## Helyi fejlesztés

```
npm install
npm test          # függvény- és felületi tesztek, valódi NAV-hívás nélkül
npm run build     # public/index.html újraépítése
netlify dev       # helyi futtatás (Netlify CLI)
```

## Ismert korlátok és nyitott kérdések

- **NAV-elérés a Netlify-ról.** Ki kell próbálni, hogy a NAV tesztkörnyezete fogad-e kérést a Netlify (AWS) IP-címeiről. Ha IP-szűrés van, a Kapcsolatteszt hálózati hibát ad.
- **AES-P02 (CC615C).** A robot mintája az AES 1.10 XSD szerint hibás, ezért élő módban kimarad. Javított sablon kell hozzá.
- **H7-sablon.** 2021-es mintából készült. A 2026.11.01-től kötelező termékazonosítók (C127/C128/C129 vagy Y081) nincsenek benne, ezért az első valódi futás elutasítást hozhat. Ezt a sablonban pótolni kell.
- **CCH46 (AES) és IM483 (H7) válasz.** Vázlat, a sémán nincs végigellenőrizve. A CC446 és a CCH07 sémahelyes.
- **AIS-P06 és NEG-12.** Az okmánybekérésre (CC460) adott választ a Teendők oldalon kell elküldeni. Automatikus válasz még nincs.
- **NEG-11, NEG-13, NEG-14.** A pontos NAV-hibakódot az első valódi futás rögzíti, utána érdemes beírni az elvárásokba.
- **EU TARIC.** Gépi lekérdezést nem enged. Eltérésnél a felület a lekérdezés linkjét adja, az ellenőr kézzel nézi meg.
- **AIS-P07.** Az amerikai kerékpár 0%-os preferenciája (U190) az EU TARIC szerint 2026.11.30-án lejár. December 1-jétől az elvárás 14%.
- **Időkorlátok.** A Netlify szinkron függvényei 10 másodpercig, a háttérfüggvények 15 percig, az ütemezettek 30 másodpercig futhatnak. A nagy terhelést ezért kötegekben, ötpercenként indítja az ütemező.

## AI-segéd

A jobb felső sarokban (mobilon jobb alul) lévő **✦ AI-segéd** gomb, vagy az Alt+A billentyű nyitja meg. A segéd a Gemini-vel dolgozik (a Beállításokban megadott kulcs és költség szerinti modellsorrend), és ismeri az aktuális oldalt: az Egyedi teszt és az XML oldal XML-jét csatolja (kikapcsolható), valamint az oldalon látható állapotot.

Eszközei: a tesztpult olvasó funkciói (állapot, bejövő üzenetek, üzenet GUID-ra, napló, futások, teendők, XML-minta, XSD-ellenőrzés) és az openinfnav NAV-tudásbázis (keresés, dokumentum, sémajegyzék, törzsadat, árfolyam). A NAV felé semmit nem küld: XML-t csak javasol; a javaslatot a felhasználó betöltheti az Egyedi tesztbe, vagy a „Jóváhagyom és beküldöm” gombbal (két kattintás) beküldheti a tesztkörnyezetbe. Minden kérés `[AI] Segéd` sorral kerül a naplóba (oldal, modell, használt eszközök; a kérdés szövege nem).
