// Every warning comes from a rule in this file. No model decides the verdict,
// so the same transaction with the same account data always gets the same one.
import { lookup } from './context.js';

const DAY = 86_400_000;
const WEIGHT = { info: 0, caution: 1, danger: 2 };

export function assess(tx, context) {
  const findings = [];
  const seen = new Set();
  const add = (id, severity, op = null, data = {}) => {
    const key = id + JSON.stringify(data);
    if (seen.has(key)) return; // say each thing once, even if fifty steps repeat it
    seen.add(key);
    findings.push({ id, severity, op, ...data });
  };
  const spending = new Map();

  tx.operations.forEach((op, i) => {
    if (op.source !== tx.source) add('otherSource', 'info', i, { account: op.source });
    OPERATION_RULES[op.type]?.(op, i, add, context);

    if (op.destination) checkDestination(tx, op, i, add, context);

    const xlm = nativeSpend(op);
    if (xlm) spending.set(op.source, (spending.get(op.source) ?? 0) + xlm);
  });

  // Added up across operations, so splitting a payment does not hide it.
  for (const [account, total] of spending) {
    const known = lookup(context, account);
    if (known.status === 'found' && known.xlm > 0 && total >= known.xlm * 0.5) {
      add('largeShare', 'danger', null, { percent: Math.min(100, Math.round((total / known.xlm) * 100)) });
    }
  }

  if (tx.maxFeeStroops > 10_000_000n) add('highFee', 'caution', null, { xlm: Number(tx.maxFeeStroops) / 1e7 });
  if (!tx.onChain && !tx.expiresAt) add('noExpiry', 'info');
  if (tx.operations.length > 10) add('manyOps', 'caution', null, { count: tx.operations.length });
  if (accountDataMissing(tx, context)) add('noAccountData', 'info');

  findings.sort((a, b) => WEIGHT[b.severity] - WEIGHT[a.severity]);
  return { level: findings.some((f) => f.severity !== 'info') ? findings[0].severity : 'clear', findings };
}

const accountDataMissing = (tx, context) =>
  tx.operations.some((op) => [op.source, op.destination].some((a) => a && lookup(context, a).status === 'unknown'));

function nativeSpend(op) {
  if (op.type === 'payment' && op.asset.isNative()) return Number(op.amount);
  if (op.type === 'createAccount') return Number(op.startingBalance);
  if (op.type === 'pathPaymentStrictSend' && op.sendAsset.isNative()) return Number(op.sendAmount);
  if (op.type === 'pathPaymentStrictReceive' && op.sendAsset.isNative()) return Number(op.sendMax);
  if (op.type === 'createClaimableBalance' && op.asset.isNative()) return Number(op.amount);
  return 0;
}

function checkDestination(tx, op, i, add, context) {
  const known = lookup(context, op.destination);
  if (op.type === 'createAccount') return;
  if (known.status === 'missing' && !tx.onChain) add('destMissing', 'caution', i, { account: op.destination });
  if (known.status !== 'found') return;
  if (known.createdAt && context.now - known.createdAt < 7 * DAY) {
    add('destNew', 'caution', i, {
      account: op.destination,
      days: Math.floor((context.now - known.createdAt) / DAY),
    });
  }
  // A muxed (M...) address already carries the id a memo would.
  if (known.memoRequired && tx.memo.type === 'none' && !op.destination.startsWith('M')) {
    add('memoMissing', 'danger', i, { account: op.destination });
  }
}

const OPERATION_RULES = {
  accountMerge: (op, i, add) => add('merge', 'danger', i, { account: op.destination }),

  setOptions(op, i, add) {
    if (op.signer && Number(op.signer.weight) > 0) {
      add('addSigner', 'danger', i, { account: op.signer.ed25519PublicKey ?? null });
    }
    if (op.masterWeight === 0) add('masterOff', 'danger', i);
    if ([op.lowThreshold, op.medThreshold, op.highThreshold].some((t) => t !== undefined)) {
      add('thresholds', 'caution', i);
    }
    if (op.signer && Number(op.signer.weight) === 0) add('removeSigner', 'caution', i);
  },

  changeTrust(op, i, add) {
    if (Number(op.limit) > 0) add('newAsset', 'caution', i, { code: op.line.code ?? 'LP', issuer: op.line.issuer });
  },

  clawback: (op, i, add) => add('clawback', 'caution', i),
  setTrustLineFlags: (op, i, add) => add('freeze', 'caution', i),
  allowTrust: (op, i, add) => add('freeze', 'caution', i),

  invokeHostFunction(op, i, add) {
    for (const call of op.calls) {
      if (call.kind === 'call' && call.fn === 'approve') {
        add('approve', 'danger', i, { account: String(call.args[1] ?? ''), contract: call.contract });
      }
    }
    // A function name proves nothing: any contract can call something "transfer".
    if (op.calls.length === 0 || op.calls.some((c) => c.fn !== 'approve')) {
      add('contractUnknown', 'caution', i);
    }
  },
};
