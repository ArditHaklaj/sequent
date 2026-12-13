import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checksum, createRegistry, jcs } from '../registry.mjs';

test('JCS output follows RFC 8785 for the values Sequent produces', () => {
  assert.equal(
    jcs({ b: 2, a: [true, null, 'x'], c: { z: 1, y: 'ë' } }),
    '{"a":[true,null,"x"],"b":2,"c":{"y":"ë","z":1}}',
  );
  // Keys sort by UTF-16 code units, so "€" sorts after "\r" and "1", and before the emoji.
  assert.equal(jcs({ '€': 1, '\r': 2, 1: 3, '😀': 4 }), '{"\\r":2,"1":3,"€":1,"😀":4}');
  assert.equal(jcs([1e21, 0.1, -0, 4.5e-7]), '[1e+21,0.1,0,4.5e-7]');
  assert.equal(jcs({ a: undefined, b: 1 }), '{"b":1}');
  assert.throws(() => jcs(NaN));
  assert.equal(checksum({ a: 1 }), '015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862');
});

test('Compellio registration, versions, revocation and chain evidence', async (t) => {
  const data = { type: 'UniversityDiploma', id: 'opaque', schemaVersion: 1, digest: 'a'.repeat(64) };
  const revoked = { ...data, status: 'revoked', revokedAt: '2026-12-13T10:00:00Z', reason: 'error' };
  const contract = '0x' + 'b'.repeat(40);
  const id = 'urn:tar:eip155.31337:' + contract;
  const reference = { id, version: 1 };
  // DCAP returns checksums uppercase with a 0x prefix.
  const tar = (version, value) => ({
    id,
    version,
    data: value,
    checksum: '0x' + checksum(value).toUpperCase(),
  });
  const versions = [tar(1, data)];
  let chain = '0x7a69';
  let tamper = null;
  let height = '0x10';
  const deployHash = '0x' + 'c'.repeat(64);
  const updateHash = '0x' + 'e'.repeat(64);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    calls.push([options.method || 'GET', url]);
    if (url.endsWith('/TAR') && options.method === 'POST') {
      assert.equal(options.body, jcs(data));
      return Response.json(versions[0], { status: 201 });
    }
    if (url.endsWith('/find')) return Response.json([versions[0]]);
    if (url.endsWith('/TAR/' + encodeURIComponent(id))) {
      if (options.method === 'PUT') {
        assert.equal(options.body, jcs(revoked));
        versions.push(tar(2, revoked));
      }
      return Response.json(versions.at(-1));
    }
    if (url.includes('/version/')) {
      const version = Number(decodeURIComponent(url).split(':').pop());
      return Response.json(versions[version - 1]);
    }
    const { method, params } = JSON.parse(options.body);
    const index = method === 'eth_call' ? Number(BigInt('0x' + params[0].data.slice(10))) : 0;
    const logVersion = method === 'eth_getLogs' ? Number(BigInt(params[0].topics[1])) : 0;
    if (method === 'eth_getLogs') assert.equal(params[0].fromBlock, logVersion ? '0x20' : '0x10');
    const receipts = {
      [deployHash]: { contractAddress: contract, to: null, status: '0x1', blockNumber: '0x11' },
      [updateHash]: { contractAddress: null, to: contract, status: '0x1', blockNumber: '0x21' },
    };
    return Response.json({
      result: {
        eth_chainId: chain,
        eth_blockNumber: height,
        eth_call: '0x' + (tamper ?? checksum(versions[index].data)),
        eth_getLogs: [
          logVersion
            ? { transactionHash: updateHash, blockNumber: '0x21' }
            : { transactionHash: deployHash, blockNumber: '0x11' },
        ],
        eth_getTransactionReceipt: receipts[params?.[0]],
      }[method],
    });
  });
  const registry = createRegistry(null, 'compellio');
  const registered = await registry.register(data);
  assert.deepEqual(registered, { ...reference, fromBlock: '0x10' });
  assert.deepEqual(await registry.recover(data), reference);
  assert.equal(await registry.proof(registered), checksum(data));
  assert.deepEqual(await registry.transaction(registered), {
    transactionHash: deployHash,
    blockNumber: '17',
  });
  assert.deepEqual(await registry.latest(id), reference);

  height = '0x20';
  const updated = await registry.update(registered, revoked);
  assert.deepEqual(updated, { id, version: 2, fromBlock: '0x20' });
  assert.deepEqual(await registry.latest(id), { id, version: 2 });
  assert.deepEqual(await registry.read(updated), { digest: checksum(revoked), data: revoked });
  // Version 1 keeps its original checksum after the update.
  assert.equal(await registry.proof(reference), checksum(data));
  assert.deepEqual(await registry.transaction(updated), {
    transactionHash: updateHash,
    blockNumber: '33',
  });
  assert.ok(calls.some(([method, url]) => method === 'PUT' && url.endsWith(encodeURIComponent(id))));

  chain = '0x1';
  await assert.rejects(registry.proof(reference), /wrong chain/);
  chain = '0x7a69';
  tamper = 'd'.repeat(64);
  await assert.rejects(registry.proof(reference), /disagree/);
  tamper = null;
  versions[0] = { ...versions[0], data: { ...data, digest: 'f'.repeat(64) } };
  await assert.rejects(registry.proof(reference), /disagree/);
  await assert.rejects(registry.proof({ ...reference, version: 0 }), /Invalid/);
  await assert.rejects(registry.update({ id: 'demo:x', version: 1 }, revoked), /Invalid/);
});
