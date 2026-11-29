const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
    createPublicClient, createWalletClient, decodeEventLog, decodeFunctionData, encodeFunctionData,
    getAddress, http, keccak256, stringToHex, zeroAddress,
} = require('viem');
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

function artifacts(name, file = 'ReleaseReceipts') {
    const path = `${build}/${file}_sol_${name}`;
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
    const { abi, bytecode } = artifacts(name, name === 'LocalOmniMock' ? name : undefined);
    const receipt = await result(wallet.deployContract({ account, abi, bytecode, args, gas: GAS }));
    assert.ok(receipt.contractAddress);
    return { address: getAddress(receipt.contractAddress), abi, receipt };
}

function write(account, contract, functionName, args, status) {
    const { address, abi } = contract;
    return result(wallet.writeContract({ account, address, abi, functionName, args, gas: GAS }), status);
}

async function main() {
    assert.equal(await client.getChainId(), 31337);
    const [operator, proxy, outsider] = await wallet.getAddresses();
    const localMock = await deploy(operator, 'LocalOmniMock');
    const mockCode = await client.getBytecode({ address: localMock.address });
    await client.request({ method: 'anvil_setCode', params: [system, mockCode] });
    const systemMock = { address: system, abi: localMock.abi };
    const source = await deploy(operator, 'ReleaseSignoff');
    const destination = await deploy(operator, 'DestinationReceipts', [proxy]);
    const relay = await deploy(operator, 'ReleaseReceiptRelay', [84532n, source.address, 11155111n, destination.address]);
    const release = keccak256(stringToHex('demo-release'));
    const digest = keccak256(stringToHex('demo-report'));
    const different = keccak256(stringToHex('conflicting-report'));

    await write(outsider, source, 'signOff', [release, digest], 'reverted');
    const sourceReceipt = await write(operator, source, 'signOff', [release, digest]);
    const sourceLog = sourceReceipt.logs[0];
    assert.equal(sourceLog.topics[1], release);
    assert.equal(sourceLog.topics[2], digest);
    await write(operator, source, 'signOff', [release, different], 'reverted');

    const subscription = decodeEventLog({ abi: systemMock.abi, ...relay.receipt.logs[0] });
    assert.equal(subscription.eventName, 'Subscribed');
    assert.equal(subscription.args.chainId, 84532n);
    assert.equal(subscription.args.emitter, source.address);
    assert.equal(subscription.args.topic, BigInt(sourceLog.topics[0]));

    const event = {
        chainId: 84532n, contractAddress: source.address, topic0: BigInt(sourceLog.topics[0]),
        topic1: BigInt(release), topic2: BigInt(digest), topic3: 0n, data: sourceLog.data,
        blockNumber: sourceLog.blockNumber, opCode: 3n, blockHash: BigInt(sourceLog.blockHash),
        txHash: BigInt(sourceLog.transactionHash), logIndex: BigInt(sourceLog.logIndex),
    };
    await write(outsider, relay, 'react', [event], 'reverted');
    const mismatched = await write(operator, systemMock, 'deliver', [relay.address, { ...event, chainId: 1n }]);
    assert.equal(mismatched.logs.length, 0);
    const reacted = await write(operator, systemMock, 'deliver', [relay.address, event]);
    const callback = decodeEventLog({ abi: systemMock.abi, ...reacted.logs[0] });
    assert.equal(callback.eventName, 'CallbackRequested');
    assert.equal(callback.args.chainId, 11155111n);
    assert.equal(callback.args.receiver, destination.address);
    assert.equal(callback.args.gasLimit, 150_000n);
    const requested = decodeFunctionData({ abi: destination.abi, data: callback.args.payload });
    assert.equal(requested.functionName, 'record');
    assert.deepEqual(requested.args, [zeroAddress, release, digest]);

    await write(operator, destination, 'configureRelay', [relay.address]);
    await write(operator, destination, 'configureRelay', [outsider], 'reverted');
    await write(outsider, destination, 'record', [relay.address, release, digest], 'reverted');
    await write(proxy, destination, 'record', [outsider, release, digest], 'reverted');
    const proxyPayload = encodeFunctionData({
        abi: destination.abi, functionName: requested.functionName, args: [relay.address, ...requested.args.slice(1)],
    });
    const recorded = await result(wallet.sendTransaction({ account: proxy, to: destination.address, data: proxyPayload, gas: GAS }));
    const duplicate = await write(proxy, destination, 'record', [relay.address, release, digest]);
    await write(proxy, destination, 'record', [relay.address, release, different], 'reverted');
    assert.equal(recorded.logs.length, 1);
    assert.equal(duplicate.logs.length, 0);
    assert.equal(await client.readContract({ ...destination, functionName: 'receipts', args: [release] }), digest);
    console.log('PASS source event, subscription filter, callback payload, destination authorization, replay and conflict handling');
}

main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; });
