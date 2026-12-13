# Sequent demo video

`docs/Sequent-demo.mp4` is 1:43 long, recorded with `npm run demo` against the real Compellio DCAP.Web and a local Anvil chain. The last scene before the end card is the same kind of record on the public Etherlink Shadownet testnet. Every scene has an on-screen caption, so it works without sound. To add a voiceover, read the lines below over the same timings. They fit at a calm pace.

| Time | On screen | Narration (EN) | Narracioni (SQ) |
| --- | --- | --- | --- |
| 0:00–0:05 | University desk | Sequent lets a university issue diplomas that anyone can verify on the Compellio Registry. | Sequent i lejon universitetit të lëshojë diploma që kushdo mund t’i verifikojë në Compellio Registry. |
| 0:05–0:21 | Issue and register | The registrar checks five fields and issues. Sequent sends a salted hash to the Registry API and checks it against the chain. | Regjistruesi kontrollon pesë fusha dhe e lëshon diplomën. Sequent dërgon një hash me kripë dhe e krahason me zinxhirin. |
| 0:21–0:28 | Registry JSON, version 1 | This is all the registry holds: a hash, a random ID and a link to our diploma profile. No names. | Kjo është gjithçka që ruan regjistri: një hash, një ID e rastit dhe lidhja me profilin e diplomës. Asnjë emër. |
| 0:28–0:38 | Diploma PDF, QR page | The graduate gets the PDF. Its QR code opens this exact record, and the employer uploads the copy. | I diplomuari merr PDF-në. Kodi QR hap pikërisht këtë regjistrim, dhe punëdhënësi ngarkon kopjen. |
| 0:38–0:46 | Match | Sequent recomputes the hash and compares it with the checksum in the smart contract. All five fields match. | Sequent e rillogarit hash-in dhe e krahason me kontratën inteligjente. Të pesë fushat përputhen. |
| 0:46–0:52 | Receipt | One click gives the employer a receipt with the on-chain evidence for the HR file. | Me një klik punëdhënësi merr një dëshmi me provat nga zinxhiri. |
| 0:52–1:03 | Altered copy | Same number, but the programme now says Juridik. One changed word means a different hash, so there is no match. | I njëjti numër, por programi tani thotë Juridik. Një fjalë e ndryshuar jep hash tjetër, pra nuk përputhet. |
| 1:03–1:17 | Revoke, registry version 2 | If a diploma must be withdrawn, the registrar revokes it. That is a PUT: version 2 says revoked, and version 1 stays on-chain. | Nëse diploma duhet tërhequr, regjistruesi e revokon. Versioni 2 thotë “revoked”, versioni 1 mbetet në zinxhir. |
| 1:17–1:25 | Revoked result | The genuine diploma still matches, but every verifier now sees that it was revoked, and why. | Diploma origjinale ende përputhet, por çdo verifikues tani sheh që është revokuar dhe pse. |
| 1:25–1:30 | Timing page | Each check is timed anonymously, so a pilot can measure real time to decision. | Çdo kontroll matet në mënyrë anonime, që piloti të masë kohën reale të vendimit. |
| 1:30–1:38 | Public testnet explorer | On Etherlink Shadownet, a public testnet, a second test diploma, UNI-2026-0043, shows both versions on its contract. | Në Etherlink Shadownet, një testnet publik, kontrata e një diplome tjetër testuese, UNI-2026-0043, tregon të dy versionet. |
| 1:38–1:43 | End card | Sequent. Team ST: Freskim Qetaj and Ardit Haklaj. | Sequent. Ekipi ST: Freskim Qetaj dhe Ardit Haklaj. |

To re-record, stop the app so port 3030 is free, start Docker (`docker compose up -d`) and run `npm run demo`. Set `DEMO_EXPLORER_LINK` to a Shadownet explorer page to add the public-testnet scene before the end card. This recording used `https://shadownet.explorer.etherlink.com/address/0xe1c3e889533da606c4a89ad9fa012e6425db755e?tab=txs`. Keep the result under 2:00.
