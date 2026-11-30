#!/usr/bin/env python3
"""Trace WiFiSim's exported scene with Sionna RT 2.2 and write 3D RSS samples."""
import argparse
import csv
import json
import tempfile
from pathlib import Path
from xml.etree import ElementTree as xml


def to_mitsuba(meshes, directory):
    root = xml.Element("scene", version="3.0.0")
    for index, mesh in enumerate(meshes):
        material = xml.SubElement(root, "bsdf", type="itu-radio-material", id=f"material_{index}")
        xml.SubElement(material, "string", name="type", value=mesh["material"])
        xml.SubElement(material, "float", name="thickness", value=str(mesh["thickness"]))
        name = f"mesh_{index}"
        shape = xml.SubElement(root, "shape", type="ply", id=name)
        xml.SubElement(shape, "string", name="filename", value=f"{name}.ply")
        xml.SubElement(shape, "ref", id=f"material_{index}")
        with (directory / f"{name}.ply").open("w", encoding="ascii") as ply:
            vertices, faces = mesh["vertices"], mesh["faces"]
            ply.write("ply\nformat ascii 1.0\n")
            ply.write(f"element vertex {len(vertices)}\nproperty float x\nproperty float y\nproperty float z\n")
            ply.write(f"element face {len(faces)}\nproperty list uchar int vertex_indices\nend_header\n")
            for vertex in vertices:
                ply.write(" ".join(map(str, vertex)) + "\n")
            for face in faces:
                ply.write("3 " + " ".join(map(str, face)) + "\n")
    location = directory / "scene.xml"
    xml.ElementTree(root).write(location, encoding="utf-8", xml_declaration=True)
    return location


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene", type=Path, help="WiFiSim Sionna RT JSON")
    parser.add_argument("--out", type=Path, default=Path("wifisim-rt-rss.csv"))
    parser.add_argument("--json", type=Path, help="optional 3D result to import back into WiFiSim")
    parser.add_argument("--heights", type=float, nargs="+", default=[0.55, 1.15, 1.8])
    parser.add_argument("--samples", type=int, default=1_000_000)
    parser.add_argument("--step", type=float, default=0.3)
    args = parser.parse_args()
    content = json.loads(args.scene.read_text(encoding="utf-8"))
    if content.get("format") != "wifisim-sionna-v1" or content.get("lengthUnit") != "m":
        parser.error("Expected a WiFiSim Sionna RT export in metres.")
    if args.samples < 100 or args.step <= 0 or any(z <= 0 for z in args.heights):
        parser.error("Use at least 100 samples, a positive grid step, and positive heights.")
    import numpy as np
    from sionna.rt import PlanarArray, RadioMapSolver, Transmitter, load_scene
    display_points = []
    with tempfile.TemporaryDirectory(prefix="wifisim-rt-") as temp:
        scene = load_scene(str(to_mitsuba(content["meshes"], Path(temp))), merge_shapes=False)
        scene.frequency = content["bandGHz"] * 1e9
        scene.tx_array = PlanarArray(num_rows=1, num_cols=1, pattern="iso", polarization="V")
        ap = content["transmitter"]
        scene.add(Transmitter(name="main_router", position=ap["position"], power_dbm=ap["powerDbm"]))
        trace = RadioMapSolver()
        width, depth = content["bounds"]
        with args.out.open("w", newline="", encoding="utf-8") as output:
            writer = csv.writer(output)
            writer.writerow(["floor", "x_m", "y_m", "z_m", "rss_dbm"])
            for floor in content["levels"]:
                for level_height in args.heights:
                    if level_height >= floor["height"]:
                        continue
                    z = floor["elevation"] + level_height
                    radio_map = trace(scene, center=[width / 2, depth / 2, z],
                                      size=[width, depth], orientation=[0, 0, 0],
                                      cell_size=(args.step, args.step), samples_per_tx=args.samples,
                                      max_depth=4, los=True, specular_reflection=True,
                                      diffuse_reflection=False, refraction=True, diffraction=True)
                    rss = np.asarray(radio_map.rss)[0].reshape(-1)
                    xyz = np.asarray(radio_map.cell_centers).reshape(-1, 3)
                    for (x, y, _), watts in zip(xyz, rss, strict=True):
                        if not any(r["x"] <= x < r["x"] + r["w"] and
                                   r["y"] <= y < r["y"] + r["h"] for r in floor["rooms"]):
                            continue
                        dbm = float(10 * np.log10(watts * 1000)) if watts > 0 else ""
                        writer.writerow([floor["name"], float(x), float(y), z, dbm])
                        if args.json and watts > 0:
                            display_points.append([round(float(x), 3), round(float(y), 3), round(z, 3), round(dbm, 2)])
        print(f"Wrote {args.out}")
    if args.json:
        result = {"format": "wifisim-sionna-result-v1", "sceneId": content["sceneId"],
                  "points": display_points}
        args.json.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"Wrote {args.json}")


if __name__ == "__main__":
    main()
