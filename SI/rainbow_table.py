import hashlib
import urllib.request
import random
import time

def myHash(s):
    hash_object = hashlib.sha256()
    hash_object.update(b"GBC083")
    hash_object.update(s.encode('utf-8'))
    return hash_object.hexdigest()

def load_diceware():
    print("baixando lista do diceware...")
    url = "https://theworld.com/~reinhold/diceware.wordlist.asc"
    response = urllib.request.urlopen(url)
    words = []
    for line in response:
        line = line.decode('utf-8').strip()
        if not line or '-' in line or 'Wordlist' in line:
            continue
        parts = line.split()
        if len(parts) == 2 and parts[0].isdigit():
            words.append(parts[1])
    print(f"lista carregada com {len(words)} palavras")
    return words

def get_password(index, words, tamanho_senha=1):
    base = len(words)
    pwd = []
    for _ in range(tamanho_senha):
        pwd.append(words[index % base])
        index //= base
    return "-".join(pwd) 

def reduce_hash(h_hex, color, num_passwords, words, tamanho_senha=1):
    h_int = int(h_hex, 16)
    index = (h_int + color) % num_passwords
    return get_password(index, words, tamanho_senha)

def generate_rainbow_table(H, W, words, tamanho_senha=1):
    num_passwords = len(words) ** tamanho_senha
    table = {}
    
    print(f"\ngerando rainbow table (altura={H}, largura={W})...")
    start_time = time.time()
    
    for i in range(H):
        start_idx = random.randint(0, num_passwords - 1)
        start_pw = get_password(start_idx, words, tamanho_senha)
        
        current_pw = start_pw
        for color in range(W):
            h = myHash(current_pw)
            current_pw = reduce_hash(h, color, num_passwords, words, tamanho_senha)
            
        if current_pw not in table:
            table[current_pw] = start_pw
            
    end_time = time.time()
    print(f"tabela gerada em {end_time - start_time:.2f} segundos")
    print(f"tamanho real da tabela (sem colisões no final): {len(table)} entradas")
    return table

def crack_hash(target_hash, table, W, words, tamanho_senha=1):
    num_passwords = len(words) ** tamanho_senha
    
    for start_color in range(W - 1, -1, -1):
        current_pw = reduce_hash(target_hash, start_color, num_passwords, words, tamanho_senha)
        
        for color in range(start_color + 1, W):
            h = myHash(current_pw)
            current_pw = reduce_hash(h, color, num_passwords, words, tamanho_senha)
            
        if current_pw in table:
            start_pw = table[current_pw]
            test_pw = start_pw
            
            for color in range(W):
                test_h = myHash(test_pw)
                if test_h == target_hash:
                    return test_pw 
                test_pw = reduce_hash(test_h, color, num_passwords, words, tamanho_senha)
                
    return None 

def run_tests():
    words = load_diceware()
    
    TAMANHO_SENHA = 1 
    W = 1000  
    H = 5000 
    
    num_passwords = len(words) ** TAMANHO_SENHA
    print(f"espaço total de senhas possiveis: {num_passwords}")
    
    rt = generate_rainbow_table(H, W, words, TAMANHO_SENHA)
    
    qtd_testes = 100
    sucessos = 0
    print(f"\nrealizando {qtd_testes} testes aleatorios de quebra...")
    
    start_test_time = time.time()
    for _ in range(qtd_testes):
        senha_alvo = get_password(random.randint(0, num_passwords - 1), words, TAMANHO_SENHA)
        hash_alvo = myHash(senha_alvo)
        
        senha_quebrada = crack_hash(hash_alvo, rt, W, words, TAMANHO_SENHA)
        if senha_quebrada == senha_alvo:
            sucessos += 1
            
    end_test_time = time.time()
    
    print("\n--- resultado ---")
    print(f"taxa de sucesso: {(sucessos/qtd_testes)*100:.2f}% ({sucessos}/{qtd_testes})")
    print(f"tempo medio por quebra: {(end_test_time - start_test_time)/qtd_testes:.4f} segundos")
    print("---------------------------------")

if __name__ == "__main__":
    run_tests()