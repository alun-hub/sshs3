import { describe, it, expect, vi } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { runCertWorker, readCertificatesFromSlot } = require('../../src/main/smartcard/certWorker.cjs');

describe('certWorker.cjs', () => {
  it('outputs error JSON when pkcs11LibPath argument is missing', async () => {
    let output = '';
    const mockStdout = {
      write: (data: string) => {
        output += data;
        return true;
      },
    };

    await runCertWorker([], mockStdout as any);
    const parsed = JSON.parse(output.trim());
    expect(parsed).toEqual({ error: 'missing pkcs11LibPath argument' });
  });

  it('outputs error JSON when pkcs11.load fails', async () => {
    let output = '';
    const mockStdout = {
      write: (data: string) => {
        output += data;
        return true;
      },
    };

    class FailingPkcs11 {
      load() {
        throw new Error('libpkcs11.so: cannot open shared object');
      }
      C_Initialize() {}
    }

    await runCertWorker(['/opt/lib/libpkcs11.so'], mockStdout as any, FailingPkcs11 as any);
    const parsed = JSON.parse(output.trim());
    expect(parsed.error).toContain('cannot open shared object');
  });

  it('outputs error JSON when C_GetSlotList fails', async () => {
    let output = '';
    const mockStdout = {
      write: (data: string) => {
        output += data;
        return true;
      },
    };

    class FailingSlotPkcs11 {
      load() {}
      C_Initialize() {}
      C_GetSlotList() {
        throw new Error('CKR_DEVICE_ERROR');
      }
    }

    await runCertWorker(['/opt/lib/libpkcs11.so'], mockStdout as any, FailingSlotPkcs11 as any);
    const parsed = JSON.parse(output.trim());
    expect(parsed).toEqual({ error: 'CKR_DEVICE_ERROR' });
  });

  it('extracts X.509 certificates from slots and encodes as base64 DER', async () => {
    let output = '';
    const mockStdout = {
      write: (data: string) => {
        output += data;
        return true;
      },
    };

    const derCert1 = Buffer.from([0x30, 0x82, 0x01, 0x0a]);
    const derCert2 = Buffer.from([0x30, 0x82, 0x02, 0x14]);

    class SuccessfulPkcs11 {
      load = vi.fn();
      C_Initialize = vi.fn();
      C_GetSlotList = vi.fn().mockReturnValue([Buffer.from([1]), Buffer.from([2])]);
      C_OpenSession = vi.fn().mockReturnValue(100);
      C_FindObjectsInit = vi.fn();
      C_FindObjects = vi.fn().mockImplementation((_session: number) => {
        return [Buffer.from([0x01]), Buffer.from([0x02])];
      });
      C_FindObjectsFinal = vi.fn();
      C_GetAttributeValue = vi.fn().mockImplementation((_session: number, obj: Buffer) => {
        if (obj[0] === 0x01) {
          return [{ type: 0x11, value: derCert1 }];
        }
        return [{ type: 0x11, value: derCert2 }];
      });
      C_CloseSession = vi.fn();
    }

    await runCertWorker(['/usr/lib/libiidp11.so'], mockStdout as any, SuccessfulPkcs11 as any);
    const parsed = JSON.parse(output.trim());
    expect(parsed.certs).toHaveLength(4); // 2 slots * 2 certs
    expect(parsed.certs[0]).toBe(derCert1.toString('base64'));
    expect(parsed.certs[1]).toBe(derCert2.toString('base64'));
  });

  it('never calls C_Finalize: Net iD raises SIGTRAP inside it, which leaves a core dump on every run', async () => {
    const output: string[] = [];
    const mockStdout = { write: (data: string) => (output.push(data), true) };

    class Pkcs11 {
      load = vi.fn();
      C_Initialize = vi.fn();
      C_GetSlotList = vi.fn().mockReturnValue([Buffer.from([1])]);
      C_OpenSession = vi.fn().mockReturnValue(100);
      C_FindObjectsInit = vi.fn();
      C_FindObjects = vi.fn().mockReturnValue([]);
      C_FindObjectsFinal = vi.fn();
      C_CloseSession = vi.fn();
      static finalize = vi.fn();
      C_Finalize = Pkcs11.finalize;
    }

    await runCertWorker(['/usr/lib/libiidp11.so'], mockStdout as any, Pkcs11 as any);
    expect(JSON.parse(output.join('').trim())).toEqual({ certs: [], tokenPresent: true });
    expect(Pkcs11.finalize).not.toHaveBeenCalled();
  });

  it('handles unreadable attributes and slot retry gracefully in readCertificatesFromSlot', () => {
    const derList: string[] = [];
    const mockPkcs11 = {
      C_OpenSession: vi.fn().mockReturnValue(50),
      C_FindObjectsInit: vi.fn(),
      C_FindObjects: vi.fn().mockReturnValue([Buffer.from([0x01]), Buffer.from([0x02])]),
      C_FindObjectsFinal: vi.fn(),
      C_GetAttributeValue: vi.fn().mockImplementation((_s: number, obj: Buffer) => {
        if (obj[0] === 0x01) {
          throw new Error('CKR_ATTRIBUTE_SENSITIVE');
        }
        return [{ value: null }];
      }),
      C_CloseSession: vi.fn(),
    };

    const res = readCertificatesFromSlot(mockPkcs11, Buffer.from([1]), derList);
    expect(res.attempted).toBe(true);
    expect(res.objectCount).toBe(2);
    expect(derList).toHaveLength(0); // None added due to error/null
  });

  it('handles slot opening failure and records error', () => {
    const derList: string[] = [];
    const mockPkcs11 = {
      C_OpenSession: vi.fn().mockImplementation(() => {
        throw new Error('CKR_TOKEN_NOT_PRESENT');
      }),
      C_CloseSession: vi.fn(),
    };

    const res = readCertificatesFromSlot(mockPkcs11, Buffer.from([1]), derList);
    expect(res.attempted).toBe(true);
    expect(res.objectCount).toBe(0);
    expect(res.error).toBeDefined();
  });

  describe('as a process', () => {
    const worker = path.resolve(__dirname, '../../src/main/smartcard/certWorker.cjs');
    const run = (args: string[]) =>
      spawnSync(process.execPath, [worker, ...args], { encoding: 'utf8', timeout: 10000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });

    // Net iD's libnetid.so registers an atexit handler that calls C_Finalize, which SIGTRAPs. Any ordinary
    // exit (process.exit, or just returning) runs it, so the worker must leave without running exit handlers:
    // it kills itself once stdout has flushed. The parent only needs the JSON line, not the exit status.
    const endedWithoutExitHandlers = (res: ReturnType<typeof run>) => {
      expect(res.error).toBeUndefined(); // not held up until the timeout
      if (process.platform !== 'win32') expect(res.signal).toBe('SIGKILL');
      else expect(res.status).not.toBe(null); // Windows has no signals: TerminateProcess gives a plain exit code
    };

    it('prints its one JSON line, then ends without running exit handlers', () => {
      const res = run(['/nonexistent/libpkcs11.so']);
      endedWithoutExitHandlers(res);
      const lines = res.stdout.trim().split('\n');
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0]).error).toBeDefined();
    });

    // A broken stdout (the parent timed out and closed the pipe) must not push the worker onto Node's
    // uncaught-exception exit, which runs the libc exit handlers (Net iD's SIGTRAP) like any other exit.
    it.skipIf(process.platform === 'win32')('still ends by SIGKILL when the parent has already closed the pipe', async () => {
      const child = spawn(process.execPath, [worker, '/nonexistent/libpkcs11.so'], {
        stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      });
      child.stdout.destroy(); // the worker needs ~100 ms to load pkcs11js, so this lands before its first write
      const signal = await new Promise<string | null>((resolve) => child.on('close', (_code, sig) => resolve(sig)));
      expect(signal).toBe('SIGKILL');
    });

    it('ends the same way with an error line when no module path is given', () => {
      const res = run([]);
      endedWithoutExitHandlers(res);
      expect(JSON.parse(res.stdout.trim())).toEqual({ error: 'missing pkcs11LibPath argument' });
    });
  });
});
