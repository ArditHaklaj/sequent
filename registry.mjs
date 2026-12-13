import { createHash, randomUUID } from 'node:crypto';
import { Interface } from 'ethers';

// RFC 8785 (JCS) for the JSON this app produces: object keys sorted by UTF-16 code units, ECMAScript
// number and string serialization, no whitespace. Compellio anchors SHA-256 over the same form.
export function jcs(value) {
  if (Array.isArray(value)) return '[' + value.map(jcs).join(',') + ']';
  if (value && typeof value === 'object') {
    return (
      '{' +
      Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + jcs(value[key]))
        .join(',') +
      '}'
    );
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('JCS rejects ' + value);
  return JSON.stringify(value);
}

export function checksum(value) {
  return createHash('sha256').update(jcs(value)).digest('hex');
}

const abi = new Interface([
  'function getChecksum(uint256 version) view returns (bytes32)',
  'event Updated(uint256 indexed version, string checksum)',
]);
const tarId = /^urn:tar:eip155\.([1-9][0-9]*):(0x[0-9a-fA-F]{40})$/;
const normalize = (value) =>
  String(value ?? '')
    .replace(/^0x/i, '')
    .toLowerCase();

function validReference(id, version) {
  return typeof id === 'string' && tarId.test(id) && Number.isSafeInteger(version) && version > 0;
}

export function tarParts(id) {
  const match = tarId.exec(id || '');
  return match ? { chain: match[1], contract: match[2] } : null;
}

export function createRegistry(db, mode) {
  if (mode === 'local') {
    db.exec(`CREATE TABLE IF NOT EXISTS demo_tars (
      id TEXT NOT NULL, version INTEGER NOT NULL, digest TEXT NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY (id, version))`);
    function checkAvailable() {
      if (process.env.DEMO_REGISTRY_DOWN === '1') throw new Error('Registry unavailable');
    }
    function read(ref) {
      checkAvailable();
      const row = db
        .prepare('SELECT digest, data FROM demo_tars WHERE id = ? AND version = ?')
        .get(ref?.id, ref?.version);
      if (!row) throw new Error('Proof unavailable');
      return { digest: row.digest, data: JSON.parse(row.data) };
    }
    return {
      async register(payload) {
        checkAvailable();
        const id = 'demo:' + (payload.id ?? randomUUID());
        db.prepare('INSERT OR IGNORE INTO demo_tars VALUES (?, 1, ?, ?)').run(
          id,
          checksum(payload),
          jcs(payload),
        );
        return { id, version: 1 };
      },
      async update(ref, payload) {
        checkAvailable();
        const { version } = db
          .prepare('SELECT MAX(version) AS version FROM demo_tars WHERE id = ?')
          .get(ref.id);
        if (!version) throw new Error('TAR unavailable');
        db.prepare('INSERT INTO demo_tars VALUES (?, ?, ?, ?)').run(
          ref.id,
          version + 1,
          checksum(payload),
          jcs(payload),
        );
        return { id: ref.id, version: version + 1 };
      },
      async latest(id) {
        checkAvailable();
        const row = db.prepare('SELECT MAX(version) AS version FROM demo_tars WHERE id = ?').get(id);
        if (!row?.version) throw new Error('TAR unavailable');
        return { id, version: row.version };
      },
      async read(ref) {
        return read(ref);
      },
      async proof(ref) {
        return read(ref).digest;
      },
    };
  }

  if (mode !== 'compellio') throw new Error('REGISTRY_MODE must be local or compellio.');
  const url = new URL(process.env.COMPELLIO_URL || 'http://127.0.0.1:6060');
  const base = new URL('/api/v1/TAR', url).href;
  const rpcUrl = process.env.CHAIN_RPC_URL || 'http://127.0.0.1:8545';

  async function rpc(method, params) {
    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('RPC unavailable');
    const { result, error } = await response.json();
    if (error || result == null) throw new Error('RPC failed');
    return result;
  }

  // Block height just before a write. Later log searches start here, which public RPCs require.
  const height = () => rpc('eth_blockNumber', []).catch(() => null);

  async function checkChain(chain) {
    if (BigInt(await rpc('eth_chainId', [])) !== BigInt(chain))
      throw new Error('RPC is on the wrong chain');
  }

  async function read(ref) {
    if (!validReference(ref?.id, ref?.version)) throw new Error('Invalid TAR reference');
    const { chain, contract } = tarParts(ref.id);
    const response = await fetch(base + '/version/' + encodeURIComponent(ref.id + ':' + ref.version), {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('TAR unavailable');
    const record = await response.json();
    await checkChain(chain);
    // The REST API numbers versions from 1; the contract stores them from 0.
    const data = abi.encodeFunctionData('getChecksum', [ref.version - 1]);
    const result = await rpc('eth_call', [{ to: contract, data }, 'latest']);
    const [value] = abi.decodeFunctionResult('getChecksum', result);
    const digest = normalize(value);
    if (
      !/^[a-f0-9]{64}$/.test(digest) ||
      /^0+$/.test(digest) ||
      record.id !== ref.id ||
      record.version !== ref.version ||
      normalize(record.checksum) !== digest ||
      checksum(record.data) !== digest
    ) {
      throw new Error('Registry and chain proof disagree');
    }
    return { digest, data: record.data };
  }

  return {
    async recover(payload) {
      const response = await fetch(base + '/find', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: payload.id }),
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('TAR lookup failed');
      const digest = checksum(payload);
      const records = (await response.json()).filter(
        (record) =>
          validReference(record.id, record.version) &&
          record.data?.id === payload.id &&
          checksum(record.data) === digest &&
          normalize(record.checksum) === digest,
      );
      if (records.length !== 1) return null;
      const { id, version } = records[0];
      return { id, version };
    },
    async register(payload) {
      const fromBlock = await height();
      const response = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: jcs(payload),
        signal: AbortSignal.timeout(60000),
      });
      if (response.status !== 201) throw new Error('Registry did not confirm registration');
      const { id, version } = await response.json();
      if (!validReference(id, version)) throw new Error('Invalid TAR reference');
      return fromBlock ? { id, version, fromBlock } : { id, version };
    },
    // A PUT appends a version. Every earlier version stays readable and keeps its on-chain checksum.
    async update(ref, payload) {
      if (!validReference(ref?.id, ref?.version)) throw new Error('Invalid TAR reference');
      const fromBlock = await height();
      const response = await fetch(base + '/' + encodeURIComponent(ref.id), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: jcs(payload),
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok) throw new Error('Registry did not confirm the update');
      const { id, version } = await response.json();
      if (!validReference(id, version) || id !== ref.id || version <= ref.version)
        throw new Error('Invalid TAR update reference');
      return fromBlock ? { id, version, fromBlock } : { id, version };
    },
    async latest(id) {
      if (!tarId.test(id)) throw new Error('Invalid TAR reference');
      const response = await fetch(base + '/' + encodeURIComponent(id), {
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error('TAR unavailable');
      const record = await response.json();
      if (!validReference(record.id, record.version) || record.id !== id)
        throw new Error('Invalid TAR reference');
      return { id, version: record.version };
    },
    async transaction(ref) {
      if (!validReference(ref?.id, ref?.version)) throw new Error('Invalid receipt reference');
      const { chain, contract } = tarParts(ref.id);
      await checkChain(chain);
      const fromBlock = /^0x[0-9a-f]+$/i.test(ref.fromBlock ?? '') ? ref.fromBlock : '0x0';
      const logs = await rpc('eth_getLogs', [
        {
          address: contract,
          fromBlock,
          toBlock: 'latest',
          topics: [
            abi.getEvent('Updated').topicHash,
            '0x' + (ref.version - 1).toString(16).padStart(64, '0'),
          ],
        },
      ]);
      const event = logs.find((log) => !log.removed);
      if (!event) throw new Error('TAR event is unavailable');
      const receipt = await rpc('eth_getTransactionReceipt', [event.transactionHash]);
      // Version 1 deploys the contract. Later versions are calls to it.
      const target = ref.version === 1 ? receipt.contractAddress : receipt.to;
      if (
        target?.toLowerCase() !== contract.toLowerCase() ||
        receipt.status !== '0x1' ||
        receipt.blockNumber !== event.blockNumber
      ) {
        throw new Error('TAR receipt does not match the event');
      }
      return {
        transactionHash: event.transactionHash,
        blockNumber: BigInt(event.blockNumber).toString(),
      };
    },
    read,
    async proof(ref) {
      return (await read(ref)).digest;
    },
  };
}
