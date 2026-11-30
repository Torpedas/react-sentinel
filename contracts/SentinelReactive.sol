// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import './reactive-lib/interfaces/IReactive.sol';
import './reactive-lib/abstract-base/AbstractReactive.sol';

/// @title SentinelReactive — Reactive Lasna Autonomous Risk Policy Brain
/// @notice Listens to TelemetryOrigin events on Base Sepolia and dispatches zero-bot callbacks.
contract SentinelReactive is IReactive, AbstractReactive {
    uint256 public constant VAULT_RISK_SIGNAL_TOPIC_0 =
        uint256(keccak256('VaultRiskSignal(address,uint256,uint256,uint256,bytes32)'));

    uint64 private constant CALLBACK_GAS_LIMIT = 1_000_000;

    uint256 public immutable originChainId;
    uint256 public immutable destinationChainId;
    address public immutable originContract;
    address public immutable callbackContract;
    uint256 public thresholdScoreBps;
    uint256 public maxOutflowBps;

    uint256 public reactionsEvaluated;
    uint256 public callbacksDispatched;

    event PolicyThresholdUpdated(uint256 thresholdScoreBps, uint256 maxOutflowBps);
    event RiskEvaluated(
        address indexed vault,
        uint256 compositeRisk,
        bool triggeredCallback
    );

    constructor(
        uint256 _originChainId,
        uint256 _destinationChainId,
        address _originContract,
        address _callbackContract,
        uint256 _thresholdScoreBps,
        uint256 _maxOutflowBps
    ) payable {
        originChainId = _originChainId;
        destinationChainId = _destinationChainId;
        originContract = _originContract;
        callbackContract = _callbackContract;
        thresholdScoreBps = _thresholdScoreBps;
        maxOutflowBps = _maxOutflowBps;

        if (!vm) {
            service.subscribe(
                originChainId,
                originContract,
                VAULT_RISK_SIGNAL_TOPIC_0,
                REACTIVE_IGNORE,
                REACTIVE_IGNORE,
                REACTIVE_IGNORE
            );
        }
    }

    function computeCompositeRisk(
        uint256 anomalyScore,
        uint256 outflowBps
    ) public pure returns (uint256) {
        return (anomalyScore * 65 + outflowBps * 35) / 100;
    }

    /// @notice Invoked inside ReactVM whenever TelemetryOrigin emits VaultRiskSignal.
    function react(LogRecord calldata log) external vmOnly {
        if (log.topic_0 != VAULT_RISK_SIGNAL_TOPIC_0) return;

        address vault = address(uint160(log.topic_1));
        uint256 anomalyScore = log.topic_2;
        uint256 outflowBps = log.topic_3;
        (uint256 signalTimestamp, bytes32 modelDigest) = abi.decode(log.data, (uint256, bytes32));

        uint256 compositeRisk = computeCompositeRisk(anomalyScore, outflowBps);
        unchecked {
            reactionsEvaluated += 1;
        }

        bool shouldTrigger =
            anomalyScore >= thresholdScoreBps ||
            outflowBps >= maxOutflowBps ||
            compositeRisk >= thresholdScoreBps;

        emit RiskEvaluated(vault, compositeRisk, shouldTrigger);

        if (shouldTrigger) {
            unchecked {
                callbacksDispatched += 1;
            }
            bytes memory payload = abi.encodeWithSignature(
                'engageCircuitBreaker(address,address,uint256,uint256,bytes32)',
                address(0),
                vault,
                compositeRisk,
                signalTimestamp,
                modelDigest
            );
            emit Callback(destinationChainId, callbackContract, CALLBACK_GAS_LIMIT, payload);
        }
    }
}
