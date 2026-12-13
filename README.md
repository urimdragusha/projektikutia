# SEMS — Hyrje me portofol (pa fjalëkalim)
### Ethereum Smart Contract · SIWE · *BlockJump 2026*

SEMS është një Proof of Concept për një portal akademik **pa fjalëkalime**. Identiteti yt është çelësi privat
në portofol. Roli yt (**student** ose **profesor**) jeton në kontratën `ChainAuth.sol` në Sepolia.
Serveri nuk ruan asnjë fjalëkalim dhe **e rilexon rolin nga blockchain-i në çdo kërkesë**: nëse roli hiqet,
edhe sesioni aktiv ndërpritet menjëherë.

- **Studenti** sheh notat e veta, vijueshmërinë e orëve dhe paraqet/anulon provimet e afatit.
- **Profesori** vendos nota 5–10 (vetëm për ata që e kanë paraqitur provimin) dhe mban vijueshmërinë e orëve. **Çdo notë nënshkruhet me portofolin e tij (EIP-712)**, regjistrohet si **TAR në Compellio Registry API** (ndryshimi = version i ri) dhe hash-i i saj ankorohet në Sepolia.
- **Studenti** ka edhe **Transkriptën**: tabela e notave me profesorin që e nënshkroi secilën, grafiku i notave dhe historia e ndryshimeve me arsye (mund të printohet/ruhet si PDF).
- **Notat nuk ndryshohen në heshtje:** çdo ndryshim kërkon **arsye**, nënshkruhet dhe ankorohet si version i ri i lidhur me paraprakun. **Vijueshmëria kyçet** me mbylljen e orës dhe nuk ndryshohet më nga askush.
- **Kushdo** (punëdhënës, fakultet tjetër) verifikon një notë pa u kyçur, me link ose QR nga studenti (`/?verify=…`).
- Nuk ka rol admin në portal. Rolet i cakton vetëm `owner` i kontratës (nga Remix).

```
/contracts   ChainAuth.sol (Solidity ^0.8.20)
/backend     Node.js · Express 5 · Ethers v6 · JWT në cookie HttpOnly · teste node:test
/frontend    React · Vite · Tailwind CSS · Ethers v6
/registry    docker-compose.yml i Compellio Registry API (DCAP.Web + Anvil) për nisje lokale
```

---

## 🇬🇧 Quick start (English, for the jury)

SEMS-ChainAuth is a passwordless academic portal (BlockJump 2026, Challenge 3 – Cybersecurity). Login is a wallet signature (SIWE), roles live in the `ChainAuth.sol` contract, and **every grade is signed by the professor (EIP-712) and registered as a TAR in the Compellio Registry API**; a changed grade needs a reason and becomes a new TAR version. Anyone can verify a grade without logging in.

1. Install **Node.js LTS** and **Docker Desktop**, open Docker Desktop and wait for *Engine running*.
2. Windows: double-click **`start.bat`**. It installs packages, creates `backend/.env`, starts the local Compellio Registry (`registry/docker-compose.yml`: `ghcr.io/compellio/dcap-web` + Anvil), the backend (port 4000) and the frontend, and opens **http://localhost:5173**. macOS/Linux: see *Nisja manuale* below. The backend window must print `Compellio Registry (LIVE)`; without Docker it falls back to a simulated registry and grades show "(mock)".
3. Demo flow: **Demo si student** → *Provimet* → **Paraqit** "Programimi për rrjete" → **Dil** → **Demo si profesor** → choose a grade → **Nënshkruaj & ruaj** (shows *Compellio TAR v1*) → change it with a reason (*TAR v2*) → **Dil** → **Demo si student** → **Ndaj / QR** → open the link in a private window: **"Nota është e verifikuar"** (grade verified). Editing the grade inside the link makes verification fail.
4. Tests: `cd backend && npm install && npm test` (54 tests). Against the real Registry: `docker compose -f registry/docker-compose.yml up -d`, then `COMPELLIO_LIVE_URL=http://localhost:8080 npm run test:live`.
5. MetaMask login with the jury wallet: see *Për jurinë* below (the private key is sent in the submission form, not stored in the repo). Stop everything with **`stop.bat`**.

---

## ▶ Nisja me një klik (Windows)

> Kërkohet vetëm **Node.js LTS** (https://nodejs.org). MetaMask nuk është i nevojshëm për demo.

| Skedari | Çfarë bën |
|---|---|
| **`start.bat`** | Herën e parë instalon paketat dhe krijon `backend\.env` në modalitetin DEMO. Nis backend-in (4000) dhe frontend-in (5173) dhe hap **http://localhost:5173**. |
| **`stop.bat`** | Ndal të dy serverat. |

## Portofolat demo

Në faqen e hyrjes ka dy butona: **Hyr si student** dhe **Hyr si profesor**. Secili përdor një portofol demo
(çelësat janë te `frontend/src/lib/demoWallets.js`). Mesazhi SIWE nënshkruhet në shfletues
dhe serveri e verifikon saktësisht si një nënshkrim nga MetaMask, pastaj pyet kontratën për rolin.

| Roli | Adresa |
|---|---|
| Student (Arbër Krasniqi) | `0xFD2754e8FaC508930182518B0C9Dd7dD9c2A7ae1` |
| Student (Urim Dragusha, **MetaMask personal**, hyn me *Hyr me MetaMask*) | `0xa9D536a9AbdE1dd387150dC47Be54c59075eAa0E` — notat *Internet of Things* 10 dhe *Procesimi i sinjaleve dhe sistemet* 9 nga profesorët e atyre lëndëve, *Programimi për rrjete* e paraqet vetë |
| Profesor (Programimi për rrjete) | `0x1688dEB6e754284e2304f15a7557d86Cd8F9394c` |

> Këta çelësa janë publikë. Përdori vetëm për demonstrim. Për t'i fshehur butonat: `VITE_DEMO_WALLETS=false` në `frontend/.env`.

**Skenari i shkurtër:** hyr si student → *Provimet* → paraqit *Programimi për rrjete* → dil → hyr si profesor →
vendos notën për *Arbër Krasniqi* (nënshkruhet automatikisht me portofolin demo) → shfaqet *Compellio TAR v1* → ndrysho notën me arsye → *Compellio TAR v2* →
dil → hyr si student → nota shfaqet me adresën e profesorit dhe shenjat *Ankoruar* dhe *Compellio TAR* → **Ndaj / QR** → hap linkun në një dritare private: faqja e verifikimit tregon **Nota është e verifikuar**.

Për të hyrë me **MetaMask-un tënd**, shto adresën te `backend\.env` (`MOCK_STUDENTS=` ose `MOCK_PROFESSORS=`) dhe
rinis me `stop.bat` / `start.bat`. Një student i ri merr automatikisht një dosje bosh.

## 🧑‍⚖️ Për jurinë — hyrja me MetaMask si student

Përveç butonave demo, hyrja mund të provohet me një portofol të vërtetë në **MetaMask**. Për këtë kemi krijuar
një portofol **vetëm për jurinë** (pa asnjë mjet financiar, përdoret vetëm për testim):

| | |
|---|---|
| Studenti | **Urim Dragusha** (indeksi 2024-0163) |
| Adresa | `0xa9D536a9AbdE1dd387150dC47Be54c59075eAa0E` |
| Çelësi privat | dërgohet te formulari i dorëzimit (nuk ruhet në repo) |

1. Nis projektin me `start.bat`, me **Docker Desktop** të hapur, që notat të regjistrohen në Compellio Registry-n e vërtetë.
2. Në MetaMask: **Add account or hardware wallet → Import account → Private key** dhe ngjit çelësin privat.
3. Zgjidh rrjetin **Sepolia** në MetaMask. Kërkohet vetëm për hyrjen; nuk paguhet gas.
4. Hap **http://localhost:5173** → **Hyr me MetaMask** → nënshkruaj mesazhin (SIWE, pa fjalëkalim, pa transaksion).
5. Hyn si **Urim Dragusha**: notat **Internet of Things 10** dhe **Procesimi i sinjaleve dhe sistemet 9** janë vendosur dhe nënshkruar nga profesorët e atyre lëndëve dhe
   shfaqen si **Compellio TAR v1**. *Programimi për rrjete* mund ta paraqesësh te *Provimet*, pastaj ta notosh me butonin
   **Demo si profesor** dhe ta verifikosh me **Ndaj / QR**.

Adresa është e regjistruar si student në konfigurimin demo (`backend/src/demoWallets.js`), prandaj nuk kërkohet asnjë
ndryshim te `.env`.

---

## Si funksionon hyrja

```
Frontend (portofoli)                    Backend                              ChainAuth (Sepolia)
 (1) adresa e portofolit
 (2) GET /api/auth/nonce/:addr ───────► nonce = randomBytes(16), TTL 5 min
     ◄──────── mesazh SIWE (domain, adresa, chainId, nonce, skadimi)
     kontroll anti-phishing i domain-it
 (3) nënshkrim EIP-191 (pa gas)
     POST /api/auth/verify ───────────► nonce fshihet menjëherë (përdorim i vetëm)
                                         verifyMessage() == adresa?
 (4)                                     getRole(adresa) ─────────────────────► view call
     ◄──────── cookie HttpOnly; SameSite=Strict  (ose 401 / 403)

Çdo kërkesë:  JWT ✔ → jti jo i revokuar ✔ → getRole() LIVE ✔ → veprimi
```

| Kërcënimi | Mbrojtja |
|---|---|
| Vjedhje fjalëkalimi | Nuk ka fjalëkalim — nënshkrim ECDSA me çelësin e portofolit. |
| Phishing | Mesazh SIWE (EIP-4361) i lidhur me domain-in, Chain ID dhe nonce; klienti dhe serveri e kontrollojnë. |
| Replay | Nonce 16-byte, skadon pas 5 min, fshihet para verifikimit. |
| Vjedhje sesioni | JWT 15 min vetëm në cookie `HttpOnly`, `SameSite=Strict`; logout e vendos `jti` në listën e zezë. |
| Qasje pas largimit | Roli rilexohet nga kontrata në çdo kërkesë; `setRole(adresa, 0)` e mbyll sesionin. |
| RPC jashtë funksionit | Fail-closed: `503`, kurrë "lejo". |
| HTTP | `helmet`, CORS vetëm për `FRONTEND_URL`, JSON i detyrueshëm për POST, limit 10 KB, rate-limit. |

---

## Nota e nënshkruar (EIP-712) dhe verifikimi publik

```
Profesori                     Backend                                 ChainAuth (Sepolia)
 (1) POST /sems/grade/prepare ─► mesazh Grade{student, courseId, grade, timestamp} (domain: SEMS ChainAuth, chainId, kontrata)
 (2) nënshkrim EIP-712 në portofol (MetaMask e shfaq të strukturuar)
 (3) POST /sems/grade ─────────► rikuperon nënshkruesin == profesori i kyçur ✔, timestamp ≤10 min ✔, digest i pa-përdorur ✔
                                  anchorGrade(digest, nënshkrimi) ───► kontrata rikuperon nënshkruesin, kërkon rol Profesor,
                                                                        ruan VETËM digest + nënshkruesin + kohën
```

- **GDPR:** emri, indeksi dhe nota mbeten jashtë zinxhirit; on-chain shkon vetëm hash-i (`keccak256` EIP-712). Studentët pa portofol përfaqësohen me adresë pseudonim.
- **Ndryshimi i notës:** nota e re është version i ri me `previous` (hash-i i versionit paraprak) dhe `reason` brenda mesazhit të nënshkruar.
  Kontrata e lidh versionin e ri me paraprakun dhe lejon vetëm **një pasardhës** për version, kështu që historia është lineare dhe nuk degëzohet.
  Arsyeja është e angazhuar në hash-in on-chain (teksti i saj ruhet jashtë zinxhirit, në DAR, dhe shfaqet te transkripta dhe te faqja e verifikimit).
  Kredenciali i një versioni të vjetër mbetet `VERIFIED` por shënohet **i zëvendësuar**.
- **Notat e profesorëve të tjerë:** edhe notat fillestare (lëndët e tjera të semestrit V dhe *Programimi për rrjete* e studentëve të tjerë) janë të nënshkruara nga profesorët e lëndëve (çelësa demo të derivuar,
  publikë) dhe regjistrohen si **TAR në Compellio** në nisje të serverit (shenja *Compellio TAR v1*). Në mock ankorohen dhe verifikohen plotësisht; në Sepolia shfaqen të nënshkruara, por nuk ankorohen (ata nuk janë profesorë on-chain).
- **Vijueshmëria e pandryshueshme:** orët e kaluara janë të kyçura; ora e re kyçet me *Mbyll orën & kyç* dhe pas kësaj serveri refuzon çdo ndryshim (`409 ATTENDANCE_LOCKED`).
- **Pafalsifikueshmëri:** nëse administratori i serverit ndryshon një notë, kredenciali i nënshkruar nuk përputhet më me hash-in e ankoruar.
- **Verifikim publik** (`POST /api/verify`, pa sesion): rikupero nënshkruesin nga kredenciali → krahaso me `getAnchor(digest)` në kontratë.
  Statuse: `VERIFIED` (ankoruar nga nënshkruesi), `SIGNED_ONLY` (nënshkrim i vlefshëm, jo i ankoruar), `INVALID`.
  Një notë e ankoruar mbetet `VERIFIED` edhe pas heqjes së rolit të profesorit (ishte profesor në atë moment); faqja tregon *nuk është më profesor*.
- Linku/QR përmban `{ student (adresa), lënda, nota, koha, nënshkrimi }` — jo emrin. Studenti vendos kujt ia jep.

---

## Afati i provimeve dhe ankesat

Afati nuk është vetëm emër: ka data reale dhe serveri i zbaton (jo vetëm UI-ja).

| Faza | Kur | Çfarë lejohet |
|---|---|---|
| **Paraqitja** | deri më `EXAM_REGISTRATION_CLOSES` (parazgjedhja 15.01.2027) | studenti paraqet/anulon provimet; profesori notat |
| **Notimi** | deri më `EXAM_GRADING_CLOSES` (parazgjedhja 10.02.2027) | paraqitja mbyllet (`409 REGISTRATION_CLOSED`); profesori vendos/ndryshon notat me arsye |
| **E mbyllur** | pas mbylljes së notimit | asnjë notë e re as ndryshim (`409 EXAM_PERIOD_CLOSED`) — **përveç përmes një ankese të pranuar** |

**Ankesa:** studenti ankohet për notën brenda `APPEAL_DAYS` ditëve (parazgjedhja 3) nga vendosja e saj (*Notat → Ankohu*).
Profesori e sheh te tabela e notave dhe e **pranon** ose e **refuzon**, gjithmonë me përgjigje. Ankesa e pranuar lejon
një ndryshim të notës (edhe pas mbylljes së afatit), i cili nënshkruhet dhe ankorohet si çdo version tjetër, me arsye
*"Ankesa #N u pranua"*; pastaj ankesa shënohet *e zgjidhur*. Një notë ka vetëm një ankesë; ankesat nuk fshihen,
ruhen në DAR (të enkriptuara) dhe çdo hap shkon në auditLog (`APPEAL_FILED`, `APPEAL_ACCEPTED`, `APPEAL_REJECTED`).

**Demo e afatit të mbyllur:** te `backend\.env` vendos `EXAM_REGISTRATION_CLOSES=2026-12-01T23:59` dhe
`EXAM_GRADING_CLOSES=2026-12-10T23:59`, rinis me `stop.bat` / `start.bat` → profesori nuk mund ta ndryshojë notën
derisa studenti të ankohet dhe ankesa të pranohet.

---

## Compellio Registry API — çdo notë është TAR

SEMS përdor **[Compellio Registry API](https://docs.compellio.com/registry/api/reference)** si regjistër të pandryshueshëm të notave
(`backend/src/services/compellioRegistry.js`).

```
Profesori nënshkruan notën (EIP-712)
   └─► POST /api/sems/grade
         ├─ Compellio: POST /api/v1/TAR            (nota e parë → TAR i ri, version 1)
         │             PUT  /api/v1/TAR/{tarId}    (ndryshim note → version i ri i të njëjtit TAR)
         ├─ ChainAuth: anchorGrade(digest)          (opsionale, Sepolia)
         └─ DAR: ruhet nota + { tarId, receipt, version, checksum }

Verifikuesi (pa kyçje) ─► POST /api/verify
         └─ Compellio: GET /api/v1/TAR/version/{tarId}:{v}  (ose /receipt/{id})
                       → gradeDigest + signer duhet të përputhen me notën e paraqitur
                       → SHA-256(JCS(payload)) == checksum i Registry-t
                       GET /api/v1/TAR/{tarId}  → ka version më të ri? → "i zëvendësuar"
         └─ Blockchain: eth_call getChecksum(version) te kontrata e TAR-it
                       (adresa = pjesa e fundit e urn:tar:eip155.<chain>:<adresa>)
                       → duhet të jetë i njëjtë me SHA-256(JCS(payload))
```

- **Verifikimi sipas hapit 5 të *Getting Started*:** payload-i i TAR-it kanonikalizohet me JCS (RFC 8785, `backend/src/services/jcs.js`),
  hash-ohet me SHA-256 dhe krahasohet me checksum-in që ruan smart contract-i i TAR-it. Kështu verifikuesi nuk i beson as serverit SEMS
  as bazës së Registry-t: nëse dikush ndryshon TAR-in jashtë zinxhirit, statusi bëhet `MISMATCH`.
  RPC-ja merret nga `COMPELLIO_CHAIN_RPC` (me Registry lokal: `http://localhost:8545` automatikisht).

- **Përmbajtja e TAR-it:** `{ type: "SEMS.GradeRecord", gradeDigest, previousDigest, signer, signedAt, eip712Domain }`.
  Asnjë emër, indeks apo notë (GDPR): nota nuk mund të lexohet nga Registry, vetëm të vërtetohet.
- **Autentifikimi:** `POST /api/v1/Token` (Email + PassWord) → `x-session-key`; token-i ripërdoret dhe rinovohet automatikisht pas `401`.
- **Fail-closed në shkrim:** nëse Registry nuk përgjigjet, nota **nuk ruhet** (`502 REGISTRY_FAILED`) dhe profesori riprovon.
  Në verifikim, Registry jashtë funksionit shfaqet `UNAVAILABLE` pa e rrëzuar faqen.
- **Statuset e Registry në verifikim:** `REGISTERED`, `MISMATCH` (nota e manipuluar), `NOT_FOUND`, `NOT_REGISTERED`, `UNAVAILABLE`.
  Nota është `VERIFIED` nëse është ankoruar on-chain **ose** është regjistruar në Compellio dhe nënshkruesi është profesor.
- **Linku/QR** i studentit përmban edhe `registry: { tarId, receipt, version }`, që kushdo ta kontrollojë TAR-in edhe drejtpërdrejt në Compellio.

### Nisja e Registry-t të vërtetë (sipas BlockJump *Getting Started*)

Registry API punon **në laptop me Docker** (imazhi zyrtar `ghcr.io/compellio/dcap-web` + blockchain lokal Anvil). Nuk kërkon llogari as fjalëkalim.

1. Instalo **Docker Desktop** (https://www.docker.com/products/docker-desktop/) dhe hape.
2. Kliko **`start.bat`**: nëse gjen Docker, nis vetë `registry\docker-compose.yml` dhe e lidh backend-in me `http://localhost:8080`.
   Dritarja *SEMS Backend* duhet të shkruajë `✔ Compellio Registry (LIVE): lidhja funksionon`.
3. Kontrollo: Swagger `http://localhost:8080/swagger`, blockchain lokal `:8545`, explorer `http://localhost:5100`.

Manualisht: `cd registry; docker compose up -d` dhe te `backend\.env`: `COMPELLIO_URL=http://localhost:8080`.

| Variabla (`backend\.env`) | Kuptimi |
|---|---|
| `COMPELLIO_URL` | `http://localhost:8080` (Registry lokal) ose `https://registry.api.gateway.compellio.com` (Gateway). E vendosur → `live`. |
| `COMPELLIO_EMAIL`, `COMPELLIO_PASSWORD` | Vetëm për [Compellio Gateway](https://console.gateway.compellio.com) (closed alpha, me ftesë). Registry lokal nuk i kërkon. |
| `COMPELLIO_MODE` | `live` / `mock` / `off`. Bosh dhe pa URL: `mock` (Registry i simuluar në memorie, rindërtohet nga DAR). |
| `COMPELLIO_ASSET_PROFILE` | (Opsionale) tarId i një Asset Profile, dërgohet si `@context`. |
| `COMPELLIO_CHAIN_RPC` | RPC i zinxhirit të TAR-eve, për checksum-in on-chain. Bosh me Registry lokal → `http://localhost:8545`. |

Regjistrimet në Registry shkojnë **një nga një** (DCAP.Web nuk mbështet regjistrime paralele).

---

## DAR — ruajtje e enkriptuar (Data At Rest)

Gjendja e SEMS (studentët, notat dhe provat e tyre, paraqitjet, vijueshmëria, nënshkrimet e përdorura) ruhet në **një skedar të vetëm të enkriptuar**
`backend/data/sems.dar` — AES-256-GCM, pa databazë shtesë. Së bashku me TAR-in (hash-i i notës në blockchain) kjo jep ndarjen:
të dhënat personale jashtë zinxhirit dhe të enkriptuara, prova kriptografike on-chain.

- Çelësi është `DATA_ENCRYPTION_KEY` (64 hex) te `backend\.env`. `start.bat` e gjeneron automatikisht te konfigurimi i parë.
  **Nëse `.env` ekziston që më parë**, shto vetë një rresht: `DATA_ENCRYPTION_KEY=` + rezultati i
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Pa çelës të dhënat mbeten vetëm në memorie.
- Nëse çelësi është i gabuar ose skedari është ndryshuar, serveri **nuk niset** (dhe nuk fshin asgjë) — GCM zbulon çdo ndryshim.
- Mos e humb çelësin: pa të skedari nuk hapet. Mos i bëj commit `.env` as `backend/data/` (janë në `.gitignore`).
- Në modalitetin mock ankorimet rindërtohen nga skedari pas rinisjes, kështu që kredencialet vazhdojnë të dalin `VERIFIED`.
- Sesionet, nonce-t dhe sesionet e revokuara mbeten qëllimisht vetëm në memorie.

---

## Publikimi i `ChainAuth.sol` në Sepolia (opsionale)

1. Hap **https://remix.ethereum.org**, krijo `ChainAuth.sol` dhe ngjit përmbajtjen e `/contracts/ChainAuth.sol`.
2. Kompilo me `0.8.20` ose më të ri.
3. *Deploy & Run* → Environment **Injected Provider – MetaMask**, rrjeti **Sepolia** → **Deploy**.
   Kjo llogari bëhet `owner` (vetëm cakton rolet; nuk hyn në portal).
4. Cakto rolet me `setRole(adresa, roli)` — `1` = student, `2` = profesor, `0` = heq qasjen:
   - `setRole(0xFD2754e8FaC508930182518B0C9Dd7dD9c2A7ae1, 1)`
   - `setRole(0xa9D536a9AbdE1dd387150dC47Be54c59075eAa0E, 1)` (Urim Dragusha)
   - `setRole(0x1688dEB6e754284e2304f15a7557d86Cd8F9394c, 2)`
5. Te `backend\.env`: `CONTRACT_ADDRESS=0x...` dhe `MOCK_CHAIN=false`, pastaj rinis.
6. (Për ankorimin e notave) vendos te `backend\.env` `RELAYER_PRIVATE_KEY=0x...` — një portofol i veçantë me pak Sepolia ETH që paguan gas-in.
   Nuk është `owner` dhe nuk mund të ndryshojë role; kontrata vetë verifikon nënshkrimin e profesorit. Pa të, notat nënshkruhen por nuk ankorohen.

> Kontrata ka funksione të reja (`anchorGrade(digest, previous, signature)`, `getAnchor`). Nëse e ke publikuar më parë versionin e vjetër, publikoje sërish dhe cakto rolet nga e para.
> ABI-ja te `backend/abi/ChainAuth.json` përditësohet me `cd contracts; npm install; npm run compile`.

**Kill-Switch:** me profesorin të kyçur, thirr `setRole(adresaEProfesorit, 0)` në Remix. Pas konfirmimit të bllokut,
kërkesa e radhës (≤5 s) merr `403` dhe faqja kthehet te hyrja me *"Sesioni u ndërpre: qasja juaj u hoq në blockchain."*

## Nisja manuale (macOS / Linux / Windows pa `start.bat`)

Kërkohen **Node.js LTS** dhe **Docker Desktop** (i hapur, "Engine running"). Portat 4000, 5173, 8080, 8545 dhe 5100 duhet të jenë të lira.

**1. Compellio Registry (Docker)** — herën e parë shkarkon imazhet (disa minuta):

```bash
docker compose -f registry/docker-compose.yml up -d
```

**2. Backend-i me Registry-n e vërtetë** (terminali i parë):

```bash
cd backend && npm install && node ../scripts/setup-env.mjs
COMPELLIO_URL=http://localhost:8080 npm start          # macOS / Linux
```

```powershell
cd backend; npm install; node ..\scripts\setup-env.mjs
$env:COMPELLIO_URL="http://localhost:8080"; npm start   # Windows PowerShell
```

Në dritaren e backend-it duhet të shfaqet `Compellio Registry (LIVE): lidhja funksionon`.
Pa `COMPELLIO_URL` Registry punon i simuluar dhe notat dalin **"(mock)"**. Mund ta vendosësh edhe përgjithmonë te `backend/.env`.

**3. Frontend-i** (terminali i dytë):

```bash
cd frontend && npm install && npm run dev
```

Hap **http://localhost:5173** (saktësisht `localhost` — domain-i duhet të përputhet me `FRONTEND_URL`).

Ndalja: `Ctrl+C` në të dy terminalet dhe `docker compose -f registry/docker-compose.yml stop`.
Për të nisur nga e para (zinxhir i ri + të dhëna të reja): `docker compose -f registry/docker-compose.yml down -v` **dhe** fshi `backend/data/`,
përndryshe notat e vjetra i referohen TAR-eve që nuk ekzistojnë më.

## Testet

```powershell
cd backend; npm test
```

**Test me Registry-n e vërtetë** (pas `cd registry; docker compose up -d`):

```powershell
cd backend; $env:COMPELLIO_LIVE_URL="http://localhost:8080"; npm run test:live
```

Ky test regjistron një notë si TAR real, e ndryshon (v2), verifikon checksum-in në smart contract-in e TAR-it dhe kontrollon që nota e vjetër shfaqet si e zëvendësuar.
U kalua me `ghcr.io/compellio/dcap-web` më 9.12.2026. Gjetjet nga Registry-i real: checksum = SHA-256 e tekstit që kthen
`/api/v1/TAR/version/canonicalized/{tarId}:{v}`, dhe kontrata i numëron versionet nga 0 (`getChecksum(version - 1)`).

54 teste. Plani mësimor (2): lëndët reale të semestrave dhe migrimi i DAR-it të vjetër. Afati dhe ankesat (9): fazat e afatit me orë të simuluar, paraqitje pas mbylljes, notë pas mbylljes pa ankesë, rrjedha e plotë e ankesës së pranuar, afati i ankesës, ankesë e dyfishtë, lëndë e huaj, ruajtja në DAR, konfigurim i pavlefshëm. Verifikimi sipas udhëzuesit (4): JCS (RFC 8785), leximi i checksum-it nga kontrata e TAR-it me `eth_call`, TAR i ndryshuar jashtë zinxhirit → `MISMATCH`.
Compellio (9): Registry lokal pa autentifikim dhe pa regjistrime paralele, klienti HTTP kundrejt një serveri që imiton Registry API-n (Token, `x-session-key`, rihyrje pas `401`, POST/PUT/GET TAR),
nota → TAR dhe ndryshimi → version 2, notë e manipuluar → `MISMATCH`, Registry jashtë funksionit (`502` në shkrim, `UNAVAILABLE` në verifikim),
rindërtimi i mock-ut pas rinisjes (DAR) dhe zgjedhja e modalitetit nga konfigurimi.
Të tjerat: hyrje e vlefshme, replay (nonce i ripërdorur / i skaduar / mesazh i ndryshuar), portofol pa rol → `403`,
Kill-Switch në mes të sesionit, studenti nuk mund të vendosë nota, paraqitja e provimit dhe vijueshmëria, nota e profesorit i shfaqet studentit,
logout, JWT i falsifikuar, header-at e sigurisë dhe fail-closed `503`; si dhe nota EIP-712 (ankorim, kredencial i manipuluar, nënshkrim i huaj / i skaduar / i ripërdorur, Kill-Switch pas ankorimit, ndryshim notë me arsye dhe histori, nota të nënshkruara nga profesorët e tjerë, kyçje e vijueshmërisë) dhe ruajtja e enkriptuar DAR (rinisje, çelës i gabuar, skedar i ndryshuar).

## API

| Metoda | Rruga | Përshkrimi |
|---|---|---|
| GET | `/api/config` | Chain ID, adresa e kontratës, domain-i, mock, modaliteti i Compellio Registry |
| GET | `/api/auth/nonce/:address` | Nonce + mesazh SIWE |
| POST | `/api/auth/verify` | `{ message, signature, address }` → cookie sesioni, `{ address, role }` |
| GET | `/api/auth/me` | Sesioni aktual |
| POST | `/api/auth/logout` | Mbyll sesionin |
| GET | `/api/sems/me` | Profesor: lënda, studentët, orët · Student: notat, vijueshmëria, provimet |
| POST | `/api/sems/grade/prepare` | Profesor: `{ studentId, grade, reason? }` (arsye e detyrueshme kur ndryshon notë ekzistuese) → mesazhi EIP-712 |
| POST | `/api/sems/grade` | Profesor: `{ studentId, grade, reason?, timestamp, signature }` (5–10, provimi i paraqitur) → regjistron TAR-in në Compellio, ankoron hash-in dhe ruan notën |
| POST | `/api/verify` | **Publik:** `{ student, course, grade, timestamp, previous?, reason?, signature, registry? }` → `VERIFIED` / `SIGNED_ONLY` / `INVALID` + `registry.status` nga Compellio |
| POST | `/api/sems/lecture` | Profesor: shton një orë të re |
| POST | `/api/sems/attendance/lock` | Profesor: `{ lecture }` → kyç orën (e pakthyeshme) |
| POST | `/api/sems/attendance` | Profesor: `{ lecture, studentId, present }` |
| POST | `/api/sems/exam-registration` | Student: `{ course, register }` (vetëm gjatë fazës së paraqitjes) |
| POST | `/api/sems/appeal` | Student: `{ course, text }` → ankesë për notën (brenda `APPEAL_DAYS`) |
| POST | `/api/sems/appeal/respond` | Profesor: `{ appealId, accept, response }` → pranon/refuzon ankesën |

## Ndryshimet e fundit

**13.12.2026**
- **Testet:** pas kalimit në planin mësimor real, 4 teste kërkonin ende lëndën e vjetër `BC`. Tani përdorin `PR` (*Programimi për rrjete*) dhe kalojnë të 54.
- **Ndaj / QR:** linku i verifikimit kodohet në UTF-8. Më parë, një arsye ndryshimi me karaktere jashtë Latin-1 (p.sh. "–" ose emoji) e rrëzonte krijimin e linkut. Linqet e vjetra mbeten të vlefshme.
- **Backend-i jashtë funksionit:** kur proxy-ja e Vite-it kthen 502/503/504 (backend-i në portën 4000 nuk punon), faqja tregon një mesazh të qartë me hapat: shiko dritaren *SEMS Backend* ose rinis me `stop.bat` / `start.bat`.
- **README:** u shtua *Quick start (English, for the jury)* dhe ky seksion.

**Verifikuar:** 54/54 teste të backend-it, build i frontend-it, kompilimi i `ChainAuth.sol` (ABI e pandryshuar) dhe një test i plotë në shfletues (13/13): hyrja, paraqitja e provimit, nota → TAR v1, ndryshimi pa arsye refuzohet, ndryshimi me arsye → TAR v2, Ndaj / QR, verifikimi publik `VERIFIED`, nota e manipuluar në link refuzohet.

## Kufizime të PoC-së

- Sesionet, nonce-t dhe sesionet e revokuara janë në memorie (humbasin në rinisje). Të dhënat akademike ruhen në skedarin e enkriptuar DAR vetëm nëse `DATA_ENCRYPTION_KEY` është vendosur.
- Profesori demo jep vetëm lëndën *Programimi për rrjete*; lidhja portofol → student është në backend.
- Në modalitetin mock, dy portofolat demo janë gjithmonë të regjistruar; ankorimet mock rindërtohen nga skedari DAR (pa `DATA_ENCRYPTION_KEY` humbasin në rinisje; në Sepolia vazhdojnë të verifikohen gjithmonë).
- Notat e të dhënave fillestare (seed) i nënshkruajnë profesorët demo të lëndëve dhe në nisje të serverit regjistrohen si TAR në Compellio Registry, një nga një, njësoj si notat nga portali. Nëse Registry nuk është gati, serveri riprovon çdo 15 s.
- Pa Docker (dhe pa `COMPELLIO_URL`), Registry punon në modalitetin `mock` (i simuluar). Për thirrjet reale nis Registry-n lokal me Docker.
- Frontend-i përdor paketën `qrcode` (shtohet automatikisht nga `npm install`).
- Të gjithë emrat e studentëve dhe të gjitha notat janë fiktivë. Lëndët dhe mësimdhënësit janë ata të planit mësimor (semestrat I–VI);
  profesorët nuk kanë nënshkruar asnjë notë: nënshkrimet demo bëhen me çelësa të derivuar (publikë) vetëm për demonstrim.
- Notat e semestrave I–IV shfaqen te karta *Semestri* (lëndët, profesorët, notat, mesatarja) por nuk nënshkruhen as ankorohen; nënshkrimi, ankorimi, Compellio dhe ankesat vlejnë për semestrin aktual (V).
- Pas ndryshimit të lëndëve, një skedar DAR i vjetër (me lëndët e mëparshme demo) nuk ngarkohet: të dhënat demo krijohen nga e para.
