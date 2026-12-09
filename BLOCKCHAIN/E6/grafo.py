import json
import networkx as nx
import matplotlib.pyplot as plt

PATH = 'TXS/0a7bda1084cdd9115c349e03b530852f38b0386996271b1c0a91b5ca02c3608a'

def plotar_transacao():
    print(f"lendo o arquivo: {PATH}")
    
    with open(PATH, 'r', encoding='utf-8') as f:
        data = json.load(f)
        
    inputs = list(set([vin['prev_out']['addr'] for vin in data.get('inputs', []) if 'prev_out' in vin and 'addr' in vin['prev_out']]))
    outputs = list(set([vout['addr'] for vout in data.get('out', []) if 'addr' in vout]))
    

    h1_graph = nx.Graph()
    for i in range(len(inputs)):
        h1_graph.add_node(inputs[i])
        for j in range(i + 1, len(inputs)):
            h1_graph.add_edge(inputs[i], inputs[j])


    G_before = nx.DiGraph()
    G_after = nx.DiGraph()

    for inp in inputs:
        for out in outputs:
            G_before.add_edge(inp, out)

    for out in outputs:
        G_after.add_edge("cluster_h1", out)

    print(f"grafo antes: {G_before.number_of_edges()} arestas.")
    print(f"grafo depois: {G_after.number_of_edges()} arestas.")

    print("calculando...")
    fig, axes = plt.subplots(1, 2, figsize=(16, 8), facecolor='#111111') 
    
    pos_before = nx.spring_layout(G_before, iterations=10, seed=42)
    nx.draw(G_before, pos_before, ax=axes[0], 
            node_size=15, 
            node_color='#3498db', 
            edge_color='#555555', 
            width=0.05,        
            alpha=0.3,         
            arrows=False,      
            with_labels=False)
    axes[0].set_title(f"antes\n{G_before.number_of_edges()} arestas", color='white', fontsize=14)
    axes[0].set_facecolor('#111111')

    pos_after = nx.spring_layout(G_after, iterations=20, seed=42)
    node_colors = ['#2ecc71' if node == "cluster_h1" else '#e74c3c' for node in G_after.nodes()]
    node_sizes = [300 if node == "cluster_h1" else 20 for node in G_after.nodes()]
    
    nx.draw(G_after, pos_after, ax=axes[1], 
            node_size=node_sizes, 
            node_color=node_colors, 
            edge_color='#888888', 
            width=0.5, 
            alpha=0.7, 
            arrows=True, 
            with_labels=False)
    axes[1].set_title(f"apos clusterização h1\n{G_after.number_of_edges()} arestas", color='white', fontsize=14)
    axes[1].set_facecolor('#111111')

    plt.tight_layout()
    plt.show()

if __name__ == "__main__":
    plotar_transacao()