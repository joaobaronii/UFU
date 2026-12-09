const crypto = require("crypto");
const hre = require("hardhat");

function parseChoice(envValue) {
  if (envValue === undefined || envValue === "") {
    return crypto.randomInt(0, 2);
  }
  const parsed = Number(envValue);
  if (parsed !== 0 && parsed !== 1) {
    throw new Error(`Escolha inválida (${envValue}). Use 0 ou 1.`);
  }
  return parsed;
}

function formatTxLink(networkName, txHash) {
  if (networkName === "sepolia") {
    return `${txHash} (https://sepolia.etherscan.io/tx/${txHash})`;
  }
  return txHash;
}

async function main() {
  const networkName = hre.network.name;
  const signers = await hre.ethers.getSigners();

  if (signers.length < 2) {
    throw new Error(
      "São necessárias duas contas (p1 e p2). Configure PRIVATE_KEY_P1 e PRIVATE_KEY_P2 no arquivo .env."
    );
  }

  const [p1, p2] = signers;
  if (p1.address.toLowerCase() === p2.address.toLowerCase()) {
    throw new Error(
      "PRIVATE_KEY_P1 e PRIVATE_KEY_P2 não podem corresponder ao mesmo endereço."
    );
  }

  let contractAddress = process.env.CONTRACT_ADDRESS;
  let contract;

  if (!contractAddress) {
    if (networkName === "hardhat") {
      const revealTimeout = Number(process.env.REVEAL_TIMEOUT || 600);
      console.log(
        "CONTRACT_ADDRESS não definido na rede em memória 'hardhat'. Fazendo deploy temporário para demonstração..."
      );
      const ParImparBet = await hre.ethers.getContractFactory("ParImparBet");
      contract = await ParImparBet.deploy(revealTimeout);
      await contract.waitForDeployment();
      contractAddress = await contract.getAddress();
    } else {
      throw new Error(
        `CONTRACT_ADDRESS não definido. Faça o deploy primeiro e informe CONTRACT_ADDRESS no .env ou via variável de ambiente.`
      );
    }
  } else {
    const code = await hre.ethers.provider.getCode(contractAddress);
    if (code === "0x") {
      throw new Error(
        `Nenhum contrato encontrado em ${contractAddress} na rede '${networkName}'.`
      );
    }
    contract = await hre.ethers.getContractAt("ParImparBet", contractAddress);
  }

  const betAmountEth = process.env.BET_AMOUNT_ETH || "0.001";
  const betAmount = hre.ethers.parseEther(betAmountEth);
  const choiceP1 = parseChoice(process.env.CHOICE_P1);
  const choiceP2 = parseChoice(process.env.CHOICE_P2);
  const nonce = hre.ethers.hexlify(hre.ethers.randomBytes(32));
  const description = `Partida Par-Impar (${networkName}) - ${new Date().toISOString()}`;

  console.log("====================================================");
  console.log("Interação Completa - ParImparBet (Commit-Reveal)");
  console.log("====================================================");
  console.log(`Rede:        ${networkName}`);
  console.log(`Contrato:    ${contractAddress}`);
  console.log(`Jogador 1:   ${p1.address}`);
  console.log(`Jogador 2:   ${p2.address}`);
  console.log(`Aposta:      ${betAmountEth} ETH por jogador`);
  console.log("----------------------------------------------------");

  // Fase 1: Commit e createGame (Jogador 1)
  const commitHash = await contract.computeCommitHash(
    choiceP1,
    nonce,
    p1.address
  );
  console.log(`[1/4] Jogador 1 criando aposta (commitHash: ${commitHash})...`);
  const createTx = await contract
    .connect(p1)
    .createGame(description, commitHash, { value: betAmount });
  const createReceipt = await createTx.wait();

  const createdLog = createReceipt.logs
    .map((log) => {
      try {
        return contract.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((parsed) => parsed && parsed.name === "GameCreated");

  if (!createdLog) {
    throw new Error("Evento GameCreated não encontrado no recibo da transação.");
  }

  const gameId = createdLog.args.gameId;
  console.log(`      Tx createGame: ${formatTxLink(networkName, createTx.hash)}`);
  console.log(`      gameId criado: ${gameId.toString()}`);

  // Fase 2: joinGame (Jogador 2)
  console.log(`[2/4] Jogador 2 entrando no jogo #${gameId} com bit ${choiceP2}...`);
  const joinTx = await contract
    .connect(p2)
    .joinGame(gameId, choiceP2, { value: betAmount });
  const joinReceipt = await joinTx.wait();

  const joinedLog = joinReceipt.logs
    .map((log) => {
      try {
        return contract.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((parsed) => parsed && parsed.name === "GameJoined");

  console.log(`      Tx joinGame:   ${formatTxLink(networkName, joinTx.hash)}`);
  console.log(
    `      Prazo reveal:  ${new Date(Number(joinedLog.args.revealDeadline) * 1000).toISOString()}`
  );

  // Fase 3: reveal (Jogador 1)
  console.log(
    `[3/4] Jogador 1 revelando bit ${choiceP1} e nonce ${nonce}...`
  );
  const revealTx = await contract.connect(p1).reveal(gameId, choiceP1, nonce);
  const revealReceipt = await revealTx.wait();

  const revealedLog = revealReceipt.logs
    .map((log) => {
      try {
        return contract.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((parsed) => parsed && parsed.name === "GameRevealed");

  const winnerAddress = revealedLog.args.winner;
  const prize = revealedLog.args.prize;
  const sum = choiceP1 + choiceP2;
  const parityLabel = sum % 2 === 0 ? "PAR" : "ÍMPAR";
  const winnerLabel =
    winnerAddress.toLowerCase() === p1.address.toLowerCase()
      ? "Jogador 1 (p1)"
      : "Jogador 2 (p2)";
  const winnerSigner =
    winnerAddress.toLowerCase() === p1.address.toLowerCase() ? p1 : p2;

  console.log(`      Tx reveal:     ${formatTxLink(networkName, revealTx.hash)}`);
  console.log(
    `      Resultado:     ${choiceP1} + ${choiceP2} = ${sum} (${parityLabel})`
  );
  console.log(`      Vencedor:      ${winnerLabel} - ${winnerAddress}`);
  console.log(`      Prêmio:        ${hre.ethers.formatEther(prize)} ETH`);

  // Fase 4: withdraw (Vencedor)
  const pendingBefore = await contract.pendingWithdrawals(winnerAddress);
  console.log(
    `[4/4] ${winnerLabel} sacando ${hre.ethers.formatEther(pendingBefore)} ETH via withdraw()...`
  );
  const withdrawTx = await contract.connect(winnerSigner).withdraw();
  await withdrawTx.wait();

  const pendingAfter = await contract.pendingWithdrawals(winnerAddress);
  console.log(
    `      Tx withdraw:   ${formatTxLink(networkName, withdrawTx.hash)}`
  );
  console.log(
    `      Saldo pendente após saque: ${hre.ethers.formatEther(pendingAfter)} ETH`
  );
  console.log("====================================================");
  console.log(`Ciclo concluído com sucesso! Vencedor: ${winnerLabel} (${winnerAddress})`);
  console.log("====================================================");
}

main().catch((error) => {
  console.error("Erro durante a interação:", error);
  process.exitCode = 1;
});
