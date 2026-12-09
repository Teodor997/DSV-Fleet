# DSV Fleet – instalare

Aplicație web pentru evidența mașinilor de transport personal: mașini, șoferi, pasageri, rute pe hartă cu kilometri estimați, ITP, kilometri reali și alimentări. Aceeași rețetă ca la Pontaj TC: GitHub Pages + Firebase (plan gratuit Spark).

## 0. Probă pe calculator (fără nimic instalat)

Dublu-click pe `index.html`. Cât timp `config.js` nu are cheia Firebase, aplicația pornește în **mod demo**, cu date de probă păstrate doar în browserul respectiv.
PIN-uri demo: Administrator 1234 · Operator LCW 1111 · Vizualizare 2222.

Deschisă direct din fișier, aplicația poate rămâne fără fundalul hărții (serverul de hartă cere ca cererile să vină de pe un site). Rutele, punctele și kilometrii funcționează oricum; fundalul apare normal după publicarea pe GitHub Pages.

## 1. Firebase

1. Consola Firebase → **Add project** (ex. `dsv-fleet`), plan Spark. Dacă apare din nou limita de proiecte, aplicația poate sta și într-un proiect existent care nu are deja o bază Firestore folosită de altă aplicație.
2. **Build → Firestore Database → Create database** → *production mode* → locație din Europa (ex. `eur3`).
3. Fila **Rules** → șterge tot, lipește conținutul fișierului `firestore.rules` → **Publish**.
4. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable**.
5. **Project settings → Your apps → Web (`</>`)** → înregistrează aplicația → copiază obiectul `firebaseConfig` în `config.js` (în locul câmpurilor goale).

## 2. GitHub Pages

1. Repo nou (ex. `CIPCRS/dsv-fleet`), public. Urcă tot conținutul acestui folder (inclusiv `vendor/`).
2. **Settings → Pages → Branch: main / root → Save**. Adresa va fi `https://cipcrs.github.io/dsv-fleet/`.
3. În Firebase: **Authentication → Settings → Authorized domains → Add domain** → `cipcrs.github.io`.

## 3. Prima pornire

1. Deschide adresa. Apare „Prima pornire" → creezi contul de administrator (nume + PIN de 4–6 cifre). Fă acest pas imediat după publicare: până atunci, oricine deschide adresa ar putea crea administratorul.
2. **Setări**:
   - **Depozit** – dă click pe hartă în locul depozitului (destinația rutelor) și pune-i numele (ex. DBS).
   - **Proiecte** – codurile separate prin virgulă (implicit ADR, LCW, TC).
   - **Zile lucrătoare pe an** – folosite la km estimați (implicit 250).
   - **Cheie openrouteservice** – vezi pasul 4.
3. **Utilizatori** – adaugi colegii, cu rol și, dacă e cazul, proiectele pe care le văd.

## 4. Cheia pentru calculul rutelor (gratuită)

Cont gratuit pe openrouteservice.org → Dashboard → creezi un API key (plan Standard) → îl lipești în **Setări → Cheie openrouteservice**. Cheia se păstrează în baza de date, nu în codul public de pe GitHub.

Fără cheie, aplicația folosește un server public de probă (fără nicio garanție că răspunde); dacă nici acela nu răspunde, afișează o estimare în linie dreaptă × 1,3, marcată ca atare, și se poate apăsa „Recalculează" mai târziu.

## Roluri

| Rol | Ce poate |
|---|---|
| Administrator | Tot: toate proiectele, utilizatori, setări, ștergere mașini |
| Operator | Adaugă și modifică mașini, pasageri, rute și citiri de km în proiectele lui |
| Vizualizare | Doar citește, în proiectele lui |

Fără niciun proiect bifat, utilizatorul vede toate proiectele. Limitarea pe proiect și rolurile sunt verificate și de regulile Firestore, nu doar de interfață.

## Cum se lucrează cu rutele

- În fișa mașinii, fiecare pasager are localitatea din care urcă. „＋ Altă localitate…" adaugă localitatea și ca oprire în rută.
- La scoaterea unui pasager, dacă oprirea lui rămâne fără nimeni, aplicația întreabă dacă o scoate din rută.
- Opririle se reordonează cu ▲ ▼, „Ordine optimă" le pune în ordinea cea mai scurtă (depozitul rămâne la capăt), iar punctele se pot trage pe hartă pentru poziția exactă.
- Localitățile care lipsesc din listă se adaugă cu „+ Punct de pe hartă".
- Km pe an = km pe cursă × curse pe zi × zile lucrătoare pe an. O cursă este o parcurgere a traseului (dus = 1, dus-întors = 2, două ture dus-întors = 4).

## Limitele planurilor gratuite

- **Firestore (Spark)**: 50.000 citiri și 20.000 scrieri pe zi, 1 GiB stocare. O deschidere a aplicației citește câte un document pe mașină și pe citire de km din ultimele 120 de zile (constanta `LOG_DAYS` din `data.js`). La 20 de mașini, cu 2 citiri pe săptămână fiecare, înseamnă cam 700 de citiri la o deschidere, deci loc pentru aproximativ 70 de deschideri pe zi. Citirile mai vechi rămân în baza de date, doar nu se mai încarcă.
- **openrouteservice (plan Standard gratuit)**: 2.000 de calcule de rută pe zi, 40 pe minut. Aplicația face un calcul doar când se schimbă opririle unei rute.
- **Hartă (OpenStreetMap)**: plăcile de hartă sunt gratuite pentru folosire redusă, de birou; nu sunt făcute pentru trafic mare.
- **GitHub Pages**: aplicația are în jur de 1,3 MB, fără probleme de spațiu.

## De știut

- Autentificarea cu nume + PIN este potrivită pentru o unealtă internă, nu este o protecție puternică: numele utilizatorilor apar pe ecranul de intrare pentru oricine are adresa, iar un PIN de 4 cifre poate fi ghicit prin încercări. Folosește PIN-uri de 6 cifre pentru administratori și nu publica adresa.
- Aplicația nu trimite emailuri (nu se poate pe planul gratuit). Alertele ITP se văd colorat în tabel și în caseta „ITP de urmărit"; alerta pe email rămâne cea din Power Automate, cât timp lista SharePoint este ținută la zi.
- La mutarea unei mașini în alt proiect, citirile ei vechi de km rămân în proiectul în care au fost introduse.

## Surse de date

- Localități și coordonate: `catalin87/baza-de-date-localitati-romania` (GitHub), 13.850 de localități.
- Hartă: © contribuitorii OpenStreetMap. Bibliotecă hartă: Leaflet.
