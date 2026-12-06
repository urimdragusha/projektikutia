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
 */
contract ChainAuth {
    enum Role {
        None,
        Student,
        Professor
    }

    address public owner;
    mapping(address => Role) public roleOf;

    event RoleChanged(address indexed account, Role role, uint256 timestamp);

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
}
