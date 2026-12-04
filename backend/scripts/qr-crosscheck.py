"""Verifikasi silang encoder QR (src/qr.ts) dengan dekoder INDEPENDEN (OpenCV QRCodeDetector).

Pemakaian (dari backend/):  npx tsx scripts/qr-crosscheck.ts | python -I scripts/qr-crosscheck.py
Masukan: JSON Lines {"text": ..., "size": n, "rows": ["0101..", ...]}. Keluaran: PASS/FAIL per kasus, exit 1 bila ada FAIL.
Data uji SINTETIS (rahasia acak sekali pakai), tidak pernah rahasia nyata.
"""
import json
import sys

import cv2
import numpy as np

fails = 0
n = 0
detectors = [cv2.QRCodeDetector(), cv2.QRCodeDetectorAruco()]  # dua detektor OpenCV; lulus bila salah satu mendekode PERSIS
for line in sys.stdin.buffer.read().decode("utf-8").splitlines():
    line = line.strip()
    if not line:
        continue
    case = json.loads(line)
    n += 1
    m = np.array([[0 if c == "1" else 255 for c in r] for r in case["rows"]], dtype=np.uint8)
    m = np.pad(m, 4, constant_values=255)
    img = cv2.resize(m, (m.shape[1] * 8, m.shape[0] * 8), interpolation=cv2.INTER_NEAREST)
    got = [d.detectAndDecode(img)[0] for d in detectors]
    ok = case["text"] in got
    fails += 0 if ok else 1
    print(("PASS" if ok else "FAIL"), "v%d" % case["version"], "mask%d" % case["mask"], "len=%d" % len(case["text"].encode("utf8")), "decoders=%d/2" % sum(g == case["text"] for g in got))
print("TOTAL %d, FAIL %d" % (n, fails))
sys.exit(1 if fails or n == 0 else 0)
