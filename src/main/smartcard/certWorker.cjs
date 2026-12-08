// Standalone worker that reads every X.509 certificate object off a PKCS#11 token and prints
// their raw DER bytes (base64) to stdout as JSON, then exits.
//
// Why this runs as a separate process instead of inline in SmartcardCertificateReader.ts: some
// vendor PKCS#11 modules (observed with Net iD's libiidp11.so) raise SIGTRAP inside C_Finalize()
// when loaded a second time in the same process that already has another PKCS#11 session open
// against the token (e.g. the app-lifetime agent loaded via `ssh-add -s` for 'agent-global' mode).
// That's a native crash — no amount of JS try/catch around C_Finalize can catch it, and it takes
// down the whole Electron main process. Running the read in a short-lived child process means a
// crash here only kills this worker; the caller (getOrLoadGlobalSmartcardAgent) treats a dead
// worker the same as "no certificate details available" and carries on. The worker never calls
// C_Finalize itself, and it ends with SIGKILL once its result is flushed (see the entry point at the
// bottom) because the vendor module also finalizes from a libc exit handler, which SIGTRAPs the same way.
//
// Invoked as: ELECTRON_RUN_AS_NODE=1 <electron-binary> certWorker.cjs <pkcs11LibPath>
// Prints exactly one line of JSON to stdout: {"certs":["<base64 DER>", ...],"tokenPresent":bool} on success,
// or {"error":"..."} on failure. Never throws past top level — always prints one line, best-effort,
// then kills itself: the exit status is meaningless (SIGKILL), the caller only reads stdout.

const pkcs11js = require('pkcs11js');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readCertificatesFromSlot(pkcs11, slot, derList) {
  let session;
  try {
    session = pkcs11.C_OpenSession(slot, pkcs11js.CKF_SERIAL_SESSION);
    pkcs11.C_FindObjectsInit(session, [{ type: pkcs11js.CKA_CLASS, value: pkcs11js.CKO_CERTIFICATE }]);
    const objects = pkcs11.C_FindObjects(session, 10);
    pkcs11.C_FindObjectsFinal(session);

    for (const obj of objects) {
      try {
        const attrs = pkcs11.C_GetAttributeValue(session, obj, [{ type: pkcs11js.CKA_VALUE }]);
        const der = attrs[0] && attrs[0].value;
        if (der && der.length > 0) {
          derList.push(Buffer.from(der).toString('base64'));
        }
      } catch {
        // Skip unreadable objects — best-effort.
      }
    }
    return { attempted: true, objectCount: objects.length };
  } catch (err) {
    return { attempted: true, objectCount: 0, error: err };
  } finally {
    if (session !== undefined) {
      try {
        pkcs11.C_CloseSession(session);
      } catch {
        // Ignore — done with this session either way.
      }
    }
  }
}

async function runCertWorker(argv = process.argv.slice(2), stdout = process.stdout, Pkcs11Class = pkcs11js.PKCS11) {
  const pkcs11LibPath = argv[0];
  const derList = [];

  if (!pkcs11LibPath) {
    stdout.write(JSON.stringify({ error: 'missing pkcs11LibPath argument' }) + '\n');
    return;
  }

  const pkcs11 = new Pkcs11Class();
  try {
    pkcs11.load(pkcs11LibPath);
    pkcs11.C_Initialize();
  } catch (err) {
    stdout.write(JSON.stringify({ error: String((err && err.message) || err) }) + '\n');
    return;
  }

  let slots;
  try {
    slots = pkcs11.C_GetSlotList(true);
  } catch (err) {
    stdout.write(JSON.stringify({ error: String((err && err.message) || err) }) + '\n');
    return;
  }

  for (const slot of slots) {
    const found = readCertificatesFromSlot(pkcs11, slot, derList);
    if (!found.attempted) continue;
    if (found.objectCount === 0 && found.error) {
      await sleep(300);
      readCertificatesFromSlot(pkcs11, slot, derList);
    }
  }

  // Don't call C_Finalize(): vendor modules (Net iD's libiidp11.so) raise SIGTRAP inside it, which
  // leaves a core dump on every run. The worker is short-lived and the parent treats any exit as
  // best-effort, so the process just ends (see the entry point below, which also avoids exit handlers).
  stdout.write(JSON.stringify({ certs: derList, tokenPresent: slots.length > 0 }) + '\n');
}

if (require.main === module) {
  // A broken stdout (EPIPE, e.g. the parent timed out and closed the pipe) would otherwise be an unhandled
  // 'error' event and end the process through Node's uncaught-exception exit, which runs the libc exit
  // handlers (Net iD's SIGTRAP). The write callbacks below still fire with the error, so we still SIGKILL.
  process.stdout.on('error', () => {});
  runCertWorker()
    .catch((err) => {
      try {
        process.stdout.write(JSON.stringify({ error: String((err && err.message) || err) }) + '\n');
      } catch {
        // stdout unavailable — nothing more we can do.
      }
    })
    .finally(() => {
      // Leave once stdout has flushed, WITHOUT running libc's exit handlers. process.exit() calls exit(3),
      // which runs the atexit handlers, and Net iD's libnetid.so registers one that calls C_Finalize
      // internally and SIGTRAPs there (stack: C_Finalize <- __run_exit_handlers <- exit <- node::Exit),
      // leaving a core dump on every run. SIGKILL cannot be caught, so no handler runs and no core is
      // written. The parent already has the JSON line and does not look at the exit status.
      process.stdout.write('', () => process.kill(process.pid, 'SIGKILL'));
    });
}

module.exports = { runCertWorker, readCertificatesFromSlot };
