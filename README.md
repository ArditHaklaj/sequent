# Sequent

[Watch the demo](docs/Sequent-demo.mp4) · [Read the report](docs/Sequent-report.pdf) · [Video script](docs/Skenari-i-videos.md)

Sequent lets a university issue a diploma with a QR code. Anyone can then check a copy against a Compellio Registry commitment, and see whether the university has revoked it. Built by Team ST, Freskim Qetaj and Ardit Haklaj as equal contributors, for [BlockJump Challenge 1](https://kutia.net/block-jump-kosovo/open-innovation-challenges/). All credentials in the demo are fictional. The interface is in Albanian and English.

## What it does

| Step | Who | Registry API |
| --- | --- | --- |
| Register the diploma TAR Profile once | Sequent | `POST /api/v1/TAR` |
| Issue a diploma: salted SHA-256, random ID, `@context` set to the profile | Registrar | `POST /api/v1/TAR` → version 1 |
| Check that the issued version matches the smart contract | Sequent | `GET /api/v1/TAR/version/{id}:1`, `getChecksum(0)` |
| Verify a PDF, scan or typed fields, optionally bound to the QR | Anyone | `GET /api/v1/TAR/{id}` for the newest version, `getChecksum(n)` |
| Revoke with a reason | Registrar | `PUT /api/v1/TAR/{id}` → version 2, `status: "revoked"` |
| Recover after an ambiguous write | Sequent | `POST /api/v1/TAR/find` |
| Download a verification receipt for the HR file | Verifier | none (repeats the check on the server) |

Verification gives one of four results:

| Result | Meaning |
| --- | --- |
| Match | The fields match the commitment and any QR binding, and the newest version does not revoke it. |
| Mismatch | A confirmed record differs from the submitted values or QR binding. |
| Revoked | The fields match version 1, and a later version proven on-chain withdraws the diploma. |
| Unavailable | No confirmed record, inconsistent storage, or missing registry or chain evidence. Retry before drawing conclusions. |

## Run with Compellio (local chain)

Use Node.js 24 or newer, npm, and Docker Desktop (Compose v2). On Windows, use Git Bash or PowerShell.

```sh
npm ci
npm run setup          # private .env with a random admin password, Compellio mode
docker compose up -d   # DCAP.Web on 127.0.0.1:6060, Anvil on 127.0.0.1:8545
npm start              # http://127.0.0.1:3030
```

On a Linux host where the two containers cannot reach each other, add the host-network override: `docker compose -f docker-compose.yml -f docker-compose.host.yml up -d`.

1. Open the [university desk](http://127.0.0.1:3030/admin?lang=en). Sign in as **admin** with ADMIN_PASSWORD from .env. Choose **Issue and register**.
2. Download the issued PDF and open the verification link. The QR in the PDF opens the same record. For phone access, set PUBLIC_URL to a reachable HTTPS origin before issuing.
3. Upload the PDF, check the five values and verify. Expand **Registry evidence** for the TAR, versions, digest, block and transaction. Download the receipt.
4. Download the [altered sample](http://127.0.0.1:3030/demo/kopja.pdf). The number is the same, but the programme says Juridik instead of Informatike. Expect a mismatch.
5. Back on the desk, revoke the diploma with a reason. Verify the original again. Expect **revoked**. In [Swagger](http://127.0.0.1:6060/swagger), `GET /api/v1/TAR/{id}` shows version 2, and version 1 is unchanged.
6. Open [Verification timing](http://127.0.0.1:3030/admin/stats?lang=en) to see time to decision for every check.

## Run on Etherlink Shadownet (public testnet)

The test coins have no value. Use a wallet made only for this.

```sh
npm run setup              # once, if .env does not exist yet
npm run wallet             # creates a new key in .env (never committed) and prints the address
# fund the address at https://shadownet.faucet.etherlink.com
npm run testnet:registry   # DCAP.Web on 127.0.0.1:6061, signing on Shadownet (chain 127823)
npm run testnet            # http://127.0.0.1:3031, separate database, explorer links
```

Evidence panels and receipts then link to `shadownet.explorer.etherlink.com`, so anyone can inspect the contract without running Docker.

### Public testnet evidence (13 Dec 2026, fictional data)

These records were written through the Compellio Registry API on Shadownet (chain 127823) and checked by Sequent against the chain.

| Record | Contract | What to look for |
| --- | --- | --- |
| Diploma TAR Profile | [0x7160…a54b](https://shadownet.explorer.etherlink.com/address/0x7160e125f54661a5e93d5bbe64e3e8593a61a54b) | One version: the profile every diploma links to in `@context` |
| UNI-2026-0042, active | [0x6df3…6084](https://shadownet.explorer.etherlink.com/address/0x6df3aba6947b2d647f58290be3db14a2bb796084) | One version; [creation transaction](https://shadownet.explorer.etherlink.com/tx/0xf28797cecae74050098e477f4a2f2943892bc520450ef9e2363e1ce9d4f41fed). Sequent returns a match |
| UNI-2026-0043, revoked | [0xe1c3…755e](https://shadownet.explorer.etherlink.com/address/0xe1c3e889533da606c4a89ad9fa012e6425db755e?tab=txs) | [Version 1](https://shadownet.explorer.etherlink.com/tx/0x5eb084d8d13b4b453ad3343738cffb190ff3d76194552c6e29128128e73f5a55), then the [version 2 revocation](https://shadownet.explorer.etherlink.com/tx/0x537099af8964796717ff15ae53d97853179a7fbc396ad76f20f03f714bed3325). Sequent returns revoked |

`getChecksum(0)` on the active contract returns `0x67abfebc…950110`, the SHA-256 over JCS of the TAR record. That record carries the diploma's salted hash (`digest`), so the chain value and the registry JSON differ by design. On the revoked contract, `getChecksum(1)` returns `0x46da4d62…54c10d`, the checksum of the version 2 record that says `"status": "revoked"`. The whole run cost 0.11 test XTZ.

## How it works

The registrar reviews five fields. Sequent normalizes Unicode and whitespace, uppercases the number and checks the calendar date. SQLite reserves the number per registry mode. The server salts the fields with a random UUID and computes SHA-256 over JCS (RFC 8785) JSON. Only the digest, a random record ID, the type, the schema version and the profile link go to the registry. Names and programmes stay with the university.

The first issuance registers a TAR Profile that describes the diploma type (`@id`, field vocabulary, Kosovo jurisdiction). Every diploma points to it through `@context`.

After each write, Sequent reads the version back from DCAP.Web and compares it with `getChecksum` on the expected chain. The contract counts from zero, so REST version 1 maps to `getChecksum(0)`. Verification reads the newest version first. A version 2 only counts as a revocation if its checksum is on-chain, it carries the same ID and digest, and its status is `revoked`. Anything else returns unavailable, never a match. Verification creates no transactions.

Repeating an issuance or revocation returns the existing reference. Conflicting fields are rejected. After an ambiguous failure, issuance searches `/find`, and revocation reads the newest version before it writes again. The Registry accepts one write at a time, so Sequent queues its writes.

The verifier page times each check from the first action to the result. Only the duration, result and whether an upload or QR was used are stored. No fields, names or IP addresses.

## Configuration

| Setting | Purpose |
| --- | --- |
| ADMIN_PASSWORD | Required for issuance, revocation, issued PDFs and statistics. |
| HOST, PORT | Default 127.0.0.1 and 3030. |
| PUBLIC_URL | Trusted origin used in QR codes. Defaults to loopback and PORT. |
| REGISTRY_MODE | `compellio` for DCAP.Web, or `local` for the SQLite simulator. |
| COMPELLIO_URL, CHAIN_RPC_URL | Default loopback ports 6060 and 8545. |
| EXPLORER_URL | HTTPS block explorer for evidence links, for example the Shadownet explorer. |
| SEQUENT_DB | Defaults to data/sequent.sqlite. |
| DCAP_PRIVATE_KEY | Testnet signing key, written by `npm run wallet`. Read by docker-compose.testnet.yml only. |
| DEMO_REGISTRY_DOWN | Set to 1 to simulate an outage in local mode. |

For a quick offline demo, set REGISTRY_MODE=local. This mode is labelled and does not show blockchain integration. The local compose file uses a publicly known Anvil key. Keep it on the local chain. Do not expose the registry or RPC publicly.

## Reproduce the checks

```sh
npm run check                         # formatting + unit, PDF/OCR and full workflow tests (local mode)
SEQUENT_TEST_HTTP=1 npm test          # the same over real HTTP sockets
SEQUENT_TEST_REGISTRY=compellio npm test   # against the running DCAP.Web + Anvil
npx playwright install chromium
npm run browser                       # whole flow in Chromium, including revocation and receipts
npm run demo                          # records data/Sequent-demo.mp4 (Compellio mode, needs FFmpeg)
```

The workflow tests cover issuance, duplicates, PDF and PNG OCR, QR binding, altered copies, revocation (repeated, after recovery, with the registry down), receipts, metrics, authorization and outages. The Compellio run writes real test TARs, including a version 2 through PUT. Stop the app before running the browser or recording commands, so port 3030 is free. Set DEMO_EXPLORER_LINK to add a testnet explorer scene to the recording.

## Design boundaries

The service compares five submitted values. It cannot authenticate visual seals, the presenter or the whole file. PDF text extraction and English OCR target the labelled first page of the sample. Review extracted text before submitting. Uploads are processed in memory. Issued fields and salts persist in SQLite. Protect the database and its backups together with both Docker volumes.

This is a single-process, single-issuer proof of concept. Before handling real student data, agree on retention and access controls, integrate university sign-in, add issuer authorization for several faculties, isolate document processing and enforce request limits. Use HTTPS for any remote access.

## Repository map

- start.mjs and server.mjs: startup, validation, storage, issuance, revocation, receipts, metrics and HTTP.
- registry.mjs: JCS, the Compellio adapter (POST, PUT, GET latest and version, find, chain checks) and the local adapter.
- documents.mjs: diploma and receipt PDFs, QR codes and text/OCR extraction.
- views.mjs, app.js and style.css: the bilingual interface.
- docker-compose.yml (local chain), docker-compose.testnet.yml (Shadownet), scripts/ (setup, wallet, browser demo).
- [Report](docs/Sequent-report.pdf) · [Editable report](docs/Raporti-Sequent.docx) · [Video script](docs/Skenari-i-videos.md)
