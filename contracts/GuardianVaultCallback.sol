// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import './reactive-lib/abstract-base/AbstractCallback.sol';

/// @title GuardianVaultCallback — Base Sepolia Automated Circuit-Breaker Vault
/// @notice Receives authenticated callbacks from Reactive Network Callback Proxy to lock compromised vaults.
contract GuardianVaultCallback is AbstractCallback {
    struct IncidentRecord {
        address vault;
        uint256 compositeRisk;
        uint256 signalTimestamp;
        uint256 protectedAt;
        bytes32 modelDigest;
    }

    error CircuitBreakerEngaged(address vault);
    error InsufficientBalance();
    error UnauthorizedOwner();

    event Deposited(address indexed account, uint256 amount);
    event Withdrawn(address indexed account, uint256 amount);
    event CircuitBreakerTriggered(
        address indexed reactiveVm,
        address indexed vault,
        uint256 compositeRisk,
        uint256 latencySeconds,
        bytes32 modelDigest
    );
    event CircuitBreakerReset(address indexed vault, uint256 timestamp);

    address public immutable owner;
    mapping(address => uint256) public balances;
    mapping(address => bool) public vaultLocked;
    IncidentRecord[] public incidents;

    constructor(address _callbackSender) AbstractCallback(_callbackSender) payable {
        owner = msg.sender;
    }

    function deposit() external payable {
        if (vaultLocked[address(this)]) revert CircuitBreakerEngaged(address(this));
        balances[msg.sender] += msg.value;
        emit Deposited(msg.sender, msg.value);
    }

    function withdraw(uint256 amount) external {
        if (vaultLocked[address(this)]) revert CircuitBreakerEngaged(address(this));
        if (balances[msg.sender] < amount) revert InsufficientBalance();
        balances[msg.sender] -= amount;
        (bool ok, ) = payable(msg.sender).call{value: amount}('');
        require(ok, 'ETH transfer failed');
        emit Withdrawn(msg.sender, amount);
    }

    /// @notice Invoked automatically by Base Sepolia Callback Proxy on Reactive Network trigger.
    function engageCircuitBreaker(
        address sender,
        address vault,
        uint256 compositeRisk,
        uint256 signalTimestamp,
        bytes32 modelDigest
    ) external authorizedSenderOnly rvmIdOnly(sender) {
        vaultLocked[vault] = true;
        vaultLocked[address(this)] = true;

        uint256 latency = block.timestamp > signalTimestamp
            ? block.timestamp - signalTimestamp
            : 0;

        incidents.push(
            IncidentRecord({
                vault: vault,
                compositeRisk: compositeRisk,
                signalTimestamp: signalTimestamp,
                protectedAt: block.timestamp,
                modelDigest: modelDigest
            })
        );

        emit CircuitBreakerTriggered(
            sender,
            vault,
            compositeRisk,
            latency,
            modelDigest
        );
    }

    function resetCircuitBreaker(address vault) external {
        if (msg.sender != owner) revert UnauthorizedOwner();
        vaultLocked[vault] = false;
        vaultLocked[address(this)] = false;
        emit CircuitBreakerReset(vault, block.timestamp);
    }

    function incidentCount() external view returns (uint256) {
        return incidents.length;
    }
}
