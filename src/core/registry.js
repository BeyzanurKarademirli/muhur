// Talks to the Mühür registry contract (see /contract) on the Stellar testnet.
// A reviewer seals a verdict there; anyone can ask what a reviewer they trust said.
import { Account, BASE_FEE, Contract, Keypair, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative } from '@stellar/stellar-sdk';
import { NETWORKS } from './networks.js';

export const REGISTRY = 'CAV6RD5N35W42FMMAVQT7DRADHO72XTADUWT3ZGEZQEYLSSSEAWVEUKV';

const { passphrase, explorer } = NETWORKS.testnet;
const LEVELS = ['clear', 'caution', 'danger'];
const connect = () => new rpc.Server('https://soroban-testnet.stellar.org');

export const fromHex = (hex) => Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));
export const isReviewer = (text) => StrKey.isValidEd25519PublicKey(text) || StrKey.isValidContract(text);

const address = (a) => nativeToScVal(a, { type: 'address' });
const bytes = (b) => nativeToScVal(b, { type: 'bytes' });

export function sealArgs(reviewer, digest, txHash, level) {
  return [address(reviewer), bytes(digest), bytes(fromHex(txHash)), nativeToScVal(LEVELS.indexOf(level), { type: 'u32' })];
}

// Reading is a simulation: no signature, no fee, and the source need not exist.
async function read(fn, args, { server = connect(), contract = REGISTRY } = {}) {
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '0'), { fee: BASE_FEE, networkPassphrase: passphrase })
    .addOperation(new Contract(contract).call(fn, ...args))
    .setTimeout(30)
    .build();
  const result = await server.simulateTransaction(tx);
  if (result.error || !result.result) throw new Error(result.error ?? 'no result');
  return scValToNative(result.result.retval);
}

const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export async function findSeal(digest, options) {
  const seal = await read('get', [bytes(digest)], options);
  if (!seal) return null;
  return {
    reviewer: seal.reviewer,
    transaction: toHex(seal.transaction),
    level: LEVELS[Number(seal.level)],
    sealedAt: new Date(Number(seal.sealed_at) * 1000).toISOString(),
  };
}

// -> 'clear' | 'caution' | 'danger' | null when this reviewer has not sealed it
export async function askReviewer(reviewer, txHash, options) {
  const level = await read('verdict', [address(reviewer), bytes(fromHex(txHash))], options);
  return level == null ? null : LEVELS[Number(level)];
}

export async function writeSeal(keypair, digest, txHash, level, { server = connect(), contract = REGISTRY, polling } = {}) {
  const account = await server.getAccount(keypair.publicKey());
  const draft = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
    .addOperation(new Contract(contract).call('seal', ...sealArgs(keypair.publicKey(), digest, txHash, level)))
    .setTimeout(60)
    .build();
  const tx = await server.prepareTransaction(draft); // fails here if the contract would refuse
  tx.sign(keypair);
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error('the network refused the seal');
  const done = await server.pollTransaction(sent.hash, polling);
  if (done.status !== 'SUCCESS') throw new Error(`seal ${done.status}`);
  return { hash: sent.hash, contract, url: `${explorer}/tx/${sent.hash}` };
}
