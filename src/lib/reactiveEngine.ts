import {
  createPublicClient,
  defineChain,
  encodeFunctionData,
  http,
  keccak256,
  parseEther,
  toHex,
  type Address,
  type Hex
} from 'viem';
import { baseSepolia } from 'viem/chains';
import { CONTRACT_ARTIFACTS } from '../generated/contracts';

export const reactiveLasna = defineChain({
  id: 5318007,
  name: 'Reactive Lasna Testnet',
  nativeCurrency: { name: 'Lasna REACT', symbol: 'lREACT', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://lasna-rpc.rnk.dev/'] }
  },
  blockExplorers: {
    default: { name: 'Reactscan Lasna', url: 'https://lasna.reactscan.net' }
  },
  testnet: true
});

export const NETWORK_CONSTANTS = {
  BASE_SEPOLIA_CHAIN_ID: 84532,
  BASE_SEPOLIA_CALLBACK_PROXY: '0x476F44b11F5C942c58f4c8E3d0300E5710743585' as Address,
  BASE_SEPOLIA_REACTIVE_FAUCET: '0x2afaFD298b23b62760711756088F75B7409f5967' as Address,
  BASE_SEPOLIA_EXPLORER: 'https://sepolia.basescan.org',
  LASNA_CHAIN_ID: 5318007,
  LASNA_RPC: 'https://lasna-rpc.rnk.dev/',
  LASNA_SYSTEM_CONTRACT: '0x8888888888888888888888888888888888888888' as Address,
  SEPOLIA_CALLBACK_PROXY: '0xc9f36411C9897e7F959D99ffca2a0Ba7ee0D7bDA' as Address,
  LASNA_EXPLORER: 'https://lasna.reactscan.net',
  DEFAULT_THRESHOLD_BPS: 7500,
  DEFAULT_MAX_OUTFLOW_BPS: 1500,
  DEFAULT_COOLDOWN_SEC: 15
};

export interface RiskFeatureVector {
  outflowSpikeBps: number;
  velocityScoreBps: number;
  liquiditySkewBps: number;
  oracleDeviationBps: number;
}

export interface RiskEvaluation {
  anomalyScoreBps: number;
  outflowBps: number;
  compositeRiskBps: number;
  shouldTriggerCallback: boolean;
  modelDigest: Hex;
  reasoning: string;
}

export interface DeploymentState {
  originAddress?: Address;
  callbackAddress?: Address;
  reactiveAddress?: Address;
  originDeployTx?: Hex;
  callbackDeployTx?: Hex;
  reactiveDeployTx?: Hex;
  signalTxHash?: Hex;
  reactiveTxHash?: Hex;
  callbackTxHash?: Hex;
}

/**
 * Exact parity with SentinelReactive.computeCompositeRisk(anomalyScore, outflowBps) in Solidity 0.8.29
 */
export function computeCompositeRiskBps(anomalyScoreBps: number, outflowBps: number): number {
  return Math.floor((anomalyScoreBps * 65 + outflowBps * 35) / 100);
}

/**
 * Computes neural-style risk weights & deterministic keccak256 model digest passed on-chain.
 */
export function evaluateRiskFeatures(
  features: RiskFeatureVector,
  thresholdBps = NETWORK_CONSTANTS.DEFAULT_THRESHOLD_BPS,
  maxOutflowBps = NETWORK_CONSTANTS.DEFAULT_MAX_OUTFLOW_BPS
): RiskEvaluation {
  const anomalyScoreBps = Math.min(
    10_000,
    Math.round(
      features.velocityScoreBps * 0.45 +
        features.liquiditySkewBps * 0.35 +
        features.oracleDeviationBps * 0.2
    )
  );
  const outflowBps = Math.min(10_000, Math.round(features.outflowSpikeBps));
  const compositeRiskBps = computeCompositeRiskBps(anomalyScoreBps, outflowBps);
  const shouldTriggerCallback =
    anomalyScoreBps >= thresholdBps ||
    outflowBps >= maxOutflowBps ||
    compositeRiskBps >= thresholdBps;

  const digestInput = JSON.stringify({
    v: 1,
    anomalyScoreBps,
    outflowBps,
    compositeRiskBps
  });
  const modelDigest = keccak256(toHex(digestInput));

  const triggers: string[] = [];
  if (anomalyScoreBps >= thresholdBps) triggers.push(`anomaly ${anomalyScoreBps} >= ${thresholdBps} bps`);
  if (outflowBps >= maxOutflowBps) triggers.push(`outflow ${outflowBps} >= ${maxOutflowBps} bps`);
  if (compositeRiskBps >= thresholdBps) triggers.push(`composite ${compositeRiskBps} >= ${thresholdBps} bps`);

  const reasoning = shouldTriggerCallback
    ? `CRITICAL RISK ESCALATION (${triggers.join('; ')}). SentinelReactive dispatches Callback to lock GuardianVault.`
    : `NOMINAL STATE (composite ${compositeRiskBps} bps < threshold ${thresholdBps} bps, outflow ${outflowBps} < ${maxOutflowBps} bps). No callback needed.`;

  return {
    anomalyScoreBps,
    outflowBps,
    compositeRiskBps,
    shouldTriggerCallback,
    modelDigest,
    reasoning
  };
}

export function encodeCallbackSimulationPayload(
  vault: Address,
  compositeRiskBps: number,
  signalTimestamp: number,
  modelDigest: Hex
): Hex {
  return encodeFunctionData({
    abi: CONTRACT_ARTIFACTS.GuardianVaultCallback.abi,
    functionName: 'engageCircuitBreaker',
    args: [
      '0x0000000000000000000000000000000000000000',
      vault,
      BigInt(compositeRiskBps),
      BigInt(signalTimestamp),
      modelDigest
    ]
  });
}

export function getPublicClients() {
  return {
    baseClient: createPublicClient({
      chain: baseSepolia,
      transport: http('https://sepolia.base.org')
    }),
    lasnaClient: createPublicClient({
      chain: reactiveLasna,
      transport: http(NETWORK_CONSTANTS.LASNA_RPC)
    })
  };
}

export async function switchWalletChain(
  ethereum: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  chain: 'baseSepolia' | 'lasna'
) {
  const hexChainId = chain === 'baseSepolia' ? '0x14a34' : '0x512577';
  try {
    await ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: hexChainId }]
    });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902 && chain === 'lasna') {
      await ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: hexChainId,
            chainName: 'Reactive Lasna Testnet',
            nativeCurrency: { name: 'Lasna REACT', symbol: 'lREACT', decimals: 18 },
            rpcUrls: [NETWORK_CONSTANTS.LASNA_RPC],
            blockExplorerUrls: [NETWORK_CONSTANTS.LASNA_EXPLORER]
          }
        ]
      });
    } else if (code === 4902 && chain === 'baseSepolia') {
      await ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: hexChainId,
            chainName: 'Base Sepolia',
            nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://sepolia.base.org'],
            blockExplorerUrls: [NETWORK_CONSTANTS.BASE_SEPOLIA_EXPLORER]
          }
        ]
      });
    } else {
      throw err;
    }
  }
}

export function buildFaucetCallValueWei(ethAmount = '0.01'): Hex {
  return toHex(parseEther(ethAmount));
}
