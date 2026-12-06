#!/usr/bin/env python3
"""生成闪念 Shimmer 的占位应用图标（纯标准库，无第三方依赖）。

背景：push 到 GitHub 的流程只传文本文件，二进制图标无法随骨架一起提交；
CI 与本地开发都靠本脚本在构建前生成图标。正式 LOGO 定稿后，用真实
LOGO 文件替换 src-tauri/icons/ 下的同名文件，并删掉 CI 里的生成步骤。

生成内容（星暮紫蓝纵向渐变 #7b61ff -> #6237be + 白色闪光折线）：
  src-tauri/icons/32x32.png
  src-tauri/icons/128x128.png
  src-tauri/icons/128x128@2x.png   (256x256)
  src-tauri/icons/icon.png          (256x256)
  src-tauri/icons/icon.ico          (内嵌 16/32/48/256 PNG，供 Windows 用)

用法：python scripts/generate-icons.py
"""

import os
import struct
import sys
import zlib

TOP = (0x7B, 0x61, 0xFF)     # 星暮紫蓝渐变上端
BOTTOM = (0x62, 0x37, 0xBE)  # 星暮紫蓝品牌色


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    chunk = struct.pack(">I", len(data)) + chunk_type + data
    return chunk + struct.pack(">I", zlib.crc32(chunk_type + data) & 0xFFFFFFFF)


def make_png(size: int) -> bytes:
    """返回 size x size 的 RGBA PNG 字节：纵向渐变 + 圆角 + 白色折线。"""
    radius = max(2, int(size * 0.22))
    rows = bytearray()
    for y in range(size):
        t = y / max(size - 1, 1)
        r = round(TOP[0] + (BOTTOM[0] - TOP[0]) * t)
        g = round(TOP[1] + (BOTTOM[1] - TOP[1]) * t)
        b = round(TOP[2] + (BOTTOM[2] - TOP[2]) * t)
        row = bytearray(b"\x00")  # filter: None
        for x in range(size):
            # 圆角：四角按半径裁掉
            cx = min(x, size - 1 - x)
            cy = min(y, size - 1 - y)
            if cx < radius and cy < radius:
                dx, dy = radius - cx, radius - cy
                alpha = 0 if dx * dx + dy * dy > radius * radius else 255
            else:
                alpha = 255
            # 白色闪光折线：(0.62,0.22) -> (0.38,0.50) -> (0.62,0.78)
            pr, pg, pb, pa = r, g, b, alpha
            w = max(2, size // 12)
            fx = x / size
            fy = y / size
            if fy < 0.50:
                lx = 0.62 + (0.38 - 0.62) * ((fy - 0.22) / 0.28)
            else:
                lx = 0.38 + (0.62 - 0.38) * ((fy - 0.50) / 0.28)
            if 0.22 <= fy <= 0.78 and abs(fx - lx) * size <= w / 2:
                pr, pg, pb = 255, 255, 255
            row += bytes((pr, pg, pb, pa))
        rows += row
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", zlib.compress(bytes(rows), 9))
        + _png_chunk(b"IEND", b"")
    )


def make_ico(pngs: dict[int, bytes]) -> bytes:
    """ICO 容器：每个尺寸内嵌一份 PNG（Vista 及之后支持 PNG 压缩的 ICO）。"""
    sizes = sorted(pngs)
    header = struct.pack("<HHH", 0, 1, len(sizes))
    entries = b""
    offset = 6 + 16 * len(sizes)
    blob = b""
    for s in sizes:
        data = pngs[s]
        entries += struct.pack(
            "<BBBBHHII",
            s if s < 256 else 0,  # width（256 写 0）
            s if s < 256 else 0,  # height
            0, 0, 1, 32, len(data), offset,
        )
        blob += data
        offset += len(data)
    return header + entries + blob


def main() -> int:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_dir = os.path.join(root, "src-tauri", "icons")
    os.makedirs(out_dir, exist_ok=True)

    png_32 = make_png(32)
    png_128 = make_png(128)
    png_256 = make_png(256)
    files = {
        "32x32.png": png_32,
        "128x128.png": png_128,
        "128x128@2x.png": png_256,
        "icon.png": png_256,
    }
    for name, data in files.items():
        with open(os.path.join(out_dir, name), "wb") as f:
            f.write(data)
    ico = make_ico({16: make_png(16), 32: png_32, 48: make_png(48), 256: png_256})
    with open(os.path.join(out_dir, "icon.ico"), "wb") as f:
        f.write(ico)
    print("icons written to", out_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
