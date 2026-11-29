// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import { AbstractReactive } from "@reactive/src/base/AbstractReactive.sol";
import { AbstractPayer } from "@reactive/src/base/AbstractPayer.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";

contract ReleaseSignoff {
    address public immutable publisher = msg.sender;
    mapping(bytes32 => bytes32) public signedOff;

    event ReleaseSignedOff(bytes32 indexed releaseId, bytes32 indexed reportDigest);

    function signOff(bytes32 releaseId, bytes32 reportDigest) external {
        require(msg.sender == publisher, "not publisher");
        require(releaseId != bytes32(0) && reportDigest != bytes32(0), "empty evidence");
        require(signedOff[releaseId] == bytes32(0), "already signed off");
        signedOff[releaseId] = reportDigest;
        emit ReleaseSignedOff(releaseId, reportDigest);
    }
}

contract DestinationReceipts is AbstractPayer {
    address public immutable configurator = msg.sender;
    address public relay;
    mapping(bytes32 => bytes32) public receipts;

    event ReceiptRecorded(bytes32 indexed releaseId, bytes32 indexed reportDigest);

    constructor(IPayable proxy) payable AbstractPayer(proxy) {}

    function configureRelay(address expectedRelay) external {
        require(msg.sender == configurator && relay == address(0), "configuration locked");
        require(expectedRelay != address(0), "empty relay");
        relay = expectedRelay;
    }

    function record(address sender, bytes32 releaseId, bytes32 reportDigest) external onlyServiceProvider {
        require(relay != address(0) && sender == relay, "untrusted relay");
        require(releaseId != bytes32(0) && reportDigest != bytes32(0), "empty evidence");
        bytes32 previous = receipts[releaseId];
        if (previous == reportDigest) return;
        require(previous == bytes32(0), "conflicting receipt");
        receipts[releaseId] = reportDigest;
        emit ReceiptRecorded(releaseId, reportDigest);
    }
}

contract ReleaseReceiptRelay is AbstractReactive {
    uint256 public constant SIGNOFF_TOPIC = uint256(keccak256("ReleaseSignedOff(bytes32,bytes32)"));
    uint256 public immutable sourceChain;
    address public immutable signoff;
    uint256 public immutable destinationChain;
    address public immutable receiver;

    constructor(uint256 origin, address emitter, uint256 destination, address callback) payable {
        require(emitter != address(0) && callback != address(0), "empty contract");
        sourceChain = origin;
        signoff = emitter;
        destinationChain = destination;
        receiver = callback;
        SYSTEM.subscribe(origin, emitter, SIGNOFF_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function react(LogRecord calldata log) external onlySystem {
        if (log.chainId != sourceChain || log.contractAddress != signoff || log.topic0 != SIGNOFF_TOPIC) return;
        if (log.opCode != 3 || log.topic1 == 0 || log.topic2 == 0) return;
        SYSTEM.requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0({
            chainId: destinationChain,
            recipient: receiver,
            gasLimit: 150_000,
            payload: abi.encodeCall(DestinationReceipts.record, (address(0), bytes32(log.topic1), bytes32(log.topic2)))
        }));
    }
}
