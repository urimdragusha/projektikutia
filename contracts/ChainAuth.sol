// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title  ChainAuth — kush ka qasje në SEMS
 * @notice Çdo portofol ka një rol: Asnjë (0), Student (1) ose Profesor (2).
 *         Rolet i cakton vetëm `owner` (llogaria që e publikoi kontratën, p.sh. nga Remix).
 *         `owner` nuk është përdorues i portalit — ai vetëm regjistron portofolat.
 *
 *         Për të ndërprerë qasjen e dikujt (Kill-Switch): setRole(adresa, 0).
 *         Backend-i e rikontrollon rolin në çdo kërkesë, prandaj edhe sesionet aktive ndalen.
 *
 *         Ankorimi i notave: profesori nënshkruan notën me EIP-712 (jashtë zinxhirit); këtu ruhet
 *         VETËM hash-i (digest) i saj. Emri, ID-ja dhe nota vetë nuk shkojnë kurrë on-chain (GDPR).
 *         Kushdo mund ta dërgojë ankorimin (p.sh. relayer-i i backend-it që paguan gas), sepse kontrata
 *         vetë e verifikon nënshkrimin dhe kërkon që nënshkruesi të jetë profesor.
 */
contract ChainAuth {
    enum Role {
        None,
        Student,
        Professor
    }

    address public owner;
    mapping(address => Role) public roleOf;

    struct Anchor {
        address professor;
        uint64 anchoredAt;
    }

    mapping(bytes32 => Anchor) private _anchors;

    event RoleChanged(address indexed account, Role role, uint256 timestamp);
    event GradeAnchored(bytes32 indexed digest, address indexed professor, uint256 timestamp);

    modifier onlyOwner() {
        require(msg.sender == owner, "Vetem owner");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    /// @notice Cakton rolin e një portofoli (0 = heq qasjen).
    function setRole(address account, Role role) external onlyOwner {
        require(account != address(0), "Adresa zero nuk lejohet");
        roleOf[account] = role;
        emit RoleChanged(account, role, block.timestamp);
    }

    /// @notice 0 = pa qasje, 1 = student, 2 = profesor.
    function getRole(address account) external view returns (uint8) {
        return uint8(roleOf[account]);
    }

    function hasAccess(address account) external view returns (bool) {
        return roleOf[account] != Role.None;
    }

    /// @notice Ankoron hash-in EIP-712 të një note të nënshkruar nga një profesor aktiv.
    /// @param digest    keccak256("\x19\x01" ‖ domainSeparator ‖ structHash) i mesazhit Grade.
    /// @param signature Nënshkrimi 65-byte (r ‖ s ‖ v) i profesorit mbi `digest`.
    function anchorGrade(bytes32 digest, bytes calldata signature) external {
        require(_anchors[digest].anchoredAt == 0, "Tashme i ankoruar");
        address signer = _recover(digest, signature);
        require(roleOf[signer] == Role.Professor, "Nenshkruesi nuk eshte profesor");
        _anchors[digest] = Anchor(signer, uint64(block.timestamp));
        emit GradeAnchored(digest, signer, block.timestamp);
    }

    /// @notice Kush e nënshkroi dhe kur u ankorua hash-i. anchoredAt = 0 nëse nuk është ankoruar.
    function getAnchor(bytes32 digest) external view returns (address professor, uint64 anchoredAt) {
        Anchor memory a = _anchors[digest];
        return (a.professor, a.anchoredAt);
    }

    function _recover(bytes32 digest, bytes calldata signature) private pure returns (address) {
        require(signature.length == 65, "Nenshkrim i pavlefshem");
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }
        if (v < 27) v += 27;
        // Refuzon nënshkrimet "malleable" (s në gjysmën e sipërme të kurbës).
        require(uint256(s) <= 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0, "Nenshkrim i pavlefshem");
        address signer = ecrecover(digest, v, r, s);
        require(signer != address(0), "Nenshkrim i pavlefshem");
        return signer;
    }
}
