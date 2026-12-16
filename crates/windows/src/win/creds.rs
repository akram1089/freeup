//! Windows Credential Manager storage for API keys (`FreeUp/<ACCOUNT>`).
//! Secrets stay in the user's Windows Vault and are passed only to the local
//! brain child process environment — never written to disk or logs.

use std::ffi::c_void;
use std::slice;

use windows::Win32::Foundation::ERROR_NOT_FOUND;
use windows::Win32::Security::Credentials::{
    CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredFree, CredReadW, CredWriteW,
};
use windows::core::{PCWSTR, PWSTR};

fn target_name(account: &str) -> Vec<u16> {
    format!("FreeUp/{account}\0").encode_utf16().collect()
}

pub fn has_key(account: &str) -> bool {
    read_key(account).is_some_and(|s| !s.is_empty())
}

pub fn read_key(account: &str) -> Option<String> {
    let target = target_name(account);
    let mut cred_ptr: *mut CREDENTIALW = std::ptr::null_mut();
    // SAFETY: target is NUL-terminated UTF-16; cred_ptr is freed via CredFree.
    unsafe {
        if CredReadW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, Some(0), &mut cred_ptr).is_err() || cred_ptr.is_null() {
            return None;
        }
        let cred = &*cred_ptr;
        let out = if cred.CredentialBlobSize > 0 && !cred.CredentialBlob.is_null() {
            let bytes = slice::from_raw_parts(cred.CredentialBlob, cred.CredentialBlobSize as usize);
            String::from_utf8(bytes.to_vec()).ok()
        } else {
            None
        };
        CredFree(cred_ptr as *const c_void);
        out
    }
}

pub fn save_key(account: &str, secret: &str) -> Result<(), String> {
    let trimmed = secret.trim();
    if trimmed.is_empty() {
        return delete_key(account);
    }
    let mut target = target_name(account);
    let mut user: Vec<u16> = "freeup\0".encode_utf16().collect();
    let mut bytes = trimmed.as_bytes().to_vec();
    let cred = CREDENTIALW {
        Flags: Default::default(),
        Type: CRED_TYPE_GENERIC,
        TargetName: PWSTR(target.as_mut_ptr()),
        Comment: PWSTR::null(),
        LastWritten: Default::default(),
        CredentialBlobSize: bytes.len() as u32,
        CredentialBlob: bytes.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        AttributeCount: 0,
        Attributes: std::ptr::null_mut(),
        TargetAlias: PWSTR::null(),
        UserName: PWSTR(user.as_mut_ptr()),
    };
    // SAFETY: pointers in CREDENTIALW remain valid for the duration of CredWriteW.
    unsafe { CredWriteW(&cred, 0) }.map_err(|e| format!("Windows Credential Manager write failed: {e}"))
}

pub fn delete_key(account: &str) -> Result<(), String> {
    let target = target_name(account);
    // SAFETY: target is NUL-terminated UTF-16.
    unsafe {
        match CredDeleteW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, Some(0)) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == ERROR_NOT_FOUND.to_hresult() => Ok(()),
            Err(e) => Err(format!("Windows Credential Manager delete failed: {e}")),
        }
    }
}

pub fn saved_accounts(accounts: &[&str]) -> Vec<String> {
    accounts
        .iter()
        .filter(|a| has_key(a))
        .map(|a| (*a).to_string())
        .collect()
}
