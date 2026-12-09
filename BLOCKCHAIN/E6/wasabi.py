import json
from itertools import combinations

def inferir_donos(caminho_arquivo, limite_entradas=4, max_multiplos=3):
    with open(caminho_arquivo, 'r', encoding='utf-8') as f:
        tx_data = json.load(f)

    entradas = []
    for idx, vin in enumerate(tx_data.get('inputs', [])):
        prev = vin.get('prev_out', {})
        if prev.get('value', 0) > 0:
            entradas.append({
                'indice': idx, 
                'valor': prev['value'], 
                'endereco': prev.get('addr', 'Desconhecido')
            })
            
    alvos_dict = {}
    for idx, vout in enumerate(tx_data.get('out', [])):
        if vout.get('value', 0) > 0:
            saida_valor = vout['value']
            saida_endereco = vout.get('addr', 'Desconhecido')
            
            for m in range(1, max_multiplos + 1):
                alvo = saida_valor * m
                if alvo not in alvos_dict:
                    alvos_dict[alvo] = []
                alvos_dict[alvo].append({
                    'endereco_destino': saida_endereco,
                    'valor_base': saida_valor,
                    'multiplo': m
                })

    entradas_utilizadas = set()
    resultados = []

    for tamanho in range(1, limite_entradas + 1):
        for combo in combinations(entradas, tamanho):
            
            if any(item['indice'] in entradas_utilizadas for item in combo):
                continue
                
            soma = sum(item['valor'] for item in combo)
            
            if soma in alvos_dict and len(alvos_dict[soma]) > 0:
                destino_match = alvos_dict[soma].pop(0) 
                
                resultados.append({
                    'dono_saida_endereco': destino_match['endereco_destino'],
                    'valor_saida_base': destino_match['valor_base'],
                    'multiplo': destino_match['multiplo'],
                    'soma_total': soma,
                    'entradas_origem': combo
                })
                
                for item in combo:
                    entradas_utilizadas.add(item['indice'])

    return resultados


nome_arquivo = 'TXS/0a7bda1084cdd9115c349e03b530852f38b0386996271b1c0a91b5ca02c3608a'

agrupamentos = inferir_donos(nome_arquivo, limite_entradas=4)

for i, grupo in enumerate(agrupamentos):
    print(f"\ndono {i+1} - destino: {grupo['dono_saida_endereco']}")
    print(f"alvo atingido: {grupo['soma_total']} sats")
    for entrada in grupo['entradas_origem']:
        print(f"  - valor: {entrada['valor']} | endereço: {entrada['endereco']}")