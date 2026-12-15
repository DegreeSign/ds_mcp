// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

contract DegreeSignMCP {
    uint256 public constant FeeDenom = 1e3;

    address public immutable usdc;
    address public degreeSignWallet;

    event Settlement(
        address indexed from,
        address indexed payTo,
        uint256 value,
        uint256 feeAmount,
        bytes32 indexed nonce
    );

    event DegreeSignWalletUpdated(
        address indexed previousWallet,
        address indexed newWallet
    );

    constructor(address usdcAddress) {
        require(usdcAddress != address(0), "ERROR_INVALID_TOKEN");
        usdc = usdcAddress;
        degreeSignWallet = msg.sender;
    }

    modifier onlyDegreeSignWallet() {
        require(msg.sender == degreeSignWallet, "ERROR_NOT_AUTHORISED");
        _;
    }

    function setDegreeSignWallet(address newWallet) external onlyDegreeSignWallet {
        require(newWallet != address(0), "ERROR_INVALID_INPUTS");
        emit DegreeSignWalletUpdated(degreeSignWallet, newWallet);
        degreeSignWallet = newWallet;
    }

    function settle(
        address from,
        address payTo,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external onlyDegreeSignWallet {
        require(from != address(0), "ERROR_INVALID_INPUTS");
        require(payTo != address(0), "ERROR_INVALID_INPUTS");
        require(value > 0, "ERROR_INVALID_INPUTS");

        uint256 feeAmount = value / FeeDenom;
        uint256 payAmount = value - feeAmount;

        IUSDC(usdc).transferWithAuthorization(
            from,
            address(this),
            value,
            validAfter,
            validBefore,
            nonce,
            v,
            r,
            s
        );

        if (feeAmount > 0) {
            require(
                IERC20(usdc).transfer(degreeSignWallet, feeAmount),
                "ERROR_TRANSFER_FAILED"
            );
        }

        require(
            IERC20(usdc).transfer(payTo, payAmount),
            "ERROR_TRANSFER_FAILED"
        );

        emit Settlement(from, payTo, value, feeAmount, nonce);
    }
}

interface IERC20 {
    function transfer(address recipient, uint256 amount) external returns (bool);
}

interface IUSDC {
    function transferWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}