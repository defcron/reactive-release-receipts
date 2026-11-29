import assert from 'node:assert/strict';

const networks = [
    {
        name: 'Base Sepolia source',
        chainId: 84532,
        rpc: 'https://sepolia.base.org',
        contract: '0x2afaFD298b23b62760711756088F75B7409f5967',
        role: 'testnet REACT faucet',
    },
    {
        name: 'Reactive Lasna relay',
        chainId: 5318007,
        rpc: 'https://lasna-rpc.rnk.dev/',
        contract: '0x8888888888888888888888888888888888888888',
        role: 'Omni system contract',
    },
    {
        name: 'Ethereum Sepolia destination',
        chainId: 11155111,
        rpc: 'https://ethereum-sepolia-rpc.publicnode.com',
        contract: '0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4',
        role: 'Omni callback proxy',
    },
];

async function call(rpc, method, params = []) {
    const response = await fetch(rpc, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} from ${rpc}`);
    const message = await response.json();
    if (message.error || typeof message.result !== 'string') {
        throw new Error(`${method} failed at ${rpc}: ${message.error?.message || 'missing result'}`);
    }
    return message.result;
}

const account = process.argv[2];
if (account && !/^0x[0-9a-f]{40}$/i.test(account)) throw new Error('Expected one public EVM address');

const report = await Promise.all(networks.map(async ({ name, chainId, rpc, contract, role }) => {
    const id = Number(await call(rpc, 'eth_chainId'));
    assert.equal(id, chainId, `${name} RPC returned the wrong chain`);
    const bytecode = await call(rpc, 'eth_getCode', [contract, 'latest']);
    assert.match(bytecode, /^0x[0-9a-f]{2,}$/i, `${role} has no bytecode`);
    const balance = account ? await call(rpc, 'eth_getBalance', [account, 'latest']) : null;
    return { name, chainId: id, role, contract, bytecodePresent: true,
        testWalletBalanceWei: balance === null ? null : BigInt(balance).toString() };
}));
console.log(JSON.stringify(report, null, 2));
