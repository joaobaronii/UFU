// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IParImparBet {
    function createGame(
        string calldata description,
        bytes32 commitHash
    ) external payable returns (uint256 gameId);

    function joinGame(uint256 gameId, uint8 choice) external payable;

    function cancelGame(uint256 gameId) external;

    function claimTimeout(uint256 gameId) external;

    function withdraw() external;
}

/**
 * @title ReentrancyAttacker
 * @notice Contrato auxiliar de testes unitários para validar a proteção nonReentrant
 *         e o padrão CEI na função withdraw() do ParImparBet.
 */
contract ReentrancyAttacker {
    IParImparBet public immutable target;

    bool public catchInnerRevert;
    bool public reentryAttempted;
    bool public reentrySucceeded;
    bytes public lastRevertData;
    uint256 public reentryAttempts;
    uint256 public maxReentryAttempts = 1;

    constructor(address _target) {
        target = IParImparBet(_target);
    }

    function createGame(
        string calldata description,
        bytes32 commitHash
    ) external payable returns (uint256) {
        return target.createGame{value: msg.value}(description, commitHash);
    }

    function joinGame(uint256 gameId, uint8 choice) external payable {
        target.joinGame{value: msg.value}(gameId, choice);
    }

    function cancelGame(uint256 gameId) external {
        target.cancelGame(gameId);
    }

    function claimTimeout(uint256 gameId) external {
        target.claimTimeout(gameId);
    }

    function triggerWithdraw(bool _catchInnerRevert) external {
        catchInnerRevert = _catchInnerRevert;
        reentryAttempted = false;
        reentrySucceeded = false;
        reentryAttempts = 0;
        lastRevertData = "";

        target.withdraw();
    }

    receive() external payable {
        if (reentryAttempts < maxReentryAttempts) {
            reentryAttempts += 1;
            reentryAttempted = true;

            if (catchInnerRevert) {
                try target.withdraw() {
                    reentrySucceeded = true;
                } catch (bytes memory reason) {
                    lastRevertData = reason;
                }
            } else {
                target.withdraw();
                reentrySucceeded = true;
            }
        }
    }
}
