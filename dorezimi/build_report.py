"""Ndërton raportin e dorëzimit nga shablloni zyrtar BlockJump (BlockJump_PoC_Report_Template_v1.2.docx).

Përdorim:  python build_report.py
Rezultati: SEMS_PoC_Report.docx (pastaj eksportohet në PDF me Word).
"""
import re
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).parent
TEMPLATE = HERE / "BlockJump_PoC_Report_Template_v1.2.docx"
OUT = HERE / "SEMS_PoC_Report.docx"

FONT = '<w:rFonts w:ascii="Arial" w:cs="Arial" w:eastAsia="Arial" w:hAnsi="Arial"/>'
INK = "36383A"
SIZE = 19  # gjysmë-pikë, si teksti i shabllonit


def run(text, bold=False, italic=False, color=INK, size=SIZE, highlight=False, mono=False):
    font = '<w:rFonts w:ascii="Consolas" w:cs="Consolas" w:eastAsia="Consolas" w:hAnsi="Consolas"/>' if mono else FONT
    props = font + ("<w:b/><w:bCs/>" if bold else "") + ("<w:i/><w:iCs/>" if italic else "")
    props += f'<w:color w:val="{color}"/>' + ('<w:highlight w:val="yellow"/>' if highlight else "")
    props += f'<w:sz w:val="{size}"/><w:szCs w:val="{size}"/>'
    return f'<w:r><w:rPr>{props}</w:rPr><w:t xml:space="preserve">{escape(text)}</w:t></w:r>'


def rich(text, **kw):
    """**bold** dhe `kod` brenda tekstit."""
    out = []
    for part in re.split(r"(\*\*[^*]+\*\*|`[^`]+`)", text):
        if not part:
            continue
        if part.startswith("**"):
            out.append(run(part[2:-2], **{**kw, "bold": True}))
        elif part.startswith("`"):
            out.append(run(part[1:-1], mono=True, **{k: v for k, v in kw.items() if k != "mono"}))
        else:
            out.append(run(part, **kw))
    return "".join(out)


def para(text, after=90, keep_next=False, indent=0):
    ppr = f'<w:spacing w:after="{after}" w:before="0" w:line="270" w:lineRule="auto"/>'
    if indent:
        ppr += f'<w:ind w:left="{indent}" w:hanging="170"/>'
    if keep_next:
        ppr = "<w:keepNext/>" + ppr
    return f"<w:p><w:pPr>{ppr}</w:pPr>{rich(text)}</w:p>"


def bullet(text):
    return para("–  " + text, after=40, indent=290)


def sub(text):
    return f'<w:p><w:pPr><w:keepNext/><w:spacing w:after="50" w:before="110"/></w:pPr>{run(text, bold=True, color="27215B", size=20)}</w:p>'


BORDER = '<w:tcBorders><w:top w:val="single" w:color="CFD1D3" w:sz="4"/><w:left w:val="single" w:color="CFD1D3" w:sz="4"/><w:bottom w:val="single" w:color="CFD1D3" w:sz="4"/><w:right w:val="single" w:color="CFD1D3" w:sz="4"/></w:tcBorders>'
MAR = '<w:tcMar><w:top w:type="dxa" w:w="50"/><w:left w:type="dxa" w:w="90"/><w:bottom w:type="dxa" w:w="50"/><w:right w:type="dxa" w:w="90"/></w:tcMar>'


def table(widths, rows, header=True):
    total = sum(widths)
    grid = "".join(f'<w:gridCol w:w="{w}"/>' for w in widths)
    out = [
        f'<w:tbl><w:tblPr><w:tblW w:w="{total}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>'
    ]
    for r, cells in enumerate(rows):
        head = header and r == 0
        out.append("<w:tr><w:trPr><w:cantSplit/></w:trPr>")
        for w, cell in zip(widths, cells):
            shd = '<w:shd w:fill="F7F8F8" w:color="auto" w:val="clear"/>' if head else ""
            body = rich(cell, size=17, bold=head, color="0F0F10" if head else INK)
            out.append(
                f'<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="{w}"/>{BORDER}{shd}{MAR}</w:tcPr>'
                # keepNext: tabela nuk ndahet mes faqeve (koka nuk mbetet vetëm në fund të faqes)
                f'<w:p><w:pPr>{"<w:keepNext/>" if r < len(rows) - 1 else ""}<w:spacing w:after="0" w:before="0" w:line="252" w:lineRule="auto"/></w:pPr>{body}</w:p></w:tc>'
            )
        out.append("</w:tr>")
    out.append("</w:tbl>")
    out.append('<w:p><w:pPr><w:spacing w:after="60" w:before="0"/></w:pPr></w:p>')
    return "".join(out)


# ─────────────────────────── përmbajtja ───────────────────────────

SECTION1 = "".join([
    para("**The problem.** Grades, transcripts and attendance live in a university database that administrators can edit without leaving a trace. A stolen admin password or a dishonest insider can change a mark quietly, and a forged PDF transcript is easy to make. Employers and foreign universities check grades by e-mail or phone, which is slow and proves little. SEMS is a proof of concept for a **student records system in which no grade can be changed quietly**. It serves three users: **professors** (issue grades), **students** (own and share them) and **verifiers** (employers, other faculties)."),
    sub("What the PoC does"),
    table([2300, 7338], [
        ["Feature", "How it works"],
        ["Passwordless login", "Sign-In with Ethereum (EIP-4361): the user signs a one-time challenge with a wallet. The role (student / professor) is read live from the `ChainAuth` contract on every request, so revoking a role ends an active session within seconds."],
        ["Signed grades", "The professor signs each grade with their own wallet (EIP-712: student, course, grade, timestamp, previous version, reason). The server cannot invent a grade."],
        ["Compellio Registry", "Each grade becomes a **TAR** (`POST /api/v1/TAR`). A change is a **new version of the same TAR** (`PUT /api/v1/TAR/{tarId}`) and requires a written reason, so the full history stays readable."],
        ["Public verification", "The student shares a link or QR code. Anyone can open it without an account. SEMS reads the TAR version from the Registry, recomputes **SHA-256(JCS(payload))** and compares it with the checksum held in the TAR's smart contract (Getting Started, step 5). Results: VERIFIED, superseded or MISMATCH."],
        ["Locked attendance", "Once a lecture is closed its attendance can no longer be edited by anyone."],
        ["Privacy", "The TAR holds only the EIP-712 hash, the signer address, the previous hash and the time: no name, no index, no grade. Personal data stay off-chain, encrypted at rest (AES-256-GCM)."],
    ]),
    sub("How it uses the Compellio Registry API"),
    para("The backend module `compellioRegistry.js` calls the Registry for every grade: `POST /api/v1/TAR` for the first grade, `PUT /api/v1/TAR/{tarId}` for each change, `GET /api/v1/TAR/version/{tarId}:{v}` and `GET /api/v1/TAR/receipt/{id}` to verify, and `GET /api/v1/TAR/{tarId}` to detect a newer version. Registrations are sent one at a time, as the guide requires. The Registry runs locally from the official `ghcr.io/compellio/dcap-web` image with an Anvil chain (`registry/docker-compose.yml`); the same code also supports the Compellio Gateway (`x-session-key`). If the Registry is unreachable, SEMS refuses to save the grade (fail-closed)."),
    para("**Why a verifiable record matters here:** a grade decides scholarships, jobs and recognition abroad. With SEMS, even the person who runs the server cannot change a grade without the change showing: the TAR's version history and the on-chain checksum would no longer match."),
    sub("Status"),
    table([2300, 7338], [
        ["Working", "Login and roles, signed grades, TAR per grade and TAR versions per change, public verification with QR, checksum check against the TAR contract, attendance lock, encrypted storage. 36 automated tests (`cd backend; npm test`), including a simulated Registry and tampering cases."],
        ["Partial / planned", "One course per professor; sessions kept in memory; no TAR Profile (`@context`) yet; testnet run (Etherlink Shadownet) and BCBCTI threat sharing are planned next."],
    ], header=False),
    para("**Run it:** on Windows, install Node.js LTS and Docker Desktop, then double-click `start.bat`. It installs packages, starts the Registry with Docker, the backend (port 4000) and the web app (http://localhost:5173). Demo buttons log in as a student or a professor; the README gives the 2-minute scenario."),
])

SECTION2 = "".join([
    para("**Users and buyers.** Professors and students use SEMS every day; employers, scholarship bodies and foreign universities use the free verification page. The **buyer** is the institution that is accountable for records: public and private universities and, at national level, the Ministry of Education (MESTI) and the Kosovo Accreditation Agency, which need audit trails they can trust."),
    para("**What people use today.** Student information systems with editable databases, paper or PDF transcripts with a stamp, and manual verification by e-mail. None of these lets an outsider prove that a grade has not been changed, and verification can take days. Generic blockchain diploma tools exist, but they record a final diploma, not each grade and each correction with its reason."),
    para("**Opportunity.** Every institution that issues grades needs this, and verification demand grows with mobility: many Kosovo graduates apply for jobs and studies in the EU, where recognising documents is slow. SEMS adds a tamper-evidence layer **next to** an existing student system, so a university does not have to replace what it already runs."),
    sub("Path to first users"),
    table([2300, 7338], [
        ["Step", "What it needs"],
        ["1. Pilot (one exam period)", "One faculty, 2–3 courses, professors who opt in. Needs a Registry instance (Compellio Gateway or self-hosted), a data-protection review, and wallets for professors (hardware or managed)."],
        ["2. Integration", "A small connector that reads grades from the existing student system and asks the professor to sign them; QR code printed on transcripts."],
        ["3. Scale", "Faculty-wide, then a national offer with MESTI and the Accreditation Agency; verification page open to EU employers and universities."],
    ]),
    para("**Model.** A yearly licence per institution (priced per student), with Registry usage (credits per TAR) included; verification stays free for third parties. First contacts come through BlockJump partners, our own faculty and Kutia/Compellio's network."),
])

SECTION3 = "".join([
    para("**What is new.** Today the database is the truth and whoever controls it controls the grades. In SEMS the truth is the **professor's signature plus the Registry record**: the server only stores and forwards. Each correction is a new TAR version that names the previous one and carries a reason, so history is linear and cannot fork. A verifier needs no account and does not have to trust the university's server, because the check ends at the checksum in the TAR's smart contract. Personal data never go on-chain, which keeps the design compatible with GDPR."),
    para("**Who benefits.** Students get a grade they can prove anywhere in seconds; professors are protected from accusations because every change is theirs and is explained; universities gain an audit trail and fewer verification requests; employers and foreign institutions stop relying on phone calls and stamps."),
    sub("How impact can be measured"),
    table([4819, 4819], [
        ["Measure", "Target in a pilot"],
        ["Time to verify a grade or transcript", "From days (e-mail) to under 10 seconds (QR)"],
        ["Grade changes without a signed reason", "0 (every change is a TAR version with a reason)"],
        ["Grades with a valid signature and TAR", "100% of grades issued in pilot courses"],
        ["Tampering detected in audit tests", "100% of test manipulations flagged as MISMATCH"],
        ["Verification requests handled by staff", "Reduced as self-service verification grows"],
    ]),
])

META = {
    "Challenge": [("3 Cybersecurity", False)],
    "Team or applicant": [("[Team name]", True)],
    "Members and roles": [("[Name (role), name (role)]", True)],
    "Contact email": [("[email]", True)],
    "Code repository": [("[GitHub URL]", True)],
    "Demo video": [("[Video URL]", True)],
}


def main():
    zin = zipfile.ZipFile(TEMPLATE)
    x = zin.read("word/document.xml").decode("utf8")
    head, rest = x.split("<w:body>", 1)
    body, tail = rest.rsplit("<w:sectPr", 1)
    blocks = [m.group(0) for m in re.finditer(r"<w:tbl>.*?</w:tbl>|<w:p[ >].*?</w:p>|<w:p/>", body, re.S)]

    # 1) titulli
    blocks[1] = blocks[1].replace("[Project name]", "SEMS: grades nobody can quietly change")
    # 2) kutia me udhëzime dhe rreshti bosh pas saj hiqen
    blocks[2] = ""
    blocks[3] = ""

    # 3) tabela e të dhënave
    def fill_row(m):
        row = m.group(0)
        label = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", row.split("</w:tc>")[0]))
        if label not in META:
            return row
        cells = row.split("</w:tc>")
        value = "".join(run(t, color="0F0F10", size=18, highlight=h) for t, h in META[label])
        cells[1] = re.sub(r"<w:r>.*</w:r>", value, cells[1], flags=re.S)
        return "</w:tc>".join(cells)

    blocks[4] = re.sub(r"<w:tr[ >].*?</w:tr>", fill_row, blocks[4], flags=re.S)

    # 4) pyetjet gri zëvendësohen me përmbajtjen
    blocks[8] = SECTION1
    blocks[11] = SECTION2
    blocks[14] = SECTION3
    # 5) lista "Before you submit" hiqet nga raporti
    for i in range(15, len(blocks)):
        blocks[i] = ""

    new = head + "<w:body>" + "".join(blocks) + "<w:sectPr" + tail
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            if item.filename.endswith("/"):
                continue
            data = new.encode("utf8") if item.filename == "word/document.xml" else zin.read(item.filename)
            zout.writestr(item, data)
    print("U krijua:", OUT)


if __name__ == "__main__":
    main()
