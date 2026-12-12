import { describe, it, expect } from 'vitest';
import { isProfileDraftDirty } from '../../src/renderer/src/lib/profileDraftDirty';

describe('isProfileDraftDirty', () => {
  it('ignores transient id differences and absent vs undefined properties', () => {
    expect(
      isProfileDraftDirty(
        { id: 'uuid-1', name: '', host: '', port: 22, username: '', authType: 'password' },
        { id: 'uuid-2', name: '', host: '', port: 22, username: '', authType: 'password', group: undefined }
      )
    ).toBe(false);
  });

  it('ignores object key insertion order in nested objects', () => {
    expect(
      isProfileDraftDirty(
        { id: '1', name: 'Prod', ssm: { enabled: true, region: 'eu-north-1' } },
        { id: '1', name: 'Prod', ssm: { region: 'eu-north-1', enabled: true } }
      )
    ).toBe(false);
  });

  it('detects scalar, nested, and array edits and clears when reverted', () => {
    const base = { id: '1', name: 'Prod', tags: ['prod'], proxy: { host: '127.0.0.1', port: 1080 } };
    expect(isProfileDraftDirty(base, { ...base, name: 'Staging' })).toBe(true);
    expect(isProfileDraftDirty(base, { ...base, tags: ['prod', 'db'] })).toBe(true);
    expect(isProfileDraftDirty(base, { ...base, proxy: { host: '127.0.0.1', port: 8080 } })).toBe(true);
    expect(isProfileDraftDirty(base, { ...base, name: 'Prod' })).toBe(false);
  });

  it('treats switching an optional string from undefined to empty string as a change (e.g. SSM awsProfile)', () => {
    expect(
      isProfileDraftDirty(
        { id: '1', ssm: { enabled: true } },
        { id: '1', ssm: { enabled: true, awsProfile: '' } }
      )
    ).toBe(true);
  });
});
