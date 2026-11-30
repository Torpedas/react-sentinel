// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import { AbstractReactive } from './reactive-lib-omni/base/AbstractReactive.sol';
import { ISystemContract } from './reactive-lib-omni/interfaces/ISystemContract.sol';

/// @title SentinelReactive — Reactive Omni Autonomous Risk Policy Brain
/// @notice Subscribes to TelemetryOrigin events via SYSTEM (0x8888...8888) and calls requestCallbackV_1_0.
contract SentinelReactive is AbstractReactive {
    uint256 public constant VAULT_RISK_SIGNAL_TOPIC_0 =
        uint256(keccak256('VaultRiskSignal(address,uint256,uint256,uint256,bytes32)'));

    uint64 private constant CALLBACK_GAS_LIMIT = 1_000_000;

    address public immutable owner;
    uint256 public immutable originChainId;
    uint256 public immutable destinationChainId;
    address public immutable originContract;
    address public callbackContract;
    uint256 public thresholdScoreBps;
    uint256 public maxOutflowBps;

    uint256 public reactionsEvaluated;
    uint256 public callbacksDispatched;

    error UnauthorizedOwner();
    error CallbackNotConfigured();

    event CallbackContractConfigured(address indexed callbackContract);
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
        owner = msg.sender;
        originChainId = _originChainId;
        destinationChainId = _destinationChainId;
        originContract = _originContract;
        callbackContract = _callbackContract;
        thresholdScoreBps = _thresholdScoreBps;
        maxOutflowBps = _maxOutflowBps;

        SYSTEM.subscribe(
            originChainId,
            originContract,
            VAULT_RISK_SIGNAL_TOPIC_0,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE
        );
    }

    function setCallbackContract(address _callbackContract) external {
        if (msg.sender != owner) revert UnauthorizedOwner();
        callbackContract = _callbackContract;
        emit CallbackContractConfigured(_callbackContract);
    }

    function coverDebt() external {
        _coverDebt();
    }

    function computeCompositeRisk(
        uint256 anomalyScore,
        uint256 outflowBps
    ) public pure returns (uint256) {
        return (anomalyScore * 65 + outflowBps * 35) / 100;
    }

    /// @notice Invoked directly by Reactive Omni SYSTEM (0x8888...8888) on matched event logs.
    function react(LogRecord calldata log_) external override onlySystem {
        if (log_.topic0 != VAULT_RISK_SIGNAL_TOPIC_0) return;
        if (callbackContract == address(0)) revert CallbackNotConfigured();

        address vault = address(uint160(log_.topic1));
        uint256 anomalyScore = log_.topic2;
        uint256 outflowBps = log_.topic3;
        (uint256 signalTimestamp, bytes32 modelDigest) = abi.decode(log_.data, (uint256, bytes32));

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
            SYSTEM.requestCallbackV_1_0(
                ISystemContract.CallbackConfiguration_V_1_0({
                    chainId: destinationChainId,
                    recipient: callbackContract,
                    gasLimit: CALLBACK_GAS_LIMIT,
                    payload: payload
                })
            );
        }
    }
}
