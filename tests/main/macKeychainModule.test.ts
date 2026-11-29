import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const { mockReadCerts, mockTokenPresent, mockExecFile } = vi.hoisted(() => ({
  mockReadCerts: vi.fn(),
  mockTokenPresent: vi.fn(),
  mockExecFile: vi.fn(),
}));

vi.mock('../../src/main/smartcard/macKeychainModule', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/smartcard/macKeychainModule')>();
  return { ...actual, readCertsViaKeychain: mockReadCerts, isKeychainTokenPresent: mockTokenPresent };
});

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFile: mockExecFile };
});

import {
  certificatesFromPem,
  isMacKeychainModule,
  MAC_KEYCHAIN_PKCS11,
} from '../../src/main/smartcard/macKeychainModule';
import { isSmartcardTokenPresent, readSmartcardCertificates } from '../../src/main/smartcard/SmartcardCertificateReader';
import * as CertificateParser from '../../src/main/smartcard/CertificateParser';
import { SmartcardDetector } from '../../src/main/smartcard/SmartcardDetector';

describe('macOS keychain PKCS#11 module', () => {
  const originalPlatform = process.platform;

  beforeEach(() => {
    vi.restoreAllMocks();
    mockReadCerts.mockReset();
    mockTokenPresent.mockReset();
    mockExecFile.mockReset();
    Object.defineProperty(process, 'platform', { value: 'darwin' });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
  });

  it('is only recognised on macOS', () => {
    expect(isMacKeychainModule(MAC_KEYCHAIN_PKCS11, 'darwin')).toBe(true);
    expect(isMacKeychainModule(MAC_KEYCHAIN_PKCS11, 'linux')).toBe(false);
    expect(isMacKeychainModule('/Library/OpenSC/lib/opensc-pkcs11.so', 'darwin')).toBe(false);
  });

  it('is the first macOS candidate, so auto-detect picks it', () => {
    expect(SmartcardDetector.getKnownLibraryPaths('darwin')[0].path).toBe(MAC_KEYCHAIN_PKCS11);
  });

  it('takes certificate blocks out of PEM and skips public keys', () => {
    const pem = [
      '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----',
      '-----BEGIN CERTIFICATE-----\nMIIB\nkzCC\n-----END CERTIFICATE-----',
      '-----BEGIN CERTIFICATE-----\nMIIC\n-----END CERTIFICATE-----',
    ].join('\n');
    expect(certificatesFromPem(pem)).toEqual(['MIIBkzCC', 'MIIC']);
    expect(certificatesFromPem('-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----')).toEqual([]);
  });

  it('reads certificates from the keychain instead of the PKCS#11 worker', async () => {
    mockReadCerts.mockResolvedValue([Buffer.from([0x30, 0x01]).toString('base64')]);
    vi.spyOn(CertificateParser, 'parseCertificateDer').mockReturnValueOnce({
      subject: 'CN=Mac User',
      issuer: 'CN=Mac CA',
      validFrom: '2026-01-01',
      validTo: '2027-01-01',
      fingerprint: 'SHA256:mac',
      authCapable: true,
    });

    const certs = await readSmartcardCertificates(MAC_KEYCHAIN_PKCS11);
    expect(certs.get('SHA256:mac')?.subject).toBe('CN=Mac User');
    expect(mockExecFile).not.toHaveBeenCalled();
  });

  it('returns an empty map when the keychain cannot be read', async () => {
    mockReadCerts.mockRejectedValue(new Error('security failed'));
    expect((await readSmartcardCertificates(MAC_KEYCHAIN_PKCS11)).size).toBe(0);
    expect(mockExecFile).not.toHaveBeenCalled();
  });

  it.each(['linux', 'win32'])('leaves %s on the PKCS#11 worker, whatever the path', async (platform) => {
    Object.defineProperty(process, 'platform', { value: platform });
    mockExecFile.mockImplementation((_file, _args, _options, cb) => cb(null, JSON.stringify({ certs: [] }), ''));
    await readSmartcardCertificates(MAC_KEYCHAIN_PKCS11);
    mockExecFile.mockImplementation((_file, _args, _options, cb) => cb(null, JSON.stringify({ tokenPresent: true }), ''));
    expect(await isSmartcardTokenPresent(MAC_KEYCHAIN_PKCS11)).toBe(true);
    expect(mockReadCerts).not.toHaveBeenCalled();
    expect(mockTokenPresent).not.toHaveBeenCalled();
    expect(mockExecFile).toHaveBeenCalledTimes(2);
  });

  it('asks the keychain whether a card is inserted', async () => {
    mockTokenPresent.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('security failed'));
    expect(await isSmartcardTokenPresent(MAC_KEYCHAIN_PKCS11)).toBe(false);
    expect(await isSmartcardTokenPresent(MAC_KEYCHAIN_PKCS11)).toBeUndefined();
    expect(mockExecFile).not.toHaveBeenCalled();
  });
});
