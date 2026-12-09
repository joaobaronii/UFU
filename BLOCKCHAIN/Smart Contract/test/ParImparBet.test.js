const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  loadFixture,
  time,
} = require("@nomicfoundation/hardhat-network-helpers");

describe("ParImparBet", function () {
  const REVEAL_TIMEOUT = 600; // 10 minutos
  const BET_AMOUNT = ethers.parseEther("1.0");

  const State = {
    Open: 0n,
    Active: 1n,
    Finished: 2n,
    Cancelled: 3n,
  };

  function generateNonce() {
    return ethers.hexlify(ethers.randomBytes(32));
  }

  function computeCommitOffchain(choice, nonce, playerAddress) {
    return ethers.solidityPackedKeccak256(
      ["uint8", "bytes32", "address"],
      [choice, nonce, playerAddress]
    );
  }

  async function deployFixture() {
    const [deployer, player1, player2, other] = await ethers.getSigners();
    const ParImparBet = await ethers.getContractFactory("ParImparBet");
    const contract = await ParImparBet.deploy(REVEAL_TIMEOUT);
    await contract.waitForDeployment();

    return { contract, deployer, player1, player2, other };
  }

  describe("Deploy e configuração inicial", function () {
    it("deve configurar corretamente revealTimeout e constantes", async function () {
      const { contract } = await loadFixture(deployFixture);

      expect(await contract.MIN_REVEAL_TIMEOUT()).to.equal(60n);
      expect(await contract.revealTimeout()).to.equal(BigInt(REVEAL_TIMEOUT));
      expect(await contract.nextGameId()).to.equal(0n);
    });

    it("deve reverter se revealTimeout for menor que 60 segundos", async function () {
      const ParImparBet = await ethers.getContractFactory("ParImparBet");

      await expect(ParImparBet.deploy(59))
        .to.be.revertedWithCustomError(ParImparBet, "RevealTimeoutTooShort")
        .withArgs(59, 60);
    });

    it("deve calcular computeCommitHash de forma idêntica ao cálculo off-chain", async function () {
      const { contract, player1 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const choice = 1;

      const onChainHash = await contract.computeCommitHash(
        choice,
        nonce,
        player1.address
      );
      const offChainHash = computeCommitOffchain(
        choice,
        nonce,
        player1.address
      );

      expect(onChainHash).to.equal(offChainHash);
    });
  });

  describe("1. Fluxo completo - Vitória do Jogador 1 (soma par)", function () {
    it("deve premiar o Jogador 1 quando ambos escolhem 0 (0 + 0 = 0, par) e permitir saque via withdraw()", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const choiceP1 = 0;
      const choiceP2 = 0;
      const description = "Aposta amistosa - caso par (0+0)";
      const commitHash = await contract.computeCommitHash(
        choiceP1,
        nonce,
        player1.address
      );

      // Fase 1: createGame
      await expect(
        contract
          .connect(player1)
          .createGame(description, commitHash, { value: BET_AMOUNT })
      )
        .to.emit(contract, "GameCreated")
        .withArgs(0n, player1.address, BET_AMOUNT, commitHash, description);

      let game = await contract.getGame(0);
      expect(game.state).to.equal(State.Open);
      expect(game.player1).to.equal(player1.address);
      expect(game.betAmount).to.equal(BET_AMOUNT);
      expect(game.description).to.equal(description);

      // Fase 2: joinGame
      const joinTx = await contract
        .connect(player2)
        .joinGame(0, choiceP2, { value: BET_AMOUNT });
      const joinReceipt = await joinTx.wait();
      const joinBlock = await ethers.provider.getBlock(joinReceipt.blockNumber);
      const expectedDeadline = BigInt(joinBlock.timestamp) + BigInt(REVEAL_TIMEOUT);

      await expect(joinTx)
        .to.emit(contract, "GameJoined")
        .withArgs(0n, player2.address, choiceP2, expectedDeadline);

      game = await contract.getGame(0);
      expect(game.state).to.equal(State.Active);
      expect(game.player2).to.equal(player2.address);
      expect(game.choiceP2).to.equal(BigInt(choiceP2));
      expect(game.revealDeadline).to.equal(expectedDeadline);

      // Fase 3: reveal (não envia ETH diretamente; apenas credita pendingWithdrawals)
      const prize = BET_AMOUNT * 2n;
      const revealTx = contract.connect(player1).reveal(0, choiceP1, nonce);

      await expect(revealTx)
        .to.emit(contract, "GameRevealed")
        .withArgs(0n, player1.address, choiceP1, choiceP2, prize);
      await expect(revealTx).to.changeEtherBalance(contract, 0n);

      game = await contract.getGame(0);
      expect(game.state).to.equal(State.Finished);
      expect(game.revealed).to.equal(true);
      expect(game.choiceP1).to.equal(BigInt(choiceP1));
      expect(game.winner).to.equal(player1.address);
      expect(await contract.pendingWithdrawals(player1.address)).to.equal(prize);
      expect(await contract.pendingWithdrawals(player2.address)).to.equal(0n);

      // Saque via withdraw()
      const withdrawTx = contract.connect(player1).withdraw();
      await expect(withdrawTx)
        .to.emit(contract, "Withdrawn")
        .withArgs(player1.address, prize);
      await expect(withdrawTx).to.changeEtherBalances(
        [contract, player1],
        [-prize, prize]
      );

      expect(await contract.pendingWithdrawals(player1.address)).to.equal(0n);
    });

    it("deve premiar o Jogador 1 quando ambos escolhem 1 (1 + 1 = 2, par)", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const commitHash = await contract.computeCommitHash(
        1,
        nonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Caso par (1+1)", commitHash, { value: BET_AMOUNT });
      await contract.connect(player2).joinGame(0, 1, { value: BET_AMOUNT });

      const prize = BET_AMOUNT * 2n;
      await expect(contract.connect(player1).reveal(0, 1, nonce))
        .to.emit(contract, "GameRevealed")
        .withArgs(0n, player1.address, 1, 1, prize);

      expect(await contract.pendingWithdrawals(player1.address)).to.equal(prize);
      await expect(contract.connect(player1).withdraw()).to.changeEtherBalances(
        [contract, player1],
        [-prize, prize]
      );
    });
  });

  describe("2. Fluxo completo - Vitória do Jogador 2 (soma ímpar)", function () {
    it("deve premiar o Jogador 2 quando soma é ímpar (0 + 1 = 1) e permitir saque via withdraw()", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const choiceP1 = 0;
      const choiceP2 = 1;
      const commitHash = await contract.computeCommitHash(
        choiceP1,
        nonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Caso ímpar (0+1)", commitHash, { value: BET_AMOUNT });
      await contract
        .connect(player2)
        .joinGame(0, choiceP2, { value: BET_AMOUNT });

      const prize = BET_AMOUNT * 2n;
      await expect(contract.connect(player1).reveal(0, choiceP1, nonce))
        .to.emit(contract, "GameRevealed")
        .withArgs(0n, player2.address, choiceP1, choiceP2, prize);

      const game = await contract.getGame(0);
      expect(game.state).to.equal(State.Finished);
      expect(game.winner).to.equal(player2.address);
      expect(await contract.pendingWithdrawals(player1.address)).to.equal(0n);
      expect(await contract.pendingWithdrawals(player2.address)).to.equal(prize);

      const withdrawTx = contract.connect(player2).withdraw();
      await expect(withdrawTx)
        .to.emit(contract, "Withdrawn")
        .withArgs(player2.address, prize);
      await expect(withdrawTx).to.changeEtherBalances(
        [contract, player2],
        [-prize, prize]
      );
      expect(await contract.pendingWithdrawals(player2.address)).to.equal(0n);
    });

    it("deve premiar o Jogador 2 quando soma é ímpar (1 + 0 = 1) e acumular múltiplos prêmios", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const prizePerGame = BET_AMOUNT * 2n;

      for (let i = 0; i < 2; i++) {
        const nonce = generateNonce();
        const commitHash = await contract.computeCommitHash(
          1,
          nonce,
          player1.address
        );

        await contract
          .connect(player1)
          .createGame(`Jogo ${i}`, commitHash, { value: BET_AMOUNT });
        await contract.connect(player2).joinGame(i, 0, { value: BET_AMOUNT });
        await contract.connect(player1).reveal(i, 1, nonce);
      }

      const totalPrize = prizePerGame * 2n;
      expect(await contract.pendingWithdrawals(player2.address)).to.equal(
        totalPrize
      );

      await expect(contract.connect(player2).withdraw()).to.changeEtherBalances(
        [contract, player2],
        [-totalPrize, totalPrize]
      );
    });
  });

  describe("3. Tentativa de trapaça na revelação (Commit-Reveal)", function () {
    it("deve reverter se o Jogador 1 tentar revelar um bit diferente do commit", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const committedChoice = 0;
      const commitHash = await contract.computeCommitHash(
        committedChoice,
        nonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Teste de trapaça de bit", commitHash, {
          value: BET_AMOUNT,
        });
      // P2 escolhe 1, então com bit 0 o P1 perderia; P1 tenta mentir revelando 1
      await contract.connect(player2).joinGame(0, 1, { value: BET_AMOUNT });

      await expect(
        contract.connect(player1).reveal(0, 1, nonce)
      ).to.be.revertedWithCustomError(contract, "InvalidReveal");
    });

    it("deve reverter se o Jogador 1 tentar revelar um nonce diferente do commit", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const realNonce = generateNonce();
      const fakeNonce = generateNonce();
      const commitHash = await contract.computeCommitHash(
        1,
        realNonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Teste de trapaça de nonce", commitHash, {
          value: BET_AMOUNT,
        });
      await contract.connect(player2).joinGame(0, 1, { value: BET_AMOUNT });

      await expect(
        contract.connect(player1).reveal(0, 1, fakeNonce)
      ).to.be.revertedWithCustomError(contract, "InvalidReveal");
    });

    it("deve reverter se o Jogador 1 tiver feito commit com bit inválido (> 1) e tentar revelar", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const invalidChoice = 2;
      const commitHash = await contract.computeCommitHash(
        invalidChoice,
        nonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Commit com bit inválido", commitHash, {
          value: BET_AMOUNT,
        });
      await contract.connect(player2).joinGame(0, 0, { value: BET_AMOUNT });

      await expect(
        contract.connect(player1).reveal(0, invalidChoice, nonce)
      )
        .to.be.revertedWithCustomError(contract, "InvalidChoice")
        .withArgs(invalidChoice);
    });

    it("deve reverter se outro endereço tentar chamar reveal()", async function () {
      const { contract, player1, player2, other } = await loadFixture(
        deployFixture
      );
      const nonce = generateNonce();
      const commitHash = await contract.computeCommitHash(
        0,
        nonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Reveal não autorizado", commitHash, { value: BET_AMOUNT });
      await contract.connect(player2).joinGame(0, 0, { value: BET_AMOUNT });

      await expect(contract.connect(player2).reveal(0, 0, nonce))
        .to.be.revertedWithCustomError(contract, "UnauthorizedCaller")
        .withArgs(player2.address, player1.address);

      await expect(contract.connect(other).reveal(0, 0, nonce))
        .to.be.revertedWithCustomError(contract, "UnauthorizedCaller")
        .withArgs(other.address, player1.address);
    });

    it("deve reverter se o Jogador 1 tentar revelar após o prazo ou após já ter revelado", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const nonce1 = generateNonce();
      const hash1 = await contract.computeCommitHash(
        0,
        nonce1,
        player1.address
      );

      // Jogo 0: revelação após deadline
      await contract
        .connect(player1)
        .createGame("Expirado", hash1, { value: BET_AMOUNT });
      await contract.connect(player2).joinGame(0, 1, { value: BET_AMOUNT });
      await time.increase(REVEAL_TIMEOUT + 1);

      await expect(
        contract.connect(player1).reveal(0, 0, nonce1)
      ).to.be.revertedWithCustomError(contract, "RevealDeadlinePassed");

      // Jogo 1: tentativa de revelação duplicada
      const nonce2 = generateNonce();
      const hash2 = await contract.computeCommitHash(
        1,
        nonce2,
        player1.address
      );
      await contract
        .connect(player1)
        .createGame("Duplicado", hash2, { value: BET_AMOUNT });
      await contract.connect(player2).joinGame(1, 1, { value: BET_AMOUNT });
      await contract.connect(player1).reveal(1, 1, nonce2);

      await expect(contract.connect(player1).reveal(1, 1, nonce2))
        .to.be.revertedWithCustomError(contract, "InvalidGameState")
        .withArgs(1n, State.Finished, State.Active);
    });
  });

  describe("4. Proteção contra abandono (claimTimeout)", function () {
    it("deve reverter claimTimeout antes do prazo e premiar Jogador 2 após o prazo", async function () {
      const { contract, player1, player2, other } = await loadFixture(
        deployFixture
      );
      const nonce = generateNonce();
      const commitHash = await contract.computeCommitHash(
        0,
        nonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Teste de timeout", commitHash, { value: BET_AMOUNT });
      await contract.connect(player2).joinGame(0, 1, { value: BET_AMOUNT });

      // Antes do prazo deve reverter
      await expect(
        contract.connect(player2).claimTimeout(0)
      ).to.be.revertedWithCustomError(contract, "RevealDeadlineNotReached");

      // Avança quase até o fim (ainda dentro do prazo)
      await time.increase(REVEAL_TIMEOUT - 10);
      await expect(
        contract.connect(player2).claimTimeout(0)
      ).to.be.revertedWithCustomError(contract, "RevealDeadlineNotReached");

      // Avança além do prazo
      await time.increase(11);

      // Apenas o Jogador 2 pode reivindicar
      await expect(contract.connect(player1).claimTimeout(0))
        .to.be.revertedWithCustomError(contract, "UnauthorizedCaller")
        .withArgs(player1.address, player2.address);
      await expect(contract.connect(other).claimTimeout(0))
        .to.be.revertedWithCustomError(contract, "UnauthorizedCaller")
        .withArgs(other.address, player2.address);

      const prize = BET_AMOUNT * 2n;
      const claimTx = contract.connect(player2).claimTimeout(0);

      await expect(claimTx)
        .to.emit(contract, "TimeoutClaimed")
        .withArgs(0n, player2.address, prize);
      await expect(claimTx).to.changeEtherBalance(contract, 0n);

      const game = await contract.getGame(0);
      expect(game.state).to.equal(State.Finished);
      expect(game.winner).to.equal(player2.address);
      expect(game.revealed).to.equal(false);
      expect(await contract.pendingWithdrawals(player2.address)).to.equal(prize);

      // Não permite reivindicar novamente
      await expect(contract.connect(player2).claimTimeout(0))
        .to.be.revertedWithCustomError(contract, "InvalidGameState")
        .withArgs(0n, State.Finished, State.Active);

      // Jogador 2 saca o prêmio integral
      await expect(contract.connect(player2).withdraw()).to.changeEtherBalances(
        [contract, player2],
        [-prize, prize]
      );
    });
  });

  describe("5. Cancelamento (cancelGame)", function () {
    it("deve permitir ao Jogador 1 cancelar jogo aberto e sacar reembolso via withdraw()", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const commitHash = await contract.computeCommitHash(
        1,
        nonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Jogo cancelável", commitHash, { value: BET_AMOUNT });

      // Outro usuário não pode cancelar
      await expect(contract.connect(player2).cancelGame(0))
        .to.be.revertedWithCustomError(contract, "UnauthorizedCaller")
        .withArgs(player2.address, player1.address);

      const cancelTx = contract.connect(player1).cancelGame(0);
      await expect(cancelTx)
        .to.emit(contract, "GameCancelled")
        .withArgs(0n, player1.address, BET_AMOUNT);
      await expect(cancelTx).to.changeEtherBalance(contract, 0n);

      const game = await contract.getGame(0);
      expect(game.state).to.equal(State.Cancelled);
      expect(await contract.pendingWithdrawals(player1.address)).to.equal(
        BET_AMOUNT
      );

      // Não permite entrar em jogo cancelado nem cancelar novamente
      await expect(
        contract.connect(player2).joinGame(0, 0, { value: BET_AMOUNT })
      )
        .to.be.revertedWithCustomError(contract, "InvalidGameState")
        .withArgs(0n, State.Cancelled, State.Open);

      await expect(contract.connect(player1).cancelGame(0))
        .to.be.revertedWithCustomError(contract, "InvalidGameState")
        .withArgs(0n, State.Cancelled, State.Open);

      // Reembolso via withdraw()
      await expect(contract.connect(player1).withdraw()).to.changeEtherBalances(
        [contract, player1],
        [-BET_AMOUNT, BET_AMOUNT]
      );
    });

    it("deve bloquear cancelamento após entrada do Jogador 2", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const commitHash = await contract.computeCommitHash(
        0,
        nonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Jogo ativo", commitHash, { value: BET_AMOUNT });
      await contract.connect(player2).joinGame(0, 1, { value: BET_AMOUNT });

      await expect(contract.connect(player1).cancelGame(0))
        .to.be.revertedWithCustomError(contract, "InvalidGameState")
        .withArgs(0n, State.Active, State.Open);
    });
  });

  describe("6. Validações de erro e bloqueio de ETH direto", function () {
    it("deve rejeitar aposta com valor zero e commitHash zero", async function () {
      const { contract, player1 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const commitHash = await contract.computeCommitHash(
        0,
        nonce,
        player1.address
      );

      await expect(
        contract.connect(player1).createGame("Zero ETH", commitHash, {
          value: 0,
        })
      ).to.be.revertedWithCustomError(contract, "InvalidBetAmount");

      await expect(
        contract
          .connect(player1)
          .createGame("Commit vazio", ethers.ZeroHash, { value: BET_AMOUNT })
      ).to.be.revertedWithCustomError(contract, "InvalidCommitHash");
    });

    it("deve rejeitar valor divergente, auto-aposta e escolha fora de {0, 1} no joinGame", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);
      const nonce = generateNonce();
      const commitHash = await contract.computeCommitHash(
        0,
        nonce,
        player1.address
      );

      await contract
        .connect(player1)
        .createGame("Validações joinGame", commitHash, { value: BET_AMOUNT });

      // Auto-aposta
      await expect(
        contract.connect(player1).joinGame(0, 1, { value: BET_AMOUNT })
      ).to.be.revertedWithCustomError(contract, "CannotPlayAgainstSelf");

      // Valor menor que betAmount
      const lowerValue = ethers.parseEther("0.5");
      await expect(
        contract.connect(player2).joinGame(0, 1, { value: lowerValue })
      )
        .to.be.revertedWithCustomError(contract, "IncorrectBetValue")
        .withArgs(lowerValue, BET_AMOUNT);

      // Valor maior que betAmount
      const higherValue = ethers.parseEther("1.5");
      await expect(
        contract.connect(player2).joinGame(0, 1, { value: higherValue })
      )
        .to.be.revertedWithCustomError(contract, "IncorrectBetValue")
        .withArgs(higherValue, BET_AMOUNT);

      // Escolha fora de {0, 1}
      await expect(
        contract.connect(player2).joinGame(0, 2, { value: BET_AMOUNT })
      )
        .to.be.revertedWithCustomError(contract, "InvalidChoice")
        .withArgs(2);

      await expect(
        contract.connect(player2).joinGame(0, 255, { value: BET_AMOUNT })
      )
        .to.be.revertedWithCustomError(contract, "InvalidChoice")
        .withArgs(255);
    });

    it("deve rejeitar interação com gameId inexistente", async function () {
      const { contract, player1, player2 } = await loadFixture(deployFixture);

      await expect(
        contract.connect(player2).joinGame(99, 0, { value: BET_AMOUNT })
      )
        .to.be.revertedWithCustomError(contract, "GameNotFound")
        .withArgs(99);

      await expect(contract.connect(player1).reveal(99, 0, generateNonce()))
        .to.be.revertedWithCustomError(contract, "GameNotFound")
        .withArgs(99);

      await expect(contract.connect(player2).claimTimeout(99))
        .to.be.revertedWithCustomError(contract, "GameNotFound")
        .withArgs(99);

      await expect(contract.connect(player1).cancelGame(99))
        .to.be.revertedWithCustomError(contract, "GameNotFound")
        .withArgs(99);

      await expect(contract.getGame(99))
        .to.be.revertedWithCustomError(contract, "GameNotFound")
        .withArgs(99);
    });

    it("deve rejeitar saque com saldo zero", async function () {
      const { contract, other } = await loadFixture(deployFixture);

      await expect(
        contract.connect(other).withdraw()
      ).to.be.revertedWithCustomError(contract, "NothingToWithdraw");
    });

    it("deve rejeitar envio direto de ETH via receive() e fallback()", async function () {
      const { contract, player1 } = await loadFixture(deployFixture);
      const contractAddress = await contract.getAddress();

      // receive() - sem calldata
      await expect(
        player1.sendTransaction({
          to: contractAddress,
          value: ethers.parseEther("0.1"),
        })
      ).to.be.revertedWithCustomError(contract, "DirectEthNotAllowed");

      // fallback() - com calldata inexistente
      await expect(
        player1.sendTransaction({
          to: contractAddress,
          value: ethers.parseEther("0.1"),
          data: "0xdeadbeef",
        })
      ).to.be.revertedWithCustomError(contract, "DirectEthNotAllowed");
    });
  });

  describe("7. Proteção contra Reentrância (ReentrancyAttacker)", function () {
    async function setupReentrancyScenario() {
      const { contract, deployer, player1, player2, other } = await loadFixture(
        deployFixture
      );
      const ReentrancyAttacker = await ethers.getContractFactory(
        "ReentrancyAttacker"
      );
      const attacker = await ReentrancyAttacker.deploy(
        await contract.getAddress()
      );
      await attacker.waitForDeployment();
      const attackerAddress = await attacker.getAddress();

      // Outro jogador cria um jogo com 5 ETH para garantir liquidez extra no contrato
      const otherBet = ethers.parseEther("5.0");
      const otherHash = await contract.computeCommitHash(
        0,
        generateNonce(),
        other.address
      );
      await contract
        .connect(other)
        .createGame("Fundo de outro jogador", otherHash, { value: otherBet });

      // Jogo 1: player1 vs ReentrancyAttacker (soma ímpar -> ReentrancyAttacker vence 2 ETH)
      const nonceP1 = generateNonce();
      const hashP1 = await contract.computeCommitHash(
        0,
        nonceP1,
        player1.address
      );
      await contract
        .connect(player1)
        .createGame("Jogo contra contrato", hashP1, { value: BET_AMOUNT });
      await attacker.joinGame(1, 1, { value: BET_AMOUNT });
      await contract.connect(player1).reveal(1, 0, nonceP1);

      const expectedPrize = BET_AMOUNT * 2n;
      expect(await contract.pendingWithdrawals(attackerAddress)).to.equal(
        expectedPrize
      );

      return {
        contract,
        attacker,
        attackerAddress,
        other,
        otherBet,
        expectedPrize,
      };
    }

    it("deve reverter completamente o saque quando a chamada reentrante propaga o erro", async function () {
      const { contract, attacker, attackerAddress, otherBet, expectedPrize } =
        await setupReentrancyScenario();

      const contractAddress = await contract.getAddress();
      const initialContractBalance = await ethers.provider.getBalance(
        contractAddress
      );
      expect(initialContractBalance).to.equal(otherBet + expectedPrize);

      // Sem try/catch no receive(): o revert de ReentrancyDetected faz a transferência falhar
      await expect(
        attacker.triggerWithdraw(false)
      ).to.be.revertedWithCustomError(contract, "EthTransferFailed");

      // Estado permanece íntegro após o revert
      expect(await ethers.provider.getBalance(contractAddress)).to.equal(
        initialContractBalance
      );
      expect(await contract.pendingWithdrawals(attackerAddress)).to.equal(
        expectedPrize
      );
    });

    it("deve bloquear a chamada reentrante com ReentrancyDetected e preservar fundos de outros jogadores", async function () {
      const { contract, attacker, attackerAddress, other, otherBet, expectedPrize } =
        await setupReentrancyScenario();

      const contractAddress = await contract.getAddress();

      // Com try/catch no receive(): captura o motivo exato do revert na reentrada
      await attacker.triggerWithdraw(true);

      expect(await attacker.reentryAttempted()).to.equal(true);
      expect(await attacker.reentrySucceeded()).to.equal(false);

      // Verifica que o erro retornado na chamada reentrante foi exatamente ReentrancyDetected()
      const expectedSelector = contract.interface.getError(
        "ReentrancyDetected"
      ).selector;
      expect(await attacker.lastRevertData()).to.equal(expectedSelector);

      // O contrato auxiliar recebeu apenas seu prêmio legítimo (1x) e os 5 ETH de 'other' seguem intactos
      expect(await ethers.provider.getBalance(attackerAddress)).to.equal(
        expectedPrize
      );
      expect(await ethers.provider.getBalance(contractAddress)).to.equal(
        otherBet
      );
      expect(await contract.pendingWithdrawals(attackerAddress)).to.equal(0n);

      // O outro jogador ainda consegue cancelar e sacar integralmente seus 5 ETH
      await contract.connect(other).cancelGame(0);
      await expect(contract.connect(other).withdraw()).to.changeEtherBalances(
        [contract, other],
        [-otherBet, otherBet]
      );
      expect(await ethers.provider.getBalance(contractAddress)).to.equal(0n);
    });
  });
});
