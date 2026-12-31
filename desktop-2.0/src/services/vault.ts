import type { VaultEntryDetail, VaultEntryMeta, VaultStatus } from "../types/data";
import { invokeCommand } from "./invoke";

/** Read vault status (enabled flag from settings, initialized/locked/entry count). */
export async function getVaultStatus(): Promise<VaultStatus> {
  return invokeCommand<VaultStatus>("get_vault_status");
}

/** Initialize a new vault with a password (backend requires at least 8 characters). */
export async function initVault(password: string): Promise<VaultStatus> {
  return invokeCommand<VaultStatus>("init_vault", { password });
}

/** Unlock the vault session with the password. */
export async function unlockVault(password: string): Promise<VaultStatus> {
  return invokeCommand<VaultStatus>("unlock_vault", { password });
}

/** Lock the vault session (drops the in-memory key). */
export async function lockVault(): Promise<VaultStatus> {
  return invokeCommand<VaultStatus>("lock_vault");
}

/** List vault entry metadata (readable while locked). */
export async function listVaultEntries(): Promise<VaultEntryMeta[]> {
  return invokeCommand<VaultEntryMeta[]>("list_vault_entries");
}

/** Decrypt and reveal one vault entry (requires unlocked session). */
export async function revealVaultEntry(id: string): Promise<VaultEntryDetail> {
  return invokeCommand<VaultEntryDetail>("reveal_vault_entry", { id });
}

/** Delete one vault entry (requires unlocked session); returns "ok". */
export async function deleteVaultEntry(id: string): Promise<string> {
  return invokeCommand<string>("delete_vault_entry", { id });
}
