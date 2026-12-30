//! Secret storage abstraction for OAuth tokens.

use anyhow::{anyhow, Result};
use std::collections::HashMap;
use std::sync::Mutex;

/// Where OAuth tokens are stored.
///
/// Implementations must never persist to the content repository or plain config files.
pub trait SecretStore {
    fn set(&self, account: &str, secret: &str) -> Result<()>;
    fn get(&self, account: &str) -> Result<Option<String>>;
    fn delete(&self, account: &str) -> Result<()>;
}

const KEYRING_SERVICE: &str = "gitmemo-oauth";

/// OS keychain backed store.
///
/// - macOS: Keychain Services (`apple-native`)
/// - Windows: Credential Manager (`windows-native`)
/// - Linux: Secret Service (`sync-secret-service`)
///
/// Android/iOS are compiled with an explicit unsupported placeholder for now; the
/// mobile clients will plug in Keystore / Keychain in the mobile milestone.
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
pub struct KeyringStore;

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
impl KeyringStore {
    pub fn new() -> Self {
        Self
    }

    fn entry(account: &str) -> Result<keyring::Entry> {
        keyring::Entry::new(KEYRING_SERVICE, account)
            .map_err(|err| anyhow!("打开系统钥匙串失败：{err}"))
    }
}

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
impl Default for KeyringStore {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
impl SecretStore for KeyringStore {
    fn set(&self, account: &str, secret: &str) -> Result<()> {
        let entry = Self::entry(account)?;
        entry
            .set_password(secret)
            .map_err(|err| anyhow!("写入系统钥匙串失败：{err}"))
    }

    fn get(&self, account: &str) -> Result<Option<String>> {
        let entry = Self::entry(account)?;
        match entry.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(anyhow!("读取系统钥匙串失败：{err}")),
        }
    }

    fn delete(&self, account: &str) -> Result<()> {
        let entry = Self::entry(account)?;
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(anyhow!("删除系统钥匙串条目失败：{err}")),
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
pub struct KeyringStore;

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
impl KeyringStore {
    pub fn new() -> Self {
        Self
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
impl Default for KeyringStore {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
impl SecretStore for KeyringStore {
    fn set(&self, _account: &str, _secret: &str) -> Result<()> {
        Err(anyhow!("当前平台尚未接入系统钥匙串"))
    }

    fn get(&self, _account: &str) -> Result<Option<String>> {
        Err(anyhow!("当前平台尚未接入系统钥匙串"))
    }

    fn delete(&self, _account: &str) -> Result<()> {
        Err(anyhow!("当前平台尚未接入系统钥匙串"))
    }
}

/// In-memory store, used by tests.
#[derive(Default)]
pub struct MemoryStore {
    values: Mutex<HashMap<String, String>>,
}

impl SecretStore for MemoryStore {
    fn set(&self, account: &str, secret: &str) -> Result<()> {
        self.values
            .lock()
            .map_err(|_| anyhow!("memory secret store poisoned"))?
            .insert(account.to_string(), secret.to_string());
        Ok(())
    }

    fn get(&self, account: &str) -> Result<Option<String>> {
        Ok(self
            .values
            .lock()
            .map_err(|_| anyhow!("memory secret store poisoned"))?
            .get(account)
            .cloned())
    }

    fn delete(&self, account: &str) -> Result<()> {
        self.values
            .lock()
            .map_err(|_| anyhow!("memory secret store poisoned"))?
            .remove(account);
        Ok(())
    }
}
