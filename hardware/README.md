# Hardware – Rev D

PCB (KiCad 9) and 3D-printed enclosure for the ESP32-S3 pump controller.

| Path | Contents |
|---|---|
| `pcb/` | KiCad project, Gerbers + drills (`fabrication-Rev-D.zip`), design BOM, SMD placement, DRC/ERC reports, schematic PDF, renders |
| `enclosure/` | CadQuery source, STEP assembly, print-ready STLs, assembly guide |
| `BOM-as-ordered.csv` | Parts actually bought for the first build |

## First build

- One pump (P1). Only K1, J1, J2, J7, J8 are fitted. Not fitted: K2–K4, J3–J5, Q5–Q7, D5–D7, D9–D11, R24–R26, D1.
- PCB: JLCPCB, 4 layers, 134 × 94 mm, 1.6 mm, 5 pcs, hand-soldered. Ten small parts are on the underside, so solder those first.
- The 12 thermal vias in the ESP32 ground pad were widened from 0.2 mm to 0.3 mm drill. At JLCPCB, 0.2 mm holes add about $39 (high-precision via option and mandatory Kelvin test).
- DRC was re-run in KiCad 9.0.9 with 0 errors, 0 unconnected items, and schematic parity OK. `fabrication-Rev-D.zip` was regenerated from this board file.

## Changes from the design BOM

`pcb/assembly/BOM.csv` is the original design BOM. Parts were swapped where stock required:

- **U1**: ESP32-S3-WROOM-1-**N16R8** instead of N8. GPIO35–37 are unused, so octal PSRAM is fine.
- **J1, J2, J7, J8**: Degson **DG300-7.5-03P-11** instead of DG365-7.5. Same 7.5 mm pitch. The 1.0 mm pins go into 1.4 mm holes, and the back face sits on the footprint edge, so the display clearance is unchanged. Wire entries face the board edge. Probe wires thinner than 22 AWG need ferrules.
- **Q3, Q4**: SI2302DDS instead of AO3400A.
- **D2, D3**: PESD5V0S1BA instead of PESD3V3S1BA.
- **C1/C5/C13, C2/C3**: Samsung CL31 equivalents.
- **D1** (USB ESD) is left empty because the part was unavailable. USB is only a service port.

## Firmware

`pcb/firmware/rev-c.patch` adds this board's pin map (TFT on GPIO8–12) as a PlatformIO env. It was written against an older firmware and does not apply to current `master`, so port it by hand.

## Safety

This board carries mains voltage. Use nylon hardware everywhere, and an all-nylon screw and standoff at H3. See `pcb/README.md` and `enclosure/README.md`.
