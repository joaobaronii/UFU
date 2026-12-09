require("dotenv").config();
require("@nomicfoundation/hardhat-toolbox");

function isValidPrivateKey(key) {
  if (!key) return false;
  const normalized = key.startsWith("0x") ? key.slice(2) : key;
  return /^[0-9a-fA-F]{64}$/.test(normalized);
}

function getSepoliaAccounts() {
  const keys = [process.env.PRIVATE_KEY_P1, process.env.PRIVATE_KEY_P2]
    .filter(isValidPrivateKey)
    .map((key) => (key.startsWith("0x") ? key : `0x${key}`));
  return keys;
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
    sepolia: {
      url: process.env.SEPOLIA_RPC_URL || "https://rpc.sepolia.org",
      accounts: getSepoliaAccounts(),
      chainId: 11155111,
    },
  },
  etherscan: {
    apiKey: process.env.ETHERSCAN_API_KEY || "",
  },
  sourcify: {
    enabled: false,
  },
};
