import { readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, keccak256, parseEther, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';
import { reactiveLasna, NETWORK_CONSTANTS } from '../src/lib/reactiveEngine.ts';
import { CONTRACT_ARTIFACTS } from '../src/generated/contracts.ts';

// Helper script for deploying TelemetryOrigin, GuardianVaultCallback, and SentinelReactive
// Usage: PRIVATE_KEY=0x... npx tsx scripts/deploy-and-prove.mjs

async function main() {
  const pk = process.env.PRIVATE_KEY;
  if (!pk || !pk.startsWith('0x')) {
    console.error('Missing PRIVATE_KEY=0x... environment variable (needs >= 0.03 Base Sepolia ETH).');
    process.exit(1);
  }

  const account = privateKeyToAccount(pk);
  console.log('Deployer address:', account.address);

  const basePublic = createPublicClient({ chain: baseSepolia, transport: http('https://sepolia.base.org') });
  const baseWallet = createWalletClient({ account, chain: baseSepolia, transport: http('https://sepolia.base.org') });
  const lasnaPublic = createPublicClient({ chain: reactiveLasna, transport: http(NETWORK_CONSTANTS.LASNA_RPC) });
  const lasnaWallet = createWalletClient({ account, chain: reactiveLasna, transport: http(NETWORK_CONSTANTS.LASNA_RPC) });

  // 1. Check Lasna balance; bridge 0.01 Base Sepolia ETH -> 1 lREACT if low
  const lasnaBal = await lasnaPublic.getBalance({ address: account.address });
  if (lasnaBal < parseEther('0.1')) {
    console.log('Funding Lasna via Reactive Faucet (0.01 Base Sepolia ETH -> 1 lREACT)...');
    const faucetTx = await baseWallet.sendTransaction({
      to: NETWORK_CONSTANTS.BASE_SEPOLIA_REACTIVE_FAUCET,
      value: parseEther('0.01')
    });
    await basePublic.waitForTransactionReceipt({ hash: faucetTx });
    console.log('Faucet bridge tx:', faucetTx, '— waiting 12s for lREACT arrival...');
    await new Promise((r) => setTimeout(r, 12_000));
  }

  // 2. Deploy Origin & Callback on Base Sepolia
  console.log('Deploying TelemetryOrigin on Base Sepolia...');
  const originHash = await baseWallet.deployContract({
    abi: CONTRACT_ARTIFACTS.TelemetryOrigin.abi,
    bytecode: CONTRACT_ARTIFACTS.TelemetryOrigin.bytecode,
    args: [BigInt(NETWORK_CONSTANTS.DEFAULT_COOLDOWN_SEC)]
  });
  const originReceipt = await basePublic.waitForTransactionReceipt({ hash: originHash });
  const originAddress = originReceipt.contractAddress;

  console.log('Deploying GuardianVaultCallback on Base Sepolia...');
  const cbHash = await baseWallet.deployContract({
    abi: CONTRACT_ARTIFACTS.GuardianVaultCallback.abi,
    bytecode: CONTRACT_ARTIFACTS.GuardianVaultCallback.bytecode,
    args: [NETWORK_CONSTANTS.BASE_SEPOLIA_CALLBACK_PROXY],
    value: parseEther('0.005')
  });
  const cbReceipt = await basePublic.waitForTransactionReceipt({ hash: cbHash });
  const callbackAddress = cbReceipt.contractAddress;

  // 3. Deploy SentinelReactive on Reactive Lasna
  console.log('Deploying SentinelReactive on Reactive Lasna...');
  const reactiveHash = await lasnaWallet.deployContract({
    abi: CONTRACT_ARTIFACTS.SentinelReactive.abi,
    bytecode: CONTRACT_ARTIFACTS.SentinelReactive.bytecode,
    args: [
      BigInt(NETWORK_CONSTANTS.BASE_SEPOLIA_CHAIN_ID),
      BigInt(NETWORK_CONSTANTS.BASE_SEPOLIA_CHAIN_ID),
      originAddress,
      callbackAddress,
      BigInt(NETWORK_CONSTANTS.DEFAULT_THRESHOLD_BPS),
      BigInt(NETWORK_CONSTANTS.DEFAULT_MAX_OUTFLOW_BPS)
    ],
    value: parseEther('0.05')
  });
  const reactiveReceipt = await lasnaPublic.waitForTransactionReceipt({ hash: reactiveHash });
  const reactiveAddress = reactiveReceipt.contractAddress;

  // 4. Fire Origin signal to trigger full Reactive loop
  console.log('Emitting critical VaultRiskSignal on Base Sepolia...');
  const digest = keccak256(toHex('flash-loan-attack-proof'));
  const signalHash = await baseWallet.writeContract({
    address: originAddress,
    abi: CONTRACT_ARTIFACTS.TelemetryOrigin.abi,
    functionName: 'emitRiskSignal',
    args: [callbackAddress, 8900n, 4200n, digest]
  });
  await basePublic.waitForTransactionReceipt({ hash: signalHash });

  const proof = {
    networkOrigin: 'Base Sepolia (84532)',
    networkReactive: 'Reactive Lasna (5318007)',
    originAddress,
    callbackAddress,
    reactiveAddress,
    originDeployTx: originHash,
    callbackDeployTx: cbHash,
    reactiveDeployTx: reactiveHash,
    originTriggerTx: signalHash
  };
  writeFileSync('deployment-proof.json', JSON.stringify(proof, null, 2));
  console.log('Saved deployment-proof.json:\n', JSON.stringify(proof, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
