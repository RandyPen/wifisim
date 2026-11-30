#!/usr/bin/env python3
"""Leave one AP placement out on the authors' public 2.4 GHz office RSSI data."""
import argparse
import csv
import io
import json
from pathlib import Path
from zipfile import ZipFile

DOI = "10.5281/zenodo.20411480"


def main():
    import h5py
    import numpy as np

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="pcd_rssi_toolbox.zip from Zenodo")
    parser.add_argument("--out", type=Path, default=Path("public-baseline.json"))
    args = parser.parse_args()

    with ZipFile(args.archive) as archive:
        metadata = list(csv.DictReader(io.StringIO(archive.read("metadata/setups_metadata.csv").decode("utf-8-sig"))))
        sample_file = "data - RSSI/WiFi_RSSI_data2025-06-25_11-32-25.h5"
        with h5py.File(io.BytesIO(archive.read(sample_file))) as dataset:
            raw = dataset["data"][:]
            point_ids = dataset["indices"][:]
            ap_ids = dataset["ap_locations"][:].reshape(-1)
            setups = dataset["setup"][:].reshape(-1)

    # Select one occupancy and room. Never reuse the publication's fitted path-loss parameters.
    subset = {int(row["setup"]) for row in metadata if row["room"] == "Office" and row["occupancy"] == "empty"}
    groups = {}
    for index, setup in enumerate(setups):
        if setup not in subset:
            continue
        location = int(ap_ids[index])
        mapped = np.argwhere(point_ids[index] == location)
        if len(mapped) != 1:
            raise ValueError(f"Expected one AP grid position for setup {setup}, got {len(mapped)}")
        ap = mapped[0]
        valid = (point_ids[index] > 0) & np.isfinite(raw[index]) & (raw[index] < 0)
        # Raster indices are one metre apart. The documented point spacing is two grid units.
        distance = np.maximum(1.0, np.linalg.norm(np.argwhere(valid) - ap, axis=1))
        groups[location] = (np.log10(distance), raw[index][valid])

    errors = {"fixed_exponent": [], "fitted_exponent": []}
    folds = []
    for location, (test_x, test_y) in sorted(groups.items()):
        train = [v for k, v in groups.items() if k != location]
        x = np.concatenate([a for a, _ in train])
        y = np.concatenate([b for _, b in train])
        fixed_offset = np.mean(y + 30 * x)
        offset, slope = np.linalg.lstsq(np.column_stack([np.ones(len(x)), x]), y, rcond=None)[0]
        fold = {"ap_id": location, "n": len(test_y)}
        for key, predicted in [("fixed_exponent", fixed_offset - 30 * test_x), ("fitted_exponent", offset + slope * test_x)]:
            residual = predicted - test_y
            errors[key].extend(residual.tolist())
            fold[key] = round(float(np.mean(np.abs(residual))), 3)
        folds.append(fold)
    result = {
        "dataset": DOI, "subset": "Empty office at 2.4 GHz",
        "protocol": "Leave one full AP placement out; fit using only other placements. No RSSI interpolation.",
        "models": {
            key: {"mae": round(float(np.mean(np.abs(v))), 3), "rmse": round(float(np.sqrt(np.mean(np.square(v)))), 3),
                  "n": len(v)}
            for key, v in errors.items()
        },
        "folds": folds,
    }
    args.out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {args.out}")


if __name__ == "__main__":
    main()
