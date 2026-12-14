# sshs3

[![CI](https://github.com/alun-hub/sshs3/actions/workflows/ci.yml/badge.svg)](https://github.com/alun-hub/sshs3/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/alun-hub/sshs3?style=flat&color=3388ff)](https://github.com/alun-hub/sshs3/releases/latest)
![Platform: Linux | Windows | macOS](https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-blue)
[![Downloads](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Falun-hub%2Fsshs3%2Fbadges%2Fdownloads.json)](https://github.com/alun-hub/sshs3/releases)
[![macOS downloads](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Falun-hub%2Fsshs3%2Fbadges%2Fdownloads-macos.json)](https://github.com/alun-hub/sshs3/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> **A modern, security-focused, cross-platform SSH, SFTP, S3, and Kubernetes client** for Linux, Windows and macOS (experimental), featuring hardware security key & smartcard support (FIDO2 / YubiKey / PKCS#11 / SITHS / Net iD), split terminal views, a dual-pane file manager with live Markdown preview, directory sync, and container exec & log tools.

> [!WARNING]
> **Early Development Notice**: sshs3 is under active early-stage development. Expect occasional bugs, incomplete edge-case handling, and breaking changes or frequent UI improvements between releases. Feedback and bug reports are warmly welcome — please file any issues or suggestions on [GitHub Issues](https://github.com/alun-hub/sshs3/issues)!

<p align="center">
  <img src="docs/screenshots/split.png" alt="Three split panes: remote SSH, local shell and a second SSH session" width="850" />
  <br><em>Konsole-style recursive split panes with independent SSH and local sessions</em>
</p>
<p align="center">
  <img src="docs/screenshots/filemanager.png" alt="Connection Manager S3 tab over the dual-pane file manager" width="850" />
  <br><em>Dual-pane file manager for local disk, SFTP, S3 buckets and Kubernetes pods</em>
</p>
<p align="center">
  <img src="docs/screenshots/k8s-debug.png" alt="Attach Debug Container dialog with Netshoot preset" width="850" />
  <br><em>Live ephemeral pod debugging (<code>kubectl debug</code>) from the Connection Manager</em>
</p>

---

## Overview

**sshs3** is an Electron desktop app for sysadmins, DevOps and developers who work across many servers and clusters. Your system's own `ssh` binary drives the terminal and carries SFTP (so `~/.ssh/config`, agents, aliases and jump hosts just work), the AWS SDK talks to any S3-compatible endpoint, and a built-in Kubernetes client handles clusters. See the [Product Comparison Guide](docs/COMPARISON.md) for how it compares with PuTTY, MobaXterm, WinSCP, S3 Browser, Termius and other modern SSH clients (sshpilot, SSH-Studio, RustConn).

## Download

| Platform | Format | Download |
| :--- | :--- | :--- |
| **Linux** | Standalone AppImage | [GitHub Releases](https://github.com/alun-hub/sshs3/releases/latest) (`.AppImage`) |
| **Linux (Debian / Ubuntu)** | DEB package | [GitHub Releases](https://github.com/alun-hub/sshs3/releases/latest) (`.deb`) |
| **Linux (Fedora 44–45 / RHEL)** | RPM package | [GitHub Releases](https://github.com/alun-hub/sshs3/releases/latest) (`.rpm`) |
| **Linux (Fedora 44–45, x86_64)** | COPR repository | `sudo dnf copr enable alun-hub/sshs3 && sudo dnf install sshs3` ([COPR project](https://copr.fedorainfracloud.org/coprs/alun-hub/sshs3/)) |
| **Windows** | Microsoft Store | [sshs3 in the Microsoft Store](https://apps.microsoft.com/detail/9N3Q4TLFSVWK) (a new release can reach it later than GitHub) |
| **Windows** | Setup Installer (with bundled VcXsrv) | [GitHub Releases](https://github.com/alun-hub/sshs3/releases/latest) (`sshs3-Setup-*.exe`) |
| **Windows** | Portable standalone | [GitHub Releases](https://github.com/alun-hub/sshs3/releases/latest) (`sshs3-*-portable.exe`) |
| **Windows** | MSI (machine-wide install, for IT deployment) | [GitHub Releases](https://github.com/alun-hub/sshs3/releases/latest) (`sshs3-*.msi`) |
| **Windows** | Portable ZIP (unpack & run) | [GitHub Releases](https://github.com/alun-hub/sshs3/releases/latest) (`sshs3-*.zip`) |
| **macOS (Apple silicon, experimental)** | Homebrew cask | `brew install --cask alun-hub/sshs3/sshs3` ([tap](https://github.com/alun-hub/homebrew-sshs3)), or the `sshs3-*-mac-arm64.zip` from [GitHub Releases](https://github.com/alun-hub/sshs3/releases/latest) |

The app checks GitHub Releases for new versions (switch off under *Settings → General → App Behavior*, or set `SSHS3_DISABLE_UPDATES=1` for air-gapped machines) and never installs anything without your click; the Microsoft Store version is signed and updated through the Store instead. The Windows downloads on GitHub are not code-signed yet, so download new versions of those manually. The COPR package repackages the same release: every release is built there shortly after it is published, and `dnf upgrade` installs it. If you use it, switch the in-app update check off. The macOS app is not notarized by Apple yet, so macOS asks you to allow its first start, and it does not update itself: `brew upgrade --cask sshs3` does. Release assets carry `SHA256SUMS` and a build-provenance attestation. Installation steps, requirements (OpenSSH client, keyring, smartcard drivers) and update details: [Installation & Updates](https://sshs3.com/docs/get-started/installation/).

## What it does

- **Terminal** — real OpenSSH in tabs and recursive split panes, local shells, search, snippets, clipboard history, session restore, clickable links and paths, optional live performance bar. → [Terminal](https://sshs3.com/docs/workspace/terminal/), [Performance bar](https://sshs3.com/docs/workspace/telemetry/)
- **File manager** — two panes over local disk, SFTP, S3 and Kubernetes pods; transfer queue, editor with Markdown preview, folder sync and diff, content search, `tail -f`, Git status. → [File manager](https://sshs3.com/docs/workspace/file-manager/), [S3 storage](https://sshs3.com/docs/cloud/s3-storage/), [Git & developer tools](https://sshs3.com/docs/security/git-developer/)
- **Kubernetes & OpenShift** — cluster discovery from `~/.kube/config`, exec terminals, logs, pod file explorer, ephemeral debug containers, port forwarding. → [Kubernetes](https://sshs3.com/docs/cloud/kubernetes/)
- **Hardware keys & smartcards** — FIDO2 / YubiKey, PKCS#11 (SITHS, Net iD, OpenSC, p11-kit; on macOS the built-in CryptoTokenKit module, no driver needed), in-app PIN dialog, three PIN caching modes. → [Security & smartcards](https://sshs3.com/docs/security/smartcards/), [Windows differences](https://sshs3.com/docs/reference/windows/)
- **SSH Certificate Authority (SSH CA)** — On-demand short-lived user certificates via OpenID Connect (OIDC) through Smallstep Step-CA or HashiCorp Vault / OpenBao; supports both in-memory ephemeral Ed25519 keys and hardware tokens (YubiKey or any PKCS#11 / PIV smartcard) with zero private key disk exposure. → [SSH Certificate Authority guide](https://sshs3.com/docs/security/ssh-ca/)
- **AWS** — reach EC2 instances through AWS Systems Manager without an open SSH port: SSH over SSM (terminal, SFTP, tunnels) or a Session Manager shell with no SSH at all, IAM Identity Center sign-in, and import of instances across accounts and regions. Needs the AWS CLI v2 and the Session Manager plugin. → [SSH over AWS SSM](https://sshs3.com/docs/cloud/aws-ssm/)
- **Networking** — ProxyJump bastions, saved `-L` / `-R` / `-D` tunnels, outgoing proxies, X11 forwarding with a bundled X server on Windows (XQuartz on macOS). → [Networking & tunnels](https://sshs3.com/docs/cloud/tunnels/)
- **Profiles & sync** — folders, encrypted secrets at rest, opt-in zero-knowledge sync to your own S3 or SFTP target, dotfiles pool, Team Vault, `~/.ssh/config` kept in sync. → [Connections](https://sshs3.com/docs/workspace/connections/), [Sync](https://sshs3.com/docs/security/sync-environment/), [Team Vault](https://sshs3.com/docs/security/team-vault/)
- **Keyboard-first** — rebindable shortcuts and mouse-free navigation with `Ctrl+Shift+Arrows`, `Enter` and `Escape`. → [Settings & shortcuts](https://sshs3.com/docs/reference/shortcuts-settings/)

## Documentation

Full user documentation lives at **[docs.sshs3.com](https://docs.sshs3.com)** (source: [`docs/user-guide/`](docs/user-guide/)). Also in this repository:

- [Product Comparison](docs/COMPARISON.md)
- [Architecture notes](docs/user-guide/architecture-internals.md) · [Third-party software](THIRD_PARTY.md)
- [Security Policy](SECURITY.md) — how to report vulnerabilities
- [Terms of Use](docs/user-guide/terms.md) · [Privacy Policy](docs/user-guide/privacy.md)

## Privacy

sshs3 sends no telemetry, analytics or crash reports. Its only background request is the update check against GitHub Releases, which you can switch off. Private keys on hardware tokens never leave the device, and saved secrets are encrypted at rest with the OS keyring. Details, including exactly how PINs are handled, are in [Security & smartcards](https://sshs3.com/docs/security/smartcards/).

## Contributing

Contributions are welcome! See the [Contributing Guide](CONTRIBUTING.md) for development setup, packaging and release, the [Code of Conduct](CODE_OF_CONDUCT.md), and the [Changelog](CHANGELOG.md) for release history.

## License

This project is licensed under the [MIT License](LICENSE).
