// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";

/// @dev Local smoke-test substitute. Install only on a disposable local EVM.
contract LocalOmniMock {
    event Subscribed(uint256 chainId, address emitter, uint256 topic);
    event CallbackRequested(uint256 chainId, address receiver, uint64 gasLimit, bytes payload);

    function subscribe(uint256 chainId, address emitter, uint256 topic, uint256, uint256, uint256) external {
        emit Subscribed(chainId, emitter, topic);
    }

    function deliver(address relay, IReactive.LogRecord calldata record) external {
        IReactive(payable(relay)).react(record);
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 calldata config) external {
        emit CallbackRequested(config.chainId, config.recipient, config.gasLimit, config.payload);
    }
}
