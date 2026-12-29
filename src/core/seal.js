// Writes the fingerprint (SHA-256) of a report to the Stellar testnet, so anyone
// holding the report can later check that it was not changed. It goes to the Mühür
// registry contract, or into a plain memo when no registry is configured.
// Signs with a testnet-only key funded by Friendbot. No real money, no wallet keys.
import { Account, BASE_FEE, Keypair, Memo, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { NETWORKS } from './networks.js';
import { REGISTRY, writeSeal } from './registry.js';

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

// The reviewer key is kept in this browser, so teammates can recognise its address.
// It only ever holds testnet money. Storage can be blocked; then it lasts one visit.
const SLOT = 'muhur.testnet-reviewer';
let reviewer;

function remembered() {
  if (reviewer) return reviewer;
  try {
    reviewer = Keypair.fromSecret(localStorage.getItem(SLOT));
  } catch {
    reviewer = undefined;
  }
  return reviewer;
}

export const reviewerAddress = () => remembered()?.publicKey() ?? null;

async function fund(keypair, fetchFn) {
  const res = await fetchFn(`https://friendbot.stellar.org/?addr=${keypair.publicKey()}`);
  if (!res.ok) throw new Error(`friendbot ${res.status}`);
}

async function getReviewer(fetchFn) {
  const known = remembered();
  if (known) {
    // Testnet resets wipe accounts, so a remembered key may need money again.
    const res = await fetchFn(`${horizon}/accounts/${known.publicKey()}`);
    if (res.status === 404) await fund(known, fetchFn);
    return known;
  }
  const fresh = Keypair.random();
  await fund(fresh, fetchFn);
  reviewer = fresh;
  try {
    localStorage.setItem(SLOT, fresh.secret());
  } catch {
    // Private windows may refuse storage; sealing still works.
  }
  return fresh;
}

export async function sealReport(report, fetchFn = fetch, contract = REGISTRY) {
  const keypair = await getReviewer(fetchFn);
  if (contract) return writeSeal(keypair, await fingerprint(report), report.transaction, report.level, { contract });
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
