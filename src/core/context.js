// Looks up the accounts a transaction touches. Everything here is optional:
// if Horizon cannot be reached, the report says so instead of guessing.
import { extractBaseAddress } from '@stellar/stellar-sdk';
import { NETWORKS } from './networks.js';

const base = (address) => (address?.startsWith('M') ? extractBaseAddress(address) : address);

export function accountsOf(tx) {
  const ids = new Set([base(tx.source)]);
  for (const op of tx.operations) {
    ids.add(base(op.source));
    if (op.destination) ids.add(base(op.destination));
  }
  return [...ids].filter((id) => id?.startsWith('G'));
}

export async function loadContext(tx, fetchFn = fetch) {
  const { horizon } = NETWORKS[tx.network];
  const accounts = {};
  await Promise.all(
    // A transaction holds at most 100 operations; cap lookups to stay polite.
    accountsOf(tx).slice(0, 12).map(async (id) => {
      accounts[id] = await loadAccount(horizon, id, fetchFn);
    }),
  );
  return { accounts, now: Date.now(), example: false };
}

async function loadAccount(horizon, id, fetchFn) {
  try {
    const res = await fetchFn(`${horizon}/accounts/${id}`);
    if (res.status === 404) return { status: 'missing' };
    if (!res.ok) return { status: 'unknown' };
    const data = await res.json();
    const native = data.balances.find((b) => b.asset_type === 'native');
    return {
      status: 'found',
      xlm: Number(native?.balance ?? 0),
      // SEP-29: "MQ==" is base64 for "1".
      memoRequired: data.data?.['config.memo_required'] === 'MQ==',
      createdAt: await creationTime(horizon, id, fetchFn),
    };
  } catch {
    return { status: 'unknown' };
  }
}

// Horizon may have pruned old history, so only trust an actual create_account.
async function creationTime(horizon, id, fetchFn) {
  const res = await fetchFn(`${horizon}/accounts/${id}/operations?order=asc&limit=1`);
  if (!res.ok) return null;
  const first = (await res.json())._embedded?.records?.[0];
  return first?.type === 'create_account' && first.account === id ? Date.parse(first.created_at) : null;
}

export const lookup = (context, address) => context.accounts[base(address)] ?? { status: 'unknown' };
