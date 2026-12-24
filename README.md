# Kotłownia · Pump Controller Rev D

Sterownik P1 dla ESP32-S3-WROOM-1-N16R8. Firmware w Rust używa ESP-IDF 5.5.5 i FreeRTOS. Hono na Cloudflare Workers obsługuje API, D1 i hibernujący WebSocket. Panel jest napisany w React, Vite i TypeScript. Środowiska lokalne i produkcyjne mają oddzielne klucze i bazy D1.

| Katalog | Odpowiedzialność |
|---|---|
| [control](control/src/lib.rs) | Histereza, obsługa błędów, CRC DS18B20 i harmonogram raportów |
| [panel](panel/src/lib.rs) | Przyciski, historia, diagnostyka i grafika TFT 320 × 240 |
| [firmware](firmware/src/main.rs) | GPIO, dwa niezależne kanały 1-Wire RMT, TFT, Wi-Fi i OTA |
| [apps/worker](apps/worker/src/index.ts) | Hono, Better Auth, D1, Durable Object |
| [apps/dashboard](apps/dashboard/src/main.tsx) | Panel administratora i niezależny podgląd demo |
| [packages/protocol](packages/protocol/src/index.ts) | Schematy wiadomości i raportów Zod |
| [hardware](hardware/README.md) | Projekt płytki, obudowa i lista zakupów |

## Zachowanie sterownika

Reguły pochodzą z wersji 1.1.0 w rewizji Git `5c56e9c`. Sterowanie działa lokalnie. P1 na GPIO5 jest aktywne stanem niskim. P2–P4 pozostają wyłączone. D8 przy założonej JP2 sygnalizuje polecenie P1. Układ nie ma sprzężenia zwrotnego z silnika.

1. Po starcie P1 jest wyłączone. J7 mierzy piec na GPIO17, J8 bojler na GPIO18. Po jednym DS18B20 na magistralę. Obie konwersje zaczynają się przed wspólną przerwą 800 ms. Cykl trwa około sekundy.
2. Przy braku choć jednego poprawnego odczytu sterownik **bezterminowo zachowuje ostatni stan P1**, również włączony. Ta reguła ma pierwszeństwo przed progami temperatur. Brakujący odczyt trafia do raportu jako null. Licznik błędów rośnie raz na niepełny cykl.
3. Przy obu odczytach P1 jest wyłączone, gdy temperatura pieca wynosi co najwyżej 25°C lub co najmniej 90°C. W pozostałych przypadkach różnica piec minus bojler od +1°C włącza wyjście, a od −0,5°C w dół je wyłącza. Pomiędzy progami poprzednia decyzja pozostaje w mocy.
4. Ekran startuje uśpiony. Po 60 s bezczynności wyłącza się podświetlenie i sterownik ILI9341 dostaje polecenie uśpienia. W zapisie SPI nie ma linii MISO. GPIO13 steruje wyłącznie podświetleniem.

Sterowanie ma własny watchdog 15 s i wyższy priorytet niż sieć i ekran. Publikuje kopię stanu bez czekania na blokadę. Utrata łączności powoduje kolejne próby połączenia, bez planowego restartu całego urządzenia. Panel pokazuje stan nieznany po 150 s bez raportu. Po odzyskaniu łączności przesyłany jest najnowszy stan. Luka w historii pozostaje widoczna.

**Stan prototypu.** Testy przy zasilaniu USB nie weryfikują działania przekaźnika ani części sieciowej. Przed użyciem z 230 V wymagane są sprawdzenie konstrukcji przez wykwalifikowaną osobę, niezależne zabezpieczenia cieplne instalacji i test zachowania przy utracie obu czujników. Zachowanie ostatniego stanu i progi graniczne są odziedziczonymi decyzjami użytkowymi. Nie stanowią zabezpieczenia przed przegrzaniem.

## Produkcja

[Publiczny podgląd](https://boiler.bstrama.com/) i [administracja](https://boiler.bstrama.com/admin) działają na Workerze `boiler`. Trasa `boiler.bstrama.com/*` korzysta z istniejącego rekordu DNS. Baza `boiler-prod` przechowuje tylko dane produkcyjne.

Plik `.local/production.env` zawiera token sterownika, sekret Better Auth oraz kod pierwszej rejestracji. Nie umieszczaj go w Git ani w katalogu zasobów publicznych. Do pierwszej rejestracji użyj samego kodu z `.local/production-owner-code`. Zalogowany właściciel może dodać zapasowy klucz. Token urządzenia jest zapisany w NVS jako `pump/token`, a `pump/api` wskazuje na `https://boiler.bstrama.com/api/v1/telemetry`. Klucze API i logowania trafiają na serwer jako Worker Secrets. Prywatny klucz OTA pozostaje na Macu.

Przed kolejnym wdrożeniem na tym samym koncie Cloudflare uruchom `pnpm test:browser`, a następnie `pnpm deploy:prod`. Skrypt sprawdza istniejące sekrety, buduje frontend, stosuje migracje i publikuje Worker. Nie uruchamiaj inicjalizacji sekretów w zastępstwie brakującego pliku. Zmiana DEVICE_TOKEN wymaga zaprogramowania tej samej wartości na urządzeniu. Wersję produkcyjną buduj bez funkcji local-bench, z kluczem publicznym PUMP_OTA_KEY odpowiadającym lokalnemu kluczowi podpisu.

## Serwer i panel lokalny

Wymagane Node 24+, pnpm 11, OpenSSL 3 i Rust stable. Z katalogu głównego

```sh
pnpm install --frozen-lockfile
pnpm dev
```

- [Podgląd demo](http://localhost:8787/demo) generuje dane w przeglądarce. Nie steruje urządzeniem i nie zapisuje próbek.
- [Strona główna](http://localhost:8787/) jest publiczna. Do przeglądarki trafiają wyłącznie czas pomiaru, obie temperatury, stan P1 i dane o odstępach między próbkami. Połączenie gościa jest tylko do odczytu. Historia i statystyki pracy dotyczą sygnału P1.
- [Administracja](http://localhost:8787/admin) używa WebAuthn dla domeny localhost. Na pierwszym uruchomieniu pobierz jednorazowy kod z pliku `.local/owner-code`. Używaj dokładnie localhost, również po kolejnych uruchomieniach. Klucz lokalny nie będzie działał dla domeny docelowej.
- Jedno konto właściciela. Po rejestracji dodaj zapasowy klucz w ustawieniach. Ostatniego klucza nie można usunąć. Przy operacjach OTA i restarcie wymagana jest sesja z ostatnich 10 minut.
- D1 jest emulowane pod `.wrangler/state`. Sekrety dev są w `.dev.vars`, klucze serwisowe w `.local`. Nie dodawaj tych katalogów ani obrazów urządzenia do Git.

## Płytka na LAN

Po wgraniu wariantu lokalnego uruchom pośrednika w drugim terminalu. W przykładach zastąp adresy 192.168.1.10 i 192.168.1.20 odpowiednio adresem LAN komputera i adresem ESP.

```sh
node scripts/bench.mjs serve 192.168.1.10 192.168.1.20
```

Lokalny pośrednik TLS słucha na porcie 8443. Dopuszcza wyłącznie adres płytki i trasy urządzenia. Panel, logowanie i interfejsy narzędziowe Wranglera pozostają na 127.0.0.1. Po zmianie adresu ESP zrestartuj pośrednika z poprawionym argumentem. Po zmianie adresu Maca potrzebny jest również nowy obraz dla ESP z nowym certyfikatem. Użyj rezerwacji DHCP, aby uniknąć tych zmian. Nie dodajemy lokalnego certyfikatu do zaufanych na Macu.

### Telefon w tej samej sieci

Uruchom opcjonalny lokalny podgląd z prywatnym adresem IPv4 Maca jako argumentem

```sh
node scripts/phone.mjs 192.168.1.10
```

Otwórz na telefonie `http://192.168.1.10:8788/` lub `/demo`. Port 8788 przyjmuje wyłącznie klientów z tej samej podsieci. Jest przeznaczony do odczytu publicznych danych w zaufanej sieci lokalnej. Do administratora, kluczy i OTA użyj localhost na Macu. Zatrzymanie procesu wyłącza podgląd LAN.

### Kanały

- ESP przesyła `POST /api/v1/telemetry` z tokenem Bearer przez HTTPS. Temperatury są w jednostkach 1/16°C, brak odczytu jest zapisany jako null. Po zmianie stanu P1 raport jest pilny. Pozostałe zmiany co najmniej 5 s od poprzedniego zgłoszenia, heartbeat co minutę. D1 deduplikuje parą boot/uptime. Codzienny harmonogram sprząta raporty starsze niż 30 dni.
- Worker przekazuje zatwierdzoną próbkę do DO tylko podczas dzierżawy aktywnej karty w D1. Przeglądarka pobiera historię przy otwarciu, zmianie zakresu i wznowieniu połączenia. Późniejsze próbki dostaje przez WebSocket. Dzierżawa wygasa po 45 sekundach, jest przedłużana co 25 sekund i usuwana przy zamknięciu ostatniego klienta.
- `/api/public/overview` i `/ws/public` korzystają z identycznej listy dozwolonych pól. Informacje o adresach, wersji, pamięci i sygnale, historia komend i logi wymagają sesji właściciela.
- `/ws/device` wymaga tokenu ESP. `/ws/admin` wymaga sesji właściciela oraz poprawnego Origin. DO używa Hibernation API, tagów i niewielkich załączników połączeń, bez zapisów storage. Polecenia mają UUID i termin ważności. ESP nie udostępnia komendy wymuszenia P1. Restart wymaga także USB, wyłączonego P1 i przytrzymania J12 przez sześć cykli. Podgląd logów wysyła status co 3 sekundy tylko podczas subskrypcji.
- D1 gromadzi raporty, sesje Better Auth, klucze publiczne, dzierżawę i historię poleceń. Obrazy firmware nie trafiają do bazy ani do R2.

## Budowanie firmware’u

Zainstaluj espup, ldproxy, Git, CMake, Ninja i Python 3.13. Na Apple Silicon użyty został osobny toolchain `pump-esp`. Cargo dla komputera i firmware mają oddzielne pliki blokady zależności.

```sh
espup install --std --targets esp32s3 --name pump-esp --export-file "$HOME/export-pump-esp.sh"
. "$HOME/export-pump-esp.sh"
./firmware/build-image.sh
```

Skrypt tylko buduje. Przy kilku wersjach Pythona wybierz 3.13 przez PATH. Katalog wynikowy to `firmware/target/xtensa-esp32s3-espidf/release`. Plik `initial.bin` jest pełnym obrazem od adresu 0. Zawiera bootloader, tablicę partycji i pierwszą aplikację. **Jego zapis usuwa konfigurację NVS oraz stan OTA.** Do aktualizacji używa się tylko `app.bin`. Bootloader i aplikacja muszą używać układu `partitions_two_ota_large`, z dwiema partycjami po 1700 KiB.

## Konfiguracja urządzenia

Puste NVS oznacza działanie lokalne bez Wi-Fi. Użyj generatora NVS z ESP-IDF dla partycji o rozmiarze `0x6000` pod adresem `0x9000`. Plik wejściowy CSV trzymaj poza repozytorium i chroń tak jak hasło. Przykład formatu

```csv
key,type,encoding,value
pump,namespace,,
ssid,data,string,NAZWA_SIECI
password,data,string,HASLO_SIECI
api,data,string,https://example.org/api/v1/telemetry
token,data,string,TOKEN_SERWERA
```

Pola `api` i `token` są opcjonalne jako para. Bez nich ESP uzyska adres IP i pozostawi raportowanie wyłączone. Drugi profil sieci używa kluczy `ssid2` i `password2`. Nazwa sieci do 32 bajtów, hasło WPA2 Personal do 63 bajtów, adres API do 255 bajtów i token od 32 do 127 widocznych znaków ASCII. Przy zmianie danych zastąp całą partycję NVS. Sekrety pozostają w NVS w postaci jawnej. Nie publikuj kopii flash. Podpisy OTA nie włączają szyfrowania pamięci.

```sh
python -m esp_idf_nvs_partition_gen generate config.csv nvs.bin 0x6000
```

Generator jest w środowisku Pythona w `firmware/.embuild/espressif/python_env/`. Przy pierwszej instalacji zachowaj kopię flash, zapisz obraz początkowy, następnie NVS. Przy zmianie samej konfiguracji zapisuj tylko NVS. W trybie USB przewody sieciowe i pompy mają być odłączone, JP1 na 2–3. Zworki zmieniaj bez zasilania. Do trybu programowania wejdź przytrzymując BOOT podczas krótkiego RESET. Log przez USB co 5 sekund podaje surowe pomiary, P1, liczbę błędów, powód ostatniego startu i wolną pamięć.

## Ekran i przyciski

Patrząc na obudowę od przodu, podłącz lewy przycisk ze słońcem do J10 (GPIO16), a prawy z trzema kreskami do J12 (GPIO21). Oba wejścia są aktywne stanem niskim. Firmware filtruje drgania przez 50 ms. Akcja następuje po zwolnieniu przycisku.

| Przycisk | Krótko | Przytrzymanie od 0,7 s |
|---|---|---|
| J10 · podświetlenie | Wybudzenie lub uśpienie | Powrót do temperatur |
| J12 · menu | Temperatury → historia → diagnostyka → temperatury | Zmiana wariantu bieżącego widoku |

Gdy TFT śpi, pierwsze naciśnięcie wybudza widok temperatur. J12 przełącza warianty tarcze / duże cyfry, 1 h / 6 h i stan / szczegóły. Wybrany wariant temperatur zostaje do restartu. Długie przytrzymanie J12 przez co najmniej 5 s jest zarezerwowane dla serwisu. Autoryzacja restartu wymaga fizycznego sygnału przez sześć cykli przy aktywnym USB i wyłączonym P1. Komendy ekranu nie zmieniają poziomów GPIO.

W panelu administratora wybierz **Sterownik → Wyświetlacz**. Na konsoli USB Serial/JTAG (115200, LF lub CRLF) te same akcje dają odpowiednio `j10`, `j10+`, `j12`, `j12+`. Polecenie `status` podaje parametry urządzenia. Komunikat TFT potwierdza zakończenie rysowania w oprogramowaniu. Wyświetlacz nie ma odczytu zwrotnego.

Historia korzysta z bufora RAM w przedziałach 30 s i działa także przy uśpionym ekranie. Po restarcie zbiera się od nowa. Zielony pasek oznacza polecenie załączenia P1 w danym przedziale. Wykres pozostawia przerwę po błędzie sondy. Diagnostyka TFT liczy przerwy każdej sondy od startu, a licznik w raportach API nadal zlicza cykle z błędem.

Podgląd pikseli można wygenerować przez `cargo run -p pump-panel --example preview`. Pliki `target/*.rgb` mają wymiary 320 × 240 w RGB888. Źródłem glifów jest Geist na licencji OFL. Po zmianie typografii `node scripts/panel-assets.mjs` odtwarza atlas z lokalnych plików fontu. Kompilacja Rust korzysta z gotowego atlasu.

## Aktualizacja przez WebSocket

Wariant lokalny korzysta z SSID i hasła zapisanych wcześniej w NVS. Adres Maca, token urządzenia i certyfikat serwera trafiają do lokalnej aplikacji podczas kompilacji, więc również sam plik binarny traktuj jak sekret. Po wczytaniu środowiska espup wykonaj

```sh
node scripts/bench.mjs build 192.168.1.10 192.168.1.20
node scripts/sign.mjs
```

Pierwszy start generuje prywatny klucz Ed25519 `.local/signing.pem`. Zachowaj jego kopię offline. Klucz publiczny trafia do kompilacji. Plik `.local/boiler.ota` zawiera 64 bajty podpisu Ed25519 ze skrótu SHA-256 aplikacji, następnie obraz aplikacji. Wybierz go w zakładce Aktualizacje. Nigdy nie przesyłaj tam `initial.bin`. Zwykła kompilacja bez `PUMP_OTA_KEY` ma OTA wyłączone.

Przeglądarka wysyła porcje po 2048 bajtów z czterobajtowym offsetem big-endian. DO przekazuje porcje do ESP bez buforowania całego pliku. ESP potwierdza kolejne offsety po zapisie do nieaktywnego slotu. Po utracie połączenia rozpocznij od początku. Sterownik weryfikuje długość, podpis i format przed zmianą partycji rozruchowej. Potrzebne jest USB i nieaktywne P1. GPIO14 nie potwierdza odłączenia sieci elektrycznej.

Po zakończeniu wykonaj pojedynczy RESET i pozostaw urządzenie na co najmniej 30 s. Kolejny reset przed potwierdzeniem spowoduje powrót do poprzedniego poprawnego obrazu. Nie włączaliśmy eFuse, Secure Boot ani ochrony przed odtworzeniem poprzedniego podpisanego obrazu.

## Weryfikacja

```sh
pnpm build
pnpm test
pnpm test:browser
cargo test --locked
cargo clippy --all-targets --locked -- -D warnings
```

Test przeglądarkowy wymaga Chrome i tworzy efemeryczną bazę D1 na porcie 8794. Korzysta z wirtualnego uwierzytelniacza WebAuthn. Nie rejestruje kluczy w panelu użytkownika. Do ręcznej symulacji uruchom migracje przez `pnpm migrate --persist-to .local/test-wrangler`, potem `pnpm dev:test` i w innym terminalu `pnpm simulate`. Osobne środowisko testowe działa na porcie 8793.

Plik wrangler.jsonc ma lokalny identyfikator bazy i brak tras publicznych. Nie używaj go do wdrożenia bez osobnej konfiguracji domeny, kluczy, tokenów i bazy.

### Dlaczego ten stos

[esp-hal-ota](https://github.com/filipton/esp-hal-ota) obsługuje strumieniowanie, kontrolę odczytu, wznowienie i rollback. [esp-hal-wifimanager](https://github.com/filipton/esp-hal-wifimanager) oferuje konfigurację AP/BLE i automatyczne ponawianie połączenia. Oba projekty są przeznaczone dla stosu esp-hal bez std. W tej wersji używamy esp-idf-svc, systemowego TLS, RMT i bootloadera ESP-IDF. Nie uruchamiamy otwartego portalu konfiguracyjnego po utracie Wi-Fi. Przerwany transfer aktualizacji wymaga nowej próby od początku.
