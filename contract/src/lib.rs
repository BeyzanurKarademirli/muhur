#![no_std]
//! Mühür registry: verdicts about transactions that are not signed yet.
//!
//! A reviewer seals what they concluded about a transaction. Before signing,
//! a co-signer, wallet or another contract can ask what a reviewer they trust
//! said about that exact transaction hash.
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, BytesN, Env,
};

const DAY: u32 = 17_280; // ledgers, at about five seconds each
const KEEP: u32 = 30 * DAY;

#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Level {
    Clear = 0,
    Caution = 1,
    Danger = 2,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Seal {
    pub reviewer: Address,
    pub transaction: BytesN<32>,
    pub level: Level,
    pub sealed_at: u64,
}

#[contracttype]
enum Key {
    /// Report fingerprint -> its seal. Written once, never changed.
    Report(BytesN<32>),
    /// Reviewer and transaction hash -> the reviewer's latest report.
    Latest(Address, BytesN<32>),
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    AlreadySealed = 1,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sealed {
    #[topic]
    pub transaction: BytesN<32>,
    #[topic]
    pub reviewer: Address,
    pub report: BytesN<32>,
    pub level: Level,
}

#[contract]
pub struct Registry;

#[contractimpl]
impl Registry {
    /// Seal a report. Only the reviewer can speak for themselves, and a
    /// fingerprint can be sealed once, so nobody can overwrite it later.
    pub fn seal(
        env: Env,
        reviewer: Address,
        report: BytesN<32>,
        transaction: BytesN<32>,
        level: Level,
    ) -> Result<(), Error> {
        reviewer.require_auth();
        let store = env.storage().persistent();
        let key = Key::Report(report.clone());
        if store.has(&key) {
            return Err(Error::AlreadySealed);
        }
        let latest = Key::Latest(reviewer.clone(), transaction.clone());
        store.set(
            &key,
            &Seal {
                reviewer: reviewer.clone(),
                transaction: transaction.clone(),
                level,
                sealed_at: env.ledger().timestamp(),
            },
        );
        store.set(&latest, &report);
        store.extend_ttl(&key, KEEP, KEEP);
        store.extend_ttl(&latest, KEEP, KEEP);
        Sealed { transaction, reviewer, report, level }.publish(&env);
        Ok(())
    }

    /// The seal of a report, if there is one.
    pub fn get(env: Env, report: BytesN<32>) -> Option<Seal> {
        env.storage().persistent().get(&Key::Report(report))
    }

    /// What a reviewer you trust last said about a transaction.
    pub fn verdict(env: Env, reviewer: Address, transaction: BytesN<32>) -> Option<Level> {
        let report = env
            .storage()
            .persistent()
            .get(&Key::Latest(reviewer, transaction))?;
        Self::get(env, report).map(|seal| seal.level)
    }
}

#[cfg(test)]
mod test;
