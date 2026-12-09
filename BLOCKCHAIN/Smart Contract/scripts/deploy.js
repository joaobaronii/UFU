const hre = require("hardhat");

async function main() {
  const revealTimeout = Number(process.env.REVEAL_TIMEOUT || 600);
  if (!Number.isInteger(revealTimeout) || revealTimeout < 60) {
    throw new Error(
      `REVEAL_TIMEOUT inválido (${process.env.REVEAL_TIMEOUT}). Informe um inteiro >= 60 segundos.`
    );
  }

  const [deployer] = await hre.ethers.getSigners();
  if (!deployer) {
    throw new Error(
      "Nenhuma conta disponível para deploy. Verifique PRIVATE_KEY_P1 no arquivo .env."
    );
  }

  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log("====================================================");
  console.log("Deploy do contrato ParImparBet");
  console.log("====================================================");
  console.log(`Rede:            ${hre.network.name}`);
  console.log(`Deployer:        ${deployer.address}`);
  console.log(`Saldo deployer:  ${hre.ethers.formatEther(balance)} ETH`);
  console.log(`Reveal timeout:  ${revealTimeout}s`);
  console.log("----------------------------------------------------");

  const ParImparBet = await hre.ethers.getContractFactory("ParImparBet");
  const contract = await ParImparBet.deploy(revealTimeout);
  const deployTx = contract.deploymentTransaction();

  console.log(`Tx de deploy:    ${deployTx.hash}`);
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  const etherscanUrl = `https://sepolia.etherscan.io/address/${contractAddress}`;

  console.log(`Contrato criado: ${contractAddress}`);
  console.log(`Sepolia Etherscan: ${etherscanUrl}`);
  console.log("----------------------------------------------------");
  console.log("Próximos passos:");
  console.log(`1) Defina CONTRACT_ADDRESS=${contractAddress} no arquivo .env`);
  console.log(
    `2) Para verificar na Sepolia: npx hardhat verify --network sepolia ${contractAddress} ${revealTimeout}`
  );
  console.log("====================================================");
}

main().catch((error) => {
  console.error("Erro durante o deploy:", error);
  process.exitCode = 1;
});
