# D4DA TODO

## Contract Deployment (Testnet)

The settlement contract is ready but needs deployment to Base Sepolia.

1. **Get testnet ETH** - https://www.alchemy.com/faucets/base-sepolia
2. **Deploy contract** - See [contracts/README.md](../contracts/README.md#deploy)
3. **Update address** - Set `testnet` in `src/settlement/contract.ts:310`

```bash
cd contracts
cp .env.example .env
# Edit .env with your PRIVATE_KEY

forge script script/Deploy.s.sol:DeployD4DA \
  --rpc-url https://sepolia.base.org \
  --broadcast
```

---

## Infrastructure

- [ ] Deploy to Base mainnet (requires real ETH)
- [ ] Set up multisig for protocol treasury and data fund addresses

---

## Testing & CI

- [ ] Set up Playwright for E2E/benchmark automation
- [ ] Add unit tests for core modules (renderer, db, network)
- [ ] CI pipeline with benchmark regression detection

---

## Code Quality

- [ ] Set up ESLint + Prettier
- [ ] Run `npm audit` and fix vulnerabilities

---

## Documentation

- [ ] Create SECURITY.md (vulnerability reporting)
- [ ] Create CONTRIBUTING.md (dev setup, PR checklist)
