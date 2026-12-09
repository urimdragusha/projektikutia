# Skenari i videos demo (maks. 2 minuta)

**Para incizimit**
1. Docker Desktop është ndezur ("Engine running") → kliko `start.bat`.
2. Dritarja *SEMS Backend* shkruan `✔ Compellio Registry (LIVE)`. Nëse shkruan MOCK, mos inxizo ende.
3. Hap dy skeda në shfletues: `http://localhost:5173` (SEMS) dhe `http://localhost:8080/swagger` (Registry).
4. Incizues: **Win + Alt + R** (Xbox Game Bar), ose OBS Studio. Zëri anglisht (gjykatësit janë ndërkombëtarë); titrat janë opsionale.

> Teksti në kolonën "Zëri" është në anglisht, gati për t'u lexuar.

| Koha | Çfarë tregon në ekran | Zëri (lexo) |
|---|---|---|
| 0:00–0:12 | Faqja kryesore e SEMS | "Grades live in a database that any admin can edit without a trace. SEMS makes every grade signed, registered in the Compellio Registry, and publicly verifiable." |
| 0:12–0:25 | Kliko **Demo: Profesor**, shfaqet portofoli dhe roli | "Login is passwordless: Sign-In with Ethereum. The professor role is read from the blockchain on every request." |
| 0:25–0:45 | Vendos notën **8** për studentin, nënshkruaj. Shfaqet chip-i **Compellio TAR v1** | "The professor signs the grade with their own wallet. SEMS registers it as a Tokenised Asset Record in the Compellio Registry: here is TAR version 1." |
| 0:45–0:58 | Skeda Swagger: `GET /api/v1/TAR/{tarId}` me tarId-in nga SEMS → JSON me `gradeDigest`, `signer` | "This is the record straight from the Registry API. It holds only a hash and the signer: no personal data." |
| 0:58–1:12 | Kthehu në SEMS, ndrysho notën në **9** me arsye "rivlerësim i provimit". Shfaqet **TAR v2** | "A correction is never silent. It needs a reason and becomes version 2 of the same TAR, so the history stays visible." |
| 1:12–1:30 | Dil, hyr si **Demo: Student** → Transkripti → **Ndaj / QR** → hap linkun në dritare private | "The student shares a link or QR code. Anyone can open it: no account needed." |
| 1:30–1:45 | Faqja e verifikimit: **E verifikuar**, *Compellio Registry: Regjistruar*, *SHA-256(JCS) = Registry ✓*, *Checksum on-chain përputhet ✓* | "SEMS recomputes SHA-256 of the canonical record and compares it with the checksum stored in the TAR's smart contract. It matches." |
| 1:45–1:55 | Hap linkun e vjetër (nota 8) → *version i vjetër / superseded* | "The old grade is shown as superseded, so nobody can present an outdated result." |
| 1:55–2:00 | Logo / titulli | "SEMS: grades nobody can quietly change. Built on the Compellio Registry." |

**Pas incizimit**
- Prite në ≤ 2:00 (Clipchamp, që vjen me Windows, mjafton).
- Ngarkoje në YouTube si **Unlisted** (ose Google Drive me "Anyone with the link") dhe kopjo linkun te raporti: rreshti *Demo video*.
- Kontrollo që linku hapet në një dritare private.
