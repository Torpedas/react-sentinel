import { describe, it, expect } from 'vitest';
import { CONTRACT_ARTIFACTS } from '../generated/contracts';
import {
  computeCompositeRiskBps,
  encodeCallbackSimulationPayload,
  evaluateRiskFeatures,
  NETWORK_CONSTANTS
} from './reactiveEngine';

describe('ReactShield AI — Contracts & Risk Engine Verification', () => {
  it('compiles all three Solidity 0.8.29 Reactive Omni contracts with valid bytecode', () => {
    expect(CONTRACT_ARTIFACTS.TelemetryOrigin.bytecode.length).toBeGreaterThan(200);
    expect(CONTRACT_ARTIFACTS.SentinelReactive.bytecode.length).toBeGreaterThan(200);
    expect(CONTRACT_ARTIFACTS.GuardianVaultCallback.bytecode.length).toBeGreaterThan(200);

    const reactFn = CONTRACT_ARTIFACTS.SentinelReactive.abi.find(
      (item) => item.type === 'function' && item.name === 'react'
    );
    expect(reactFn).toBeDefined();

    const cbFn = CONTRACT_ARTIFACTS.GuardianVaultCallback.abi.find(
      (item) => item.type === 'function' && item.name === 'engageCircuitBreaker'
    );
    expect(cbFn).toBeDefined();
  });

  it('matches Solidity weighted risk formula (65% anomaly + 35% outflow)', () => {
    expect(computeCompositeRiskBps(8000, 2000)).toBe(5900);
    expect(computeCompositeRiskBps(9000, 7000)).toBe(8300);
  });

  it('triggers reactive callback on outflow spike or high anomaly score and stays nominal otherwise', () => {
    const nominal = evaluateRiskFeatures({
      outflowSpikeBps: 400,
      velocityScoreBps: 2100,
      liquiditySkewBps: 1800,
      oracleDeviationBps: 500
    });
    expect(nominal.shouldTriggerCallback).toBe(false);
    expect(nominal.compositeRiskBps).toBeLessThan(NETWORK_CONSTANTS.DEFAULT_THRESHOLD_BPS);

    const flashAttack = evaluateRiskFeatures({
      outflowSpikeBps: 3800,
      velocityScoreBps: 9200,
      liquiditySkewBps: 8400,
      oracleDeviationBps: 7600
    });
    expect(flashAttack.shouldTriggerCallback).toBe(true);
    expect(flashAttack.modelDigest.startsWith('0x')).toBe(true);
  });

  it('encodes authentic engageCircuitBreaker callback payload with address(0) placeholder for RVM ID', () => {
    const payload = encodeCallbackSimulationPayload(
      '0x1111111111111111111111111111111111111111',
      8120,
      1764500000,
      '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    );
    expect(payload.startsWith('0x')).toBe(true);
    expect(payload.length).toBe(2 + 8 + 5 * 64);
  });
});
