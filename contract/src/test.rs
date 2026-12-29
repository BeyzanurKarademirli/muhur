extern crate std;
use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _},
    Env,
};

fn setup() -> (Env, RegistryClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_800_000_000);
    let client = RegistryClient::new(&env, &env.register(Registry, ()));
    (env, client)
}

fn id(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

#[test]
fn a_seal_can_be_read_back() {
    let (env, client) = setup();
    let reviewer = Address::generate(&env);
    client.seal(&reviewer, &id(&env, 1), &id(&env, 9), &Level::Danger);
    assert_eq!(env.events().all().events().len(), 1);
    let seal = client.get(&id(&env, 1)).unwrap();
    assert_eq!(seal.reviewer, reviewer);
    assert_eq!(seal.transaction, id(&env, 9));
    assert_eq!(seal.level, Level::Danger);
    assert_eq!(seal.sealed_at, 1_800_000_000);
    assert_eq!(client.get(&id(&env, 2)), None);
}

#[test]
fn a_report_is_sealed_only_once() {
    let (env, client) = setup();
    let first = Address::generate(&env);
    let second = Address::generate(&env);
    client.seal(&first, &id(&env, 1), &id(&env, 9), &Level::Danger);
    assert_eq!(
        client.try_seal(&second, &id(&env, 1), &id(&env, 9), &Level::Clear),
        Err(Ok(Error::AlreadySealed))
    );
    assert_eq!(client.get(&id(&env, 1)).unwrap().reviewer, first);
}

#[test]
fn verdict_is_per_reviewer_and_uses_the_latest_report() {
    let (env, client) = setup();
    let trusted = Address::generate(&env);
    let stranger = Address::generate(&env);
    let tx = id(&env, 9);
    client.seal(&trusted, &id(&env, 1), &tx, &Level::Clear);
    client.seal(&trusted, &id(&env, 2), &tx, &Level::Danger);
    client.seal(&stranger, &id(&env, 3), &tx, &Level::Clear);
    assert_eq!(client.verdict(&trusted, &tx), Some(Level::Danger));
    assert_eq!(client.verdict(&stranger, &tx), Some(Level::Clear));
    assert_eq!(client.verdict(&trusted, &id(&env, 8)), None);
}

#[test]
#[should_panic]
fn nobody_can_seal_in_someone_elses_name() {
    let env = Env::default(); // no mocked signatures
    let client = RegistryClient::new(&env, &env.register(Registry, ()));
    client.seal(&Address::generate(&env), &id(&env, 1), &id(&env, 9), &Level::Clear);
}
