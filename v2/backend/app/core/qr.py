from __future__ import annotations

from reportlab.graphics.barcode import qrencoder


def qr_svg(data: str) -> str:
    """Crisp, dependency-light SVG QR (error level M, 4-module quiet zone)."""
    code = qrencoder.QRCode(None, qrencoder.QRErrorCorrectLevel.M)
    code.addData(data)
    code.make()
    n = code.getModuleCount()
    path = "".join(f"M{c + 4} {r + 4}h1v1h-1z" for r in range(n) for c in range(n) if code.isDark(r, c))
    s = n + 8
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {s} {s}" shape-rendering="crispEdges">'
            f'<rect width="{s}" height="{s}" fill="#fff"/><path d="{path}" fill="#000"/></svg>')
