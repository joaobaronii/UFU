import random
from datetime import datetime

N = 115792089237316195423570985008687907852837564279074904382605163141518161494337

c1 = 17574914162398755519845112831929872204794539148722560696530206738132537352309
r1 = 63702942183361152324349542819753229638304952016842535130701509206274961205200

c2 = 114394360644184457979898691066605911217074940116193361021583715765885654775545
r2 = 9307637531528717922211193650645999199252047737686460977332255290062646194943

dt_str = "2026-09-23 23:26:33"
dt_base = datetime.strptime(dt_str, "%Y-%m-%d %H:%M:%S")

base_ts = int(dt_base.timestamp())

janela_busca = 14 * 3600
ts_inicio = base_ts - janela_busca
ts_fim = base_ts + janela_busca

c1_inv = pow(c1, -1, N)

encontrado = False

for ts1 in range(ts_inicio, ts_fim):
    random.seed(ts1)
    alpha1_cand = random.getrandbits(250)
    
    sk_cand = ((alpha1_cand - r1) * c1_inv) % N
    
    for ts2 in range(ts1, ts1 + 60): 
        random.seed(ts2)
        alpha2_cand = random.getrandbits(250)
        
        r2_calc = (alpha2_cand - c2 * sk_cand) % N
        
        if r2_calc == r2:
            print(f"SK = {sk_cand}")
            encontrado = True
            break
            
    if encontrado:
        break

if not encontrado:
    print("\nNão foi possível encontrar a chave.")