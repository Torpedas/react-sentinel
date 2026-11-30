# ReactShield AI — Autonomous Cross-Chain Vault Guardian

> **Reactive Omni Buildathon** submission (`Reactive Meets AI` & `Set It and Forget It`)  
> Autonomous AI risk telemetry on **Base Sepolia (84532)** paired with sub-second **Reactive Omni Smart Contracts on Reactive Lasna (5318007)** to protect DeFi vaults without centralized keeper bots.

[![License: MIT](https://img.shields.io/badge/License-MIT-cyan.svg)](LICENSE)
[![Solidity 0.8.29](https://img.shields.io/badge/Solidity-0.8.29-emerald.svg)](contracts/SentinelReactive.sol)
[![Tests](https://img.shields.io/badge/Vitest-4%2F4%20Passing-emerald.svg)](src/lib/reactiveEngine.test.ts)
[![Live Studio](https://img.shields.io/badge/Live-GitHub%20Pages-cyan.svg)](https://torpedas.github.io/react-sentinel/)

---

## Live Verified Deployment & Cross-Chain Execution Loop

### Deployed Contracts (Base Sepolia `84532` ↔ Reactive Lasna Omni `5318007`)
| Contract | Network | Address | Deployment Tx |
|---|---|---|---|
| **TelemetryOrigin** | Base Sepolia (`84532`) | [`0xf8cb6facb70a2c347e3823b9f041ece46a6532af`](https://sepolia.basescan.org/address/0xf8cb6facb70a2c347e3823b9f041ece46a6532af) | [`0xdd4aa8...f2ee`](https://sepolia.basescan.org/tx/0xdd4aa8f1027f77c8b97b9bbf8400c710d8ae3fde2ea69904bf235922bd41f2ee) |
| **SentinelReactive** | Reactive Lasna Omni (`5318007`) | [`0x672bf16546c6e7e5c3f8eac4b3f1ccde92949254`](https://lasna.reactscan.net/address/0x672bf16546c6e7e5c3f8eac4b3f1ccde92949254) | [`0xdcb073...bec8`](https://lasna.reactscan.net/tx/0xdcb0735f736503153369b539ea39381592f234ed8ec13d648d1879edbab4bec8) |
| **GuardianVaultCallback** | Base Sepolia (`84532`) | [`0x76dd7d5f1a229df5b647175c0cb7f41758fc99b6`](https://sepolia.basescan.org/address/0x76dd7d5f1a229df5b647175c0cb7f41758fc99b6) | [`0x80c0b4...8f7f`](https://sepolia.basescan.org/tx/0x80c0b43f83c6ab3abc1c1b59ffcb95fd4c3dc8349c31842b6c9c1edc501b8f7f) |

### Full 3-Step End-to-End Proof (`vaultLockedConfirmed = true` in `< 4s`)
1. **Origin `VaultRiskSignal` (Base Sepolia):** [`0xafaa67247901ba8a7da6ad6e57a7647efd53d32c5d55614747356ae339932a75`](https://sepolia.basescan.org/tx/0xafaa67247901ba8a7da6ad6e57a7647efd53d32c5d55614747356ae339932a75)
2. **Reactive `react()` & `SYSTEM.requestCallbackV_1_0` (Reactive Lasna Omni):** [`0x35d17d5813681b639217bdea26d0c801a6d302ecb1cbe867ef174fd949c5ce03`](https://lasna.reactscan.net/tx/0x35d17d5813681b639217bdea26d0c801a6d302ecb1cbe867ef174fd949c5ce03)
3. **Destination Callback `engageCircuitBreaker()` via Proxy `0x476F...3585` (Base Sepolia):** [`0x7ffd9ff28d8606d959cba5d9e5c2494eb5c631e79700566732283a59450918de`](https://sepolia.basescan.org/tx/0x7ffd9ff28d8606d959cba5d9e5c2494eb5c631e79700566732283a59450918de)

---

## Architecture: Origin Event → Reactive Lasna Omni → Destination Callback

```
[ Base Sepolia (84532) ]                [ Reactive Lasna Omni (5318007) ]        [ Base Sepolia (84532) ]
  TelemetryOrigin.sol                     SentinelReactive.sol                     GuardianVaultCallback.sol
  ───────────────────                     ────────────────────                     ─────────────────────────
  emitRiskSignal(                         react(LogRecord calldata log_):          engageCircuitBreaker(
    vault,                                  onlySystem (0x8888...8888)               sender,   // verified RC
    anomalyScore,                           computeCompositeRisk(...)                vault,
    outflowBps,                             SYSTEM.requestCallbackV_1_0(             compositeRisk,
    modelDigest                               84532, callbackContract,               signalTimestamp,
  ) ── VaultRiskSignal ──────────────────▶    1_000_000, payload                     modelDigest
     (timestamp cooldown;                   ) ─────────────────────────────────▶   )
      200ms block safe)                                                            via Omni Proxy 0x476F...3585
                                                                                   ──▶ vaultLocked = true!
```

### Key Technical Highlights
1. **Base Sepolia ~200ms Post-Denim Safe:** Strict `block.timestamp` cooldowns (`lastSignalAt[vault] + cooldownSeconds`) instead of block numbers.
2. **Native `reactive-lib-omni` Contracts:** Compiled natively via `solc 0.8.29` using `SYSTEM = 0x8888888888888888888888888888888888888888`, `requestCallbackV_1_0`, and Base Sepolia Omni Callback Proxy `0x476F44b11F5C942c58f4c8E3d0300E5710743585` (`onlyServiceProvider` + `onlyCallbackSender`).
3. **Interactive Studio & Live Testnet Proofs UI:** Explore the AI telemetry simulator or inspect live deployed proofs at [torpedas.github.io/react-sentinel/](https://torpedas.github.io/react-sentinel/).

---

## Local Verification

```bash
npm install
npm run verify
```

Runs `solc 0.8.29` compilation, `tsc --noEmit`, `vitest run` (`4/4` unit tests), and `vite build`.

## License

MIT License — see [LICENSE](LICENSE).
