import os
import json
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeClassifier
from sklearn.metrics import classification_report, confusion_matrix

def prep_dados(caminho_pasta, endereco_hack="bc1qnk4"):
    dados_transacoes = []
    
    for nome_arquivo in os.listdir(caminho_pasta):
        caminho_completo = os.path.join(caminho_pasta, nome_arquivo)
        
        if os.path.isdir(caminho_completo):
            continue
            
        with open(caminho_completo, 'r', encoding='utf-8') as f:
            bloco = json.load(f)
            
        for tx in bloco.get('tx', []):
            fee = tx.get('fee', 0)
            weight = tx.get('weight', 0)
            size = tx.get('size', 0)
            vin_sz = tx.get('vin_sz', 0)
            vout_sz = tx.get('vout_sz', 0)
            
            valor_total_saida = sum(out.get('value', 0) for out in tx.get('out', []))
            
            is_hack = 0
            for out in tx.get('out', []):
                if out.get('addr') and endereco_hack in out.get('addr'):
                    is_hack = 1
                    break
                    
            dados_transacoes.append({
                'tx_hash': tx.get('hash'),
                'fee': fee,
                'weight': weight,
                'size': size,
                'vin_sz': vin_sz,
                'vout_sz': vout_sz,
                'valor_total_saida': valor_total_saida,
                'is_hack': is_hack
            })
                
    df = pd.DataFrame(dados_transacoes)
    return df

def treinar(df):
    features = ['fee', 'weight', 'size', 'vin_sz', 'vout_sz', 'valor_total_saida']
    X = df[features]
    y = df['is_hack']
    
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)
    
    clf = DecisionTreeClassifier(random_state=42, max_depth=5)
    clf.fit(X_train, y_train)
    
    y_pred = clf.predict(X_test)
    
    print("--- matriz de confusao ---")
    print(confusion_matrix(y_test, y_pred))
    print("\n--- relatorio de classificacao ---")
    print(classification_report(y_test, y_pred))
    
    return clf


if __name__ == "__main__":
    caminho_da_pasta = './blocos'

    print("extraindo transações e preparando o dataset...")
    dataset = prep_dados(caminho_da_pasta)
    print(f"dataset criado com {len(dataset)} transações.")

    print("\ntreinando modelo...")
    modelo = treinar(dataset)