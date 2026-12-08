# SEMS — Hyrje me portofol (pa fjalëkalim)
### Ethereum Smart Contract · SIWE · *BlockJump 2026*

SEMS është një Proof of Concept për një portal akademik **pa fjalëkalime**. Identiteti yt është çelësi privat
në portofol. Roli yt (**student** ose **profesor**) jeton në kontratën `ChainAuth.sol` në Sepolia.
Serveri nuk ruan asnjë fjalëkalim dhe **e rilexon rolin nga blockchain-i në çdo kërkesë**: nëse roli hiqet,
edhe sesioni aktiv ndërpritet menjëherë.

- **Studenti** sheh notat e veta, vijueshmërinë e orëve dhe paraqet/anulon provimet e afatit.
- **Profesori** vendos nota 5–10 (vetëm për ata që e kanë paraqitur provimin) dhe mban vijueshmërinë e orëve. **Çdo notë nënshkruhet me portofolin e tij (EIP-712)** dhe hash-i i saj ankorohet në Sepolia.
- **Studenti** ka edhe **Transkriptën**: tabela e notave me profesorin që e nënshkroi secilën, grafiku i notave dhe historia e ndryshimeve me arsye (mund të printohet/ruhet si PDF).
- **Notat nuk ndryshohen në heshtje:** çdo ndryshim kërkon **arsye**, nënshkruhet dhe ankorohet si version i ri i lidhur me paraprakun. **Vijueshmëria kyçet** me mbylljen e orës dhe nuk ndryshohet më nga askush.
- **Kushdo** (punëdhënës, fakultet tjetër) verifikon një notë pa u kyçur, me link ose QR nga studenti (`/?verify=…`).
- Nuk ka rol admin në portal. Rolet i cakton vetëm `owner` i kontratës (nga Remix).

```
/contracts   ChainAuth.sol (Solidity ^0.8.20)
/backend     Node.js · Express 5 · Ethers v6 · JWT në cookie HttpOnly · teste node:test
/frontend    React · Vite · Tailwind CSS · Ethers v6
```

---

## ▶ Nisja me një klik (Windows)

> Kërkohet vetëm **Node.js LTS** (https://nodejs.org). MetaMask nuk është i nevojshëm për demo.

| Skedari | Çfarë bën |
|---|---|
| **`start.bat`** | Herën e parë instalon paketat dhe krijon `backend\.env` në modalitetin DEMO. Nis backend-in (4000) dhe frontend-in (5173) dhe hap **http://localhost:5173**. |
| **`stop.bat`** | Ndal të dy serverat. |

## Portofolat demo

Në faqen e hyrjes ka dy butona: **Hyr si student** dhe **Hyr si profesor**. Secili përdor një portofol demo
(çelësat janë te `frontend/src/lib/demoWallets.js` dhe `test-wallets.txt`). Mesazhi SIWE nënshkruhet në shfletues
dhe serveri e verifikon saktësisht si një nënshkrim nga MetaMask, pastaj pyet kontratën për rolin.

| Roli | Adresa |
|---|---|
| Student (Arbër Krasniqi) | `0xFD2754e8FaC508930182518B0C9Dd7dD9c2A7ae1` |
| Profesor (Teknologjitë Blockchain) | `0x1688dEB6e754284e2304f15a7557d86Cd8F9394c` |

> Këta çelësa janë publikë. Përdori vetëm për demonstrim. Për t'i fshehur butonat: `VITE_DEMO_WALLETS=false` në `frontend/.env`.

**Skenari i shkurtër:** hyr si student → *Provimet* → paraqit *Teknologjitë Blockchain* → dil → hyr si profesor →
vendos notën për *Arbër Krasniqi* (nënshkruhet automatikisht me portofolin demo) → dil → hyr si student → nota shfaqet me adresën e profesorit
dhe shenjën *Ankoruar* → **Ndaj / QR** → hap linkun në një dritare private: faqja e verifikimit tregon **Nota është e verifikuar**.

Për të hyrë me **MetaMask-un tënd**, shto adresën te `backend\.env` (`MOCK_STUDENTS=` ose `MOCK_PROFESSORS=`) dhe
rinis me `stop.bat` / `start.bat`. Një student i ri merr automatikisht një dosje bosh.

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
- **Notat e profesorëve të tjerë:** edhe notat fillestare (KR, RR dhe BC e studentëve të tjerë) janë të nënshkruara nga profesorët e lëndëve (çelësa demo të derivuar,
  publikë). Në mock ankorohen dhe verifikohen plotësisht; në Sepolia shfaqen të nënshkruara, por nuk ankorohen (ata nuk janë profesorë on-chain).
- **Vijueshmëria e pandryshueshme:** orët e kaluara janë të kyçura; ora e re kyçet me *Mbyll orën & kyç* dhe pas kësaj serveri refuzon çdo ndryshim (`409 ATTENDANCE_LOCKED`).
- **Pafalsifikueshmëri:** nëse administratori i serverit ndryshon një notë, kredenciali i nënshkruar nuk përputhet më me hash-in e ankoruar.
- **Verifikim publik** (`POST /api/verify`, pa sesion): rikupero nënshkruesin nga kredenciali → krahaso me `getAnchor(digest)` në kontratë.
  Statuse: `VERIFIED` (ankoruar nga nënshkruesi), `SIGNED_ONLY` (nënshkrim i vlefshëm, jo i ankoruar), `INVALID`.
  Një notë e ankoruar mbetet `VERIFIED` edhe pas heqjes së rolit të profesorit (ishte profesor në atë moment); faqja tregon *nuk është më profesor*.
- Linku/QR përmban `{ student (adresa), lënda, nota, koha, nënshkrimi }` — jo emrin. Studenti vendos kujt ia jep.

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
   - `setRole(0x1688dEB6e754284e2304f15a7557d86Cd8F9394c, 2)`
5. Te `backend\.env`: `CONTRACT_ADDRESS=0x...` dhe `MOCK_CHAIN=false`, pastaj rinis.
6. (Për ankorimin e notave) vendos te `backend\.env` `RELAYER_PRIVATE_KEY=0x...` — një portofol i veçantë me pak Sepolia ETH që paguan gas-in.
   Nuk është `owner` dhe nuk mund të ndryshojë role; kontrata vetë verifikon nënshkrimin e profesorit. Pa të, notat nënshkruhen por nuk ankorohen.

> Kontrata ka funksione të reja (`anchorGrade(digest, previous, signature)`, `getAnchor`). Nëse e ke publikuar më parë versionin e vjetër, publikoje sërish dhe cakto rolet nga e para.
> ABI-ja te `backend/abi/ChainAuth.json` përditësohet me `cd contracts; npm install; npm run compile`.

**Kill-Switch:** me profesorin të kyçur, thirr `setRole(adresaEProfesorit, 0)` në Remix. Pas konfirmimit të bllokut,
kërkesa e radhës (≤5 s) merr `403` dhe faqja kthehet te hyrja me *"Sesioni u ndërpre: qasja juaj u hoq në blockchain."*

## Nisja manuale

```powershell
cd backend; npm install; node ..\scripts\setup-env.mjs; npm start
```

```powershell
cd frontend; npm install; npm run dev
```

Hap **http://localhost:5173** (saktësisht `localhost` — domain-i duhet të përputhet me `FRONTEND_URL`).

## Testet

```powershell
cd backend; npm test
```

24 teste: hyrje e vlefshme, replay (nonce i ripërdorur / i skaduar / mesazh i ndryshuar), portofol pa rol → `403`,
Kill-Switch në mes të sesionit, studenti nuk mund të vendosë nota, paraqitja e provimit dhe vijueshmëria, nota e profesorit i shfaqet studentit,
logout, JWT i falsifikuar, header-at e sigurisë dhe fail-closed `503`; si dhe nota EIP-712 (ankorim, kredencial i manipuluar, nënshkrim i huaj / i skaduar / i ripërdorur, Kill-Switch pas ankorimit, ndryshim notë me arsye dhe histori, nota të nënshkruara nga profesorët e tjerë, kyçje e vijueshmërisë) dhe ruajtja e enkriptuar DAR (rinisje, çelës i gabuar, skedar i ndryshuar).

## API

| Metoda | Rruga | Përshkrimi |
|---|---|---|
| GET | `/api/config` | Chain ID, adresa e kontratës, domain-i, mock |
| GET | `/api/auth/nonce/:address` | Nonce + mesazh SIWE |
| POST | `/api/auth/verify` | `{ message, signature, address }` → cookie sesioni, `{ address, role }` |
| GET | `/api/auth/me` | Sesioni aktual |
| POST | `/api/auth/logout` | Mbyll sesionin |
| GET | `/api/sems/me` | Profesor: lënda, studentët, orët · Student: notat, vijueshmëria, provimet |
| POST | `/api/sems/grade/prepare` | Profesor: `{ studentId, grade, reason? }` (arsye e detyrueshme kur ndryshon notë ekzistuese) → mesazhi EIP-712 |
| POST | `/api/sems/grade` | Profesor: `{ studentId, grade, reason?, timestamp, signature }` (5–10, provimi i paraqitur) → ruan dhe ankoron hash-in |
| POST | `/api/verify` | **Publik:** `{ student, course, grade, timestamp, previous?, reason?, signature }` → `VERIFIED` / `SIGNED_ONLY` / `INVALID` |
| POST | `/api/sems/lecture` | Profesor: shton një orë të re |
| POST | `/api/sems/attendance/lock` | Profesor: `{ lecture }` → kyç orën (e pakthyeshme) |
| POST | `/api/sems/attendance` | Profesor: `{ lecture, studentId, present }` |
| POST | `/api/sems/exam-registration` | Student: `{ course, register }` |

## Kufizime të PoC-së

- Sesionet, nonce-t dhe sesionet e revokuara janë në memorie (humbasin në rinisje). Të dhënat akademike ruhen në skedarin e enkriptuar DAR vetëm nëse `DATA_ENCRYPTION_KEY` është vendosur.
- Çdo profesor jep të njëjtën lëndë (*Teknologjitë Blockchain*); lidhja portofol → student është në backend.
- Në modalitetin mock, dy portofolat demo janë gjithmonë të regjistruar; ankorimet mock rindërtohen nga skedari DAR (pa `DATA_ENCRYPTION_KEY` humbasin në rinisje; në Sepolia vazhdojnë të verifikohen gjithmonë).
- Notat e të dhënave fillestare (seed) nuk janë të nënshkruara; vetëm notat e vendosura nga profesori kanë kredencial.
- Frontend-i përdor paketën `qrcode` (shtohet automatikisht nga `npm install`).
- Të gjithë emrat e studentëve janë fiktivë.
