// Writes the fingerprint (SHA-256) of a report to the Stellar testnet as a memo,
// so anyone holding the report can later check that it was not changed.
// Uses a throwaway testnet account funded by Friendbot. No real money, no user keys.
import { Account, BASE_FEE, Keypair, Memo, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { NETWORKS } from './networks.js';

const { horizon, passphrase, explorer } = NETWORKS.testnet;

export function buildReport(tx, verdict, context) {
  return {
    v: 1,
    checkedAt: new Date(context.now).toISOString(),
    accountData: context.example ? 'example' : 'horizon',
    network: tx.network,
    transaction: tx.hash,
    level: verdict.level,
    findings: verdict.findings.map((f) => `${f.id}:${f.op ?? '-'}`).sort(),
  };
}

export async function fingerprint(report) {
  // Sorted keys: the same content gives the same fingerprint however the file is laid out.
  const bytes = new TextEncoder().encode(JSON.stringify(report, Object.keys(report).sort()));
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

export function buildSealTransaction(keypair, sequence, digest) {
  const tx = new TransactionBuilder(new Account(keypair.publicKey(), sequence), {
    fee: BASE_FEE,
    networkPassphrase: passphrase,
  })
    .addOperation(Operation.manageData({ name: 'muhur.report.v1', value: digest }))
    .addMemo(Memo.hash(digest))
    .setTimeout(120)
    .build();
  tx.sign(keypair);
  return tx;
}

let sealer; // one throwaway account per page visit

async function getSealer(fetchFn) {
  if (sealer) return sealer;
  const fresh = Keypair.random();
  const res = await fetchFn(`https://friendbot.stellar.org/?addr=${fresh.publicKey()}`);
  if (!res.ok) throw new Error(`friendbot ${res.status}`);
  sealer = fresh;
  return sealer;
}

export async function sealReport(report, fetchFn = fetch) {
  const keypair = await getSealer(fetchFn);
  const account = await fetchFn(`${horizon}/accounts/${keypair.publicKey()}`);
  if (!account.ok) throw new Error(`account ${account.status}`);
  const tx = buildSealTransaction(keypair, (await account.json()).sequence, await fingerprint(report));
  const res = await fetchFn(`${horizon}/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ tx: tx.toXDR() }).toString(),
  });
  if (!res.ok) throw new Error(`submit ${res.status}`);
  const { hash } = await res.json();
  return { hash, url: `${explorer}/tx/${hash}` };
}
