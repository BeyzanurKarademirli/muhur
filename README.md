# Mühür

**Know what you are sealing.** Mühür (Turkish for "seal") checks a Stellar transaction *before* you sign it. It explains each step in plain English or Turkish and warns you about the parts that can cost you money or control of your account.

**Who it is for:** people who use Stellar wallets and are asked to approve transactions they cannot read.

**Live demo:** https://beyzanurkarademirli.github.io/muhur/

## How to run

Needs Node.js 22.12 or newer. No API keys, no environment variables.

```bash
npm install
npm run dev
```

Open the address it prints (usually http://localhost:5173), then click **A fake gift** to see a transaction that quietly hands over an account.

Run the tests with `npm test`.

## What it does

1. **Reads** an unsigned transaction (XDR), or loads a sent one by its hash.
2. **Looks up** the accounts involved on Horizon: balance, age, and whether a memo is required.
3. **Checks** it against fixed rules in [`src/core/rules.js`](src/core/rules.js), for example:
   - a new signer is added, or your own key is switched off
   - the account is merged into another one
   - a token spending permission is given, including one inside an authorization entry
   - half or more of the XLM balance leaves, even when split into several payments
   - the receiver is new, missing, or requires a memo that is not there
4. **Seals** the report, if you want: its SHA-256 fingerprint and verdict go to the Mühür registry contract on Stellar testnet, signed with a testnet-only reviewer key kept in your browser.
5. **Asks a second pair of eyes.** Enter the address of a reviewer you trust, and Mühür asks the contract what they sealed about this exact transaction hash. People can seal a stricter verdict than the rules gave, for example because the request came from a stranger, but never a softer one.

6. **Exports and verifies.** Save the report as a PDF, or download a proof file. Anyone can load that file under "Did someone send you a report?" and see whether it still matches the record on testnet.
7. **Teaches.** Scroll down to see how a fake gift takes over an account in three steps, while the seal cracks.

The verdict comes from rules, not from a language model, so the same transaction and account data always give the same answer.

## On Stellar

The registry in [`contract/src/lib.rs`](contract/src/lib.rs) is a small Soroban contract with three functions:

| Function | What it does |
| --- | --- |
| `seal(reviewer, report, transaction, level)` | Stores a verdict. Needs the reviewer's signature; a report can be sealed only once. |
| `get(report)` | Returns the seal of a report. |
| `verdict(reviewer, transaction)` | Returns the latest verdict of one reviewer about one transaction, so a wallet, co-signer or another contract can ask before signing. |

Run its tests with `cargo test` inside `contract`. [`contract.yml`](.github/workflows/contract.yml) builds it, deploys it to testnet and calls it there.

Registry on testnet: `CAV6RD5N35W42FMMAVQT7DRADHO72XTADUWT3ZGEZQEYLSSSEAWVEUKV`

An earlier report sealed as a memo:

- https://stellar.expert/explorer/testnet/tx/7c869eb516807c91d55ae417a7cbffe133072724bc0746eaaf498f459ca9a583

## Limits

- "No warning signs found" is not a guarantee of safety.
- For smart contracts it shows the function being called, not everything the contract's code does.
- Account age is only known when Horizon still has the account's creation in its history.
- The three examples use made-up account details, and the page says so.
- Anyone can seal their own report. A match shows that the report is unchanged since that record was made, not who made it.
- Testnet is reset from time to time, and old records disappear with it.
- The seal shows that a report existed and was not changed. It does not prove that the transaction is safe.

## How it was made

Built with AI assistance: Claude wrote most of the code. Beyzanur Karademirli directed the project, made the product decisions and tested it on desktop and phone.

## License

MIT
