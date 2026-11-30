# ReactShield AI — Autonomous Cross-Chain Vault Guardian

> **Reactive Omni Buildathon** submission (`Reactive Meets AI` & `Set It and Forget It`)  
> Autonomous AI risk telemetry on **Base Sepolia (84532)** paired with sub-second cross-chain **Reactive Smart Contracts on Reactive Lasna (5318007)** to protect DeFi vaults without centralized keeper bots.

[![License: MIT](https://img.shields.io/badge/License-MIT-cyan.svg)](LICENSE)
[![Solidity 0.8.29](https://img.shields.io/badge/Solidity-0.8.29-emerald.svg)](contracts/SentinelReactive.sol)
[![Tests](https://img.shields.io/badge/Vitest-4%2F4%20Passing-emerald.svg)](src/lib/reactiveEngine.test.ts)

---

## Architecture: Origin Event → Reactive Lasna → Destination Callback

```
[ Base Sepolia (84532) ]                [ Reactive Lasna (5318007) ]              [ Base Sepolia (84532) ]
  TelemetryOrigin.sol                     SentinelReactive.sol                     GuardianVaultCallback.sol
  ───────────────────                     ────────────────────                     ─────────────────────────
  emitRiskSignal(                         react(LogRecord calldata log):           engageCircuitBreaker(
    vault,                                  computeCompositeRisk(                     sender,   // RVM ID
    anomalyScore,                             anomalyScore,                           vault,
    outflowBps,                               outflowBps                              compositeRisk,
    modelDigest                             )                                         signalTimestamp,
  ) ── VaultRiskSignal ──────────────────▶  if >= threshold ── emit Callback ────▶    modelDigest
     (timestamp cooldown;                                                          )
      200ms block safe)                                                            via Proxy 0xa6eA...8A5a6
                                                                                   ──▶ Vault Locked!
```

### Key Technical Highlights
1. **Base Sepolia 200ms Post-Denim Safe:** Uses strict `block.timestamp` cooldowns (`lastSignalAt[vault] + cooldownSeconds`) instead of block numbers.
2. **Real `Reactive-Network/reactive-lib` Contracts:** Compiled natively via `solc 0.8.29` (`IReactive`, `AbstractReactive`, `AbstractCallback`) with `authorizedSenderOnly` and `rvmIdOnly(sender)` verification on Base Sepolia Callback Proxy `0xa6eA49Ed671B8a4dfCDd34E36b7a75Ac79B8A5a6`.
3. **Zero-Bot Testnet Deployer Built Into UI:** Connect MetaMask on Base Sepolia, bridge `0.01 ETH` → `1 lREACT`, deploy all 3 contracts, and execute a real live cross-chain circuit breaker from the browser.

---

## Local Verification

```bash
npm install
npm run verify
```

Runs:
1. `node scripts/compile-contracts.mjs` (compiles all 3 Solidity `0.8.29` contracts)
2. `tsc --noEmit`
3. `vitest run` (`4/4` unit tests verifying ABI encoding, bytecode, and composite risk parity)
4. `vite build`

---

## License

MIT License — see [LICENSE](LICENSE).
