// The proof file is what a user hands to someone else: the report plus the testnet
// transaction that holds its fingerprint. Checking it needs nothing from us.
import { NETWORKS } from './networks.js';
import { fingerprint } from './seal.js';

const { horizon, explorer } = NETWORKS.testnet;

export const toProofFile = (report, sealHash) =>
  JSON.stringify({ type: 'muhur-proof', report, seal: { network: 'testnet', transaction: sealHash } }, null, 2);

// -> { status: 'match' | 'changed' | 'badFile' | 'noRecord' | 'network', report?, sealedAt?, url? }
export async function checkProof(text, fetchFn = fetch) {
  let proof;
  try {
    proof = JSON.parse(text);
  } catch {
    return { status: 'badFile' };
  }
  const hash = proof?.seal?.transaction;
  const report = proof?.report;
  if (proof?.type !== 'muhur-proof' || !report || typeof report !== 'object' || !/^[0-9a-f]{64}$/.test(hash)) {
    return { status: 'badFile' };
  }
  let record;
  try {
    const res = await fetchFn(`${horizon}/transactions/${hash}`);
    if (res.status === 404) return { status: 'noRecord' };
    if (!res.ok) return { status: 'network' };
    record = await res.json();
  } catch {
    return { status: 'network' };
  }
  const digest = btoa(String.fromCharCode(...(await fingerprint(report))));
  const same = record.successful === true && record.memo_type === 'hash' && record.memo === digest;
  return { status: same ? 'match' : 'changed', report, sealedAt: record.created_at, url: `${explorer}/tx/${hash}` };
}
