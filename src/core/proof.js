// The proof file is what a user hands to someone else: the report plus the testnet
// transaction that holds its fingerprint. Checking it needs nothing from us.
import { NETWORKS } from './networks.js';
import { REGISTRY, findSeal } from './registry.js';
import { fingerprint } from './seal.js';

const { horizon, explorer } = NETWORKS.testnet;

export const toProofFile = (report, sealHash, contract) =>
  JSON.stringify({ type: 'muhur-proof', report, seal: { network: 'testnet', transaction: sealHash, contract } }, null, 2);

// -> { status: 'match' | 'changed' | 'badFile' | 'noRecord' | 'network', report?, sealedAt?, url? }
export async function checkProof(text, fetchFn = fetch, registry = { contract: REGISTRY }) {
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
  // Only our own registry counts: a file may not bring its own contract to vouch for it.
  if (proof.seal.contract !== undefined) {
    if (!registry.contract || proof.seal.contract !== registry.contract) return { status: 'noRecord' };
    try {
      const seal = await findSeal(await fingerprint(report), registry);
      const same = seal !== null && seal.transaction === report.transaction && seal.level === report.level;
      return { status: same ? 'match' : 'changed', report, sealedAt: seal?.sealedAt, reviewer: seal?.reviewer, url: `${explorer}/tx/${hash}` };
    } catch {
      return { status: 'network' };
    }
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
