//! Local encrypted vault for sensitive clipboard entries.
//!
//! Storage is a directory (callers decide where, never inside git-tracked content):
//! `config.json` (Argon2id parameters + salt), `.check.gmvault` (password check),
//! `index.json` (entry metadata) and `entries/<id>.gmvault` (XChaCha20-Poly1305).
//! The derived key only lives in memory for the current session.

use crate::services::secrets::SecretKind;
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{Key, XChaCha20Poly1305, XNonce};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

const VAULT_ENTRIES_DIR: &str = "entries";
const VAULT_INDEX_FILE: &str = "index.json";
const VAULT_CONFIG_FILE: &str = "config.json";
const VAULT_CHECK_FILE: &str = ".check.gmvault";
const KDF_MEMORY_COST: u32 = 19_456;
const KDF_TIME_COST: u32 = 2;
const KDF_PARALLELISM: u32 = 1;
const MIN_PASSWORD_CHARS: usize = 8;
const CHECK_PLAINTEXT: &[u8] = b"gitmemo-vault-check";

static VAULT_SESSION: OnceLock<Mutex<Option<[u8; 32]>>> = OnceLock::new();

fn session_key() -> &'static Mutex<Option<[u8; 32]>> {
    VAULT_SESSION.get_or_init(|| Mutex::new(None))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum VaultEntryKind {
    Password,
    ApiKey,
    Token,
    Jwt,
    PrivateKey,
    KeystorePassword,
    Secret,
}

impl From<SecretKind> for VaultEntryKind {
    fn from(kind: SecretKind) -> Self {
        match kind {
            SecretKind::Password => Self::Password,
            SecretKind::ApiKey | SecretKind::CloudKey => Self::ApiKey,
            SecretKind::Token => Self::Token,
            SecretKind::Jwt => Self::Jwt,
            SecretKind::PrivateKey => Self::PrivateKey,
            SecretKind::KeystorePassword => Self::KeystorePassword,
            SecretKind::Unknown => Self::Secret,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultEntryMeta {
    pub id: String,
    pub title: String,
    pub kind: VaultEntryKind,
    pub source: String,
    pub tags: Vec<String>,
    pub fingerprint: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone)]
pub struct VaultEntryDetail {
    pub meta: VaultEntryMeta,
    pub secret: String,
    pub note: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VaultInfo {
    pub initialized: bool,
    pub locked: bool,
    pub entry_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct VaultIndex {
    #[serde(default)]
    entries: Vec<VaultEntryMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct VaultConfig {
    version: u32,
    kdf: String,
    salt: String,
    memory_cost: u32,
    time_cost: u32,
    parallelism: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct VaultCipherFile {
    version: u32,
    cipher: String,
    nonce: String,
    ciphertext: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct VaultSecretPayload {
    #[serde(default)]
    secret: String,
    #[serde(default)]
    note: String,
}

fn entries_dir(vault_dir: &Path) -> PathBuf {
    vault_dir.join(VAULT_ENTRIES_DIR)
}

fn index_path(vault_dir: &Path) -> PathBuf {
    vault_dir.join(VAULT_INDEX_FILE)
}

fn config_path(vault_dir: &Path) -> PathBuf {
    vault_dir.join(VAULT_CONFIG_FILE)
}

fn check_path(vault_dir: &Path) -> PathBuf {
    vault_dir.join(VAULT_CHECK_FILE)
}

fn ensure_vault_dirs(vault_dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(entries_dir(vault_dir)).map_err(|e| e.to_string())
}

fn load_index(vault_dir: &Path) -> VaultIndex {
    std::fs::read_to_string(index_path(vault_dir))
        .ok()
        .and_then(|content| serde_json::from_str::<VaultIndex>(&content).ok())
        .unwrap_or_default()
}

fn save_index(vault_dir: &Path, index: &VaultIndex) -> Result<(), String> {
    ensure_vault_dirs(vault_dir)?;
    let content = serde_json::to_string_pretty(index).map_err(|e| e.to_string())?;
    std::fs::write(index_path(vault_dir), content).map_err(|e| e.to_string())
}

fn now_rfc3339() -> String {
    chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

fn random_bytes<const N: usize>() -> [u8; N] {
    let mut bytes = [0u8; N];
    OsRng.fill_bytes(&mut bytes);
    bytes
}

fn new_entry_id() -> String {
    let random = random_bytes::<8>();
    format!(
        "{}-{}",
        chrono::Utc::now().format("%Y%m%d%H%M%S%3f"),
        hex::encode(random)
    )
}

fn derive_key(password: &str, config: &VaultConfig) -> Result<[u8; 32], String> {
    let salt = BASE64.decode(&config.salt).map_err(|e| e.to_string())?;
    let params = argon2::Params::new(
        config.memory_cost,
        config.time_cost,
        config.parallelism,
        Some(32),
    )
    .map_err(|e| e.to_string())?;
    let argon2 = Argon2::new(argon2::Algorithm::Argon2id, argon2::Version::V0x13, params);
    let mut key = [0u8; 32];
    argon2
        .hash_password_into(password.as_bytes(), &salt, &mut key)
        .map_err(|e| e.to_string())?;
    Ok(key)
}

fn create_config(password: &str) -> Result<(VaultConfig, [u8; 32]), String> {
    let salt = random_bytes::<16>();
    let config = VaultConfig {
        version: 1,
        kdf: "argon2id".into(),
        salt: BASE64.encode(salt),
        memory_cost: KDF_MEMORY_COST,
        time_cost: KDF_TIME_COST,
        parallelism: KDF_PARALLELISM,
    };
    let key = derive_key(password, &config)?;
    Ok((config, key))
}

fn load_config(vault_dir: &Path) -> Result<VaultConfig, String> {
    let content = std::fs::read_to_string(config_path(vault_dir))
        .map_err(|_| "Vault is not initialized".to_string())?;
    serde_json::from_str(&content).map_err(|e| e.to_string())
}

fn cipher_for_key(key: &[u8; 32]) -> XChaCha20Poly1305 {
    XChaCha20Poly1305::new(Key::from_slice(key))
}

fn encrypt_payload(key: &[u8; 32], plaintext: &[u8]) -> Result<VaultCipherFile, String> {
    let nonce = random_bytes::<24>();
    let cipher = cipher_for_key(key);
    let ciphertext = cipher
        .encrypt(XNonce::from_slice(&nonce), plaintext)
        .map_err(|_| "Vault encryption failed".to_string())?;
    Ok(VaultCipherFile {
        version: 1,
        cipher: "xchacha20poly1305".into(),
        nonce: BASE64.encode(nonce),
        ciphertext: BASE64.encode(ciphertext),
    })
}

fn decrypt_payload(key: &[u8; 32], file: &VaultCipherFile) -> Result<Vec<u8>, String> {
    let nonce = BASE64.decode(&file.nonce).map_err(|e| e.to_string())?;
    let ciphertext = BASE64.decode(&file.ciphertext).map_err(|e| e.to_string())?;
    let cipher = cipher_for_key(key);
    cipher
        .decrypt(XNonce::from_slice(&nonce), ciphertext.as_ref())
        .map_err(|_| "Vault password is incorrect".to_string())
}

fn write_cipher_file(path: &Path, file: &VaultCipherFile) -> Result<(), String> {
    let content = serde_json::to_string_pretty(file).map_err(|e| e.to_string())?;
    std::fs::write(path, content).map_err(|e| e.to_string())
}

fn read_cipher_file(path: &Path) -> Result<VaultCipherFile, String> {
    let content = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&content).map_err(|e| e.to_string())
}

fn current_key() -> Result<[u8; 32], String> {
    session_key()
        .lock()
        .map_err(|_| "Vault session lock failed".to_string())?
        .as_ref()
        .copied()
        .ok_or_else(|| "Vault is locked".to_string())
}

fn set_current_key(key: [u8; 32]) -> Result<(), String> {
    *session_key()
        .lock()
        .map_err(|_| "Vault session lock failed".to_string())? = Some(key);
    Ok(())
}

/// Whether the vault session currently holds a derived key.
pub fn is_unlocked() -> bool {
    session_key()
        .lock()
        .map(|guard| guard.is_some())
        .unwrap_or(false)
}

/// Metadata-only status for the vault stored at `vault_dir`.
pub fn status(vault_dir: &Path) -> VaultInfo {
    let initialized = config_path(vault_dir).exists();
    VaultInfo {
        initialized,
        locked: initialized && !is_unlocked(),
        entry_count: load_index(vault_dir).entries.len(),
    }
}

/// Create a new vault with `password` (at least 8 characters) and unlock it.
pub fn init(vault_dir: &Path, password: &str) -> Result<VaultInfo, String> {
    if config_path(vault_dir).exists() {
        return Err("Vault is already initialized".into());
    }
    if password.chars().count() < MIN_PASSWORD_CHARS {
        return Err("Vault password must be at least 8 characters".into());
    }
    ensure_vault_dirs(vault_dir)?;
    let (config, key) = create_config(password)?;
    let config_content = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    std::fs::write(config_path(vault_dir), config_content).map_err(|e| e.to_string())?;
    save_index(vault_dir, &load_index(vault_dir))?;
    let check = encrypt_payload(&key, CHECK_PLAINTEXT)?;
    write_cipher_file(&check_path(vault_dir), &check)?;
    set_current_key(key)?;
    Ok(status(vault_dir))
}

/// Verify `password` against the check file and keep the derived key in memory.
pub fn unlock(vault_dir: &Path, password: &str) -> Result<VaultInfo, String> {
    let config = load_config(vault_dir)?;
    let key = derive_key(password, &config)?;
    let check = read_cipher_file(&check_path(vault_dir))?;
    let plaintext = decrypt_payload(&key, &check)?;
    if plaintext != CHECK_PLAINTEXT {
        return Err("Vault password is incorrect".into());
    }
    set_current_key(key)?;
    Ok(status(vault_dir))
}

/// Drop the in-memory session key.
pub fn lock(vault_dir: &Path) -> Result<VaultInfo, String> {
    *session_key()
        .lock()
        .map_err(|_| "Vault session lock failed".to_string())? = None;
    Ok(status(vault_dir))
}

/// List entry metadata. Metadata stays readable while the vault is locked.
pub fn list_entries(vault_dir: &Path) -> Result<Vec<VaultEntryMeta>, String> {
    Ok(load_index(vault_dir).entries)
}

/// Decrypt one entry. Requires an unlocked session.
pub fn reveal_entry(vault_dir: &Path, id: &str) -> Result<VaultEntryDetail, String> {
    let key = current_key()?;
    let index = load_index(vault_dir);
    let meta = index
        .entries
        .into_iter()
        .find(|entry| entry.id == id)
        .ok_or_else(|| "Vault entry not found".to_string())?;
    let file = read_cipher_file(&entries_dir(vault_dir).join(format!("{}.gmvault", meta.id)))?;
    let plaintext = decrypt_payload(&key, &file)?;
    let payload: VaultSecretPayload =
        serde_json::from_slice(&plaintext).map_err(|e| e.to_string())?;
    Ok(VaultEntryDetail {
        meta,
        secret: payload.secret,
        note: payload.note,
    })
}

/// Delete one entry. Requires an unlocked session.
pub fn delete_entry(vault_dir: &Path, id: &str) -> Result<(), String> {
    current_key()?;
    let mut index = load_index(vault_dir);
    let before = index.entries.len();
    index.entries.retain(|entry| entry.id != id);
    if index.entries.len() == before {
        return Err("Vault entry not found".into());
    }
    let path = entries_dir(vault_dir).join(format!("{id}.gmvault"));
    if path.exists() {
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    save_index(vault_dir, &index)
}

/// Encrypt and store a new entry. Requires an unlocked session.
pub fn add_entry(
    vault_dir: &Path,
    title: &str,
    kind: VaultEntryKind,
    secret: &str,
    note: &str,
    source: &str,
    tags: Vec<String>,
) -> Result<VaultEntryMeta, String> {
    let key = current_key()?;
    let now = now_rfc3339();
    let id = new_entry_id();
    let entry_fingerprint = format!("entry:{}", id.chars().take(14).collect::<String>());
    let title = if title.trim().is_empty() {
        "Secret".to_string()
    } else {
        title.trim().to_string()
    };
    let payload = VaultSecretPayload {
        secret: secret.to_string(),
        note: note.to_string(),
    };
    let plaintext = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
    let cipher = encrypt_payload(&key, &plaintext)?;
    ensure_vault_dirs(vault_dir)?;
    write_cipher_file(&entries_dir(vault_dir).join(format!("{id}.gmvault")), &cipher)?;

    let meta = VaultEntryMeta {
        id,
        title,
        kind,
        source: source.to_string(),
        tags,
        fingerprint: entry_fingerprint,
        created_at: now.clone(),
        updated_at: now,
    };
    let mut index = load_index(vault_dir);
    index.entries.insert(0, meta.clone());
    save_index(vault_dir, &index)?;
    Ok(meta)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vault_init_unlock_crud_roundtrip() {
        // The session key is process-global; reset around this test.
        let _ = lock(Path::new("."));
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("vault");

        let initial = status(&dir);
        assert!(!initial.initialized);
        assert!(!initial.locked);

        assert!(init(&dir, "short").is_err());
        let info = init(&dir, "correct-horse").unwrap();
        assert!(info.initialized);
        assert!(!info.locked);
        assert_eq!(info.entry_count, 0);
        assert!(dir.join("config.json").is_file());
        assert!(dir.join(".check.gmvault").is_file());
        assert!(dir.join("index.json").is_file());

        assert!(init(&dir, "another-password").is_err());

        let added = add_entry(
            &dir,
            "API key",
            VaultEntryKind::ApiKey,
            "sk-secret-value",
            "note here",
            "clipboard",
            vec!["work".into()],
        )
        .unwrap();
        assert_eq!(added.title, "API key");
        assert_eq!(status(&dir).entry_count, 1);

        // Locked vault keeps metadata but refuses secret operations.
        let locked = lock(&dir).unwrap();
        assert!(locked.locked);
        assert_eq!(list_entries(&dir).unwrap().len(), 1);
        assert!(reveal_entry(&dir, &added.id).is_err());
        assert!(delete_entry(&dir, &added.id).is_err());

        assert!(unlock(&dir, "wrong-password").is_err());
        let unlocked = unlock(&dir, "correct-horse").unwrap();
        assert!(!unlocked.locked);

        let detail = reveal_entry(&dir, &added.id).unwrap();
        assert_eq!(detail.secret, "sk-secret-value");
        assert_eq!(detail.note, "note here");
        assert_eq!(detail.meta.id, added.id);

        // Encrypted payload does not contain the secret in plaintext.
        let raw = std::fs::read_to_string(dir.join("entries").join(format!("{}.gmvault", added.id)))
            .unwrap();
        assert!(!raw.contains("sk-secret-value"));

        delete_entry(&dir, &added.id).unwrap();
        assert_eq!(list_entries(&dir).unwrap().len(), 0);
        assert!(!dir.join("entries").join(format!("{}.gmvault", added.id)).exists());

        // Wrong password after locking again still fails.
        lock(&dir).unwrap();
        assert!(unlock(&dir, "wrong-password").is_err());
        let _ = lock(&dir);
    }
}
