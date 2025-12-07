// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Script.sol";
import "../src/D4DASettlement.sol";

/**
 * @title Deploy D4DA Settlement Contract
 * @notice Deployment script for Base Sepolia testnet
 *
 * Usage:
 *   # Set environment variables
 *   export PRIVATE_KEY=0x...
 *   export BASE_SEPOLIA_RPC_URL=https://sepolia.base.org
 *
 *   # Deploy to Base Sepolia
 *   cd contracts
 *   forge script script/Deploy.s.sol:DeployD4DA --rpc-url base_sepolia --broadcast --verify
 *
 *   # Or with explicit RPC
 *   forge script script/Deploy.s.sol:DeployD4DA --rpc-url https://sepolia.base.org --broadcast
 */
contract DeployD4DA is Script {
    function run() external {
        // Get deployer private key from environment
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPrivateKey);

        console.log("Deploying D4DASettlement...");
        console.log("Deployer:", deployer);

        // For testnet, use deployer address as both treasury and data fund
        // In production, these should be separate multisig addresses
        address protocolTreasury = vm.envOr("PROTOCOL_TREASURY", deployer);
        address dataFund = vm.envOr("DATA_FUND", deployer);

        console.log("Protocol Treasury:", protocolTreasury);
        console.log("Data Fund:", dataFund);

        vm.startBroadcast(deployerPrivateKey);

        D4DASettlement settlement = new D4DASettlement(
            protocolTreasury,
            dataFund
        );

        vm.stopBroadcast();

        console.log("D4DASettlement deployed to:", address(settlement));
        console.log("");
        console.log("Add this to your .env file:");
        console.log("SETTLEMENT_CONTRACT_ADDRESS=", address(settlement));
    }
}
