# Cross-chain release sign-off receipts

A publisher signs off on a release identifier and the digest of its QA report on a source testnet. Reactive Omni relays that event to a destination testnet. The destination exposes the recorded digest and treats delivery of the same digest as a no-op. A conflicting digest is rejected. The report itself stays off-chain. Use only synthetic release identifiers and report data in the demo.

The prototype uses the official [Omni reactive contract interface](https://dev.reactive.network/reactive-contracts). The destination checks both the callback proxy and the injected relay address. Deploy the source and destination first, deploy the relay with the exact source and destination coordinates, then configure the relay on the destination before emitting the first sign-off. The Reactive protocol can charge testnet gas and callbacks need testnet reserves. Application code transfers no payments.

## Compile locally

```sh
workdir="$(mktemp -d)"
git clone https://github.com/Reactive-Network/reactive-lib-omni.git "$workdir/@reactive"
git -C "$workdir/@reactive" checkout 3ade0dcf1d27e67e5783ef807e73a1b9e0c0cce8
npm exec --yes --package solc@0.8.29 -- solcjs --bin --abi --include-path "$workdir" --base-path . -o "$workdir/build" ReleaseReceipts.sol LocalOmniMock.sol
```

## Run the local smoke check

Start Anvil on port 18551 using its default local chain ID 31337. Install the JavaScript test dependency and run the smoke check using the build directory created above.

```sh
npm install --no-save viem@2.58.8
node smoke.cjs "$workdir/build"
```

The check runs all three application contracts on one disposable Anvil chain. A local stand-in records the relay subscription and callback request. The test decodes that request, verifies the destination and digest, and models delivery by injecting the relay address through a local proxy account. It also checks rejection of a mismatched source chain and unauthorized calls, plus replay and conflict handling. This exercises application code locally. Network delivery still requires a real testnet run.

## Check the testnet route

```sh
node testnet-preflight.mjs
```

The preflight checks the chain IDs and deployed bytecode for the Reactive faucet on Base Sepolia, the Lasna Omni system contract, and the Omni callback proxy on Ethereum Sepolia. Pass a public test wallet address as the first argument to check its balances on all three networks. The preflight sends only read-only RPC requests.

For deployment, confirm [Reactive's testnet faucet](https://dev.reactive.network/reactive-mainnet#get-testnet-react) and [supported chains](https://dev.reactive.network/origins-and-destinations). Deploy `ReleaseSignoff` on Base Sepolia and `DestinationReceipts` on Ethereum Sepolia using that chain's Omni callback proxy. Deploy the relay on Lasna with those exact addresses and chain IDs, configure its address once on the destination, and check its subscription before emitting a sample sign-off. Capture the origin transaction and the corresponding successful reaction and destination transaction. Verify that the destination's `receipts(releaseId)` contains the expected digest.

Network subscriptions, real callback transactions and contest submission still need verification.

This is a testnet prototype for the Reactive Omni Buildathon’s Set It and Forget It track. Contact Jeremy Carter at jeremy@jeremycarter.ca.
