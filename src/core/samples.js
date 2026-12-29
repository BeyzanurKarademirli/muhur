// Ready-made examples. The transactions are really built and decoded; the account
// details around them are made up, and the page labels them as example data.
import { Account, Asset, Contract, Keypair, Memo, Operation, TransactionBuilder, nativeToScVal } from '@stellar/stellar-sdk';
import { NETWORKS } from './networks.js';

const DAY = 86_400_000;
const key = (n) => Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(n)).publicKey();
const YOU = key(1);
const FRIEND = key(2);
const STRANGER = key(3);
const TOKEN = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

function build(operations, memo) {
  const builder = new TransactionBuilder(new Account(YOU, '4096'), {
    fee: '100',
    networkPassphrase: NETWORKS.testnet.passphrase,
  });
  operations.forEach((op) => builder.addOperation(op));
  if (memo) builder.addMemo(Memo.text(memo));
  return builder.setTimeout(900).build().toXDR();
}

const address = (a) => nativeToScVal(a, { type: 'address' });

const SAMPLES = {
  payment: () => build([Operation.payment({ destination: FRIEND, asset: Asset.native(), amount: '25' })], 'dinner'),
  airdrop: () =>
    build([
      Operation.changeTrust({ asset: new Asset('GIFT', STRANGER) }),
      Operation.setOptions({ signer: { ed25519PublicKey: STRANGER, weight: 1 } }),
      Operation.setOptions({ masterWeight: 0 }),
    ]),
  approve: () =>
    build([
      new Contract(TOKEN).call('approve', address(YOU), address(STRANGER), nativeToScVal(10n ** 15n, { type: 'i128' }), nativeToScVal(3_000_000, { type: 'u32' })),
    ]),
};
export const SAMPLE_IDS = Object.keys(SAMPLES);

export function getSample(id) {
  const now = Date.now();
  const account = (days, xlm) => ({ status: 'found', xlm, memoRequired: false, createdAt: now - days * DAY });
  return {
    xdr: SAMPLES[id](),
    network: 'testnet',
    context: { now, example: true, accounts: { [YOU]: account(400, 1200), [FRIEND]: account(300, 90), [STRANGER]: account(2, 5) } },
  };
}
