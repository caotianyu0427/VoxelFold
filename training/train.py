"""Train the portable educational region estimator. No participant scans are used.

Usage: python train.py /path/to/labels_Neuromorphometrics.nii /path/to/weights.js
See NOTICE.md for noncommercial attribution and model limitations.
"""
import hashlib
from pathlib import Path
import sys
import numpy as np
import scipy.ndimage as nd
import torch
from torch import nn
import json

torch.set_num_threads(2)
torch.manual_seed(425)
rng = np.random.default_rng(425)
raw = Path(sys.argv[1]).read_bytes()
assert hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest() == 'd46d250a248b875743cc79cd0e8caf2594bcd696'
atlas = np.frombuffer(raw, np.uint8, offset=352).reshape(121, 145, 121)
# These coarse territories pool both hemispheres. Apply laterality after inference.
# Assign deep white matter to its closest labeled territory, not to a cortical tissue class.
groups = [
    [100,104,112,118,120,124,136,138,140,142,146,150,152,162,164,178,182,186,190,192,204],
    [106,148,166,168,174,176,194,198],
    [102,116,122,132,154,170,172,180,184,200,202,206],
    [108,114,128,134,144,156,160,196],
]
y = np.zeros_like(atlas)
for i, ids in enumerate(groups):
    y[np.isin(atlas//2*2,ids)] = i+1
y[np.isin(atlas,[23,30,31,32,36,37,47,48,55,56,57,58,59,60,61,62,63,64,69,75,76])] = 5
y[np.isin(atlas,[38,39,40,41,71,72,73])] = 6
y[atlas==35] = 7
y[np.isin(atlas,[49,50,51,52])] = 8
wm = np.isin(atlas,[44,45])
ind = nd.distance_transform_edt((y==0)|(y>5),return_distances=False,return_indices=True)
y[wm] = y[tuple(ind[:,wm])]
# Spatial normalization with the same foreground moments used at inference.
pts = np.column_stack(np.where(y>0))
xyz = (pts[:,::-1]-[60,84,48])*[1.5,-1.5,1.5]
target = y[y>0].astype(np.int64)-1
tissue = target!=7
c = xyz[tissue].mean(0)
s = xyz[tissue].std(0)
print('Center, SD',c,s,flush=True)
pos = (xyz-c)/s
pos[:,0] = abs(pos[:,0])
# Simulated dark-fluid contrast with partial volume, noise, WM variation and blur.
csf = (y==8)|(atlas==4)|(atlas==11)|(y==0)
patch = nd.gaussian_filter(csf.astype(float),1.2)[y>0]
val = np.where(csf[y>0],.2,np.where(wm[y>0],1.06,.96))
signal = rng.normal(val, .14)
local = 1-.79*patch+rng.normal(0,.085,len(val))
X = torch.tensor(np.column_stack([pos,signal-1,local-1]),dtype=torch.float32)
Y = torch.from_numpy(target)
net = nn.Sequential(nn.Linear(5,28),nn.ReLU(),nn.Linear(28,24),nn.ReLU(),nn.Linear(24,8))
opt = torch.optim.AdamW(net.parameters(), lr=.009)
lossfn = nn.CrossEntropyLoss(weight=torch.tensor([1.,1.,1.,1.,1.,1.12,1.35,2.]))
for k in range(2700):
    if k==1900: opt.param_groups[0]['lr']=.002
    at = torch.randint(0,len(X),(1024,))
    batch = X[at]+torch.randn(1024,5)*torch.tensor([.045,.055,.06,.055,.06])
    opt.zero_grad()
    loss=lossfn(net(batch),Y[at])
    loss.backward()
    opt.step()
with torch.no_grad():
    pred=net(X).argmax(1)
    print('Training atlas only. Not a patient accuracy estimate.')
    print('Agreement',float((pred==Y).float().mean()))
    for i in range(8):
        print(i+1,'Dice',float(2*((pred==i)&(Y==i)).sum()/((pred==i).sum()+(Y==i).sum())))
weights = [{'w':np.round(l.weight.detach().numpy().astype(float),6).flatten().tolist(),
            'b':np.round(l.bias.detach().numpy().astype(float),6).tolist()} for l in net if isinstance(l,nn.Linear)]
Path(sys.argv[2]).write_text('// Portable model. Noncommercial use. See NOTICE.md.\nconst VFWeights = '+json.dumps(weights,separators=(',',':'))+';\n')
