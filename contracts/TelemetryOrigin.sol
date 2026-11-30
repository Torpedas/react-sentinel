// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

/// @title TelemetryOrigin — Base Sepolia AI Risk Telemetry Emitter
/// @notice Emits timestamp-guarded vault anomaly telemetry for Reactive Network monitoring.
contract TelemetryOrigin {
    event VaultRiskSignal(
        address indexed vault,
        uint256 indexed anomalyScore,
        uint256 indexed outflowBps,
        uint256 timestamp,
        bytes32 modelDigest
    );

    event CooldownUpdated(uint256 previousSeconds, uint256 newSeconds);

    error CooldownActive(uint256 nextAllowedTimestamp);
    error ScoreOutOfRange(uint256 score);
    error Unauthorized();

    address public immutable owner;
    uint256 public cooldownSeconds;
    mapping(address => uint256) public lastSignalAt;
    uint256 public totalSignalsEmitted;

    constructor(uint256 _cooldownSeconds) {
        owner = msg.sender;
        cooldownSeconds = _cooldownSeconds;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    /// @notice Updates timestamp-based cooldown (safe for Base Sepolia ~200ms block cadence).
    function setCooldownSeconds(uint256 _cooldownSeconds) external onlyOwner {
        emit CooldownUpdated(cooldownSeconds, _cooldownSeconds);
        cooldownSeconds = _cooldownSeconds;
    }

    /// @notice Emits an AI risk & outflow signal picked up cross-chain by Reactive Lasna.
    function emitRiskSignal(
        address vault,
        uint256 anomalyScore,
        uint256 outflowBps,
        bytes32 modelDigest
    ) external {
        if (anomalyScore > 10_000 || outflowBps > 10_000) {
            revert ScoreOutOfRange(anomalyScore > 10_000 ? anomalyScore : outflowBps);
        }
        uint256 last = lastSignalAt[vault];
        if (last != 0 && block.timestamp < last + cooldownSeconds) {
            revert CooldownActive(last + cooldownSeconds);
        }

        lastSignalAt[vault] = block.timestamp;
        unchecked {
            totalSignalsEmitted += 1;
        }

        emit VaultRiskSignal(
            vault,
            anomalyScore,
            outflowBps,
            block.timestamp,
            modelDigest
        );
    }
}
