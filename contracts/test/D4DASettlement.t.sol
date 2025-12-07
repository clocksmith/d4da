// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../src/D4DASettlement.sol";

contract D4DASettlementTest is Test {
    D4DASettlement public settlement;

    address public owner = address(1);
    address public treasury = address(2);
    address public dataFund = address(3);
    address public contributor = address(4);
    address public validator = address(5);

    function setUp() public {
        vm.prank(owner);
        settlement = new D4DASettlement(treasury, dataFund);
    }

    function test_InitialState() public view {
        assertEq(settlement.owner(), owner);
        assertEq(settlement.protocolTreasury(), treasury);
        assertEq(settlement.dataFund(), dataFund);
        assertEq(settlement.totalVolume(), 0);
        assertEq(settlement.batchCount(), 0);
    }

    function test_SubmitBatch() public {
        address[] memory recipients = new address[](4);
        recipients[0] = contributor;
        recipients[1] = validator;
        recipients[2] = treasury;
        recipients[3] = dataFund;

        uint256[] memory amounts = new uint256[](4);
        amounts[0] = 50 ether; // 50% contributor
        amounts[1] = 20 ether; // 20% validator
        amounts[2] = 20 ether; // 20% protocol
        amounts[3] = 10 ether; // 10% data fund

        uint8[] memory types = new uint8[](4);
        types[0] = 0; // Contributor
        types[1] = 1; // Validator
        types[2] = 2; // Protocol
        types[3] = 3; // DataFund

        uint256 total = 100 ether;

        settlement.submitBatch{value: total}(
            "batch-2024-01-01-to-2024-01-07",
            recipients,
            amounts,
            types
        );

        // Check balances
        assertEq(settlement.getBalance(contributor), 50 ether);
        assertEq(settlement.getBalance(validator), 20 ether);
        assertEq(settlement.getBalance(treasury), 20 ether);
        assertEq(settlement.getBalance(dataFund), 10 ether);

        // Check stats
        assertEq(settlement.totalVolume(), total);
        assertEq(settlement.batchCount(), 1);

        // Check batch status
        (uint8 status, uint256 timestamp) = settlement.getBatchStatus(
            "batch-2024-01-01-to-2024-01-07"
        );
        assertEq(status, 1); // Confirmed
        assertGt(timestamp, 0);
    }

    function test_Withdraw() public {
        // Setup: submit a batch first
        address[] memory recipients = new address[](1);
        recipients[0] = contributor;

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1 ether;

        uint8[] memory types = new uint8[](1);
        types[0] = 0;

        settlement.submitBatch{value: 1 ether}(
            "test-batch",
            recipients,
            amounts,
            types
        );

        // Check balance before withdrawal
        assertEq(settlement.getBalance(contributor), 1 ether);

        // Withdraw
        uint256 balanceBefore = contributor.balance;
        vm.prank(contributor);
        uint256 withdrawn = settlement.withdraw();

        assertEq(withdrawn, 1 ether);
        assertEq(settlement.getBalance(contributor), 0);
        assertEq(contributor.balance, balanceBefore + 1 ether);
    }

    function test_RevertDuplicateBatch() public {
        address[] memory recipients = new address[](1);
        recipients[0] = contributor;

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1 ether;

        uint8[] memory types = new uint8[](1);
        types[0] = 0;

        // First submission succeeds
        settlement.submitBatch{value: 1 ether}(
            "duplicate-batch",
            recipients,
            amounts,
            types
        );

        // Second submission fails
        vm.expectRevert("Batch already exists");
        settlement.submitBatch{value: 1 ether}(
            "duplicate-batch",
            recipients,
            amounts,
            types
        );
    }

    function test_RevertInsufficientPayment() public {
        address[] memory recipients = new address[](1);
        recipients[0] = contributor;

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1 ether;

        uint8[] memory types = new uint8[](1);
        types[0] = 0;

        vm.expectRevert("Insufficient payment");
        settlement.submitBatch{value: 0.5 ether}(
            "underfunded-batch",
            recipients,
            amounts,
            types
        );
    }

    function test_RefundExcessPayment() public {
        address[] memory recipients = new address[](1);
        recipients[0] = contributor;

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1 ether;

        uint8[] memory types = new uint8[](1);
        types[0] = 0;

        address sender = address(100);
        vm.deal(sender, 10 ether);

        uint256 balanceBefore = sender.balance;

        vm.prank(sender);
        settlement.submitBatch{value: 5 ether}(
            "overfunded-batch",
            recipients,
            amounts,
            types
        );

        // Should have refunded 4 ether
        assertEq(sender.balance, balanceBefore - 1 ether);
    }

    function test_GetBatch() public {
        address[] memory recipients = new address[](2);
        recipients[0] = contributor;
        recipients[1] = validator;

        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 7 ether;
        amounts[1] = 3 ether;

        uint8[] memory types = new uint8[](2);
        types[0] = 0;
        types[1] = 1;

        settlement.submitBatch{value: 10 ether}(
            "detail-batch",
            recipients,
            amounts,
            types
        );

        (
            uint8 status,
            uint256 timestamp,
            uint256 totalAmount,
            uint256 recipientCount
        ) = settlement.getBatch("detail-batch");

        assertEq(status, 1); // Confirmed
        assertGt(timestamp, 0);
        assertEq(totalAmount, 10 ether);
        assertEq(recipientCount, 2);
    }

    function test_OnlyOwnerCanUpdateAddresses() public {
        vm.prank(contributor);
        vm.expectRevert("Only owner");
        settlement.setProtocolAddresses(address(10), address(11));

        vm.prank(owner);
        settlement.setProtocolAddresses(address(10), address(11));

        assertEq(settlement.protocolTreasury(), address(10));
        assertEq(settlement.dataFund(), address(11));
    }

    function test_Fuzz_SubmitBatch(
        uint256 amount1,
        uint256 amount2
    ) public {
        vm.assume(amount1 > 0 && amount1 < 1000 ether);
        vm.assume(amount2 > 0 && amount2 < 1000 ether);

        address[] memory recipients = new address[](2);
        recipients[0] = contributor;
        recipients[1] = validator;

        uint256[] memory amounts = new uint256[](2);
        amounts[0] = amount1;
        amounts[1] = amount2;

        uint8[] memory types = new uint8[](2);
        types[0] = 0;
        types[1] = 1;

        uint256 total = amount1 + amount2;

        settlement.submitBatch{value: total}(
            string.concat("fuzz-", vm.toString(amount1), "-", vm.toString(amount2)),
            recipients,
            amounts,
            types
        );

        assertEq(settlement.getBalance(contributor), amount1);
        assertEq(settlement.getBalance(validator), amount2);
    }
}
