# Lê de volta, com o OpenCV, os QR gerados pelo painel/qr.js (usado por test/qr.test.js).
# Entrada: JSON [{t, m: ["0101..."]}]. Saída: uma linha por caso, "ok" ou o que leu.
import json, sys
import numpy as np, cv2

dets = [cv2.QRCodeDetector(), cv2.QRCodeDetectorAruco()]
for caso in json.load(open(sys.argv[1])):
    m = np.array([[int(c) for c in linha] for linha in caso['m']], dtype=np.uint8)
    base = np.pad(np.where(m == 1, 0, 255).astype(np.uint8), 4, constant_values=255)
    lido = ''
    for escala in (8, 5, 11):
        img = cv2.resize(base, None, fx=escala, fy=escala, interpolation=cv2.INTER_NEAREST)
        for d in dets:
            lido = d.detectAndDecode(img)[0]
            if lido: break
        if lido: break
    print('ok' if lido == caso['t'] else 'leu: ' + repr(lido))
