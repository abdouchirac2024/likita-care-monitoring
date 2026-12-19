import 'reflect-metadata'; // class-validator decorators in commands.dto need it outside Nest
import { describe, expect, it } from 'vitest';
import { validateCommandShape, type CommandPayload } from './commands.dto.js';
import { canonical } from './canonical.js';

describe('validateCommandShape', () => {
  it('accepts start and stop without extra fields', () => {
    expect(validateCommandShape({ command: 'start' } as CommandPayload)).toBeNull();
    expect(validateCommandShape({ command: 'stop' } as CommandPayload)).toBeNull();
  });

  it('refuses a threshold command missing a field', () => {
    // Half a threshold command would be silently ignored by the simulator.
    expect(validateCommandShape({ command: 'set-threshold', parameter: 'spo2' } as CommandPayload)).not.toBeNull();
    expect(
      validateCommandShape({ command: 'set-threshold', parameter: 'spo2', operator: 'lt', value: 90 } as CommandPayload),
    ).toBeNull();
  });

  it('refuses set-parameters that enables nothing and set-scenario without a scenario', () => {
    expect(validateCommandShape({ command: 'set-parameters' } as CommandPayload)).not.toBeNull();
    expect(validateCommandShape({ command: 'set-scenario' } as CommandPayload)).not.toBeNull();
  });
});

describe('canonical', () => {
  it('ignores key order, so a legitimate retry is not mistaken for a different command', () => {
    // PostgreSQL reorders jsonb keys: without this, every retry would answer 409.
    expect(canonical({ command: 'set-threshold', parameter: 'spo2', value: 90 })).toBe(
      canonical({ value: 90, parameter: 'spo2', command: 'set-threshold' }),
    );
  });

  it('still separates two genuinely different payloads', () => {
    expect(canonical({ command: 'stop' })).not.toBe(canonical({ command: 'start' }));
    expect(canonical({ command: 'set-threshold', value: 90 })).not.toBe(
      canonical({ command: 'set-threshold', value: 95 }),
    );
  });

  it('treats an absent field and an undefined field as the same', () => {
    expect(canonical({ command: 'stop', parameter: undefined })).toBe(canonical({ command: 'stop' }));
  });
});
