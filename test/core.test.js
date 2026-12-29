import test from 'node:test';
import assert from 'node:assert/strict';
import { Account, Asset, Contract, Keypair, Memo, Operation, TransactionBuilder, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import { decodeXdr, readInput } from '../src/core/decode.js';
import { loadContext } from '../src/core/context.js';
import { assess } from '../src/core/rules.js';
import { describeFinding, describeOperation, FINDING_IDS } from '../src/core/explain.js';
import { buildReport, buildSealTransaction, fingerprint, sealReport } from '../src/core/seal.js';
import { checkProof, toProofFile } from '../src/core/proof.js';
import { askReviewer, writeSeal } from '../src/core/registry.js';
import { getSample } from '../src/core/samples.js';
import { NETWORKS } from '../src/core/networks.js';

const me = Keypair.random();
const other = Keypair.random().publicKey();
const DAY = 86_400_000;
const make = (ops, { fee = '100', memo, timeout = 300 } = {}) => {
  const b = new TransactionBuilder(new Account(me.publicKey(), '1'), { fee, networkPassphrase: NETWORKS.testnet.passphrase });
  ops.forEach((o) => b.addOperation(o));
  if (memo) b.addMemo(memo);
  return b.setTimeout(timeout).build();
};
const read = (tx) => ({ ...decodeXdr(tx.toXDR(), 'testnet'), onChain: false });
const ctx = (accounts = {}) => ({ now: Date.now(), accounts });
const old = (extra) => ({ status: 'found', xlm: 1000, memoRequired: false, createdAt: Date.now() - 100 * DAY, ...extra });
const pay = (amount, destination = other) => Operation.payment({ destination, asset: Asset.native(), amount });
const ids = (v) => v.findings.map((f) => f.id);
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

test('samples get the expected verdict and full text in both languages', () => {
  for (const [id, level] of [['payment', 'clear'], ['airdrop', 'danger'], ['approve', 'danger']]) {
    const s = getSample(id);
    const tx = { ...decodeXdr(s.xdr, s.network), onChain: false };
    const v = assess(tx, s.context);
    assert.equal(v.level, level, id);
    for (const lang of ['en', 'tr']) {
      const text = [...tx.operations.map((o) => describeOperation(o, lang)), ...v.findings.flatMap((f) => Object.values(describeFinding(f, lang)))];
      text.forEach((t) => assert.ok(t && !/undefined|NaN|\[object/.test(t), t));
    }
  }
});

test('handing the account over is dangerous', () => {
  const v = assess(read(make([Operation.setOptions({ masterWeight: 0, signer: { ed25519PublicKey: other, weight: 1 } })])), ctx());
  assert.equal(v.level, 'danger');
  assert.ok(ids(v).includes('addSigner') && ids(v).includes('masterOff'));
});

test('splitting a payment does not hide its size', () => {
  const accounts = { [me.publicKey()]: old(), [other]: old() };
  assert.ok(ids(assess(read(make([pay('300'), pay('300')])), ctx(accounts))).includes('largeShare'));
  assert.equal(assess(read(make([pay('300')])), ctx(accounts)).level, 'clear');
});

test('memo, new, missing and unknown receivers', () => {
  const at = (receiver, memo) => ids(assess(read(make([pay('1')], { memo })), ctx({ [me.publicKey()]: old(), [other]: receiver })));
  assert.ok(at(old({ memoRequired: true })).includes('memoMissing'));
  assert.ok(!at(old({ memoRequired: true }), Memo.id('7')).includes('memoMissing'));
  assert.ok(at(old({ createdAt: Date.now() - DAY })).includes('destNew'));
  assert.ok(at({ status: 'missing' }).includes('destMissing'));
  assert.ok(at({ status: 'unknown' }).includes('noAccountData'));
});

test('merge, high fee, no expiry and foreign source are reported', () => {
  assert.equal(assess(read(make([Operation.accountMerge({ destination: other })])), ctx()).level, 'danger');
  const v = ids(assess(read(make([Operation.payment({ destination: me.publicKey(), asset: Asset.native(), amount: '1', source: other })], { fee: '20000000', timeout: 0 })), ctx()));
  ['highFee', 'noExpiry', 'otherSource'].forEach((id) => assert.ok(v.includes(id), id));
});

test('fee bump transactions are read through to the inner one', () => {
  const inner = make([Operation.accountMerge({ destination: other })]);
  inner.sign(me);
  const payer = Keypair.random();
  const bump = TransactionBuilder.buildFeeBumpTransaction(payer, '200', inner, NETWORKS.testnet.passphrase);
  const tx = read(bump);
  assert.equal(tx.feePayer, payer.publicKey());
  assert.equal(assess(tx, ctx()).level, 'danger');
});

test('bad input gives clear error codes', async () => {
  await assert.rejects(readInput('  ', 'testnet'), { code: 'empty' });
  await assert.rejects(readInput('hello', 'testnet'), { code: 'badXdr' });
  await assert.rejects(readInput('a'.repeat(64), 'testnet', async () => json({}, 404)), { code: 'notFound' });
  await assert.rejects(readInput('a'.repeat(64), 'testnet', async () => { throw new Error('offline'); }), { code: 'network' });
});

test('a hash is loaded from Horizon and decoded', async () => {
  const t = make([pay('5')]);
  const tx = await readInput('b'.repeat(64), 'testnet', async () => json({ envelope_xdr: t.toXDR() }));
  assert.equal(tx.onChain, true);
  assert.equal(tx.operations[0].amount, '5.0000000');
});

test('account lookup reads balance, memo flag and age', async () => {
  const tx = read(make([pay('5')]));
  const fake = async (url) =>
    url.includes('/operations')
      ? json({ _embedded: { records: [{ type: 'create_account', account: url.split('/accounts/')[1].split('/')[0], created_at: '2026-12-01T00:00:00Z' }] } })
      : json({ balances: [{ asset_type: 'native', balance: '42.5' }], data: { 'config.memo_required': 'MQ==' } });
  const c = await loadContext(tx, fake);
  assert.deepEqual(c.accounts[other], { status: 'found', xlm: 42.5, memoRequired: true, createdAt: Date.parse('2026-12-01T00:00:00Z') });
});

test('the seal carries the report fingerprint', async () => {
  const tx = read(make([pay('5')]));
  const digest = await fingerprint(buildReport(tx, assess(tx, ctx()), ctx()));
  assert.equal(digest.length, 32);
  const sealed = buildSealTransaction(me, '1', digest);
  assert.equal(sealed.memo.type, 'hash');
  assert.deepEqual(Uint8Array.from(sealed.memo.value), digest);
  const calls = [];
  const out = await sealReport({ v: 1 }, async (url, init) => {
    calls.push(url);
    return init?.method === 'POST' ? json({ hash: 'ff' }) : json({ sequence: '9' });
  }, '');
  assert.equal(calls.length, 3);
  assert.match(out.url, /testnet\/tx\/ff$/);
});

test('every finding has text in both languages', () => {
  for (const id of FINDING_IDS) for (const lang of ['en', 'tr']) assert.ok(describeFinding({ id, account: other, days: 1 }, lang).title);
});

test('a spending permission hidden inside an authorization entry is found', () => {
  const s = getSample('approve');
  const func = TransactionBuilder.fromXDR(s.xdr, NETWORKS.testnet.passphrase).operations[0].func;
  const approve = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(func.invokeContract),
    subInvocations: [],
  });
  const auth = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: approve,
  });

  const hostFunction = TransactionBuilder.fromXDR(
    make([new Contract('CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC').call('claim_reward')]).toXDR(),
    NETWORKS.testnet.passphrase,
  ).operations[0].func;

  const tx = read(make([Operation.invokeHostFunction({ func: hostFunction, auth: [auth] })]));
  assert.deepEqual(tx.operations[0].calls.map((c) => c.fn), ['claim_reward', 'approve']);
  assert.equal(assess(tx, ctx()).level, 'danger');
});

test('a proof file matches its record, and any edit is noticed', async () => {
  const tx = read(make([pay('5')]));
  const report = buildReport(tx, assess(tx, ctx()), ctx());
  const memo = Buffer.from(await fingerprint(report)).toString('base64');
  const horizon = async () => json({ successful: true, memo_type: 'hash', memo, created_at: '2026-12-30T10:00:00Z' });
  const file = toProofFile(report, 'c'.repeat(64));
  const status = async (text, f = horizon) => (await checkProof(text, f)).status;

  assert.equal(await status(file), 'match');
  const reordered = JSON.parse(file);
  reordered.report = Object.fromEntries(Object.entries(reordered.report).reverse());
  assert.equal(await status(JSON.stringify(reordered)), 'match');
  assert.equal(await status(file.replace('"horizon"', '"example"')), 'changed');
  assert.equal(await status(file.replace('"v": 1', '"v": 1, "extra": "x"')), 'changed');
  assert.equal(await status(file, async () => json({ successful: true, memo_type: 'none' })), 'changed');
  assert.equal(await status(file, async () => json({}, 404)), 'noRecord');
  assert.equal(await status(file, async () => { throw new Error('offline'); }), 'network');
  assert.equal(await status('not json'), 'badFile');
  assert.equal(await status('null'), 'badFile');
});

test('acting for another account is a note, and is said only once', () => {
  const step = () => Operation.payment({ destination: me.publicKey(), asset: Asset.native(), amount: '1', source: other });
  const v = assess(read(make([step(), step(), step()])), ctx({ [me.publicKey()]: old(), [other]: old() }));
  assert.equal(v.level, 'clear');
  assert.deepEqual(ids(v), ['otherSource']);
});

// A stand-in for the contract that keeps seals in memory and reads real arguments.
function fakeRegistry() {
  const seals = new Map();
  const latest = new Map();
  const hex = (b) => Buffer.from(b).toString('hex');
  const callOf = (tx) => {
    const { invokeContract: c } = TransactionBuilder.fromXDR(tx.toXDR(), NETWORKS.testnet.passphrase).operations[0].func;
    return { fn: String(c.functionName.asStringOrBytes()), args: c.args.map(scValToNative) };
  };
  return {
    contract: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
    server: {
      getAccount: async (id) => new Account(id, '7'),
      prepareTransaction: async (tx) => tx,
      sendTransaction: async (tx) => {
        const { fn, args } = callOf(tx);
        assert.equal(fn, 'seal');
        const [who, report, transaction, level] = args;
        seals.set(hex(report), { reviewer: who, transaction, level, sealed_at: 1_800_000_000n });
        latest.set(who + hex(transaction), level);
        return { status: 'PENDING', hash: 'e'.repeat(64) };
      },
      pollTransaction: async () => ({ status: 'SUCCESS' }),
      simulateTransaction: async (tx) => {
        const { fn, args } = callOf(tx);
        if (fn === 'verdict') return { result: { retval: nativeToScVal(latest.get(args[0] + hex(args[1])) ?? null, { type: 'u32' }) } };
        const s = seals.get(hex(args[0]));
        if (!s) return { result: { retval: nativeToScVal(null) } };
        return { result: { retval: nativeToScVal({ ...s, level: Number(s.level) }, { type: { reviewer: ['symbol', 'address'], transaction: ['symbol', 'bytes'], level: ['symbol', 'u32'], sealed_at: ['symbol', 'u64'] } }) } };
      },
    },
  };
}

test('a verdict sealed in the registry can be asked for and its proof checked', async () => {
  const registry = fakeRegistry();
  const tx = read(make([Operation.accountMerge({ destination: other })]));
  const report = buildReport(tx, assess(tx, ctx()), ctx());
  const sealed = await writeSeal(me, await fingerprint(report), tx.hash, report.level, registry);
  assert.equal(await askReviewer(me.publicKey(), tx.hash, registry), 'danger');
  assert.equal(await askReviewer(other, tx.hash, registry), null);

  const file = toProofFile(report, sealed.hash, sealed.contract);
  const result = await checkProof(file, fetch, registry);
  assert.equal(result.status, 'match');
  assert.equal(result.reviewer, me.publicKey());
  assert.equal((await checkProof(file.replace('danger', 'clear'), fetch, registry)).status, 'changed');
  const foreign = file.replaceAll(registry.contract, 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM');
  assert.equal((await checkProof(foreign, fetch, registry)).status, 'noRecord');
});
