# GitMemo Downloads

Current source version: v1.0.175

## Official Links

- Website: https://gitmemo.kakacut.cn/
- GitHub repository: https://github.com/sahadev/GitMemo
- GitHub Releases: https://github.com/sahadev/GitMemo/releases/latest

## Android APK

- APK URL: https://gitmemo.kakacut.cn/mobile/gitmemo-android-v1.0.175-arm64-v8a-release.apk
- APK filename: gitmemo-android-v1.0.175-arm64-v8a-release.apk
- ABI: arm64-v8a
- Package type: release APK

The Android release published on the website is arm64-v8a only. This is the mainstream ABI for modern 64-bit Android phones.

## Desktop

## Desktop 2.0

- New desktop app on the shared `gitmemo_core`: Forest / Cream / Coral design system, real onboarding, Quick Paste, Vault, 11 routed views, dark theme.
- Status: code complete; packaging and signing in progress. Builds are published through GitHub Releases as they become available.
- Build from source: `git clone https://github.com/sahadev/GitMemo.git && cd GitMemo/desktop-2.0 && pnpm install && pnpm tauri build`
- Compatibility: existing `~/.gitmemo` libraries remain compatible; same CLI and MCP.

## Desktop 1.x (existing packages)

Desktop packages are published through GitHub Releases when available.

- Apple Silicon: look for a GitMemo desktop DMG or app archive for aarch64 / Apple Silicon.
- Intel: look for a GitMemo desktop DMG or app archive for x86_64 / Intel.
- Windows: setup `.exe` for Windows 10/11 x64.
  - Stable URL: https://gitmemo.kakacut.cn/desktop/windows/gitmemo-windows-x64-setup.exe
  - Versioned filename: gitmemo-windows-v1.0.175-x64-setup.exe
  - Note: current Windows installers are unsigned and may show a SmartScreen warning.

Note: Android 2.0 is an independent view-layer prototype sharing the same core, not a production release. The Android APK listed above is the existing 1.x client.

## CLI

On macOS and Linux, install with:

```bash
bash <(curl -fsSL https://github.com/sahadev/GitMemo/raw/main/scripts/install.sh)
```

On Windows, build the CLI from source with Cargo unless a release explicitly attaches a Windows CLI binary.
