import json
import numpy as np
import math
from collections import Counter, defaultdict
import os

TARGET_ADDRESS = "bc1qnk4zh9qcnap2mycp56qjrgza3cc8ylrh8fecp0"

def calcular_gini(array):
    array = np.array(array, dtype=np.float64)
    array = np.sort(array)
    n = array.shape[0]
    if n == 0: return 0.0
    index = np.arange(1, n + 1)
    return ((np.sum((2 * index - n  - 1) * array)) / (n * np.sum(array)))

def calcular_benford(valores):
    primeiros_digitos = [int(str(v)[0]) for v in valores if v > 0]
    contagem = Counter(primeiros_digitos)
    total = len(primeiros_digitos)
    
    if total == 0: return {}, {}
    
    dist_real = {d: (contagem.get(d, 0) / total) for d in range(1, 10)}
    dist_teorica = {d: math.log10(1 + 1/d) for d in range(1, 10)}
    
    return dist_real, dist_teorica

def analisar_blocos(diretorio_blocos):
    valor_total_roubado = 0
    utxos_roubados = 0
    vitimas = defaultdict(int) 
    valores_utxos = [] 

    for arquivo in os.listdir(diretorio_blocos):
        caminho_arquivo = os.path.join(diretorio_blocos, arquivo)
        
        if not os.path.isfile(caminho_arquivo):
            continue
            
        with open(caminho_arquivo, 'r', encoding='utf-8') as f:
            try:
                dados_bloco = json.load(f)
            except json.JSONDecodeError:
                continue

            transacoes = dados_bloco.get('tx', [])
            
            for tx in transacoes:
                enviou_para_hacker = False
                for output in tx.get('out', []):
                    if output.get('addr') == TARGET_ADDRESS:
                        enviou_para_hacker = True
                        break
                
                if enviou_para_hacker:
                    for inp in tx.get('inputs', []):
                        prev_out = inp.get('prev_out')
                        if prev_out and 'addr' in prev_out and 'value' in prev_out:
                            addr_vitima = prev_out['addr']
                            valor_roubado = prev_out['value']
                            
                            valor_total_roubado += valor_roubado
                            utxos_roubados += 1
                            vitimas[addr_vitima] += valor_roubado
                            valores_utxos.append(valor_roubado)

    qtd_enderecos_vitimas = len(vitimas)
    gini_populacao = calcular_gini(list(vitimas.values()))
    benford_real, benford_teorico = calcular_benford(valores_utxos)

    print("--- relatorio coldcard ---")
    print(f"valor total roubado: {valor_total_roubado}")
    print(f"quantidade de utxos: {utxos_roubados}")
    print(f"quantidade de enderecos: {qtd_enderecos_vitimas}")
    print(f"indice de gini da populacao roubada: {gini_populacao:.4f}")
    
    print("\n--- lei de benford ---")
    print(f"{'digito':<8} | {'real (%)':<12} | {'esperado (%)':<12}")
    for d in range(1, 10):
        real_pct = benford_real.get(d, 0) * 100
        esperado_pct = benford_teorico.get(d, 0) * 100
        print(f"{d:<8} | {real_pct:>9.2f}% | {esperado_pct:>9.2f}%")


if __name__ == "__main__":
    analisar_blocos('./blocos')