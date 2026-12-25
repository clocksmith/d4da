# D4DA Settlement Contract

Settlement contract for the D4DA peer-to-peer data network, deployed on Base L2.

## Overview

The contract pays batches of data transfer rewards. It checks the total, not how the total is divided. The app calculates the division in [`src/settlement/batch.ts`](../src/settlement/batch.ts):

- **50%** - Contributor (data provider)
- **20%** - Validator (data verifier)
- **20%** - Protocol (development treasury)
- **10%** - Data Fund (public goods subsidy)

## Setup

### Install Foundry

```bash
# Install foundryup
curl -L https://foundry.paradigm.xyz | bash

# Install forge, cast, anvil
foundryup

# Install dependencies
cd contracts
forge install foundry-rs/forge-std
```
`forge install` adds `forge-std` as a git submodule under `contracts/lib/forge-std`. If you're cloning fresh, run `git submodule update --init --recursive` to populate it.

### Environment Variables

Copy the environment template and fill in your values:

```bash
cp .env.example .env
```

Required variables:
- `PRIVATE_KEY` - Deployer wallet private key (with testnet ETH)
- `BASE_SEPOLIA_RPC_URL` - Base Sepolia RPC URL (default: https://sepolia.base.org)
- `BASESCAN_API_KEY` - (Optional) For contract verification

### Get Testnet ETH

1. Bridge ETH from Sepolia to Base Sepolia: https://bridge.base.org/
2. Or use Base Sepolia faucet: https://www.alchemy.com/faucets/base-sepolia

## Build

```bash
cd contracts
forge build
```

## Test

```bash
# Run all tests
forge test

# Run with verbosity
forge test -vvv

# Run specific test
forge test --match-test test_SubmitBatch -vvv

# Gas report
forge test --gas-report
```

## Deploy

### Local (Anvil)

```bash
# Start local node
anvil

# Deploy (in another terminal)
forge script script/Deploy.s.sol:DeployD4DA --rpc-url http://localhost:8545 --broadcast
```

### Base Sepolia Testnet

```bash
# Load environment
source .env

# Deploy and verify
forge script script/Deploy.s.sol:DeployD4DA \
  --rpc-url https://sepolia.base.org \
  --broadcast \
  --verify
```

### Base Mainnet

```bash
# WARNING: Real funds!
forge script script/Deploy.s.sol:DeployD4DA \
  --rpc-url https://mainnet.base.org \
  --broadcast \
  --verify
```

## Contract Addresses

| Network | Address | Explorer |
|---------|---------|----------|
| Base Sepolia | TBD | [Basescan](https://sepolia.basescan.org) |
| Base Mainnet | TBD | [Basescan](https://basescan.org) |

## Usage

### Submit Batch

```solidity
// Prepare arrays
address[] memory recipients = [contributor, validator, treasury, dataFund];
uint256[] memory amounts = [50 ether, 20 ether, 20 ether, 10 ether];
uint8[] memory types = [0, 1, 2, 3]; // Contributor, Validator, Protocol, DataFund

// Submit batch with payment
settlement.submitBatch{value: 100 ether}(
    "batch-2024-01-01-to-2024-01-07",
    recipients,
    amounts,
    types
);
```

### Check Balance and Withdraw

```solidity
// Check pending balance
uint256 balance = settlement.getBalance(myAddress);

// Withdraw
settlement.withdraw();
```

### Query Batch Status

```solidity
(uint8 status, uint256 timestamp) = settlement.getBatchStatus("batch-id");
// status: 0=Pending, 1=Confirmed, 2=Failed
```

## Interacting via Cast

```bash
# Check balance
cast call $CONTRACT_ADDRESS "getBalance(address)" $WALLET_ADDRESS --rpc-url https://sepolia.base.org

# Withdraw
cast send $CONTRACT_ADDRESS "withdraw()" --private-key $PRIVATE_KEY --rpc-url https://sepolia.base.org

# Get stats
cast call $CONTRACT_ADDRESS "getStats()" --rpc-url https://sepolia.base.org
```

## Security

- Contract has been designed with reentrancy protection via checks-effects-interactions
- Only owner can update protocol addresses
- No pause functionality (immutable after deployment)
- Excess payments are automatically refunded

## License

MIT
