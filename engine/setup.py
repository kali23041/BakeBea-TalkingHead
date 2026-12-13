"""Install the Apple silicon runtime and its offline model files in BakeBea's app data."""
import concurrent.futures
import hashlib
import json
import subprocess
from pathlib import Path
from urllib.request import urlopen

ENGINE = Path.home() / "Library/Application Support/BakeBea/engine"
REV = "4b65dd2b5df7c69264302a086d09dd999f26a185"
SOURCE = "887c7fc0581cd58ec68ab5f3951722befa861109"
ROOT = ENGINE / "weights"
BASE = f"https://huggingface.co/ampixa/talkinghead/resolve/{REV}/"


def fetch(name, checksum, root=ROOT, base=BASE):
    dest = root / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and checksum and hashlib.sha256(dest.read_bytes()).hexdigest() == checksum:
        return
    tmp = dest.with_suffix(dest.suffix + ".partial")
    subprocess.run(["curl", "-fsSL", "--retry", "3", "-o", str(tmp), base + name], check=True)
    if checksum and hashlib.sha256(tmp.read_bytes()).hexdigest() != checksum:
        raise ValueError(f"Invalid model checksum for {name}")
    tmp.replace(dest)


def install_lama():
    revision = "201e8419315fdf26a822cfd1d15c94bc9d48d258"
    tree = json.load(urlopen(f"https://huggingface.co/api/models/gumka/lama-coreml/tree/{revision}?recursive=true"))
    for entry in tree:
        if entry["type"] == "file" and entry["path"].startswith("LaMa.mlpackage/"):
            fetch(entry["path"], entry.get("lfs", {}).get("oid"), ENGINE,
                  f"https://huggingface.co/gumka/lama-coreml/resolve/{revision}/")


def install():
    ENGINE.mkdir(parents=True, exist_ok=True)
    subprocess.run(["clang", "-O2", "-fobjc-arc", "-framework", "Foundation", "-framework", "Vision",
                    "-framework", "CoreImage", "-framework", "CoreGraphics", "-framework", "CoreVideo",
                    str(Path(__file__).with_name("person-mask.m")), "-o", str(ENGINE / "person-mask")], check=True)
    python = ENGINE / "venv/bin/python"
    if not python.exists():
        subprocess.run(["uv", "venv", "--python", "3.11", str(ENGINE / "venv")], check=True)
    subprocess.run(["uv", "pip", "install", "--python", str(python),
                    f"git+https://github.com/Ampixa/talkinghead.git@{SOURCE}"], check=True)
    manifest = json.load(urlopen(BASE + "MANIFEST.json"))
    listing = json.load(urlopen(f"https://huggingface.co/api/models/ampixa/talkinghead/revision/{REV}"))
    hashes = {f["file"]: f["sha256"] for f in manifest["files"]}
    names = [f["rfilename"] for f in listing["siblings"]]
    selected = [n for n in names if n.startswith("coreml/") or
                (n.startswith("web/") and n not in ("web/warp.onnx", "web/decoder.onnx")) or
                n in ("common/face_landmarker.task", "common/defaults.json", "common/defaults.npz", "MANIFEST.json")]
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        list(pool.map(lambda n: fetch(n, hashes.get(n)), selected))
    install_lama()


if __name__ == "__main__":
    install()
