import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createPublicClient, createWalletClient, defineChain, http, keccak256, parseEther, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';

const root = path.resolve(import.meta.dirname, '..');
const artifacts = JSON.parse(readFileSync(path.join(root, 'scripts', 'artifacts.json'), 'utf8'));

function loadPrivateKey() {
  if (process.env.PRIVATE_KEY && process.env.PRIVATE_KEY.startsWith('0x')) {
    return process.env.PRIVATE_KEY.trim();
  }
  const envPath = path.join(root, '.env');
  if (existsSync(envPath)) {
    const lines = readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^PRIVATE_KEY=(0x[0-9a-fA-F]{64})/);
      if (m) return m[1];
    }
  }
  throw new Error('Missing PRIVATE_KEY in env or .env');
}

const reactiveLasna = defineChain({
  id: 5318007,
  name: 'Reactive Lasna Testnet',
  nativeCurrency: { name: 'Lasna REACT', symbol: 'lREACT', decimals: 18 },
  rpcUrls: { default: { http: ['https://lasna-rpc.rnk.dev/'] } },
  testnet: true,
});

const BASE_SEPOLIA_CHAIN_ID = 84532n;
const CALLBACK_PROXY = '0xa6eA49Ed671B8a4dfCDd34E36b7a75Ac79B8A5a6';
const REACTIVE_FAUCET = '0x2afaFD298b23b62760711756088F75B7409f5967';

async function main() {
  const pk = loadPrivateKey();
  const account = privateKeyToAccount(pk);
  console.log('Deployer address:', account.address);

  const basePublic = createPublicClient({ chain: baseSepolia, transport: http('https://sepolia.base.org') });
  const baseWallet = createWalletClient({ account, chain: baseSepolia, transport: http('https://sepolia.base.org') });
  const lasnaPublic = createPublicClient({ chain: reactiveLasna, transport: http('https://lasna-rpc.rnk.dev/') });
  const lasnaWallet = createWalletClient({ account, chain: reactiveLasna, transport: http('https://lasna-rpc.rnk.dev/') });

  const baseBal = await basePublic.getBalance({ address: account.address });
  console.log('Base Sepolia balance (wei):', baseBal.toString());
  if (baseBal < parseEther('0.02')) {
    throw new Error(`Insufficient Base Sepolia ETH at ${account.address}. Fund >= 0.02 ETH first.`);
  }

  // 1. Bridge 0.01 Base Sepolia ETH -> 1 lREACT on Lasna if needed
  let lasnaBal = await lasnaPublic.getBalance({ address: account.address });
  if (lasnaBal < parseEther('0.2')) {
    console.log('Bridging 0.01 Base Sepolia ETH -> ~1 lREACT...');
    const faucetTx = await baseWallet.sendTransaction({ to: REACTIVE_FAUCET, value: parseEther('0.01') });
    await basePublic.waitForTransactionReceipt({ hash: faucetTx });
    console.log('Faucet tx:', faucetTx, '— waiting for lREACT arrival on Lasna...');
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      lasnaBal = await lasnaPublic.getBalance({ address: account.address });
      if (lasnaBal >= parseEther('0.2')) break;
    }
    console.log('Lasna balance (wei):', lasnaBal.toString());
    if (lasnaBal < parseEther('0.2')) {
      throw new Error('Timed out waiting for lREACT arrival on Lasna');
    }
  }

  // 2. Deploy TelemetryOrigin on Base Sepolia
  console.log('Deploying TelemetryOrigin...');
  const originHash = await baseWallet.deployContract({
    abi: artifacts.TelemetryOrigin.abi,
    bytecode: artifacts.TelemetryOrigin.bytecode,
    args: [15n],
  });
  const originReceipt = await basePublic.waitForTransactionReceipt({ hash: originHash });
  const originAddress = originReceipt.contractAddress;

  // 3. Deploy GuardianVaultCallback on Base Sepolia (funded 0.005 ETH for callback reserve)
  console.log('Deploying GuardianVaultCallback...');
  const cbHash = await baseWallet.deployContract({
    abi: artifacts.GuardianVaultCallback.abi,
    bytecode: artifacts.GuardianVaultCallback.bytecode,
    args: [CALLBACK_PROXY],
    value: parseEther('0.005'),
  });
  const cbReceipt = await basePublic.waitForTransactionReceipt({ hash: cbHash });
  const callbackAddress = cbReceipt.contractAddress;

  // 4. Deploy SentinelReactive on Reactive Lasna (5318007)
  console.log('Deploying SentinelReactive on Lasna...');
  const reactiveHash = await lasnaWallet.deployContract({
    abi: artifacts.SentinelReactive.abi,
    bytecode: artifacts.SentinelReactive.bytecode,
    args: [BASE_SEPOLIA_CHAIN_ID, BASE_SEPOLIA_CHAIN_ID, originAddress, callbackAddress, 7500n, 1500n],
    value: parseEther('0.1'),
  });
  const reactiveReceipt = await lasnaPublic.waitForTransactionReceipt({ hash: reactiveHash });
  const reactiveAddress = reactiveReceipt.contractAddress;

  // Wait 5s for subscription propagation, then emit risk signal on Base Sepolia
  await new Promise((r) => setTimeout(r, 5000));
  console.log('Emitting critical VaultRiskSignal on Base Sepolia...');
  const digest = keccak256(toHex('flash-loan-attack-proof'));
  const signalHash = await baseWallet.writeContract({
    address: originAddress,
    abi: artifacts.TelemetryOrigin.abi,
    functionName: 'emitRiskSignal',
    args: [callbackAddress, 8900n, 4200n, digest],
  });
  await basePublic.waitForTransactionReceipt({ hash: signalHash });

  // Poll Destination GuardianVaultCallback.incidentCount() for cross-chain callback completion
  let locked = false;
  let callbackEvents = [];
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    locked = await basePublic.readContract({
      address: callbackAddress,
      abi: artifacts.GuardianVaultCallback.abi,
      functionName: 'vaultLocked',
      args: [callbackAddress],
    });
    if (locked) {
      callbackEvents = await basePublic.getContractEvents({
        address: callbackAddress,
        abi: artifacts.GuardianVaultCallback.abi,
        eventName: 'CircuitBreakerTriggered',
        fromBlock: cbReceipt.blockNumber,
      });
      break;
    }
  }

  const reactiveEvents = await lasnaPublic.getContractEvents({
    address: reactiveAddress,
    abi: artifacts.SentinelReactive.abi,
    eventName: 'RiskEvaluated',
    fromBlock: reactiveReceipt.blockNumber,
  });

  const proof = {
    networkOrigin: 'Base Sepolia (84532)',
    networkReactive: 'Reactive Lasna (5318007)',
    deployer: account.address,
    originAddress,
    callbackAddress,
    reactiveAddress,
    originDeployTx: originHash,
    callbackDeployTx: cbHash,
    reactiveDeployTx: reactiveHash,
    originTriggerTx: signalHash,
    reactiveExecutionTx: reactiveEvents[0]?.transactionHash || null,
    destinationCallbackTx: callbackEvents[0]?.transactionHash || null,
    vaultLockedConfirmed: Boolean(locked),
  };
  writeFileSync(path.join(root, 'deployment-proof.json'), JSON.stringify(proof, null, 2));
  console.log('PROOF_RESULT:', JSON.stringify(proof, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
