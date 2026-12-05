#pragma once

// Two layers:
//  1. Task watchdog (TWDT): every long-running task subscribes itself and must call
//     watchdogFeed() regularly, otherwise the chip panics and reboots.
//  2. RTC watchdog: a separate hardware timer on the always-on RTC domain. It is fed
//     only by the supervisor loop, and only while the pump-control task is alive.
//     If the CPUs hang so badly that the TWDT / panic handler can't act, it resets the
//     whole chip, including the RTC domain.

void watchdogSetup();                // call once, early in setup()
void watchdogSubscribeCurrentTask(); // call at the start of every task
void watchdogFeed();                 // TWDT, for the calling task
void watchdogFeedRtc();              // RTC watchdog, supervisor only
