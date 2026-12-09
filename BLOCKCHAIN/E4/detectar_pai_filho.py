import os
import json
import glob
from typing import Dict, Any

def analisar_bloco_cpfp(caminho_arquivo: str) -> Dict[str, Any]:
    with open(caminho_arquivo, 'r', encoding='utf-8') as f:
        bloco = json.load(f)

    transacoes = bloco.get("tx", [])
    if not transacoes:
        return {"erro": "Nenhuma transação encontrada no bloco."}

    mapa_tx = {}
    for tx in transacoes:
        tx_idx = tx.get("tx_index")
        weight = tx.get("weight", 0)
        fee = tx.get("fee", 0)
        mapa_tx[tx_idx] = {
            "hash": tx.get("hash"),
            "fee": fee,
            "weight": weight,
            "rate": fee / weight if weight > 0 else 0
        }

    pares_cpfp = []
    for tx in transacoes[1:]:
        filho_fee = tx.get("fee", 0)
        filho_weight = tx.get("weight", 0)
        filho_rate = filho_fee / filho_weight if filho_weight > 0 else 0
        
        inputs = tx.get("inputs", [])
        for entrada in inputs:
            prev_out = entrada.get("prev_out", {})
            if not prev_out:
                continue
            pai_idx = prev_out.get("tx_index")
            
            if pai_idx in mapa_tx:
                pai_info = mapa_tx[pai_idx]
                if filho_rate > pai_info["rate"]:
                    pares_cpfp.append({
                        "pai_hash": pai_info["hash"],
                        "filho_hash": tx.get("hash"),
                        "taxa_pai_sat_wu": round(pai_info["rate"], 2),
                        "taxa_filho_sat_wu": round(filho_rate, 2),
                        "fee_pai": pai_info["fee"],
                        "fee_filho": filho_fee,
                        "valor_utxo_consumido": prev_out.get("value", 0),
                        "endereco_utxo_consumido": prev_out.get("addr", "Desconhecido")
                    })
                    
    total_tx = len(transacoes)
    total_cpfp = len(pares_cpfp)
    return {
        "resumo_estatistico": {
            "total_transacoes_bloco": total_tx,
            "total_relacionamentos_cpfp": total_cpfp,
        },
        "detalhes_pares_cpfp": pares_cpfp
    }

def processar_dir(dir: str):
    
    arquivos = glob.glob(os.path.join(dir, "*"))
    arquivos = [f for f in arquivos if os.path.isfile(f) and not f.endswith('.py') and not f.endswith('.json_out')]

    estatisticas = {
        "blocos_processados": 0,
        "total_txs_analisadas": 0,
        "total_cpfps_encontrados": 0,
        "todas_ocorrencias": []
    }
    
    for arquivo in arquivos:
        resultado = analisar_bloco_cpfp(arquivo)
        if "erro" not in resultado:
            resumo = resultado["resumo_estatistico"]
            estatisticas["blocos_processados"] += 1
            estatisticas["total_txs_analisadas"] += resumo["total_transacoes_bloco"]
            estatisticas["total_cpfps_encontrados"] += resumo["total_relacionamentos_cpfp"]
            estatisticas["todas_ocorrencias"].extend(resultado["detalhes_pares_cpfp"])
            
    freq = 0
    if estatisticas["total_txs_analisadas"] > 0:
        freq = (estatisticas["total_cpfps_encontrados"] / estatisticas["total_txs_analisadas"]) * 100
        
    print("\n--- resultados ---")
    print(f"blocos lidos: {estatisticas['blocos_processados']}")
    print(f"total de transações: {estatisticas['total_txs_analisadas']}")
    print(f"pares filho paga pai: {estatisticas['total_cpfps_encontrados']}")
    print(f"frequncia de filho paga pai: {freq:.4f}%")

    print("\n--- primeiros 3 filho paga pai encontrados ---")
    primeiros_cpfp = estatisticas["todas_ocorrencias"][:3]
    for i, cpfp in enumerate(primeiros_cpfp):
        endereco = cpfp.get('endereco_utxo_consumido', 'N/A')
        tx_pai = cpfp.get('pai_hash', 'N/A')
        print(f"{i + 1}. endereço: {endereco}")
        print(f"   hash pai: {tx_pai}")

if __name__ == '__main__':
    PASTA_BLOCOS = "./blocos" 
    
    processar_dir(PASTA_BLOCOS)