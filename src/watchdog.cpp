#include "watchdog.hpp"

#include <Arduino.h>
#include <esp_task_wdt.h>
#include <soc/rtc_wdt.h>

#include "config.hpp"
#include "log.hpp"

void watchdogSetup() {
    // The TWDT is already running (started by ESP-IDF with a 5 s timeout and the core-0
    // idle task subscribed). In IDF 4.4 calling init again reconfigures timeout and panic.
    const esp_err_t err = esp_task_wdt_init(config::TASK_WDT_TIMEOUT_S, true);
    if (err != ESP_OK) {
        logf("Task watchdog init failed: %s", esp_err_to_name(err));
    }

    rtc_wdt_protect_off();
    rtc_wdt_disable();
    rtc_wdt_set_length_of_reset_signal(RTC_WDT_SYS_RESET_SIG, RTC_WDT_LENGTH_3_2us);
    rtc_wdt_set_stage(RTC_WDT_STAGE0, RTC_WDT_STAGE_ACTION_RESET_RTC);
    rtc_wdt_set_time(RTC_WDT_STAGE0, config::RTC_WDT_TIMEOUT_MS);
    rtc_wdt_enable();
    rtc_wdt_protect_on();
}

void watchdogSubscribeCurrentTask() {
    const esp_err_t err = esp_task_wdt_add(nullptr);
    if (err != ESP_OK) {
        logf("Task watchdog subscribe failed for %s: %s", pcTaskGetTaskName(nullptr), esp_err_to_name(err));
    }
}

void watchdogFeed() {
    esp_task_wdt_reset();
}

void watchdogFeedRtc() {
    rtc_wdt_feed();
}
