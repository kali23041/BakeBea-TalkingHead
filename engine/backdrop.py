"""Fill the occluded background once per portrait and retain the visible source pixels."""
import sys
from pathlib import Path
import coremltools as ct
from PIL import Image, ImageFilter, ImageOps

if __name__ == "__main__":
    source, cutout, destination, package = sys.argv[1:]
    image = Image.open(source).convert("RGB")
    alpha = Image.open(cutout).getchannel("A")
    # Extend past the feathered edge so hair and skin do not leak into the fill.
    radius = max(2, round(max(image.size) / 65))
    mask = alpha.point(lambda v: 255 if v > 12 else 0).filter(ImageFilter.MaxFilter(2 * radius + 1))
    model = ct.models.MLModel(str(Path(package)), compute_units=ct.ComputeUnit.CPU_AND_GPU)
    size = (800, 800)
    # Repeat edge pixels into the padding. Black bars bias the bottom of a scene
    # when the silhouette touches the frame (a common seated portrait).
    import numpy as np
    scaled = ImageOps.contain(image, size, method=Image.Resampling.LANCZOS)
    mask_scaled = mask.resize(scaled.size, Image.Resampling.NEAREST)
    dx, dy = size[0] - scaled.width, size[1] - scaled.height
    pad = ((dy // 2, dy - dy // 2), (dx // 2, dx - dx // 2))
    padded = Image.fromarray(np.pad(np.asarray(scaled), (*pad, (0, 0)), mode="edge"))
    stencil = Image.fromarray(np.pad(np.asarray(mask_scaled), pad, mode="edge"))
    result = model.predict({"image": padded, "mask": stencil})
    fill = next(v for v in result.values() if isinstance(v, Image.Image))
    fill = ImageOps.fit(fill.convert("RGB"), image.size, method=Image.Resampling.LANCZOS)
    Image.composite(fill, image, mask.filter(ImageFilter.GaussianBlur(1))).save(destination)
