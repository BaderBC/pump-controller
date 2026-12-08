# Pump controller · Rev D

A 134 × 94 mm four-layer PCB for the IBO OHI 25-60/180 circulator shown on the pump nameplate (230 V, 50 Hz, 46/63/93 W). One mains feed supplies the controller and four individually switched outputs. The supplied firmware runs P1. Hardware pull-ups hold P2–P4 idle. The 2.4-inch display solders to the PCB and is viewed through the lid. Two normally open momentary buttons mount in the lid. BOOT and RESET are identical KMR221GLFS switches on the PCB.

**Prototype design.** An electrical engineer familiar with 230 V motor controls should review the assembled unit, its enclosure, the protective-earth path and protection coordination before mains use. No physical prototype has been tested. Keep the heating system’s independent overtemperature and other safety controls in service.

## Size and layout

Rev D retains the 134 × 94 mm Rev C outline. The five mains blocks sit on 24 mm centers. The fuse lies across the board above the inlet. The probe terminals open to the right to free up the upper edge for USB and the antenna. Reserve enclosure space for entry from both edges. USB-C is on the top edge, centered 39.5 mm from the left. The upper carrier mounting hole H1 is now at (38.2, 15.7) mm from the upper-left board corner. Use the Rev D full-scale template before cutting an enclosure.

The antenna projects 6 mm beyond the upper-left board edge. Its nominal clearance to the display PCB is 25.95 mm in plan view. Route the two lid harnesses toward the center and away from the antenna. Reserve at least 15 mm for wiring and metal around the antenna in the final enclosure.

Ten small components mount on the underside. C5 and C6 bypass the ESP32 supply. R5 and R6 terminate USB at the module. D2, D3 and R9–R12 protect and bias the furnace and boiler probe inputs. Assemble these before the screw terminals, use the bottom-side placement data, and leave space below the board for bodies and solder tails. The BOM part numbers carry over from Rev C. Double-sided assembly may affect the assembly quote.

The display clock makes one layer change beside a ground stitching via. Both probe data terminals go straight to their protection diode. The routed entry length is 3.20 mm for each. See `checks/Layout-revision.txt` for measurements before and after the changes.

A single SN74HC04DR and its local bypass capacitor replace four separate inverters and four bypass capacitors. Four independent low-side MOSFETs switch the coils individually. Pull-ups keep unrequested channels idle. Each channel retains a flyback diode and an independently wired indicator on the shared LED enable. Each spare inverter input is grounded.

## Files

Open `PumpController.kicad_pro` in KiCad 9 with the standard footprint libraries. Keep the project libraries beside it.

| Directory or file | Contents |
|---|---|
| `review/` | Five-sheet schematic PDF, labeled board guide, three assembly renders and a full-scale A4 TFT fit template |
| `assembly/` | Parts list, Polish gross cost estimate and SMD placement in mm |
| `checks/` | KiCad ERC, DRC with schematic parity, independent copper and net checks, fabrication-file readback and firmware build record |
| `fabrication-Rev-D.zip` | Four copper layers, solder mask, paste, legend, board outline, plated and non-plated drills, Gerber job file |
| `firmware/rev-c.patch` | PlatformIO target for this board and the repository commit given below |

## Wiring and controls

The seven green screw terminals are identical fixed three-pole Degson DG365-7.5 blocks. J1–J5 along the lower edge are mains. The right-hand edge carries J7 (furnace, upper block) and J8 (boiler, lower block). Viewed from above with the USB port at the top, each probe block reads GND, DQ, 3.3 V from top to bottom. The underside marks the pins.

| Reference | Pin 1 | Pin 2 | Pin 3 |
|---|---|---|---|
| J1 shared 230 V input | L | N | PE |
| J2, J3, J4, J5 for P1 through P4 respectively | Switched L | N | PE |
| J7 furnace, J8 boiler | 3.3 V | DS18B20 data | GND |
| J10 lid button | Button signal | GND | — |
| J12 second lid button | GPIO21 (active low) | GND | — |

Each three-wire DS18B20 has a separate 4.7 kΩ pull-up, a 47 Ω series resistor and an ESD suppressor. Check probe wire colors and conductor cross-section against the actual probe and terminal. The terminal datasheet lists AWG 22–14. For thinner probe leads use a gauge-matched insulated splice to an accepted pigtail, or a suitable terminal variant after footprint review. Keep sensor and button wiring in a separate enclosure wiring area from the mains harness.

Connect one normally open dry-contact lid button to each two-pin header. Each square pad is pin 1 (signal); pin 2 is logic GND. J10 uses GPIO16 to toggle the TFT backlight, with a 60-second timeout. J12 uses GPIO21 and its own 10 kΩ pull-up. The supplied firmware configures J12 as an input and leaves its application action unassigned. RESET (SW1) and BOOT (SW2) are the only switches soldered to the carrier. The console commands `/leds on` and `/leds off` control the four dim pump indicators through GPIO15. JP2 must be fitted for them to illuminate. Removing JP2 keeps them dark across power cycles. A lit indicator reports a channel command; motor operation would require feedback. Each LED has a 6.8 kΩ series resistor.

## Display and enclosure fit

Use the **msalamon TFT_24_ILI9341**, the 14-pin version with VCC at pin 1. The purchased module includes a straight soldered header. J9 is its landing pattern on the carrier. The module uses 3.3 V for power, SPI logic and the switched backlight. Q1 carries the backlight load. Its gate pull-up and output pull-down define the off state at reset. Pins 9–14 and the separate SD connector are unused. The purchased supplier lists 77 × 43 mm and does not guarantee the hole centers on every revision. The footprint uses the LCDWiki MSP2401 drawing, with a 67.26 × 36.72 mm hole pattern. **Print the fit template at 100% and verify the purchased module before ordering the PCB.**

Position the display on four 6 mm insulating spacers, with a nominal 5 mm spacer diameter and M3 nylon screw heads at most 5.5 mm wide. Fit-test before soldering. At the reference dimensions the header protrudes about 0.8 mm through a 1.6 mm carrier. Verify the SD socket, header insulator and other parts under the display clear each other and the header has adequate solder tails. Set the enclosure window around the 48.96 × 36.72 mm active area using the actual glass. The screen sits about 10.3 mm above the controller PCB. The PSU is taller, so a flat lid over the whole assembly recesses the screen. Allow for the viewing angle or use a stepped bezel.

Choose a mechanically protected window and two button locations with room behind the lid. Check the PBS-33B variant’s nominal 12 mm cutout against the purchased switch. Use insulating carrier standoffs and allow space for cable bends, strain relief, fuse-cover removal, screwdriver access and the antenna extending about 6 mm beyond the upper edge. The USB receptacle body has 0.90 mm nominal horizontal space to the raised TFT. Fit the purchased display and USB plug before committing the cutout. At lower-left H3, fit a captive insulating screw and standoff with no metal insert nearby. A 6 mm metal head at that position would be 4.31 mm from incoming live copper. The drawings cover the PCB and display interface; a particular enclosure has not been selected.

## Power and prototype validation

On the prototype, capture U2 input and the ESP32 supply during motor starts and stops, Wi-Fi transmit bursts and TFT updates. Compare them against the 4.75 V minimum at U2 and 3.0–3.6 V at U1. Test the four-pump load case with appropriate instrumentation and qualified mains supervision.

PS1, a Mean Well IRM-10-5, provides isolated 5 V at up to 2 A before derating. A TRACO TSR 1-2433 provides 3.3 V at up to 1 A for the ESP32-S3-WROOM-1-N8, TFT and probes. Each relay coil has a local flyback diode. The layout separates the relay contact wiring from the Wi-Fi and sensor region. The ESP has local decoupling and an RC reset network.

| JP1 setting | Power source |
|---|---|
| 1–2, AC–SEL | Normal operation. The isolated supply feeds the logic and relay coils. |
| 2–3, SEL–USB | Low-voltage bench service with mains and pump cables disconnected. USB powers the logic and display. Coils stay unpowered. |

Move the single JP1 shunt with power removed. For bench work use a regulated USB supply and cable that maintain the TSR input requirement under load. For USB boot recovery, hold SW2 BOOT, press and release SW1 RESET, then release BOOT. After assembly, start in USB-only mode and verify sensor readings, the TFT, both button inputs and the indicators. For the reported hangs, record the ESP reset reason and capture TP1 (3.3 V) and TP3 (5 V) relative to TP2 during Wi-Fi activity and pump starts under controlled test conditions. The old fault has not been attributed to a specific cause.

The protected live bus feeds the PSU and all four relay commons through F1. The normally open contacts switch live. Neutral is common. The PE bus runs on both outer layers with 3.8 mm copper on each layer and is joined at each screw terminal. It must be checked for continuity and fault-current withstand with the intended upstream protection. The supplier rates the selected Relpol relay for AC-3 motor load of 0.5 kW. This is a component rating. The complete controller has no verified aggregate or per-channel current rating. The 3.15 A time-delay HBC fuse is a prototype selection. Check starting current and thermal rise with the actual pump(s), including simultaneous starts where applicable, the supply module derating and the enclosure. Confirm the required insulation for the installation and validate withstand and surge/EMC behavior. 

Nominal board stack is 1.60 mm FR-4 with 35 µm copper on four layers. The primary-to-secondary copper rule is 8 mm. Different mains nets have a 2 mm rule. Inner copper is confined to the isolated logic region with an RF keepout at the antenna. Independent geometry checks measured 9.45 mm minimum projected primary/PE-to-secondary copper separation. These checks cover PCB geometry. Evaluate clearances and creepage through components, terminal wiring, mounting and the enclosure in the assembled product. The ESP exposed pad includes 0.20 mm plated vias. Agree paste and via treatment with the assembler and verify the USB pair against the fabricator’s stackup. The eight holes per RM85 use a finished diameter target of 1.35 mm, with a permissible finished range of 1.30–1.40 mm from the manufacturer drawing.

## Firmware

Rev D uses the same electrical netlist and the existing Rev C firmware target. Apply the patch to [BaderBC/pump-controller](https://github.com/BaderBC/pump-controller) at commit `57b597fa1830cd32d960a80ca924b515de23b70a`.

```sh
git apply /path/to/rev-c.patch
pio run -e pump_controller_rev_c
```

The patch adapts the operator interface and board pins. Existing P1 temperature thresholds, hysteresis and relay polarity are retained. The S3 target builds with Espressif32 6.7.0 and TFT_eSPI 2.5.43. The SPI panel shows both temperatures and P1 status in landscape. The firmware can set all indicators with `PumpBoard::setPumpIndicatorsEnabled(bool)`.

| Signal | GPIO |
|---|---|
| P1 / P2 / P3 / P4 relay requests, active low | 5 / 4 / 6 / 7 |
| Furnace / boiler 1-Wire | 17 / 18 |
| TFT MOSI / SCK / CS / DC / RESET | 8 / 9 / 10 / 11 / 12 |
| TFT backlight gate, active low | 13 |
| USB VBUS sense / indicator enable / first lid button | 14 / 15 / 16 |
| Second lid button, J12 | 21 |
| Native USB D− / D+ | 19 / 20 |
| BOOT | 0 |

## Component references

- [TI SN74HC04 pinout and electrical characteristics](https://www.ti.com/lit/ds/symlink/sn74hc04.pdf)
- [Relpol RM85 hardware and data](https://www.relpol.pl/en/Products/Miniature-PCB-power-relays/Miniature-electromagnetic-relays/Miniature-relays-RM85/600017-RM85-2011-35-1005) · [Degson mechanical and wiring specification](https://store.comet.bg/download-file.php?id=15859)
- [msalamon TFT listing](https://sklep.msalamon.pl/produkt/wyswietlacz-tft-lcd-24%E2%80%B3-240x320px-z-czytnikiem-sd-spi-ili9341/) · [MSP2401 reference mechanical drawing](https://www.lcdwiki.com/res/MSP2402/MSP2401_Size_QD.pdf)
- [Mean Well IRM-10](https://www.meanwell.com/Upload/PDF/IRM-10/IRM-10-SPEC.PDF) · [TRACO TSR 1](https://www.tracopower.com/sites/default/files/products/datasheets/tsr1_datasheet.pdf)
- [ESP32-S3 module](https://documentation.espressif.com/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf) · [DS18B20 datasheet](https://www.analog.com/media/en/technical-documentation/data-sheets/ds18b20.pdf)

- [Espressif carrier layout and antenna placement](https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32s3/pcb-layout-design.html) · [TI ESD layout guide](https://www.ti.com/lit/an/slva680a/slva680a.pdf)

The project uses symbols and footprints adapted from the KiCad libraries under [CC BY-SA 4.0 with the KiCad library exception](https://www.kicad.org/libraries/license/). The local 3D models are simplified envelopes. Schematic, PCB data and the component drawings define the electrical and mechanical design.
