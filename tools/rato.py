# Mouse de verdade (XTest) na tela virtual do teste. Uso: rato.py "m 10 20" "d" "u" "s 100" "g 300 40 500" "b 8" "k ctrl+h" (g = arrasta em ms; b = clica com o botão: 8 volta, 9 avança; k = tecla)
import ctypes, sys, time, os
assert os.environ.get('DISPLAY') not in (None, ':0', ':0.0'), 'só na tela virtual'
X = ctypes.CDLL('libX11.so.6'); T = ctypes.CDLL('libXtst.so.6'); X.XOpenDisplay.restype = ctypes.c_void_p; d = ctypes.c_void_p(X.XOpenDisplay(None)); pos = [0, 0]
def move(x, y): T.XTestFakeMotionEvent(d, -1, int(x), int(y), 0); X.XFlush(d); pos[:] = [x, y]
for a in sys.argv[1:]:
    c, *n = a.split()
    if c == 'k':
        X.XStringToKeysym.restype = ctypes.c_ulong
        keys = [X.XKeysymToKeycode(d, ctypes.c_ulong(X.XStringToKeysym({'ctrl': 'Control_L', 'shift': 'Shift_L', 'alt': 'Alt_L'}.get(k, k).encode()))) for k in n[0].split('+')]
        for on, order in ((1, keys), (0, keys[::-1])):
            for k in order: T.XTestFakeKeyEvent(d, k, on, 0); X.XFlush(d); time.sleep(.02)
        continue
    n = [float(v) for v in n]
    if c == 'm': move(*n)
    elif c == 'g':
        x0, y0 = pos; k = max(2, int(n[2] / 12))
        for i in range(1, k + 1): move(x0 + (n[0] - x0) * i / k, y0 + (n[1] - y0) * i / k); time.sleep(.012)
    elif c in 'du': T.XTestFakeButtonEvent(d, 1, c == 'd', 0); X.XFlush(d)
    elif c == 'b':
        for on in (True, False): T.XTestFakeButtonEvent(d, int(n[0]), on, 0); X.XFlush(d); time.sleep(.03)
    elif c == 'cb': # clique ou roda (4 sobe, 5 desce) com Ctrl apertado
        X.XStringToKeysym.restype = ctypes.c_ulong; k = X.XKeysymToKeycode(d, ctypes.c_ulong(X.XStringToKeysym(b'Control_L')))
        T.XTestFakeKeyEvent(d, k, 1, 0); X.XFlush(d); time.sleep(.05)
        for on in (True, False): T.XTestFakeButtonEvent(d, int(n[0]), on, 0); X.XFlush(d); time.sleep(.03)
        T.XTestFakeKeyEvent(d, k, 0, 0); X.XFlush(d)
    elif c == 's': time.sleep(n[0] / 1000)
X.XSync(d, 0)
