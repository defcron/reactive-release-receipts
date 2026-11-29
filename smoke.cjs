const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createPublicClient, createWalletClient, http, keccak256, stringToHex } = require('viem');
const { foundry } = require('viem/chains');

const rpc = process.env.RECEIPTS_LOCAL_RPC || 'http://127.0.0.1:18551';
const endpoint = new URL(rpc);
assert.equal(endpoint.hostname, '127.0.0.1', 'Run only against local Anvil');
const transport = () => http(rpc);
const client = createPublicClient({ transport: transport() });
const wallet = createWalletClient({ chain: foundry, transport: transport() });
const system = '0x8888888888888888888888888888888888888888';
const build = process.argv[2];
const GAS = 1_000_000n;

function artifacts(name) {
    const path = `${build}/ReleaseReceipts_sol_${name}`;
    return {
        abi: JSON.parse(fs.readFileSync(path + '.abi')),
        bytecode: '0x' + fs.readFileSync(path + '.bin', 'utf8').trim(),
    };
}

async function result(pending, status = 'success') {
    const receipt = await client.waitForTransactionReceipt({ hash: await pending });
    assert.equal(receipt.status, status);
    return receipt;
}

async function deploy(account, name, args = []) {
    const { abi, bytecode } = artifacts(name);
    const receipt = await result(wallet.deployContract({ account, abi, bytecode, args, gas: GAS }));
    assert.ok(receipt.contractAddress);
    return { address: receipt.contractAddress, abi };
}

function write(account, contract, functionName, args, status) {
    return result(wallet.writeContract({ account, ...contract, functionName, args, gas: GAS }), status);
}

async function main() {
    assert.equal(await client.getChainId(), 31337);
    const [operator, proxy, outsider] = await wallet.getAddresses();
    await client.request({ method: 'anvil_setCode', params: [system, '0x00'] });
    const source = await deploy(operator, 'ReleaseSignoff');
    const destination = await deploy(operator, 'DestinationReceipts', [proxy]);
    const relay = await deploy(operator, 'ReleaseReceiptRelay', [84532n, source.address, 11155111n, destination.address]);
    const release = keccak256(stringToHex('demo-release'));
    const digest = keccak256(stringToHex('demo-report'));
    const different = keccak256(stringToHex('conflicting-report'));

    await write(outsider, source, 'signOff', [release, digest], 'reverted');
    const sourceReceipt = await write(operator, source, 'signOff', [release, digest]);
    assert.equal(sourceReceipt.logs[0].topics[1], release);
    assert.equal(sourceReceipt.logs[0].topics[2], digest);
    await write(operator, source, 'signOff', [release, different], 'reverted');

    await write(operator, destination, 'configureRelay', [relay.address]);
    await write(operator, destination, 'configureRelay', [outsider], 'reverted');
    await write(outsider, destination, 'record', [relay.address, release, digest], 'reverted');
    await write(proxy, destination, 'record', [outsider, release, digest], 'reverted');
    const recorded = await write(proxy, destination, 'record', [relay.address, release, digest]);
    const duplicate = await write(proxy, destination, 'record', [relay.address, release, digest]);
    await write(proxy, destination, 'record', [relay.address, release, different], 'reverted');
    assert.equal(recorded.logs.length, 1);
    assert.equal(duplicate.logs.length, 0);
    assert.equal(await client.readContract({ ...destination, functionName: 'receipts', args: [release] }), digest);
    console.log('PASS publisher authorization, source event, dual callback authorization, replay and conflict handling');
}

main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; });
