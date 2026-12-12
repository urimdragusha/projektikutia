// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title SistemiNotave
/// @notice Notat ruhen si "commitment" (hash me salt), jo si numra te hapur.
///         Profesori vendos noten vetem gjate afatit te hapur; pas mbylljes
///         ndryshimet bejne vetem me arsyetim dhe mbesin ne histori (events).
contract SistemiNotave is AccessControl {
    bytes32 public constant PROFESOR_ROLE = keccak256("PROFESOR_ROLE");

    struct Afat {
        string emri;       // p.sh. "Afati i Janarit"
        uint8 semestri;    // 1..10
        uint64 fillimi;    // unix timestamp
        uint64 mbarimi;    // unix timestamp
        bool ekziston;
    }

    struct Regjistrim {
        bytes32 commit;    // keccak256(abi.encode(student, lendaId, afatId, nota, salt))
        address profesor;
        uint64 koha;
        uint16 versioni;   // 1 = origjinale, >1 = e korrigjuar
    }

    enum StatusiAnkeses { AsnjeAnkese, EHapur, EPranuar, ERefuzuar, EZgjidhur }

    mapping(uint256 => Afat) public afatet;
    mapping(uint256 => address) public profesoriILendes;
    mapping(bytes32 => Regjistrim) public notat;
    mapping(bytes32 => StatusiAnkeses) public ankesat;

    event ProfesoriUCaktua(uint256 indexed lendaId, address indexed profesor);
    event AfatiUKrijua(uint256 indexed afatId, string emri, uint8 semestri, uint64 fillimi, uint64 mbarimi);
    event AfatiUMbyll(uint256 indexed afatId, uint64 koha);
    event NotaUVendos(bytes32 indexed celesi, address indexed student, uint256 indexed lendaId, uint256 afatId, bytes32 commit);
    event NotaUKorrigjua(bytes32 indexed celesi, bytes32 commitIVjeter, bytes32 commitIRi, address nga, string arsyeja, uint16 versioni);
    event AnkesaUHap(bytes32 indexed celesi, address indexed student, string arsyeja);
    event AnkesaUPergjigj(bytes32 indexed celesi, bool pranohet, string pergjigja);

    error AfatiEkziston();
    error AfatiNukEkziston();
    error DatatGabim();
    error AfatiMbyllur();
    error JoProfesoriILendes();
    error NotaEkziston();
    error NotaNukEkziston();
    error CommitBosh();
    error SkeLeje();
    error ArsyetimiMungon();
    error AnkesaGabim();

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ───────────── Admin ─────────────

    function caktoProfesorin(uint256 lendaId, address profesor) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _grantRole(PROFESOR_ROLE, profesor);
        profesoriILendes[lendaId] = profesor;
        emit ProfesoriUCaktua(lendaId, profesor);
    }

    function krijoAfat(uint256 afatId, string calldata emri, uint8 semestri, uint64 fillimi, uint64 mbarimi)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (afatet[afatId].ekziston) revert AfatiEkziston();
        if (mbarimi <= fillimi) revert DatatGabim();
        afatet[afatId] = Afat(emri, semestri, fillimi, mbarimi, true);
        emit AfatiUKrijua(afatId, emri, semestri, fillimi, mbarimi);
    }

    /// @notice Mbyll afatin para kohe (e dobishme edhe per demo).
    function mbyllAfatin(uint256 afatId) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Afat storage a = afatet[afatId];
        if (!a.ekziston) revert AfatiNukEkziston();
        if (block.timestamp < a.mbarimi) a.mbarimi = uint64(block.timestamp);
        emit AfatiUMbyll(afatId, uint64(block.timestamp));
    }

    // ───────────── Profesori ─────────────

    function vendosNoten(address student, uint256 lendaId, uint256 afatId, bytes32 commit)
        external
        onlyRole(PROFESOR_ROLE)
    {
        if (profesoriILendes[lendaId] != msg.sender) revert JoProfesoriILendes();
        if (!afatiHapur(afatId)) revert AfatiMbyllur();
        if (commit == bytes32(0)) revert CommitBosh();

        bytes32 k = celesi(student, lendaId, afatId);
        if (notat[k].commit != bytes32(0)) revert NotaEkziston();

        notat[k] = Regjistrim(commit, msg.sender, uint64(block.timestamp), 1);
        emit NotaUVendos(k, student, lendaId, afatId, commit);
    }

    /// @notice Korrigjim i notes. Lejohet:
    ///  - profesorit te lendes, nese afati eshte ende i hapur, ose nese ankesa u pranua;
    ///  - adminit, ne cdo kohe.
    ///  Gjithmone kerkon arsyetim dhe e ruan historine ne event.
    function korrigjoNoten(
        address student,
        uint256 lendaId,
        uint256 afatId,
        bytes32 commitIRi,
        string calldata arsyeja
    ) external {
        bytes32 k = celesi(student, lendaId, afatId);
        Regjistrim storage r = notat[k];
        if (r.commit == bytes32(0)) revert NotaNukEkziston();
        if (commitIRi == bytes32(0)) revert CommitBosh();
        if (bytes(arsyeja).length == 0) revert ArsyetimiMungon();

        bool eshteAdmin = hasRole(DEFAULT_ADMIN_ROLE, msg.sender);
        bool eshteProf = profesoriILendes[lendaId] == msg.sender;
        bool ankesaPranuar = ankesat[k] == StatusiAnkeses.EPranuar;
        if (!eshteAdmin && !(eshteProf && (afatiHapur(afatId) || ankesaPranuar))) revert SkeLeje();

        bytes32 iVjeter = r.commit;
        r.commit = commitIRi;
        r.koha = uint64(block.timestamp);
        r.versioni += 1;
        if (ankesaPranuar) ankesat[k] = StatusiAnkeses.EZgjidhur;

        emit NotaUKorrigjua(k, iVjeter, commitIRi, msg.sender, arsyeja, r.versioni);
    }

    function pergjigjuAnkeses(
        address student,
        uint256 lendaId,
        uint256 afatId,
        bool pranohet,
        string calldata pergjigja
    ) external {
        bytes32 k = celesi(student, lendaId, afatId);
        if (ankesat[k] != StatusiAnkeses.EHapur) revert AnkesaGabim();
        if (profesoriILendes[lendaId] != msg.sender && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert SkeLeje();

        ankesat[k] = pranohet ? StatusiAnkeses.EPranuar : StatusiAnkeses.ERefuzuar;
        emit AnkesaUPergjigj(k, pranohet, pergjigja);
    }

    // ───────────── Studenti ─────────────

    function hapAnkese(uint256 lendaId, uint256 afatId, string calldata arsyeja) external {
        bytes32 k = celesi(msg.sender, lendaId, afatId);
        if (notat[k].commit == bytes32(0)) revert NotaNukEkziston();
        if (bytes(arsyeja).length == 0) revert ArsyetimiMungon();
        StatusiAnkeses s = ankesat[k];
        if (s == StatusiAnkeses.EHapur || s == StatusiAnkeses.EPranuar) revert AnkesaGabim();

        ankesat[k] = StatusiAnkeses.EHapur;
        emit AnkesaUHap(k, msg.sender, arsyeja);
    }

    // ───────────── Lexim / verifikim (pa wallet) ─────────────

    function afatiHapur(uint256 afatId) public view returns (bool) {
        Afat storage a = afatet[afatId];
        return a.ekziston && block.timestamp >= a.fillimi && block.timestamp < a.mbarimi;
    }

    function celesi(address student, uint256 lendaId, uint256 afatId) public pure returns (bytes32) {
        return keccak256(abi.encode(student, lendaId, afatId));
    }

    /// @notice Punedhenesi/universiteti verifikon noten me te dhenat qe ia jep studenti.
    function verifiko(address student, uint256 lendaId, uint256 afatId, uint8 nota, bytes32 salt)
        external
        view
        returns (bool)
    {
        bytes32 c = notat[celesi(student, lendaId, afatId)].commit;
        return c != bytes32(0) && c == keccak256(abi.encode(student, lendaId, afatId, nota, salt));
    }
}
