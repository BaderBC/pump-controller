#!/bin/sh
# Build only. Never open a serial port or write the board.
set -eu
cd "$(dirname "$0")"
cargo "+${ESP_TOOLCHAIN:-pump-esp}" build --locked --release "$@"
out=target/xtensa-esp32s3-espidf/release
set -- .embuild/espressif/python_env/idf5.5_*/bin/esptool.py
tool=${ESPTOOL:-$1}
"$tool" --chip esp32s3 elf2image --flash_size 16MB --flash_mode dio --flash_freq 80m \
    -o "$out/app.bin" "$out/pump-firmware"
"$tool" --chip esp32s3 image_info --version 2 "$out/app.bin"
if [ "$(wc -c < "$out/app.bin")" -gt 1740800 ]; then
    echo "Application exceeds 1700 KiB OTA slot" >&2
    exit 1
fi
# Factory install only. The merge pads through both OTA metadata sectors
# with 0xff and also clears the NVS area on a fresh USB installation.
"$tool" --chip esp32s3 merge_bin -o "$out/initial.bin" \
    0x0 "$out/bootloader.bin" 0x8000 "$out/partition-table.bin" 0x20000 "$out/app.bin"
