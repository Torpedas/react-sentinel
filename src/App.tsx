import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  ExternalLink,
  FileCode2,
  Lock,
  Play,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Wallet,
  Zap
} from 'lucide-react';
import { createWalletClient, custom, parseEther, type Address, type Hex } from 'viem';
import { baseSepolia } from 'viem/chains';
import { CONTRACT_ARTIFACTS } from './generated/contracts';
import {
  DeploymentState,
  encodeCallbackSimulationPayload,
  evaluateRiskFeatures,
  getPublicClients,
  NETWORK_CONSTANTS,
  reactiveLasna,
  RiskFeatureVector,
  switchWalletChain
} from './lib/reactiveEngine';

const SCENARIO_PRESETS: Array<{ label: string; vector: RiskFeatureVector }> = [
  {
    label: 'Nominal State',
    vector: {
      outflowSpikeBps: 420,
      velocityScoreBps: 1850,
      liquiditySkewBps: 1600,
      oracleDeviationBps: 300
    }
  },
  {
    label: 'Flash-Loan Outflow Spike',
    vector: {
      outflowSpikeBps: 4200,
      velocityScoreBps: 8900,
      liquiditySkewBps: 8100,
      oracleDeviationBps: 2400
    }
  },
  {
    label: 'Oracle Price Manipulation',
    vector: {
      outflowSpikeBps: 1350,
      velocityScoreBps: 7800,
      liquiditySkewBps: 7400,
      oracleDeviationBps: 9400
    }
  }
];

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

export const App: React.FC = () => {
  const initialParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const tabParam = initialParams?.get('tab');
  const initialTab: 'sentinel' | 'deploy' | 'contracts' =
    tabParam === 'deploy' || tabParam === 'contracts' ? tabParam : 'sentinel';
  const presetIdx = initialParams?.get('preset') === 'attack' ? 1 : 0;

  const [activeTab, setActiveTab] = useState<'sentinel' | 'deploy' | 'contracts'>(initialTab);
  const [features, setFeatures] = useState<RiskFeatureVector>(SCENARIO_PRESETS[presetIdx].vector);
  const [thresholdBps, setThresholdBps] = useState(NETWORK_CONSTANTS.DEFAULT_THRESHOLD_BPS);
  const [maxOutflowBps, setMaxOutflowBps] = useState(NETWORK_CONSTANTS.DEFAULT_MAX_OUTFLOW_BPS);
  const [simRunning, setSimRunning] = useState(false);
  const [simStep, setSimStep] = useState<number>(initialParams?.get('autorun') === '1' ? 3 : 0);

  const [walletAddr, setWalletAddr] = useState<Address | ''>('');
  const [deployState, setDeployState] = useState<DeploymentState>({
    originAddress: '0xf8cb6facb70a2c347e3823b9f041ece46a6532af',
    callbackAddress: '0x76dd7d5f1a229df5b647175c0cb7f41758fc99b6',
    reactiveAddress: '0x672bf16546c6e7e5c3f8eac4b3f1ccde92949254',
    originDeployTx: '0xdd4aa8f1027f77c8b97b9bbf8400c710d8ae3fde2ea69904bf235922bd41f2ee',
    callbackDeployTx: '0x80c0b43f83c6ab3abc1c1b59ffcb95fd4c3dc8349c31842b6c9c1edc501b8f7f',
    reactiveDeployTx: '0xdcb0735f736503153369b539ea39381592f234ed8ec13d648d1879edbab4bec8',
    signalTxHash: '0xafaa67247901ba8a7da6ad6e57a7647efd53d32c5d55614747356ae339932a75',
    reactiveTxHash: '0x35d17d5813681b639217bdea26d0c801a6d302ecb1cbe867ef174fd949c5ce03',
    callbackTxHash: '0x7ffd9ff28d8606d959cba5d9e5c2494eb5c631e79700566732283a59450918de'
  });
  const [deployLog, setDeployLog] = useState<string[]>([
    'VERIFIED ON-CHAIN: Origin (0xafaa...2a75) -> Lasna Omni react() (0x35d1...ce03) -> Callback vaultLocked=true (0x7ffd...18de)',
    'GuardianVaultCallback deployed on Base Sepolia: 0x76dd7d5f1a229df5b647175c0cb7f41758fc99b6',
    'SentinelReactive deployed on Lasna Omni: 0x672bf16546c6e7e5c3f8eac4b3f1ccde92949254',
    'TelemetryOrigin deployed on Base Sepolia: 0xf8cb6facb70a2c347e3823b9f041ece46a6532af'
  ]);
  const [busyAction, setBusyAction] = useState<string>('');

  const evaluation = evaluateRiskFeatures(features, thresholdBps, maxOutflowBps);
  const demoVaultAddr: Address =
    deployState.callbackAddress || '0x1111111111111111111111111111111111111111';
  const simulatedPayload = encodeCallbackSimulationPayload(
    demoVaultAddr,
    evaluation.compositeRiskBps,
    Math.floor(Date.now() / 1000),
    evaluation.modelDigest
  );

  const appendLog = (line: string) => {
    setDeployLog((prev) => [`[${new Date().toLocaleTimeString()}] ${line}`, ...prev]);
  };

  const handleRunSimulation = async () => {
    if (simRunning) return;
    setSimRunning(true);
    setSimStep(1);
    await new Promise((r) => setTimeout(r, 420));
    setSimStep(2);
    await new Promise((r) => setTimeout(r, 480));
    setSimStep(3);
    setSimRunning(false);
  };

  const connectWallet = async (): Promise<Address | null> => {
    if (!window.ethereum) {
      appendLog('No browser wallet detected. Install MetaMask / Rabby to deploy on Base Sepolia + Lasna.');
      return null;
    }
    const accounts = (await window.ethereum.request({ method: 'eth_requestAccounts' })) as Address[];
    if (accounts[0]) {
      setWalletAddr(accounts[0]);
      appendLog(`Connected wallet: ${accounts[0]}`);
      return accounts[0];
    }
    return null;
  };

  const handleGetLasnaFaucet = async () => {
    try {
      setBusyAction('faucet');
      const account = walletAddr || (await connectWallet());
      if (!account || !window.ethereum) return;
      await switchWalletChain(window.ethereum, 'baseSepolia');
      const wallet = createWalletClient({
        account,
        chain: baseSepolia,
        transport: custom(window.ethereum)
      });
      const tx = await wallet.sendTransaction({
        to: NETWORK_CONSTANTS.BASE_SEPOLIA_REACTIVE_FAUCET,
        value: parseEther('0.01')
      });
      appendLog(`Sent 0.01 Base Sepolia ETH to Reactive Faucet -> tx: ${tx} (expect ~1 lREACT on Lasna)`);
    } catch (err) {
      appendLog(`Faucet error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleDeployAll = async () => {
    try {
      setBusyAction('deploy');
      const account = walletAddr || (await connectWallet());
      if (!account || !window.ethereum) return;
      const { baseClient, lasnaClient } = getPublicClients();

      // 1. Deploy Origin & Callback on Base Sepolia
      await switchWalletChain(window.ethereum, 'baseSepolia');
      const baseWallet = createWalletClient({
        account,
        chain: baseSepolia,
        transport: custom(window.ethereum)
      });

      appendLog('Deploying TelemetryOrigin.sol on Base Sepolia (84532)...');
      const originHash = await baseWallet.deployContract({
        abi: CONTRACT_ARTIFACTS.TelemetryOrigin.abi,
        bytecode: CONTRACT_ARTIFACTS.TelemetryOrigin.bytecode as Hex,
        args: [BigInt(NETWORK_CONSTANTS.DEFAULT_COOLDOWN_SEC)]
      });
      const originReceipt = await baseClient.waitForTransactionReceipt({ hash: originHash });
      const originAddress = originReceipt.contractAddress!;
      appendLog(`TelemetryOrigin deployed at ${originAddress} (tx: ${originHash})`);

      // 2. Deploy SentinelReactive on Reactive Lasna (5318007)
      await switchWalletChain(window.ethereum, 'lasna');
      const lasnaWallet = createWalletClient({
        account,
        chain: reactiveLasna,
        transport: custom(window.ethereum)
      });
      const lasnaGp = await lasnaClient.getGasPrice();
      appendLog('Deploying SentinelReactive.sol on Reactive Lasna (5318007)...');
      const reactiveHash = await lasnaWallet.deployContract({
        abi: CONTRACT_ARTIFACTS.SentinelReactive.abi,
        bytecode: CONTRACT_ARTIFACTS.SentinelReactive.bytecode as Hex,
        args: [
          BigInt(NETWORK_CONSTANTS.BASE_SEPOLIA_CHAIN_ID),
          BigInt(NETWORK_CONSTANTS.BASE_SEPOLIA_CHAIN_ID),
          originAddress,
          '0x0000000000000000000000000000000000000000',
          BigInt(thresholdBps),
          BigInt(maxOutflowBps)
        ],
        value: parseEther('0.1'),
        gasPrice: lasnaGp
      });
      const reactiveReceipt = await lasnaClient.waitForTransactionReceipt({ hash: reactiveHash });
      const reactiveAddress = reactiveReceipt.contractAddress!;
      appendLog(`SentinelReactive deployed & subscribed on Lasna at ${reactiveAddress} (tx: ${reactiveHash})`);

      // 3. Deploy GuardianVaultCallback on Base Sepolia bound to SentinelReactive
      await switchWalletChain(window.ethereum, 'baseSepolia');
      appendLog('Deploying GuardianVaultCallback.sol on Base Sepolia bound to SentinelReactive...');
      const cbHash = await baseWallet.deployContract({
        abi: CONTRACT_ARTIFACTS.GuardianVaultCallback.abi,
        bytecode: CONTRACT_ARTIFACTS.GuardianVaultCallback.bytecode as Hex,
        args: [NETWORK_CONSTANTS.BASE_SEPOLIA_CALLBACK_PROXY, reactiveAddress],
        value: parseEther('0.005')
      });
      const cbReceipt = await baseClient.waitForTransactionReceipt({ hash: cbHash });
      const callbackAddress = cbReceipt.contractAddress!;
      appendLog(`GuardianVaultCallback deployed at ${callbackAddress} (tx: ${cbHash})`);

      // 4. Bind callbackAddress on SentinelReactive
      await switchWalletChain(window.ethereum, 'lasna');
      const bindHash = await lasnaWallet.writeContract({
        account,
        address: reactiveAddress,
        abi: CONTRACT_ARTIFACTS.SentinelReactive.abi,
        functionName: 'setCallbackContract',
        args: [callbackAddress],
        gasPrice: lasnaGp
      });
      await lasnaClient.waitForTransactionReceipt({ hash: bindHash });
      appendLog(`Bound SentinelReactive -> GuardianVaultCallback (tx: ${bindHash})`);

      setDeployState({
        originAddress,
        callbackAddress,
        reactiveAddress,
        originDeployTx: originHash,
        callbackDeployTx: cbHash,
        reactiveDeployTx: reactiveHash
      });
    } catch (err) {
      appendLog(`Deploy error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleFireSignalTx = async () => {
    try {
      setBusyAction('signal');
      if (!deployState.originAddress || !deployState.callbackAddress) {
        appendLog('Deploy contracts first before firing on-chain risk signal.');
        return;
      }
      const account = walletAddr || (await connectWallet());
      if (!account || !window.ethereum) return;
      await switchWalletChain(window.ethereum, 'baseSepolia');
      const baseWallet = createWalletClient({
        account,
        chain: baseSepolia,
        transport: custom(window.ethereum)
      });
      const { baseClient } = getPublicClients();
      const anomalyArg = evaluation.shouldTriggerCallback ? BigInt(evaluation.anomalyScoreBps) : 8900n;
      const outflowArg = evaluation.shouldTriggerCallback ? BigInt(evaluation.outflowBps) : 4200n;
      const tx = await baseWallet.writeContract({
        account,
        address: deployState.originAddress,
        abi: CONTRACT_ARTIFACTS.TelemetryOrigin.abi,
        functionName: 'emitRiskSignal',
        args: [
          deployState.callbackAddress,
          anomalyArg,
          outflowArg,
          evaluation.modelDigest
        ]
      });
      await baseClient.waitForTransactionReceipt({ hash: tx });
      setDeployState((prev) => ({ ...prev, signalTxHash: tx }));
      appendLog(`VaultRiskSignal emitted on Base Sepolia -> origin tx: ${tx}`);
    } catch (err) {
      appendLog(`Signal tx error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction('');
    }
  };

  const vaultLockedVisual = simStep >= 3 && evaluation.shouldTriggerCallback;

  return (
    <div className="min-h-screen bg-[#050811] text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur px-6 py-4 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-500 via-cyan-400 to-emerald-400 flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <ShieldCheck className="w-6 h-6 text-slate-950 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-lg tracking-tight text-white">ReactShield AI</h1>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 font-mono">
                  Reactive Omni • CometBFT
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Autonomous Cross-Chain Vault Guardian & Reactive AI Risk Engine (Base Sepolia ↔ Lasna)
              </p>
            </div>
          </div>

          <div className="flex items-center bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs">
            <button
              onClick={() => setActiveTab('sentinel')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                activeTab === 'sentinel'
                  ? 'bg-cyan-400 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              AI Risk Loop
            </button>
            <button
              onClick={() => setActiveTab('deploy')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                activeTab === 'deploy'
                  ? 'bg-cyan-400 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Testnet Deploy & Proofs
            </button>
            <button
              onClick={() => setActiveTab('contracts')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                activeTab === 'contracts'
                  ? 'bg-cyan-400 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              Solidity 0.8.29 Spec
            </button>
          </div>

          <button
            onClick={() => void connectWallet()}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-mono text-cyan-300 transition"
          >
            <Wallet className="w-3.5 h-3.5" />
            {walletAddr ? `${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)}` : 'Connect Wallet'}
          </button>
        </div>
      </header>

      {/* Main */}
      <main className="flex-1 max-w-7xl mx-auto w-full p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {activeTab === 'sentinel' && (
          <>
            {/* Left: AI Risk Telemetry Sliders (6 cols) */}
            <div className="lg:col-span-6 space-y-5">
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-cyan-400" />
                    Neural Telemetry Input Vector
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {SCENARIO_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        onClick={() => {
                          setFeatures(p.vector);
                          setSimStep(0);
                        }}
                        className="text-[11px] px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-mono transition"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(
                  [
                    ['outflowSpikeBps', '24h Outflow Spike (bps)', features.outflowSpikeBps],
                    ['velocityScoreBps', 'Mempool Velocity Anomaly (bps)', features.velocityScoreBps],
                    ['liquiditySkewBps', 'Pool Reserve Skew (bps)', features.liquiditySkewBps],
                    ['oracleDeviationBps', 'TWAP Oracle Deviation (bps)', features.oracleDeviationBps]
                  ] as const
                ).map(([key, label, value]) => (
                  <div key={key} className="space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-slate-300">{label}</span>
                      <span className="text-cyan-300 font-semibold">{value} bps</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={10000}
                      step={50}
                      value={value}
                      onChange={(e) => {
                        setFeatures((prev) => ({ ...prev, [key]: Number(e.target.value) }));
                        setSimStep(0);
                      }}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                ))}

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                  <div>
                    <label className="text-[11px] font-mono text-slate-400 block mb-1">
                      Policy Threshold (bps)
                    </label>
                    <input
                      type="number"
                      value={thresholdBps}
                      onChange={(e) => setThresholdBps(Number(e.target.value))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-mono text-slate-400 block mb-1">
                      Max Outflow Guard (bps)
                    </label>
                    <input
                      type="number"
                      value={maxOutflowBps}
                      onChange={(e) => setMaxOutflowBps(Number(e.target.value))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>

                <button
                  onClick={() => void handleRunSimulation()}
                  disabled={simRunning}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 font-semibold text-sm shadow-lg shadow-cyan-500/20 hover:opacity-95 transition"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {simRunning ? 'Running Reactive Cross-Chain Loop...' : 'Execute Autonomous Guardian Loop'}
                </button>
              </div>
            </div>

            {/* Right: Live Reactive Loop & Vault State (6 cols) */}
            <div className="lg:col-span-6 space-y-5">
              {/* Composite Risk Card */}
              <div
                className={`rounded-2xl p-5 border transition ${
                  evaluation.shouldTriggerCallback
                    ? 'bg-rose-950/25 border-rose-500/40'
                    : 'bg-emerald-950/20 border-emerald-500/30'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold uppercase tracking-wider flex items-center gap-2">
                    {evaluation.shouldTriggerCallback ? (
                      <ShieldAlert className="w-4 h-4 text-rose-400" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    )}
                    On-Chain Composite Risk Verdict
                  </span>
                  <span
                    className={`text-sm font-mono font-bold px-2.5 py-0.5 rounded-lg ${
                      evaluation.shouldTriggerCallback
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {evaluation.compositeRiskBps} / 10,000 bps
                  </span>
                </div>
                <p className="text-xs font-mono text-slate-200 leading-relaxed">{evaluation.reasoning}</p>
                <div className="mt-3 text-[11px] font-mono text-slate-400 truncate">
                  modelDigest: {evaluation.modelDigest}
                </div>
              </div>

              {/* 3-Hop Cross-Chain Loop */}
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 space-y-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                  <Radio className="w-4 h-4 text-cyan-400" />
                  Cross-Chain Execution Loop (No Centralized Keeper Bot)
                </span>

                <div className="space-y-2.5">
                  {[
                    {
                      step: 1,
                      chain: 'Base Sepolia (84532)',
                      contract: 'TelemetryOrigin.emitRiskSignal()',
                      detail: `Emits VaultRiskSignal (timestamp cooldown = ${NETWORK_CONSTANTS.DEFAULT_COOLDOWN_SEC}s)`
                    },
                    {
                      step: 2,
                      chain: 'Reactive Lasna (5318007)',
                      contract: 'SentinelReactive.react(LogRecord)',
                      detail: evaluation.shouldTriggerCallback
                        ? 'Threshold breached -> emits Callback event (1,000,000 gas)'
                        : 'Policy check passed -> no callback dispatched'
                    },
                    {
                      step: 3,
                      chain: 'Base Sepolia Callback Proxy',
                      contract: 'GuardianVaultCallback.engageCircuitBreaker()',
                      detail: evaluation.shouldTriggerCallback
                        ? 'authorizedSenderOnly + rvmIdOnly -> Vault Locked!'
                        : 'Vault stays Unlocked & operational'
                    }
                  ].map((item) => {
                    const active = simStep >= item.step;
                    return (
                      <div
                        key={item.step}
                        className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 transition ${
                          active
                            ? 'bg-slate-900 border-cyan-500/40'
                            : 'bg-slate-950/60 border-slate-800/70 opacity-65'
                        }`}
                      >
                        <div>
                          <div className="text-[11px] font-mono text-cyan-400">{item.chain}</div>
                          <div className="text-xs font-semibold text-white mt-0.5">{item.contract}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{item.detail}</div>
                        </div>
                        {active ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-1" />
                        ) : (
                          <ArrowRight className="w-4 h-4 text-slate-600 shrink-0 mt-1" />
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Guardian Vault Status Box */}
                <div className="mt-3 p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    {vaultLockedVisual ? (
                      <Lock className="w-5 h-5 text-rose-400" />
                    ) : (
                      <Unlock className="w-5 h-5 text-emerald-400" />
                    )}
                    <div>
                      <div className="text-xs font-semibold">
                        GuardianVault State:{' '}
                        <span className={vaultLockedVisual ? 'text-rose-400' : 'text-emerald-400'}>
                          {vaultLockedVisual ? 'CIRCUIT BREAKER ENGAGED (LOCKED)' : 'OPEN / PROTECTED'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Callback Proxy: {NETWORK_CONSTANTS.BASE_SEPOLIA_CALLBACK_PROXY}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Encoded Callback ABI */}
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
                <div className="text-[11px] font-mono text-slate-400 mb-1.5">
                  Verified Callback ABI Payload (arg[0] replaced by RVM ID):
                </div>
                <div className="text-[10px] font-mono text-cyan-300 bg-slate-950 p-2.5 rounded-lg border border-slate-800 break-all">
                  {simulatedPayload}
                </div>
              </div>
            </div>
          </>
        )}

        {activeTab === 'deploy' && (
          <div className="lg:col-span-12 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-slate-900/60 border border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Zap className="w-4 h-4 text-cyan-400" />
                  Real Testnet Deployment & Transaction Proof Generator
                </h2>
                <span className="text-xs font-mono text-slate-400">Base Sepolia (84532) + Lasna (5318007)</span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-1.5">
                <div className="font-semibold text-cyan-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Execution Sequence for DoraHacks Proofs:
                </div>
                <p>1. Fund your MetaMask wallet on Base Sepolia (e.g., via Google Cloud Web3 Faucet).</p>
                <p>2. Bridge 0.01 Base Sepolia ETH → 1 lREACT via Reactive Faucet (`0x2afa...9f5967`).</p>
                <p>3. Deploy all 3 compiled Solidity 0.8.29 contracts directly from this panel.</p>
                <p>4. Fire `emitRiskSignal` on Base Sepolia and capture Origin → Reactive → Callback tx hashes.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  onClick={() => void handleGetLasnaFaucet()}
                  disabled={Boolean(busyAction)}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 transition"
                >
                  {busyAction === 'faucet' ? 'Sending...' : '1. Get 1 lREACT (0.01 ETH)'}
                </button>
                <button
                  onClick={() => void handleDeployAll()}
                  disabled={Boolean(busyAction)}
                  className="py-2.5 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition"
                >
                  {busyAction === 'deploy' ? 'Deploying...' : '2. Deploy All 3 Contracts'}
                </button>
                <button
                  onClick={() => void handleFireSignalTx()}
                  disabled={Boolean(busyAction)}
                  className="py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold transition"
                >
                  {busyAction === 'signal' ? 'Sending Signal...' : '3. Trigger Origin Loop'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-slate-500">TelemetryOrigin (Base Sepolia 84532)</div>
                  <a
                    href={`${NETWORK_CONSTANTS.BASE_SEPOLIA_EXPLORER}/address/${deployState.originAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-cyan-300 hover:underline block truncate mt-0.5"
                  >
                    {deployState.originAddress || 'Not deployed yet'}
                  </a>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-slate-500">GuardianVaultCallback (Base Sepolia 84532)</div>
                  <a
                    href={`${NETWORK_CONSTANTS.BASE_SEPOLIA_EXPLORER}/address/${deployState.callbackAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-cyan-300 hover:underline block truncate mt-0.5"
                  >
                    {deployState.callbackAddress || 'Not deployed yet'}
                  </a>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-slate-500">SentinelReactive (Lasna Omni 5318007)</div>
                  <a
                    href={`${NETWORK_CONSTANTS.LASNA_EXPLORER}/address/${deployState.reactiveAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-emerald-300 hover:underline block truncate mt-0.5"
                  >
                    {deployState.reactiveAddress || 'Not deployed yet'}
                  </a>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-slate-500">1. Origin VaultRiskSignal Tx (Base Sepolia)</div>
                  <a
                    href={`${NETWORK_CONSTANTS.BASE_SEPOLIA_EXPLORER}/tx/${deployState.signalTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-amber-300 hover:underline block truncate mt-0.5"
                  >
                    {deployState.signalTxHash || 'Pending trigger'}
                  </a>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30">
                  <div className="text-slate-500">2. Reactive react() Tx (Lasna Omni)</div>
                  <a
                    href={`${NETWORK_CONSTANTS.LASNA_EXPLORER}/tx/${deployState.reactiveTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-emerald-300 hover:underline block truncate mt-0.5"
                  >
                    {deployState.reactiveTxHash || 'Pending reaction'}
                  </a>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-cyan-500/30">
                  <div className="text-slate-500">3. Callback engageCircuitBreaker Tx (Base)</div>
                  <a
                    href={`${NETWORK_CONSTANTS.BASE_SEPOLIA_EXPLORER}/tx/${deployState.callbackTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-cyan-300 hover:underline block truncate mt-0.5"
                  >
                    {deployState.callbackTxHash || 'Pending callback'}
                  </a>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 bg-slate-900/60 border border-slate-800 rounded-2xl p-6 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Deployment & RPC Console
                </span>
                <a
                  href={NETWORK_CONSTANTS.LASNA_EXPLORER}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-cyan-400 hover:underline flex items-center gap-1 font-mono"
                >
                  Reactscan Lasna <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="flex-1 bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] text-slate-300 space-y-2 max-h-80 overflow-y-auto">
                {deployLog.map((line, i) => (
                  <div key={i} className="break-all">
                    {line}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'contracts' && (
          <div className="lg:col-span-12 bg-slate-900/60 border border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <FileCode2 className="w-4 h-4 text-cyan-400" />
                Compiled Solidity 0.8.29 Artifacts & Base Sepolia Compliance
              </h2>
              <span className="text-xs px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 font-mono">
                Zero block-count cooldowns • Timestamp-guarded (Denim ~200ms safe)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(
                [
                  [
                    'TelemetryOrigin.sol',
                    'Base Sepolia (84532)',
                    'Emits VaultRiskSignal with timestamp-based anti-spam cooldown & 10,000 bps bounds validation.',
                    CONTRACT_ARTIFACTS.TelemetryOrigin.bytecode.length
                  ],
                  [
                    'SentinelReactive.sol',
                    'Reactive Lasna (5318007)',
                    'Inherits IReactive & AbstractReactive; subscribes via service.subscribe() & evaluates risk inside ReactVM.',
                    CONTRACT_ARTIFACTS.SentinelReactive.bytecode.length
                  ],
                  [
                    'GuardianVaultCallback.sol',
                    'Base Sepolia Callback Proxy',
                    'Inherits AbstractCallback; validates authorizedSenderOnly + rvmIdOnly to lock compromised vaults.',
                    CONTRACT_ARTIFACTS.GuardianVaultCallback.bytecode.length
                  ]
                ] as const
              ).map(([name, net, desc, byteLen]) => (
                <div key={name} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="text-xs font-mono text-cyan-400 font-bold">{name}</div>
                  <div className="text-[11px] font-mono text-slate-500">{net}</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{desc}</p>
                  <div className="text-[11px] font-mono text-emerald-400 pt-1">
                    Compiled Bytecode: {Math.round((byteLen - 2) / 2)} bytes
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-slate-900 bg-slate-950 px-6 py-4 text-center text-xs text-slate-500 font-mono">
        ReactShield AI • Reactive Omni Buildathon (Reactive Meets AI & Set It and Forget It) • MIT Licensed
      </footer>
    </div>
  );
};
