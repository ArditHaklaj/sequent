// Creates a new wallet for Etherlink Shadownet tests and keeps its key in the git-ignored .env only.
import { Wallet } from 'ethers';
import { readFileSync, writeFileSync } from 'node:fs';

const file = '.env';
let settings = '';
try {
  settings = readFileSync(file, 'utf8');
} catch {
  throw new Error('Run npm run setup first.');
}
let key = /^DCAP_PRIVATE_KEY=(0x[0-9a-fA-F]{64})$/m.exec(settings)?.[1];
if (!key) {
  key = Wallet.createRandom().privateKey;
  settings = settings.replace(/\n?$/, '\n') + 'DCAP_PRIVATE_KEY=' + key + '\n';
  writeFileSync(file, settings, { mode: 0o600 });
  console.log('Created a new test wallet. The private key is in .env only. Never commit or share it.');
} else {
  console.log('Using the test wallet already in .env.');
}
const { address } = new Wallet(key);
console.log('Address: ' + address);
console.log('Fund it with free test coins: https://shadownet.faucet.etherlink.com');
console.log('Explorer: https://shadownet.explorer.etherlink.com/address/' + address);
