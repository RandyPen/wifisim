#!/usr/bin/env python3
"""Trace WiFiSim's exported scene with Sionna RT 2.2 and write 3D RSS samples."""
import argparse
import csv
import json
import math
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


def gain_envelope_exponent(peak_dbi):
    """Find n so the 4π average of G_peak sin(θ)^n equals one."""
    if not math.isfinite(peak_dbi) or not 0 <= peak_dbi <= 12:
        raise ValueError("The certified gain envelope requires a peak between 0 and 12 dBi.")
    if peak_dbi == 0:
        return 0
    peak = 10 ** (peak_dbi / 10)
    low, high = 0.0, 1000.0
    for _ in range(60):
        n = (low + high) / 2
        mean = math.sqrt(math.pi) / 2 * math.exp(math.lgamma((n + 2) / 2) - math.lgamma((n + 3) / 2))
        if peak * mean > 1:
            low = n
        else:
            high = n
    return (low + high) / 2


def configure_antenna(config):
    from sionna.rt import PlanarArray
    pattern = config["pattern"]
    if pattern == "certified_gain_envelope":
        import drjit as dr
        import mitsuba as mi
        from sionna.rt import PolarizedAntennaPattern, register_antenna_pattern

        peak_gain = config["peakGainDbi"]
        exponent = gain_envelope_exponent(peak_gain)
        amplitude = 10 ** (peak_gain / 20)

        def factory(*, polarization, polarization_model="tr38901_2"):
            def field(theta, _phi):
                return mi.Complex2f(amplitude * dr.power(dr.maximum(dr.sin(theta), 0), exponent / 2), 0)
            return PolarizedAntennaPattern(v_pattern=field, polarization=polarization,
                                           polarization_model=polarization_model)

        register_antenna_pattern(pattern, factory)
    return PlanarArray(num_rows=1, num_cols=1, pattern=pattern, polarization="V")


def point_rss(scene, positions, power_dbm, bandwidth_mhz, samples):
    import mitsuba as mi
    import numpy as np
    from sionna.rt import PathSolver, PlanarArray, Receiver

    scene.rx_array = PlanarArray(num_rows=1, num_cols=1, pattern="iso", polarization="V")
    solver = PathSolver(deterministic=True)
    bandwidth = bandwidth_mhz * 1e6
    # Average equivalent received power over the center of 64 equal frequency bins.
    frequencies = mi.Float((np.arange(64) + 0.5 - 32) * (bandwidth / 64))
    for start in range(0, len(positions), 100):
        batch = positions[start:start + 100]
        for index, position in enumerate(batch):
            scene.add(Receiver(name=f"grid_rx_{index}", position=position))
        paths = solver(scene, max_depth=4, samples_per_src=samples, los=True,
                       specular_reflection=True, diffuse_reflection=False,
                       refraction=True, diffraction=True, seed=42)
        response = paths.cfr(frequencies, normalize=False, out_type="numpy")
        gain = np.mean(np.abs(response.reshape(len(batch), -1)) ** 2, axis=1)
        for index in range(len(batch)):
            scene.remove(f"grid_rx_{index}")
        for value in gain:
            yield float(power_dbm + 10 * np.log10(value)) if value > 0 else None


def exact_predictions(scene, content, output, samples):
    validation = content["validation"]
    scene.frequency = validation["frequencyMHz"] * 1e6
    points = validation["points"]
    signals = point_rss(scene, [item["position"] for item in points], content["transmitter"]["powerDbm"],
                        validation["bandwidthMHz"], samples)
    predictions = [{"index": item["index"], "value": rss} for item, rss in zip(points, signals, strict=True)]
    result = {"format": "wifisim-validation-predictions-v1",
              "sceneId": content["sceneId"], "evaluationId": validation["id"],
              "method": {"solver": "Sionna RT 2.2 PathSolver", "samples": samples,
                         "depth": 4, "seed": 42, "frequencyMHz": validation["frequencyMHz"],
                         "bandwidthMHz": validation["bandwidthMHz"], "frequencyBins": 64},
              "predictions": predictions}
    output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {output} ({len(predictions)} exact measurement positions)")


def grid_positions(content, step, heights):
    width, depth = content["bounds"]
    columns, rows = math.ceil(width / step), math.ceil(depth / step)
    # Match RadioMapSolver's centered, padded grid when a dimension is not a multiple of the step.
    first_x = (width - (columns - 1) * step) / 2
    first_y = (depth - (rows - 1) * step) / 2
    for floor in content["levels"]:
        for offset in heights:
            if offset >= floor["height"]:
                continue
            for row in range(rows):
                y = first_y + row * step
                for col in range(columns):
                    x = first_x + col * step
                    if any(room["x"] <= x < room["x"] + room["w"] and
                           room["y"] <= y < room["y"] + room["h"] for room in floor["rooms"]):
                        yield floor["name"], (x, y, floor["elevation"] + offset)


def write_grid_json(content, args, points):
    if not args.json:
        return
    result = {"format": "wifisim-sionna-result-v2", "sceneId": content["sceneId"],
              "step": args.step, "samples": args.samples, "frequencyMHz": content.get("frequencyMHz", content["bandGHz"] * 1000),
              "deviceId": content.get("device", {}).get("id"), "solver": args.grid_solver, "points": points}
    if args.grid_solver == "paths":
        result["bandwidthMHz"] = content.get("device", {}).get("bandwidthMHz", 20)
    args.json.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {args.json}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene", type=Path, help="WiFiSim Sionna RT JSON")
    parser.add_argument("--verify", type=Path, help="write exact measurement-position predictions; skip grid maps")
    parser.add_argument("--out", type=Path, default=Path("wifisim-rt-rss.csv"))
    parser.add_argument("--json", type=Path, help="optional 3D result to import back into WiFiSim")
    parser.add_argument("--heights", type=float, nargs="+", default=[0.55, 1.15, 1.8])
    parser.add_argument("--samples", type=int, default=1_000_000)
    parser.add_argument("--step", type=float, default=0.3)
    parser.add_argument("--grid-solver", choices=["radio-map", "paths"], default="radio-map")
    parser.add_argument("--threads", type=int, help="limit the number of LLVM worker threads")
    args = parser.parse_args()
    content = json.loads(args.scene.read_text(encoding="utf-8"))
    if content.get("format") != "wifisim-sionna-v1" or content.get("lengthUnit") != "m":
        parser.error("Expected a WiFiSim Sionna RT export in metres.")
    if args.verify and "validation" not in content:
        parser.error("Export a validation bundle containing measurement coordinates.")
    if args.samples < 100 or args.step <= 0 or any(z <= 0 for z in args.heights):
        parser.error("Use at least 100 samples, a positive grid step, and positive heights.")
    if args.threads is not None:
        if args.threads < 1:
            parser.error("Use at least one LLVM worker thread.")
        import drjit
        drjit.set_thread_count(args.threads)
    import numpy as np
    from sionna.rt import RadioMapSolver, Transmitter, load_scene
    display_points = []
    with tempfile.TemporaryDirectory(prefix="wifisim-rt-") as temp:
        scene = load_scene(str(to_mitsuba(content["meshes"], Path(temp))), merge_shapes=False)
        scene.frequency = content.get("frequencyMHz", content["bandGHz"] * 1000) * 1e6
        ap = content["transmitter"]
        # Packs saved before antenna input used an isotropic transmitter.
        antenna = ap.get("antenna", {"pattern": "iso", "orientation": [0, 0, 0]})
        scene.tx_array = configure_antenna(antenna)
        scene.add(Transmitter(name="main_router", position=ap["position"], power_dbm=ap["powerDbm"],
                              orientation=antenna["orientation"]))
        if args.verify:
            exact_predictions(scene, content, args.verify, args.samples)
            return
        if args.grid_solver == "paths":
            grid = list(grid_positions(content, args.step, args.heights))
            signals = point_rss(scene, [position for _, position in grid], ap["powerDbm"],
                                content.get("device", {}).get("bandwidthMHz", 20), args.samples)
            with args.out.open("w", newline="", encoding="utf-8") as output:
                writer = csv.writer(output)
                writer.writerow(["floor", "x_m", "y_m", "z_m", "rss_dbm"])
                for (floor, (x, y, z)), rss in zip(grid, signals, strict=True):
                    writer.writerow([floor, x, y, z, "" if rss is None else rss])
                    display_points.append([round(x, 4), round(y, 4), round(z, 4), None if rss is None else round(rss, 2)])
            print(f"Wrote {args.out}")
            write_grid_json(content, args, display_points)
            return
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
                        if args.json:
                            signal = round(dbm, 2) if watts > 0 else None
                            display_points.append([round(float(x), 4), round(float(y), 4), round(z, 4), signal])
        print(f"Wrote {args.out}")
    write_grid_json(content, args, display_points)


if __name__ == "__main__":
    main()
