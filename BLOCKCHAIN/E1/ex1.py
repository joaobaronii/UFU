from py_ecc.secp256k1 import secp256k1
import random
from datetime import datetime, timedelta

pk_alvo = (
    109406275515507847258077495698865554479234815675118879924707993547930533500352,
    40753420948420416814450900739928784816122565151273253896471439870288961392299
)

data_inicio = datetime(2026, 9, 16) 
data_fim = data_inicio + timedelta(days=7) 

timestamp_inicio = int(data_inicio.timestamp())
timestamp_fim = int(data_fim.timestamp())

for ts in range(timestamp_inicio, timestamp_fim):
    random.seed(ts)
    
    sk_tentativa = random.getrandbits(250)
    
    pk_tentativa = secp256k1.multiply(secp256k1.G, sk_tentativa)
    
    if pk_tentativa == pk_alvo:
        print("\Chave encontrada")
        print(f"SK: {sk_tentativa}")
        break
else:
    print("\nChave não encontrada")