import os
import json
import pandas as pd
import numpy as np
import networkx as nx
import matplotlib.pyplot as plt
import seaborn as sns
from sklearn.preprocessing import StandardScaler
from sklearn.cluster import KMeans, DBSCAN
from sklearn.decomposition import PCA

def extrair_dados(path):
    features = []
    no = [] # Lista de tuplas (origem, destino, valor)
    
    for file in os.listdir(path):
        end_target = file.split('.')[0] # remove extensao
        filepath = os.path.join(path, file)
        
        with open(filepath, 'r', encoding='utf-8') as f:
            data = json.load(f)
            
        transacoes = data.get('transactions', [])
        
        total_recebido = 0
        total_enviado = 0
        enderecos = set()
        fees = []
        
        for tx in transacoes:
            fees.append(tx.get('fee', 0))
            
            # analisa quem enviou os fundos
            for vin in tx.get('inputs', []):
                in_end = vin.get('address')
                val = vin.get('value', 0)
                
                if in_end == end_target:
                    total_enviado += val
                elif in_end:
                    enderecos.add(in_end)
                    no.append((in_end, end_target, val))
                    
            # analisa para quem os fundos foram
            for vout in tx.get('outputs', []):
                out_end = vout.get('address')
                val = vout.get('value', 0)
                
                if out_end == end_target:
                    total_recebido += val
                elif out_end:
                    enderecos.add(out_end)
                    no.append((end_target, out_end, val))
        
        features.append({
            'address': end_target,
            'num_transactions': len(transacoes),
            'total_received_btc': total_recebido / 1e8, # convertendo aatoshi para btc
            'total_sent_btc': total_enviado / 1e8,
            'balance_btc': (total_recebido - total_enviado) / 1e8,
            'avg_fee_satoshi': np.mean(fees) if fees else 0,
            'unique_interactions': len(enderecos) # grau do no
        })
        
    return pd.DataFrame(features), no

if __name__ == "__main__":
    pasta_enderecos = './ENDERECOS' 
    df_features, tx_edges = extrair_dados(pasta_enderecos)

    feature_cols = ['num_transactions', 'total_received_btc', 'total_sent_btc', 
                    'balance_btc', 'avg_fee_satoshi', 'unique_interactions']

    # padronização dos dados 
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(df_features[feature_cols])

    # k-means
    kmeans = KMeans(n_clusters=3, random_state=42, n_init=10)
    df_features['Cluster_KMeans'] = kmeans.fit_predict(X_scaled)

    # dbscan
    dbscan = DBSCAN(eps=1.5, min_samples=3)
    df_features['Cluster_DBSCAN'] = dbscan.fit_predict(X_scaled)

    # reduzir para 2d - melhor visualização
    pca = PCA(n_components=2)
    X_pca = pca.fit_transform(X_scaled)
    df_features['PCA1'] = X_pca[:, 0]
    df_features['PCA2'] = X_pca[:, 1]

    fig, ax = plt.subplots(1, 2, figsize=(16, 6))

    sns.scatterplot(data=df_features, x='PCA1', y='PCA2', hue='Cluster_KMeans', palette='viridis', ax=ax[0])
    ax[0].set_title('clusterização K-Means')

    sns.scatterplot(data=df_features, x='PCA1', y='PCA2', hue='Cluster_DBSCAN', palette='Set1', ax=ax[1])
    ax[1].set_title('clusterização DBSCAN')

    plt.show()

    print("\n--- medias financeiras por cluster (k-means) ---")
    display_cols = feature_cols + ['Cluster_KMeans']
    print(df_features[display_cols].groupby('Cluster_KMeans').mean())

    # grafo direcionado
    G = nx.DiGraph()
    for src, dst, val in tx_edges:
        if G.has_edge(src, dst):
            G[src][dst]['weight'] += val
        else:
            G.add_edge(src, dst, weight=val)

    print(f"\ngrafo gerado: {G.number_of_nodes()} nos e {G.number_of_edges()} arestas.")

    # subgrafo - filtrando nos com grau muito baixo 
    core_nodes = [node for node, degree in dict(G.degree()).items() if degree > 2]
    G_sub = G.subgraph(core_nodes)

    plt.figure(figsize=(12, 12))
    pos = nx.spring_layout(G_sub, k=0.5, iterations=50)

    # tamanho do no baseado na importancia na rede
    pr = nx.pagerank(G_sub)
    node_sizes = [pr[node] * 50000 for node in G_sub.nodes()]

    nx.draw_networkx_nodes(G_sub, pos, node_size=node_sizes, node_color='skyblue', alpha=0.7)
    nx.draw_networkx_edges(G_sub, pos, arrowstyle='->', arrowsize=10, edge_color='gray', alpha=0.5)
    labels = {node: node[:6]+"..." for node in G_sub.nodes() if node in df_features['address'].values}
    nx.draw_networkx_labels(G_sub, pos, labels, font_size=8)

    plt.title("grafo de transações")
    plt.axis('off')
    plt.show()