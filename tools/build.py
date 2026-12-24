#!/usr/bin/env python3
"""Checks config.json and builds the installable TV package.

    python3 tools/build.py            build, if anything in the package changed
    python3 tools/build.py --check    only check config.json

Writes dist/cleanframe_<version>.ipk and repo.json, the file that Homebrew
Channel reads. When the package changed but the version did not, the last part
of the version goes up by one, so the TV offers the update.
"""
import gzip
import hashlib
import io
import json
import os
import sys
import tarfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = "deepkghosh05/CleanFrame-webos-improved"
RAW = "https://raw.githubusercontent.com/%s/main/" % REPO
BUTTONS = {"inputs", "screensaver", "apps", "settings", "home"}
MTIME = 315532800  # fixed, so the same files always give the same package


def path(*parts):
    return os.path.join(ROOT, *parts)


def read(*parts):
    with open(path(*parts), "rb") as f:
        return f.read()


def check_config():
    """Returns the parsed config, or stops with a readable message."""
    try:
        config = json.loads(read("config.json"))
    except ValueError as e:
        sys.exit("config.json is not valid JSON: %s" % e)
    problems = []
    if not isinstance(config, dict) or not isinstance(config.get("apps"), list):
        sys.exit('config.json needs an "apps" list')
    walls = config.get("wallpaper", [])
    walls = walls if isinstance(walls, list) else [walls]
    icons = [a.get("icon") for a in config["apps"] if isinstance(a, dict) and a.get("icon")]
    for f in walls + [i for i in icons if "." in i]:
        if not f.startswith("https:") and not os.path.isfile(path(f)):
            problems.append("file not found: " + f)
    for i in icons:
        if "." not in i and not os.path.isfile(path("app", "icons", i + ".svg")):
            problems.append("no built-in icon called: " + i)
    for b in config.get("buttons", []):
        if b not in BUTTONS:
            problems.append("unknown button: %s" % b)
    if problems:
        sys.exit("config.json:\n  " + "\n  ".join(problems))
    return walls


def tar(files):
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w", format=tarfile.GNU_FORMAT) as t:
        seen = set()
        for name, data in files:
            parts = name.split("/")
            for i in range(1, len(parts)):
                folder = "/".join(parts[:i])
                if folder not in seen:
                    seen.add(folder)
                    info = tarfile.TarInfo(folder)
                    info.type, info.mode, info.mtime = tarfile.DIRTYPE, 0o755, MTIME
                    t.addfile(info)
            info = tarfile.TarInfo(name)
            info.size, info.mode, info.mtime = len(data), 0o644, MTIME
            t.addfile(info, io.BytesIO(data))
    return raw.getvalue()


def ar_member(name, data):
    head = "%-16s%-12d%-6d%-6d%-8s%-10d`\n" % (name, MTIME, 0, 0, "100644", len(data))
    return head.encode() + data + (b"\n" if len(data) % 2 else b"")


def app_files(app, walls):
    files = {}
    for folder, _, names in os.walk(path("app")):
        for name in names:
            if not name.startswith("."):
                full = os.path.join(folder, name)
                files[os.path.relpath(full, path("app")).replace(os.sep, "/")] = open(full, "rb").read()
    files["appinfo.json"] = json.dumps(app, indent=2).encode()
    # What the app shows before it has ever reached GitHub.
    local = [w for w in walls if not w.startswith("https:")] or ["wallpapers/misty.jpg"]
    files["wallpaper.jpg"] = read(local[0])
    files["packaged.js"] = b"window.PACKAGED_CONFIG = " + json.dumps(read("config.json").decode()).encode() + b";\n"
    files["LICENSE"] = read("LICENSE")
    files["THIRD_PARTY_NOTICES.md"] = read("THIRD_PARTY_NOTICES.md")
    return files


def data_tar(app, walls):
    base = "usr/palm/applications/%s/" % app["id"]
    files = [(base + n, d) for n, d in sorted(app_files(app, walls).items())]
    info = json.dumps({"id": app["id"], "version": app["version"], "app": app["id"]}).encode()
    return tar(files + [("usr/palm/packages/%s/packageinfo.json" % app["id"], info)])


def main():
    walls = check_config()
    if "--check" in sys.argv:
        print("config.json is fine")
        return
    app = json.loads(read("app", "appinfo.json"))
    old = {}
    if os.path.isfile(path("repo.json")):
        old = json.loads(read("repo.json"))["packages"][0]["manifest"]
    data = data_tar(app, walls)
    if old.get("contentHash") == hashlib.sha256(data).hexdigest():
        print("Nothing in the package changed, still version " + app["version"])
        return
    if old.get("version") == app["version"]:
        parts = app["version"].split(".")
        app["version"] = ".".join(parts[:-1] + [str(int(parts[-1]) + 1)])
        with open(path("app", "appinfo.json"), "w") as f:
            f.write(json.dumps(app, indent=2) + "\n")
        data = data_tar(app, walls)

    control = ("Package: %s\nVersion: %s\nSection: misc\nPriority: optional\nArchitecture: all\n"
               "Installed-Size: %d\nMaintainer: %s\nDescription: %s\n"
               "webOS-Package-Format-Version: 2\nwebOS-Packager-Version: 3.0\n") % (
        app["id"], app["version"], len(data), app["vendor"], app["appDescription"])
    ipk = b"!<arch>\n" + ar_member("debian-binary", b"2.0\n")
    ipk += ar_member("control.tar.gz", gzip.compress(tar([("control", control.encode())]), 9, mtime=MTIME))
    ipk += ar_member("data.tar.gz", gzip.compress(data, 9, mtime=MTIME))

    os.makedirs(path("dist"), exist_ok=True)
    for name in os.listdir(path("dist")):
        if name.endswith(".ipk"):
            os.remove(path("dist", name))
    name = "cleanframe_%s.ipk" % app["version"]
    with open(path("dist", name), "wb") as f:
        f.write(ipk)
    manifest = {
        "id": app["id"], "version": app["version"], "type": "web", "title": app["title"],
        "appDescription": app["appDescription"], "iconUri": RAW + "app/icon.png",
        "sourceUrl": "https://github.com/" + REPO, "rootRequired": "optional",
        "ipkUrl": RAW + "dist/" + name, "ipkHash": {"sha256": hashlib.sha256(ipk).hexdigest()},
        "ipkSize": len(ipk), "contentHash": hashlib.sha256(data).hexdigest(),
    }
    listing = {
        "paging": {"page": 1, "count": 1, "maxPage": 1, "itemsTotal": 1},
        "packages": [{"id": app["id"], "title": app["title"], "iconUri": manifest["iconUri"],
                      "shortDescription": app["appDescription"], "manifest": manifest}],
    }
    with open(path("repo.json"), "w") as f:
        f.write(json.dumps(listing, indent=2) + "\n")
    print("Built dist/%s, %d KB" % (name, len(ipk) // 1024))


if __name__ == "__main__":
    main()
