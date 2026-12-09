# SEMS: çfarë mbetet për dorëzim (BlockJump Challenge 3)

**Afati:** e diel, **13 dhjetor 2026, ora 23:59 CET**.
Pa raportin, repo-n, videon **dhe** integrimin me Registry API, dorëzimi nuk vlerësohet.

---

## ✅ E kryer

| Kërkesa | Ku gjendet |
|---|---|
| PoC që punon: hyrje pa fjalëkalim, nota të nënshkruara, verifikim publik me QR | `backend/`, `frontend/` |
| Integrimi me Compellio Registry API: nota → TAR (`POST`), ndryshimi → version i ri (`PUT`), verifikimi lexon TAR-in (`GET`) | `backend/src/services/compellioRegistry.js` |
| Verifikimi sipas hapit 5 të udhëzuesit: SHA-256(JCS(payload)) krahasohet me checksum-in në smart contract-in e TAR-it | `backend/src/services/jcs.js`, `TarChainReader` |
| Faqja e verifikimit tregon "SHA-256(JCS) = Registry ✓" dhe "Checksum on-chain përputhet ✓" | `frontend/src/components/VerifyPage.jsx` |
| Registry lokal me Docker sipas udhëzuesit (DCAP.Web + Anvil, port 8080) | `registry/docker-compose.yml`, `start.bat` |
| 36 teste automatike, të gjitha kalojnë (`cd backend; npm test`) | `backend/test/` |
| **Raporti PoC** në shabllonin zyrtar, 3 faqe (kufiri 4) | `dorezimi/SEMS_PoC_Report.docx` + `.pdf` |
| **Skenari i videos** 2 min, me tekstin për ta lexuar | `dorezimi/SKENARI-VIDEO.md` |
| **Repo Git** i përgatitur (69 skedarë; pa `.env`, pa `backend/data`, pa `node_modules`) | dosja e projektit |
| README me udhëzimet e plota | `README.md` |

---

## 👤 Çfarë duhet ta bëni VETË (kërkon kompjuterin, llogaritë ose zërin tuaj)

### 1. ✅ Registry-i real është testuar (9.12.2026)
Docker punon, Registry-i u nis dhe testi live kaloi: nota → TAR real → version 2 → checksum-i në smart contract përputhet.
Para videos mjafton: hapni **Docker Desktop**, prisni "Engine running", klikoni `start.bat`.

### 2. Publikoni repo-n në GitHub
1. Hapni **GitHub Desktop** → *File → Add local repository* → zgjidhni dosjen `projektikutia-main\projektikutia-main`.
2. Shkruani përmbledhjen "SEMS PoC" → **Commit to main** → **Publish repository**.
3. Nëse e bëni **Private**: *Settings → Collaborators* → shtoni Compellio-n para afatit.

### 3. Incizoni videon (≤ 2 min)
Ndiqni `dorezimi/SKENARI-VIDEO.md`, pas pikës 1. Ngarkojeni në YouTube si **Unlisted** dhe kopjoni linkun.

### 4. Plotësoni 5 fushat në raport dhe eksportoni PDF-në
Hapni `dorezimi/SEMS_PoC_Report.docx`. Fushat me ngjyrë të verdhë: **emri i ekipit, anëtarët dhe rolet, email-i, linku i GitHub, linku i videos**.
Hiqni ngjyrën e verdhë, pastaj *File → Save As → PDF*.

### 5. Aplikoni
https://kutia.net/block-jump-kosovo/open-innovation-challenges/ → **Challenge 3 · Cybersecurity**: ngarkoni PDF-në, linkun e repo-s dhe të videos.

---

## ➕ Opsionale (pikë shtesë)
- **BCBCTI:** ndarja e sinjalizimeve të manipulimit si STIX 2.1 / TAXII.
- **Testnet** (Etherlink Shadownet) në vend të zinxhirit lokal.
