import { Networks } from '@stellar/stellar-sdk';

export const NETWORKS = {
  public: {
    passphrase: Networks.PUBLIC,
    horizon: 'https://horizon.stellar.org',
    explorer: 'https://stellar.expert/explorer/public',
  },
  testnet: {
    passphrase: Networks.TESTNET,
    horizon: 'https://horizon-testnet.stellar.org',
    explorer: 'https://stellar.expert/explorer/testnet',
  },
};
