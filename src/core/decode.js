// Turns what the user pasted into one plain object the rest of the app can use.
// Accepted input: a transaction envelope (XDR) that is not signed yet, or the
// 64-character hash of a transaction that is already on the network.
import { FeeBumpTransaction, TransactionBuilder, buildInvocationTree, inspectTransaction } from '@stellar/stellar-sdk';
import { NETWORKS } from './networks.js';

export class InputError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export const isHash = (text) => /^[0-9a-f]{64}$/i.test(text);

export async function readInput(raw, network, fetchFn = fetch) {
  const text = raw.replace(/\s+/g, '');
  if (!text) throw new InputError('empty');
  if (isHash(text)) {
    let res;
    try {
      res = await fetchFn(`${NETWORKS[network].horizon}/transactions/${text.toLowerCase()}`);
    } catch {
      throw new InputError('network');
    }
    if (res.status === 404) throw new InputError('notFound');
    if (!res.ok) throw new InputError('network');
    return { ...decodeXdr((await res.json()).envelope_xdr, network), onChain: true };
  }
  return { ...decodeXdr(text, network), onChain: false };
}

export function decodeXdr(xdr, network) {
  let tx;
  try {
    tx = TransactionBuilder.fromXDR(xdr, NETWORKS[network].passphrase);
  } catch {
    throw new InputError('badXdr');
  }
  const seen = inspectTransaction(tx);
  const feeBump = tx instanceof FeeBumpTransaction;
  const body = feeBump ? seen.inner : seen;
  const inner = feeBump ? tx.innerTransaction : tx;
  return {
    network,
    hash: toHex(tx.hash()),
    source: body.source,
    feePayer: feeBump ? seen.feeSource : body.source,
    maxFeeStroops: BigInt(feeBump ? seen.maxFee : body.fees.max),
    memo: { type: inner.memo.type, text: memoText(inner.memo) },
    expiresAt: Number(body.preconditions?.timeBounds?.maxTime ?? 0) || null,
    signatures: inner.signatures.length,
    operations: body.operations.map((op) => ({
      type: op.type,
      source: op.source,
      ...op.details,
      calls: collectCalls(op),
    })),
  };
}

function memoText(memo) {
  if (memo.value == null) return '';
  if (typeof memo.value === 'string') return memo.value;
  return memo.type === 'text' ? new TextDecoder().decode(memo.value) : toHex(memo.value);
}

// A contract call can trigger more calls. Flatten the visible tree, including
// what the attached authorization entries allow, so nothing hides in a branch.
function collectCalls(op) {
  const out = [];
  const seen = new Set();
  const visit = (node) => {
    if (!node) return;
    const call =
      node.type === 'execute'
        ? { kind: 'call', contract: node.args.source, fn: node.args.function, args: node.args.args }
        : { kind: 'create', contract: null, fn: 'create', args: [] };
    const key = JSON.stringify(call, (_, v) => (typeof v === 'bigint' ? `${v}n` : v));
    if (!seen.has(key)) {
      seen.add(key);
      out.push(call);
    }
    (node.invocations ?? []).forEach(visit);
  };
  visit(op.invocation);
  for (const entry of op.authEntries ?? []) {
    if (entry.type === 'entry') visit(buildInvocationTree(entry.info.invocation));
    else out.push({ kind: 'unreadable', contract: null, fn: '?', args: [] });
  }
  return out;
}
