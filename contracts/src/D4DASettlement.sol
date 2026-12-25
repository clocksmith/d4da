// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title D4DA Settlement Contract
 * @notice Handles batch settlement of data transfer payments on Base L2
 * @dev Pays the amounts it is given. It does not check how they are divided.
 *      The caller calculates the 50/20/20/10 split (Contributor, Validator,
 *      Protocol, Data Fund) in src/settlement/batch.ts. One batch can hold part
 *      of a split, and a missing validator's share goes to the contributor and
 *      the data fund, so a fixed ratio per batch would refuse valid batches.
 */
contract D4DASettlement {
    // =========================================================================
    // Types
    // =========================================================================

    enum RecipientType {
        Contributor,  // 0 - Data provider
        Validator,    // 1 - Data verifier
        Protocol,     // 2 - Treasury
        DataFund      // 3 - Public goods
    }

    enum BatchStatus {
        Pending,      // 0 - Submitted but not finalized
        Confirmed,    // 1 - Successfully processed
        Failed        // 2 - Processing failed
    }

    struct Batch {
        BatchStatus status;
        uint256 timestamp;
        uint256 totalAmount;
        uint256 recipientCount;
    }

    // =========================================================================
    // State
    // =========================================================================

    /// @notice Protocol treasury address
    address public protocolTreasury;

    /// @notice Data fund address
    address public dataFund;

    /// @notice Contract owner
    address public owner;

    /// @notice Batch records by ID
    mapping(string => Batch) public batches;

    /// @notice Pending balances by address
    mapping(address => uint256) public balances;

    /// @notice Total volume processed
    uint256 public totalVolume;

    /// @notice Total batches processed
    uint256 public batchCount;

    // =========================================================================
    // Events
    // =========================================================================

    event BatchSubmitted(
        string indexed batchId,
        uint256 totalAmount,
        uint256 recipientCount
    );

    event BatchConfirmed(string indexed batchId);

    event BatchFailed(string indexed batchId, string reason);

    event PaymentReceived(
        address indexed recipient,
        uint256 amount,
        RecipientType recipientType,
        string batchId
    );

    event Withdrawal(address indexed account, uint256 amount);

    event ProtocolAddressesUpdated(address treasury, address dataFund);

    // =========================================================================
    // Modifiers
    // =========================================================================

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    // =========================================================================
    // Constructor
    // =========================================================================

    /**
     * @notice Initialize the settlement contract
     * @param _protocolTreasury Address to receive protocol fees (20%)
     * @param _dataFund Address to receive data fund contributions (10%)
     */
    constructor(address _protocolTreasury, address _dataFund) {
        require(_protocolTreasury != address(0), "Invalid treasury");
        require(_dataFund != address(0), "Invalid data fund");

        owner = msg.sender;
        protocolTreasury = _protocolTreasury;
        dataFund = _dataFund;
    }

    // =========================================================================
    // Core Functions
    // =========================================================================

    /**
     * @notice Submit a batch settlement
     * @param batchId Unique batch identifier
     * @param recipients Array of recipient addresses
     * @param amounts Array of payment amounts (wei)
     * @param types Array of recipient types (0-3)
     * @return success True if batch was submitted successfully
     */
    function submitBatch(
        string calldata batchId,
        address[] calldata recipients,
        uint256[] calldata amounts,
        uint8[] calldata types
    ) external payable returns (bool success) {
        // Validate inputs
        require(bytes(batchId).length > 0, "Empty batch ID");
        require(recipients.length > 0, "No recipients");
        require(recipients.length == amounts.length, "Length mismatch: amounts");
        require(recipients.length == types.length, "Length mismatch: types");
        require(batches[batchId].timestamp == 0, "Batch already exists");

        // Calculate total and validate value sent
        uint256 total = 0;
        for (uint256 i = 0; i < amounts.length; i++) {
            total += amounts[i];
        }
        require(msg.value >= total, "Insufficient payment");

        // Create batch record
        batches[batchId] = Batch({
            status: BatchStatus.Pending,
            timestamp: block.timestamp,
            totalAmount: total,
            recipientCount: recipients.length
        });

        // Process payments
        for (uint256 i = 0; i < recipients.length; i++) {
            require(recipients[i] != address(0), "Invalid recipient");
            require(types[i] <= uint8(RecipientType.DataFund), "Invalid type");

            balances[recipients[i]] += amounts[i];

            emit PaymentReceived(
                recipients[i],
                amounts[i],
                RecipientType(types[i]),
                batchId
            );
        }

        // Update batch status
        batches[batchId].status = BatchStatus.Confirmed;
        totalVolume += total;
        batchCount++;

        emit BatchSubmitted(batchId, total, recipients.length);
        emit BatchConfirmed(batchId);

        // Refund excess payment
        if (msg.value > total) {
            (bool refunded, ) = payable(msg.sender).call{value: msg.value - total}("");
            require(refunded, "Refund failed");
        }

        return true;
    }

    /**
     * @notice Get the status of a batch
     * @param batchId Batch identifier
     * @return status Batch status (0=pending, 1=confirmed, 2=failed)
     * @return timestamp When the batch was submitted
     */
    function getBatchStatus(string calldata batchId)
        external
        view
        returns (uint8 status, uint256 timestamp)
    {
        Batch memory batch = batches[batchId];
        return (uint8(batch.status), batch.timestamp);
    }

    /**
     * @notice Get pending balance for an account
     * @param account Address to query
     * @return balance Pending balance in wei
     */
    function getBalance(address account) external view returns (uint256 balance) {
        return balances[account];
    }

    /**
     * @notice Withdraw pending balance
     * @return amount Amount withdrawn
     */
    function withdraw() external returns (uint256 amount) {
        amount = balances[msg.sender];
        require(amount > 0, "No balance");

        balances[msg.sender] = 0;

        (bool sent, ) = payable(msg.sender).call{value: amount}("");
        require(sent, "Transfer failed");

        emit Withdrawal(msg.sender, amount);
        return amount;
    }

    /**
     * @notice Withdraw to a specific address (for smart contract recipients)
     * @param to Address to send funds to
     * @return amount Amount withdrawn
     */
    function withdrawTo(address to) external returns (uint256 amount) {
        require(to != address(0), "Invalid address");

        amount = balances[msg.sender];
        require(amount > 0, "No balance");

        balances[msg.sender] = 0;

        (bool sent, ) = payable(to).call{value: amount}("");
        require(sent, "Transfer failed");

        emit Withdrawal(msg.sender, amount);
        return amount;
    }

    // =========================================================================
    // Admin Functions
    // =========================================================================

    /**
     * @notice Update protocol addresses
     * @param _protocolTreasury New treasury address
     * @param _dataFund New data fund address
     */
    function setProtocolAddresses(
        address _protocolTreasury,
        address _dataFund
    ) external onlyOwner {
        require(_protocolTreasury != address(0), "Invalid treasury");
        require(_dataFund != address(0), "Invalid data fund");

        protocolTreasury = _protocolTreasury;
        dataFund = _dataFund;

        emit ProtocolAddressesUpdated(_protocolTreasury, _dataFund);
    }

    /**
     * @notice Transfer ownership
     * @param newOwner New owner address
     */
    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "Invalid owner");
        owner = newOwner;
    }

    // =========================================================================
    // View Functions
    // =========================================================================

    /**
     * @notice Get contract statistics
     */
    function getStats() external view returns (
        uint256 _totalVolume,
        uint256 _batchCount,
        uint256 _contractBalance
    ) {
        return (totalVolume, batchCount, address(this).balance);
    }

    /**
     * @notice Get batch details
     */
    function getBatch(string calldata batchId) external view returns (
        uint8 status,
        uint256 timestamp,
        uint256 totalAmount,
        uint256 recipientCount
    ) {
        Batch memory batch = batches[batchId];
        return (
            uint8(batch.status),
            batch.timestamp,
            batch.totalAmount,
            batch.recipientCount
        );
    }

    // =========================================================================
    // Receive
    // =========================================================================

    /// @notice Allow contract to receive ETH directly
    receive() external payable {}
}
