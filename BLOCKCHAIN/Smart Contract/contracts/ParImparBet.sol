// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title ParImparBet
 * @notice Contrato de apostas Par-Ímpar entre dois jogadores baseado no esquema Commit-Reveal.
 * @dev Autocontido, utilizando máquina de estados estrita, Pull Payment, padrão
 *      Checks-Effects-Interactions (CEI), proteção contra reentrância e prazo contra abandono.
 */
contract ParImparBet {
    // =========================================================================
    // Tipos e Estruturas
    // =========================================================================

    enum State {
        Open,
        Active,
        Finished,
        Cancelled
    }

    struct Game {
        address player1;
        uint8 choiceP1;
        uint8 choiceP2;
        bool revealed;
        State state;
        address player2;
        address winner;
        uint256 betAmount;
        uint256 revealDeadline;
        bytes32 commitHash;
        string description;
    }

    // =========================================================================
    // Constantes e Variáveis de Estado
    // =========================================================================

    /// @notice Prazo mínimo permitido para revelação (60 segundos).
    uint256 public constant MIN_REVEAL_TIMEOUT = 60;

    /// @notice Tempo disponível (em segundos) para o Jogador 1 revelar após entrada do Jogador 2.
    uint256 public immutable revealTimeout;

    /// @notice Identificador sequencial do próximo jogo.
    uint256 public nextGameId;

    /// @notice Registro de jogos criados indexados por gameId.
    mapping(uint256 => Game) public games;

    /// @notice Saldos disponíveis para saque via padrão Pull Payment.
    mapping(address => uint256) public pendingWithdrawals;

    // Estados internos da trava de reentrância (padrão 1 / 2 para eficiência de gas)
    uint256 private constant _NOT_ENTERED = 1;
    uint256 private constant _ENTERED = 2;
    uint256 private _reentrancyStatus;

    // =========================================================================
    // Eventos
    // =========================================================================

    event GameCreated(
        uint256 indexed gameId,
        address indexed player1,
        uint256 betAmount,
        bytes32 commitHash,
        string description
    );

    event GameJoined(
        uint256 indexed gameId,
        address indexed player2,
        uint8 choiceP2,
        uint256 revealDeadline
    );

    event GameRevealed(
        uint256 indexed gameId,
        address indexed winner,
        uint8 choiceP1,
        uint8 choiceP2,
        uint256 prize
    );

    event TimeoutClaimed(
        uint256 indexed gameId,
        address indexed winner,
        uint256 prize
    );

    event GameCancelled(
        uint256 indexed gameId,
        address indexed player1,
        uint256 refundedAmount
    );

    event Withdrawn(address indexed beneficiary, uint256 amount);

    // =========================================================================
    // Erros Personalizados
    // =========================================================================

    error RevealTimeoutTooShort(uint256 provided, uint256 minimum);
    error InvalidBetAmount();
    error InvalidCommitHash();
    error InvalidChoice(uint8 choice);
    error GameNotFound(uint256 gameId);
    error InvalidGameState(uint256 gameId, State current, State expected);
    error CannotPlayAgainstSelf();
    error IncorrectBetValue(uint256 sent, uint256 required);
    error UnauthorizedCaller(address caller, address expected);
    error RevealDeadlinePassed(uint256 currentTimestamp, uint256 deadline);
    error RevealDeadlineNotReached(uint256 currentTimestamp, uint256 deadline);
    error InvalidReveal();
    error NothingToWithdraw();
    error EthTransferFailed();
    error ReentrancyDetected();
    error DirectEthNotAllowed();

    // =========================================================================
    // Modifiers
    // =========================================================================

    modifier nonReentrant() {
        if (_reentrancyStatus == _ENTERED) {
            revert ReentrancyDetected();
        }
        _reentrancyStatus = _ENTERED;
        _;
        _reentrancyStatus = _NOT_ENTERED;
    }

    modifier gameExists(uint256 gameId) {
        if (gameId >= nextGameId) {
            revert GameNotFound(gameId);
        }
        _;
    }

    // =========================================================================
    // Construtor
    // =========================================================================

    /**
     * @param _revealTimeout Prazo de revelação em segundos (mínimo 60s).
     */
    constructor(uint256 _revealTimeout) {
        if (_revealTimeout < MIN_REVEAL_TIMEOUT) {
            revert RevealTimeoutTooShort(_revealTimeout, MIN_REVEAL_TIMEOUT);
        }
        revealTimeout = _revealTimeout;
        _reentrancyStatus = _NOT_ENTERED;
    }

    // =========================================================================
    // Funções Externas - Ciclo de Vida da Aposta
    // =========================================================================

    /**
     * @notice Fase 1: Cria um novo jogo de Par-Ímpar com commit oculto do Jogador 1.
     * @param description Descrição legível da aposta.
     * @param commitHash Hash gerado via computeCommitHash(choice, nonce, msg.sender).
     * @return gameId Identificador único do jogo criado.
     */
    function createGame(
        string calldata description,
        bytes32 commitHash
    ) external payable returns (uint256 gameId) {
        if (msg.value == 0) {
            revert InvalidBetAmount();
        }
        if (commitHash == bytes32(0)) {
            revert InvalidCommitHash();
        }

        gameId = nextGameId++;

        Game storage game = games[gameId];
        game.player1 = msg.sender;
        game.betAmount = msg.value;
        game.commitHash = commitHash;
        game.state = State.Open;
        game.description = description;

        emit GameCreated(gameId, msg.sender, msg.value, commitHash, description);
    }

    /**
     * @notice Fase 2: Permite que um segundo jogador entre em um jogo aberto.
     * @param gameId Identificador do jogo.
     * @param choice Bit escolhido pelo Jogador 2 (0 ou 1).
     */
    function joinGame(
        uint256 gameId,
        uint8 choice
    ) external payable gameExists(gameId) {
        Game storage game = games[gameId];

        if (game.state != State.Open) {
            revert InvalidGameState(gameId, game.state, State.Open);
        }
        if (msg.sender == game.player1) {
            revert CannotPlayAgainstSelf();
        }
        if (msg.value != game.betAmount) {
            revert IncorrectBetValue(msg.value, game.betAmount);
        }
        if (choice > 1) {
            revert InvalidChoice(choice);
        }

        uint256 deadline = block.timestamp + revealTimeout;

        game.player2 = msg.sender;
        game.choiceP2 = choice;
        game.revealDeadline = deadline;
        game.state = State.Active;

        emit GameJoined(gameId, msg.sender, choice, deadline);
    }

    /**
     * @notice Fase 3: O Jogador 1 revela seu bit e nonce dentro do prazo para definir o vencedor.
     * @dev Se (choiceP1 + choiceP2) % 2 == 0, o Jogador 1 vence; caso contrário, vence o Jogador 2.
     *      O prêmio é apenas creditado em pendingWithdrawals (Pull Payment).
     * @param gameId Identificador do jogo.
     * @param choice Bit originalmente comprometido pelo Jogador 1 (0 ou 1).
     * @param nonce Segredo aleatório de 32 bytes usado no commit.
     */
    function reveal(
        uint256 gameId,
        uint8 choice,
        bytes32 nonce
    ) external gameExists(gameId) {
        Game storage game = games[gameId];

        if (game.state != State.Active) {
            revert InvalidGameState(gameId, game.state, State.Active);
        }
        if (msg.sender != game.player1) {
            revert UnauthorizedCaller(msg.sender, game.player1);
        }
        if (block.timestamp > game.revealDeadline) {
            revert RevealDeadlinePassed(block.timestamp, game.revealDeadline);
        }
        if (choice > 1) {
            revert InvalidChoice(choice);
        }

        bytes32 computedHash = computeCommitHash(choice, nonce, msg.sender);
        if (computedHash != game.commitHash) {
            revert InvalidReveal();
        }

        address winner = ((uint256(choice) + uint256(game.choiceP2)) % 2 == 0)
            ? game.player1
            : game.player2;
        uint256 prize = game.betAmount * 2;

        game.choiceP1 = choice;
        game.revealed = true;
        game.winner = winner;
        game.state = State.Finished;

        pendingWithdrawals[winner] += prize;

        emit GameRevealed(gameId, winner, choice, game.choiceP2, prize);
    }

    /**
     * @notice Permite ao Jogador 2 reivindicar o prêmio total caso o Jogador 1 abandone a revelação.
     * @param gameId Identificador do jogo.
     */
    function claimTimeout(uint256 gameId) external gameExists(gameId) {
        Game storage game = games[gameId];

        if (game.state != State.Active) {
            revert InvalidGameState(gameId, game.state, State.Active);
        }
        if (msg.sender != game.player2) {
            revert UnauthorizedCaller(msg.sender, game.player2);
        }
        if (block.timestamp <= game.revealDeadline) {
            revert RevealDeadlineNotReached(block.timestamp, game.revealDeadline);
        }

        uint256 prize = game.betAmount * 2;

        game.winner = game.player2;
        game.state = State.Finished;

        pendingWithdrawals[game.player2] += prize;

        emit TimeoutClaimed(gameId, game.player2, prize);
    }

    /**
     * @notice Permite ao Jogador 1 cancelar um jogo aberto (antes de outro jogador entrar).
     * @param gameId Identificador do jogo.
     */
    function cancelGame(uint256 gameId) external gameExists(gameId) {
        Game storage game = games[gameId];

        if (game.state != State.Open) {
            revert InvalidGameState(gameId, game.state, State.Open);
        }
        if (msg.sender != game.player1) {
            revert UnauthorizedCaller(msg.sender, game.player1);
        }

        uint256 refund = game.betAmount;

        game.state = State.Cancelled;
        pendingWithdrawals[game.player1] += refund;

        emit GameCancelled(gameId, game.player1, refund);
    }

    /**
     * @notice Realiza o saque do saldo acumulado pelo chamador seguindo CEI e proteção nonReentrant.
     */
    function withdraw() external nonReentrant {
        // Checks
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) {
            revert NothingToWithdraw();
        }

        // Effects
        pendingWithdrawals[msg.sender] = 0;
        emit Withdrawn(msg.sender, amount);

        // Interactions
        (bool success, ) = payable(msg.sender).call{value: amount}("");
        if (!success) {
            revert EthTransferFailed();
        }
    }

    // =========================================================================
    // Funções Auxiliares e de Leitura
    // =========================================================================

    /**
     * @notice Calcula o hash do commit para o esquema Commit-Reveal.
     * @param choice Bit escolhido (0 ou 1).
     * @param nonce Segredo aleatório de 32 bytes.
     * @param player Endereço do Jogador 1.
     * @return Hash keccak256(abi.encodePacked(choice, nonce, player)).
     */
    function computeCommitHash(
        uint8 choice,
        bytes32 nonce,
        address player
    ) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(choice, nonce, player));
    }

    /**
     * @notice Retorna todos os dados de um jogo existente.
     * @param gameId Identificador do jogo.
     * @return Estrutura Game completa.
     */
    function getGame(
        uint256 gameId
    ) external view gameExists(gameId) returns (Game memory) {
        return games[gameId];
    }

    // =========================================================================
    // Proteção contra Envio Acidental de ETH
    // =========================================================================

    receive() external payable {
        revert DirectEthNotAllowed();
    }

    fallback() external payable {
        revert DirectEthNotAllowed();
    }
}
