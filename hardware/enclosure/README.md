# Pump controller enclosure R1 for Rev D

Print the three millimetre-scale STL files in the supplied orientations. Read
[the illustrated guide](Docs/Assembly-guide.pdf) for hardware, assembly and a
full-scale A4 wall-hole template. The open TFT window uses the display’s own
face. It is intended for a dry indoor mechanical prototype.

| Part | Purpose |
|---|---|
| Print/Base.stl | Wall-mounted tray with four PCB posts, separate mains and probe cable entries, and external mounting ears |
| Print/Lid.stl | Sloped screen bezel, two button mounts, four optional optical sleeves and a USB service-slot cover |
| Print/Terminal-guard.stl | Separately fastened shield above the mains wiring |
| CAD/Enclosure-assembled.step | Three named solids in their assembled positions |
| CAD/enclosure.py | Editable parametric model for CadQuery 2.7.0 |
| Docs/Assembly-guide.pdf | Printing, purchases, wiring-bay arrangement, mounting template and reference drawings |
| Docs/Fit-checks.txt | Nominal fit and STL checks |
| Docs/Exterior.jpg | Render of the one-pump arrangement, with example screen values |

The base occupies 204.2 × 160 mm on the print bed. M3 × 8 pan-head nylon screws
secure the carrier. M3 × 10 and M4 × 12 countersunk nylon screws secure the guard
and lid, respectively. Keep all H3 hardware insulating. Leave unused cable ports
filled with correctly sized panel blanks. The guard and shell are mechanical
prototypes. Have the completed assembly assessed before using it with 230 V.

## Editing

Use Python 3, CadQuery 2.7.0 and the Liberation Sans family for the engraved
lettering. Run the following commands from the root directory.

```sh
python -m pip install cadquery==2.7.0
python CAD/enclosure.py --out rebuilt
```

CAD X increases toward the probe-entry side. CAD Y points toward the USB edge.
Z = 0 is the rear mounting surface. The (u, v) coordinates in the source use
the PCB’s upper-left corner, with v increasing toward the pump terminal row.
The STL coordinates include independent print-bed orientation and placement
for each part. Use the STEP file for assembly and the STLs for printing.
