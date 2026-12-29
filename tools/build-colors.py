#!/usr/bin/env python3
"""从 CC0 客厅底图批量生成 16 张配色示意 webp。

仅做基于亮度与墙面遮罩的色调示意，不调用任何模型，也不代表涂料真实色号。
运行：python tools/build-colors.py
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets", "img", "room-base.jpg")
OUT = os.path.join(ROOT, "assets", "img")

COLORS = {
    "cream": "#efe6d5", "grey": "#d7dbd8", "warm_white": "#f6f0e4", "oatmeal": "#e7dcc8",
    "graphite": "#8a8f94", "milk_coffee": "#d8c2aa", "apricot": "#ecd3b2", "light_camel": "#d3bea2",
    "terracotta": "#dfb4a3", "dusty_rose": "#d9b7b2", "cocoa": "#a98a74", "mist_blue": "#b7cdd7",
    "gray_blue": "#90a8ba", "pea_green": "#c9d4bd", "sage": "#a9bfa7", "ink_green": "#477064",
}


def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32) / 255.0


def main():
    im = Image.open(SRC).convert("RGB")
    if im.size != (1280, 854):
        im = im.resize((1280, 854), Image.LANCZOS)
    arr = np.asarray(im).astype(np.float32) / 255.0
    h, w, _ = arr.shape
    mx = arr.max(axis=2)
    mn = arr.min(axis=2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-5), 0)
    y = np.arange(h)[:, None] / h
    # 只处理上半部/背景的浅色低饱和表面（墙面、窗框、窗帘等），地面与深色家具保留原样。
    mask = ((sat < 0.28) & (mx > 0.52) & (y < 0.74)).astype(np.float32)
    mask = np.asarray(
        Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))
    ).astype(np.float32) / 255.0
    lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
    ref = float(np.median(lum[mask > 0.5]))

    for cid, hexv in COLORS.items():
        target = hex_rgb(hexv)
        scale = np.clip(lum / ref, 0.55, 1.22)
        out = arr.copy()
        for i in range(3):
            tinted = np.clip(target[i] * scale, 0, 1)
            out[..., i] = arr[..., i] * (1 - mask) + tinted * mask
        dest = os.path.join(OUT, "room-%s.webp" % cid)
        Image.fromarray(np.clip(out * 255, 0, 255).astype(np.uint8)).save(dest, "WEBP", quality=86, method=6)
        print(dest, os.path.getsize(dest))


if __name__ == "__main__":
    sys.exit(main())
