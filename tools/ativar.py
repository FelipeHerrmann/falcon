# Pede ao gerenciador para trazer o Falcon de volta, como o clique no painel.
import ctypes, subprocess, os
assert os.environ.get('DISPLAY') not in (None, ':0', ':0.0')
class M(ctypes.Structure): _fields_ = [('type', ctypes.c_int), ('serial', ctypes.c_ulong), ('send', ctypes.c_int), ('display', ctypes.c_void_p), ('window', ctypes.c_ulong), ('message', ctypes.c_ulong), ('format', ctypes.c_int), ('l', ctypes.c_long * 5), ('pad', ctypes.c_long * 12)]
X = ctypes.CDLL('libX11.so.6'); X.XOpenDisplay.restype = ctypes.c_void_p; X.XDefaultRootWindow.restype = ctypes.c_ulong; X.XInternAtom.restype = ctypes.c_ulong; d = ctypes.c_void_p(X.XOpenDisplay(None)); root = X.XDefaultRootWindow(d)
w = int(subprocess.check_output(['xwininfo', '-name', 'Falcon']).decode().split('Window id: ')[1].split()[0], 16)
m = M(33, 0, 1, d, w, X.XInternAtom(d, b'_NET_ACTIVE_WINDOW', 0), 32, (ctypes.c_long * 5)(2, 0, 0, 0, 0)); X.XSendEvent(d, ctypes.c_ulong(root), 0, 0x180000, ctypes.byref(m)); X.XSync(d, 0)
