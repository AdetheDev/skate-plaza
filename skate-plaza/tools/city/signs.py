import cv2, numpy as np, os
for i in ('lagos','newyork'):
    a=cv2.imread(f'/home/claude/signs/{i}.png').astype(np.float32); H,W=a.shape[:2]; r=np.random.default_rng(3)
    n=sum(cv2.resize(r.random((H//s,W//s)).astype(np.float32),(W,H),interpolation=cv2.INTER_CUBIC)*k for s,k in((96,.5),(24,.3),(6,.2)))
    a*= (.78+.3*n)[...,None]; chip=(cv2.resize(r.random((H//4,W//4)).astype(np.float32),(W,H),interpolation=cv2.INTER_CUBIC)*n)>.62
    a[chip]=a[chip]*.35+np.array([70,85,95])*.65
    cv2.imwrite(f'/home/claude/skate-plaza/public/assets/{i}/signs.webp',np.clip(a,0,255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,84])
