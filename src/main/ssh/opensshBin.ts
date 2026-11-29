/**
 * The OpenSSH agent tools the app runs. On macOS these are always Apple's own (/usr/bin): the built-in smartcard
 * module /usr/lib/ssh-keychain.dylib only works inside Apple's ssh-agent (see macKeychainModule.ts), and the PATH
 * the app takes from the login shell often puts Homebrew's OpenSSH first. Windows and Linux use PATH as before.
 */
export function opensshBin(name: 'ssh-agent' | 'ssh-add', platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return `${name}.exe`;
  return platform === 'darwin' ? `/usr/bin/${name}` : name;
}
